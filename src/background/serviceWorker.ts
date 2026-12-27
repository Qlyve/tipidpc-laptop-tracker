import {
  pushSeedBenchmarks,
  refreshBenchmarks
} from "../benchmarks/benchmarkSync";
import { DEFAULT_SYNC_PROGRESS } from "../shared/constants";
import {
  getLastSyncSummary,
  getSettings,
  getSyncProgress,
  saveSyncProgress
} from "../shared/storage";
import type {
  ActiveTabExtractionPayload,
  BenchmarkRefreshResult,
  BenchmarkSource,
  CancelSyncResponse,
  ExtensionSettings,
  ExtractPageResponse,
  GetSyncStatusResponse,
  RuntimeMessage,
  SheetIndexResponse,
  StartSyncResponse,
  SyncProgressEvent
} from "../shared/types";
import { fetchSheetIndex } from "./sheetsClient";
import {
  runFullSellerSync,
  runSinglePageUpsert,
  type SyncOrchestratorDeps
} from "./syncOrchestrator";

export interface BenchmarkHandlers {
  refreshBenchmarks?: (
    settings: ExtensionSettings,
    provider?: BenchmarkSource
  ) => Promise<BenchmarkRefreshResult>;
  seedBenchmarks?: (
    settings: ExtensionSettings
  ) => Promise<BenchmarkRefreshResult>;
}

export interface ServiceWorkerControllerDeps {
  orchestratorDeps?: SyncOrchestratorDeps;
  benchmarkHandlers?: BenchmarkHandlers;
  keepAliveIntervalMs?: number;
}

function broadcastSyncProgress(progress: SyncProgressEvent): void {
  if (
    typeof chrome === "undefined" ||
    !chrome.runtime?.sendMessage
  ) {
    return;
  }
  try {
    const maybePromise = chrome.runtime.sendMessage({
      type: "SYNC_PROGRESS",
      payload: progress
    } satisfies RuntimeMessage);
    if (maybePromise && typeof maybePromise.catch === "function") {
      maybePromise.catch(() => {
        // Ignore errors when popup/options windows are closed
      });
    }
  } catch {
    // Ignore synchronous runtime errors when no receiver exists
  }
}

function isReceivingEndMissing(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes("Receiving end does not exist") ||
    msg.includes("Could not establish connection")
  );
}

async function resolveTargetTabId(explicitTabId?: number): Promise<number> {
  if (typeof explicitTabId === "number") {
    return explicitTabId;
  }
  if (typeof chrome === "undefined" || !chrome.tabs?.query) {
    throw new Error("Chrome tabs API is unavailable");
  }
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tabs[0]?.id;
  if (typeof tabId !== "number") {
    throw new Error("No active browser tab found");
  }
  return tabId;
}

async function extractActiveTabDomWithInjectionFallback(
  tabId: number
): Promise<ActiveTabExtractionPayload> {
  try {
    return await chrome.tabs.sendMessage<
      { type: "EXTRACT_ACTIVE_TAB_DOM" },
      ActiveTabExtractionPayload
    >(tabId, { type: "EXTRACT_ACTIVE_TAB_DOM" });
  } catch (error) {
    if (!isReceivingEndMissing(error) || !chrome.scripting?.executeScript) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["contentScript.js"]
    });

    return chrome.tabs.sendMessage<
      { type: "EXTRACT_ACTIVE_TAB_DOM" },
      ActiveTabExtractionPayload
    >(tabId, { type: "EXTRACT_ACTIVE_TAB_DOM" });
  }
}

export function createServiceWorkerController(
  deps: ServiceWorkerControllerDeps = {}
) {
  let syncInProgress = false;
  let cancelRequested = false;

  const keepAliveIntervalMs = deps.keepAliveIntervalMs ?? 15000;

  function pingExtensionKeepAlive(): void {
    if (
      typeof chrome !== "undefined" &&
      typeof chrome.runtime?.getPlatformInfo === "function"
    ) {
      try {
        const result = chrome.runtime.getPlatformInfo();
        if (result && typeof (result as Promise<unknown>).catch === "function") {
          (result as Promise<unknown>).catch(() => {
            // Ignore keep-alive errors
          });
        }
      } catch {
        // Ignore synchronous errors
      }
    }
  }

  async function executeFullSyncBackground(): Promise<void> {
    const keepAliveTimer =
      keepAliveIntervalMs > 0
        ? setInterval(pingExtensionKeepAlive, keepAliveIntervalMs)
        : null;
    try {
      const settings = await getSettings();
      await runFullSellerSync(settings, {
        ...deps.orchestratorDeps,
        shouldCancel: () => cancelRequested,
        onProgress: async (progress) => {
          broadcastSyncProgress(progress);
          if (deps.orchestratorDeps?.onProgress) {
            await deps.orchestratorDeps.onProgress(progress);
          }
        },
        ...(deps.benchmarkHandlers?.seedBenchmarks &&
        !deps.orchestratorDeps?.seedBenchmarksFn
          ? {
              seedBenchmarksFn: async (cfg) =>
                deps.benchmarkHandlers!.seedBenchmarks!(cfg)
            }
          : {})
      });
    } finally {
      if (keepAliveTimer !== null) {
        clearInterval(keepAliveTimer);
      }
      syncInProgress = false;
      cancelRequested = false;
    }
  }

  function handleMessage(
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void
  ): boolean {
    if (!message || typeof message !== "object") {
      return false;
    }

    const msg = message as RuntimeMessage;

    // Must ignore offscreen parser requests and outbound progress broadcasts
    if (msg.type === "PARSE_HTML_IN_OFFSCREEN" || msg.type === "SYNC_PROGRESS") {
      return false;
    }

    switch (msg.type) {
      case "START_FULL_SYNC": {
        if (syncInProgress) {
          sendResponse({
            ok: false,
            started: false,
            error: "A sync is already in progress."
          } satisfies StartSyncResponse);
          return false;
        }

        syncInProgress = true;
        cancelRequested = false;
        sendResponse({ ok: true, started: true } satisfies StartSyncResponse);
        void executeFullSyncBackground();
        return false;
      }

      case "CANCEL_SYNC": {
        if (syncInProgress) {
          cancelRequested = true;
          sendResponse({ ok: true, cancelled: true } satisfies CancelSyncResponse);
        } else {
          sendResponse({ ok: true, cancelled: false } satisfies CancelSyncResponse);
        }
        return false;
      }

      case "GET_SYNC_STATUS": {
        void (async () => {
          try {
            const [progress, lastSummary] = await Promise.all([
              getSyncProgress(),
              getLastSyncSummary()
            ]);
            let resolvedProgress = progress;
            if (!syncInProgress && progress.inProgress) {
              resolvedProgress = {
                ...progress,
                inProgress: false,
                stage: "error",
                message:
                  "Previous sync was interrupted by the browser. Any saved batches are already in your Sheet — click Sync All Sellers to resume."
              };
              try {
                await saveSyncProgress(resolvedProgress);
              } catch {
                // Ignore storage persistence errors on status check
              }
            }
            sendResponse({
              ok: true,
              progress: resolvedProgress,
              lastSummary
            } satisfies GetSyncStatusResponse);
          } catch {
            sendResponse({
              ok: false,
              progress: { ...DEFAULT_SYNC_PROGRESS },
              lastSummary: null
            } satisfies GetSyncStatusResponse);
          }
        })();
        return true;
      }

      case "EXTRACT_CURRENT_PAGE": {
        void (async () => {
          try {
            const settings = await getSettings();
            const tabId = await resolveTargetTabId(msg.tabId);
            const payload = await extractActiveTabDomWithInjectionFallback(tabId);
            const summary = await runSinglePageUpsert(
              payload,
              settings,
              deps.orchestratorDeps
            );
            sendResponse({ ok: true, summary } satisfies ExtractPageResponse);
          } catch (error) {
            sendResponse({
              ok: false,
              error: error instanceof Error ? error.message : String(error)
            } satisfies ExtractPageResponse);
          }
        })();
        return true;
      }

      case "TEST_CONNECTION": {
        void (async () => {
          const saved = await getSettings();
          const webAppUrl =
            msg.settings?.appsScriptWebAppUrl ?? saved.appsScriptWebAppUrl;
          const token = msg.settings?.syncToken ?? saved.syncToken;
          try {
            const response = await fetchSheetIndex(webAppUrl, token);
            sendResponse(response satisfies SheetIndexResponse);
          } catch (error) {
            sendResponse({
              ok: false,
              sellers: [],
              config: {
                skipAccessories: saved.skipAccessories,
                minLaptopPricePhp: saved.minLaptopPricePhp,
                benchmarkSource: saved.benchmarkSource
              },
              knownListings: {},
              error: error instanceof Error ? error.message : String(error)
            } satisfies SheetIndexResponse);
          }
        })();
        return true;
      }

      case "REFRESH_BENCHMARKS": {
        void (async () => {
          const settings = await getSettings();
          const provider = msg.provider ?? settings.benchmarkSource;
          if (!deps.benchmarkHandlers?.refreshBenchmarks) {
            sendResponse({
              ok: false,
              provider,
              totalParsed: 0,
              matchedCount: 0,
              inserted: 0,
              updated: 0,
              skippedLocked: 0,
              usedFallback: false,
              message: "Benchmark refresh handler is not configured.",
              error: "Benchmark refresh handler is not configured."
            } satisfies BenchmarkRefreshResult);
            return;
          }
          try {
            const result = await deps.benchmarkHandlers.refreshBenchmarks(
              settings,
              provider
            );
            sendResponse(result);
          } catch (error) {
            const errorMessage =
              error instanceof Error ? error.message : String(error);
            sendResponse({
              ok: false,
              provider,
              totalParsed: 0,
              matchedCount: 0,
              inserted: 0,
              updated: 0,
              skippedLocked: 0,
              usedFallback: false,
              message: errorMessage,
              error: errorMessage
            } satisfies BenchmarkRefreshResult);
          }
        })();
        return true;
      }

      case "SEED_BENCHMARKS": {
        void (async () => {
          const settings = await getSettings();
          if (!deps.benchmarkHandlers?.seedBenchmarks) {
            sendResponse({
              ok: false,
              provider: "seed",
              totalParsed: 0,
              matchedCount: 0,
              inserted: 0,
              updated: 0,
              skippedLocked: 0,
              usedFallback: false,
              message: "Benchmark seed handler is not configured.",
              error: "Benchmark seed handler is not configured."
            } satisfies BenchmarkRefreshResult);
            return;
          }
          try {
            const result = await deps.benchmarkHandlers.seedBenchmarks(settings);
            sendResponse(result);
          } catch (error) {
            const errorMessage =
              error instanceof Error ? error.message : String(error);
            sendResponse({
              ok: false,
              provider: "seed",
              totalParsed: 0,
              matchedCount: 0,
              inserted: 0,
              updated: 0,
              skippedLocked: 0,
              usedFallback: false,
              message: errorMessage,
              error: errorMessage
            } satisfies BenchmarkRefreshResult);
          }
        })();
        return true;
      }

      default:
        return false;
    }
  }

  return {
    handleMessage,
    isSyncInProgress: () => syncInProgress
  };
}

const defaultController = createServiceWorkerController({
  benchmarkHandlers: {
    refreshBenchmarks: (settings, provider) =>
      refreshBenchmarks({
        provider: provider ?? settings.benchmarkSource,
        webAppUrl: settings.appsScriptWebAppUrl,
        token: settings.syncToken
      }),
    seedBenchmarks: (settings) =>
      pushSeedBenchmarks({
        webAppUrl: settings.appsScriptWebAppUrl,
        token: settings.syncToken
      })
  }
});

if (
  typeof chrome !== "undefined" &&
  chrome.runtime?.onMessage?.addListener
) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
    defaultController.handleMessage(message, sender, sendResponse)
  );
}
