import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { PageFetcher } from "../background/pageFetcher";
import { createSheetsClient, type SheetsClient } from "../background/sheetsClient";
import {
  runFullSellerSync,
  runSinglePageUpsert,
  type SyncOrchestratorDeps
} from "../background/syncOrchestrator";
import {
  pushSeedBenchmarks,
  refreshBenchmarks
} from "../benchmarks/benchmarkSync";
import { DEFAULT_SYNC_PROGRESS } from "../shared/constants";
import type {
  BenchmarkRefreshResult,
  ExtensionSettings,
  SyncProgressEvent,
  SyncSummary
} from "../shared/types";
import {
  getLocalConfigPath,
  loadLastSummary,
  loadLocalSettings,
  saveLastSummary,
  saveLocalSettings
} from "./configStore";
import { createNodePageFetcher, extractSingleTipidPcUrl } from "./nodeFetcher";
import { renderLocalAppHtml } from "./uiHtml";

export interface LocalAppServerOptions {
  baseDir?: string;
  pageFetcherFactory?: () => PageFetcher;
  sheetsClient?: SheetsClient;
  orchestratorDeps?: Partial<SyncOrchestratorDeps>;
  refreshBenchmarksFn?: (settings: ExtensionSettings) => Promise<BenchmarkRefreshResult>;
  seedBenchmarksFn?: (settings: ExtensionSettings) => Promise<BenchmarkRefreshResult>;
}

export interface LocalAppServerHandle {
  server: Server;
  listen: (port: number, host?: string) => Promise<{ host: string; port: number; url: string }>;
  close: () => Promise<void>;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

export function createLocalAppServer(
  options: LocalAppServerOptions = {}
): LocalAppServerHandle {
  const baseDir = options.baseDir ?? process.cwd();
  const sheetsClient = options.sheetsClient ?? createSheetsClient();
  const pageFetcherFactory = options.pageFetcherFactory ?? (() => createNodePageFetcher());
  const refreshBenchmarksFn =
    options.refreshBenchmarksFn ??
    ((settings: ExtensionSettings) =>
      refreshBenchmarks({
        provider: settings.benchmarkSource,
        webAppUrl: settings.appsScriptWebAppUrl,
        token: settings.syncToken
      }));
  const seedBenchmarksFn =
    options.seedBenchmarksFn ??
    ((settings: ExtensionSettings) =>
      pushSeedBenchmarks({
        webAppUrl: settings.appsScriptWebAppUrl,
        token: settings.syncToken
      }));

  let syncInProgress = false;
  let cancelRequested = false;
  let currentProgress: SyncProgressEvent = { ...DEFAULT_SYNC_PROGRESS };
  let lastSummary: SyncSummary | null = loadLastSummary(baseDir);
  const logs: string[] = [];

  function appendLog(message: string): void {
    const time = new Date().toLocaleTimeString("en-US", { hour12: false });
    logs.push(`[${time}] ${message}`);
    if (logs.length > 50) {
      logs.splice(0, logs.length - 50);
    }
  }

  const server = createServer((req, res) => {
    void (async () => {
      const method = (req.method ?? "GET").toUpperCase();
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";

      try {
        if (method === "GET" && urlPath === "/") {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(renderLocalAppHtml());
          return;
        }

        if (method === "GET" && urlPath === "/api/health") {
          sendJson(res, 200, { ok: true, app: "tipidpc-laptop-tracker" });
          return;
        }

        if (method === "GET" && urlPath === "/api/state") {
          sendJson(res, 200, {
            ok: true,
            settings: loadLocalSettings(baseDir),
            progress: currentProgress,
            lastSummary,
            logs,
            configPath: getLocalConfigPath(baseDir)
          });
          return;
        }

        if (method === "POST" && urlPath === "/api/settings") {
          const body = await readJsonBody(req);
          const saved = saveLocalSettings(body as Partial<ExtensionSettings>, baseDir);
          sendJson(res, 200, { ok: true, settings: saved });
          return;
        }

        if (method === "POST" && urlPath === "/api/test-connection") {
          const body = await readJsonBody(req);
          const saved = loadLocalSettings(baseDir);
          const webAppUrl =
            typeof body.appsScriptWebAppUrl === "string"
              ? body.appsScriptWebAppUrl.trim()
              : saved.appsScriptWebAppUrl;
          const token =
            typeof body.syncToken === "string"
              ? body.syncToken.trim()
              : saved.syncToken;
          const result = await sheetsClient.fetchSheetIndex(webAppUrl, token);
          sendJson(res, 200, result);
          return;
        }

        if (method === "POST" && urlPath === "/api/sync/start") {
          if (syncInProgress) {
            sendJson(res, 409, { ok: false, error: "A sync is already running." });
            return;
          }
          const settings = loadLocalSettings(baseDir);
          if (!settings.appsScriptWebAppUrl || !settings.syncToken) {
            sendJson(res, 400, {
              ok: false,
              error: "Configure Apps Script Web App URL and Sync Token in Settings first."
            });
            return;
          }
          if (settings.sellers.length === 0 && !settings.syncSellersFromSheet) {
            sendJson(res, 400, {
              ok: false,
              error: "Add at least one TipidPC seller (or enable Sheet Config sellers) first."
            });
            return;
          }

          syncInProgress = true;
          cancelRequested = false;
          logs.length = 0;
          appendLog("Starting full seller sync...");
          currentProgress = {
            ...DEFAULT_SYNC_PROGRESS,
            inProgress: true,
            mode: "full_seller_sync",
            stage: "fetching_index",
            message: "Starting sync..."
          };

          sendJson(res, 200, { ok: true, started: true });

          void (async () => {
            const pageFetcher = pageFetcherFactory();
            try {
              const summary = await runFullSellerSync(settings, {
                ...options.orchestratorDeps,
                pageFetcher,
                sheetsClient,
                persistState: false,
                shouldCancel: () => cancelRequested,
                onProgress: (p) => {
                  currentProgress = p;
                  if (p.message) {
                    appendLog(p.message);
                  }
                }
              });
              lastSummary = summary;
              saveLastSummary(summary, baseDir);
            } finally {
              await pageFetcher.close();
              syncInProgress = false;
              cancelRequested = false;
            }
          })();
          return;
        }

        if (method === "POST" && urlPath === "/api/sync/cancel") {
          cancelRequested = true;
          sendJson(res, 200, { ok: true, cancelled: syncInProgress });
          return;
        }

        if (method === "POST" && urlPath === "/api/extract-url") {
          const body = await readJsonBody(req);
          const targetUrl = typeof body.url === "string" ? body.url.trim() : "";
          if (!targetUrl) {
            sendJson(res, 400, { ok: false, error: "URL is required." });
            return;
          }
          const settings = loadLocalSettings(baseDir);
          const pageFetcher = pageFetcherFactory();
          try {
            const payload = await extractSingleTipidPcUrl(targetUrl, pageFetcher);
            const summary = await runSinglePageUpsert(payload, settings, {
              ...options.orchestratorDeps,
              sheetsClient,
              persistState: false
            });
            lastSummary = summary;
            saveLastSummary(summary, baseDir);
            appendLog(`Extracted ${targetUrl}: +${summary.inserted} new, ${summary.updated} updated.`);
            sendJson(res, 200, { ok: true, summary });
          } finally {
            await pageFetcher.close();
          }
          return;
        }

        if (method === "POST" && urlPath === "/api/benchmarks/seed") {
          const settings = loadLocalSettings(baseDir);
          const result = await seedBenchmarksFn(settings);
          appendLog(result.message);
          sendJson(res, 200, result);
          return;
        }

        if (method === "POST" && urlPath === "/api/benchmarks/refresh") {
          const settings = loadLocalSettings(baseDir);
          const result = await refreshBenchmarksFn(settings);
          appendLog(result.message);
          sendJson(res, 200, result);
          return;
        }

        if (method === "POST" && urlPath === "/api/shutdown") {
          sendJson(res, 200, { ok: true });
          setTimeout(() => {
            server.close();
          }, 150);
          return;
        }

        sendJson(res, 404, { ok: false, error: "Not found" });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        sendJson(res, 500, { ok: false, error: message });
      }
    })();
  });

  return {
    server,
    listen(port: number, host = "127.0.0.1") {
      return new Promise((resolveListen, rejectListen) => {
        server.once("error", rejectListen);
        server.listen(port, host, () => {
          server.removeListener("error", rejectListen);
          const addr = server.address() as AddressInfo;
          resolveListen({
            host,
            port: addr.port,
            url: `http://${host}:${addr.port}`
          });
        });
      });
    },
    close() {
      return new Promise((resolveClose, rejectClose) => {
        server.close((err) => {
          if (err) {
            rejectClose(err);
          } else {
            resolveClose();
          }
        });
      });
    }
  };
}
