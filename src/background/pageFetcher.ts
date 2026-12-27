import {
  parseItemDetailPage
} from "../extractor/itemDetailParser";
import {
  parseUserItemsPage,
  type UserItemsParseResult
} from "../extractor/userItemsParser";
import type {
  ActiveTabExtractionPayload,
  ListingDetail,
  OffscreenParseRequest,
  OffscreenParseResponse
} from "../shared/types";

export interface PageFetcher {
  fetchUserItemsPage(url: string, seller: string): Promise<UserItemsParseResult>;
  fetchItemDetailPage(url: string, seller?: string): Promise<ListingDetail>;
  close(): Promise<void>;
}

export interface PageFetcherDeps {
  fetchFn?: typeof fetch;
  parseUserItemsFn?: (
    html: string,
    url: string,
    seller: string
  ) => Promise<UserItemsParseResult>;
  parseItemDetailFn?: (
    html: string,
    url: string,
    seller?: string
  ) => Promise<ListingDetail>;
  fetchViaTabFn?: (
    url: string,
    pageType: "user_items" | "item_detail",
    seller?: string
  ) => Promise<ActiveTabExtractionPayload>;
  useTabFallback?: boolean;
  tabLoadTimeoutMs?: number;
  fetchTimeoutMs?: number;
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  if (timeoutMs <= 0) {
    return fetchFn(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`Request timed out after ${timeoutMs}ms fetching ${url}`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const OFFSCREEN_PATH = "offscreen.html";
let creatingOffscreenPromise: Promise<void> | null = null;

function isInterstitialHtml(html: string): boolean {
  const lower = html.toLowerCase();
  if (!lower.trim()) {
    return true;
  }
  return (
    lower.includes("cf-browser-verification") ||
    lower.includes("just a moment...") ||
    lower.includes("attention required! | cloudflare") ||
    (lower.includes("enable javascript") && !lower.includes("tipidpc"))
  );
}

function isReceivingEndMissingError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes("Receiving end does not exist") ||
    msg.includes("Could not establish connection")
  );
}

export async function ensureOffscreenDocument(): Promise<void> {
  if (
    typeof chrome === "undefined" ||
    !chrome.offscreen?.createDocument
  ) {
    throw new Error("chrome.offscreen API is not available");
  }

  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  if (typeof chrome.runtime.getContexts === "function") {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT" as chrome.runtime.ContextType],
      documentUrls: [offscreenUrl]
    });
    if (existing.length > 0) {
      return;
    }
  } else if (
    typeof (chrome.offscreen as unknown as { hasDocument?: () => Promise<boolean> })
      .hasDocument === "function"
  ) {
    const exists = await (
      chrome.offscreen as unknown as { hasDocument: () => Promise<boolean> }
    ).hasDocument();
    if (exists) {
      return;
    }
  }

  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return;
  }

  creatingOffscreenPromise = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.DOM_PARSER],
    justification: "Parse fetched TipidPC HTML pages using DOMParser"
  });

  try {
    await creatingOffscreenPromise;
  } finally {
    creatingOffscreenPromise = null;
  }
}

async function parseViaOffscreen(
  request: OffscreenParseRequest
): Promise<OffscreenParseResponse> {
  await ensureOffscreenDocument();
  return chrome.runtime.sendMessage<
    OffscreenParseRequest,
    OffscreenParseResponse
  >(request);
}

async function defaultParseUserItems(
  html: string,
  url: string,
  seller: string
): Promise<UserItemsParseResult> {
  if (
    typeof chrome !== "undefined" &&
    typeof chrome.offscreen?.createDocument === "function"
  ) {
    const response = await parseViaOffscreen({
      type: "PARSE_HTML_IN_OFFSCREEN",
      html,
      pageType: "user_items",
      url,
      seller
    });
    if (!response || !response.ok || response.pageType !== "user_items") {
      throw new Error(
        response && !response.ok
          ? response.error
          : "Offscreen failed to parse user items page"
      );
    }
    return {
      stubs: response.stubs,
      nextPageUrl: response.nextPageUrl,
      hasEmptyState: response.hasEmptyState
    };
  }

  return parseUserItemsPage(html, url, seller);
}

async function defaultParseItemDetail(
  html: string,
  url: string,
  seller?: string
): Promise<ListingDetail> {
  if (
    typeof chrome !== "undefined" &&
    typeof chrome.offscreen?.createDocument === "function"
  ) {
    const response = await parseViaOffscreen({
      type: "PARSE_HTML_IN_OFFSCREEN",
      html,
      pageType: "item_detail",
      url,
      seller
    });
    if (!response || !response.ok || response.pageType !== "item_detail") {
      throw new Error(
        response && !response.ok
          ? response.error
          : "Offscreen failed to parse item detail page"
      );
    }
    return response.detail;
  }

  return parseItemDetailPage(html, url, seller);
}

function hasChromeTabsSupport(): boolean {
  return (
    typeof chrome !== "undefined" &&
    typeof chrome.tabs?.create === "function" &&
    typeof chrome.tabs?.update === "function" &&
    typeof chrome.tabs?.sendMessage === "function"
  );
}

function waitForTabComplete(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        chrome.tabs.onUpdated.removeListener(listener);
        reject(new Error(`Timed out waiting for background tab ${tabId}`));
      }
    }, timeoutMs);

    const listener = (
      updatedTabId: number,
      changeInfo: { status?: string }
    ): void => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

export function createPageFetcher(deps: PageFetcherDeps = {}): PageFetcher {
  const fetchFn = deps.fetchFn ?? globalThis.fetch.bind(globalThis);
  const parseUserItemsFn = deps.parseUserItemsFn ?? defaultParseUserItems;
  const parseItemDetailFn = deps.parseItemDetailFn ?? defaultParseItemDetail;
  const useTabFallback = deps.useTabFallback ?? true;
  const tabLoadTimeoutMs = deps.tabLoadTimeoutMs ?? 12000;
  const fetchTimeoutMs = deps.fetchTimeoutMs ?? 12000;

  let fallbackTabId: number | null = null;

  async function fetchViaBackgroundTab(
    url: string,
    pageType: "user_items" | "item_detail",
    seller?: string
  ): Promise<ActiveTabExtractionPayload> {
    if (deps.fetchViaTabFn) {
      return deps.fetchViaTabFn(url, pageType, seller);
    }
    if (!hasChromeTabsSupport()) {
      throw new Error("Chrome tabs API unavailable for backgroundTab fallback");
    }

    if (fallbackTabId === null) {
      const created = await chrome.tabs.create({ url, active: false });
      if (created.id === undefined) {
        throw new Error("Failed to create background tab");
      }
      fallbackTabId = created.id;
      await waitForTabComplete(fallbackTabId, tabLoadTimeoutMs);
    } else {
      const waitPromise = waitForTabComplete(fallbackTabId, tabLoadTimeoutMs);
      await chrome.tabs.update(fallbackTabId, { url, active: false });
      await waitPromise;
    }

    const tabId = fallbackTabId;
    try {
      return await chrome.tabs.sendMessage<
        { type: "EXTRACT_ACTIVE_TAB_DOM" },
        ActiveTabExtractionPayload
      >(tabId, { type: "EXTRACT_ACTIVE_TAB_DOM" });
    } catch (error) {
      if (!isReceivingEndMissingError(error) || !chrome.scripting?.executeScript) {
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

  function canUseTabFallback(): boolean {
    if (!useTabFallback) {
      return false;
    }
    return Boolean(deps.fetchViaTabFn) || hasChromeTabsSupport();
  }

  return {
    async fetchUserItemsPage(
      url: string,
      seller: string
    ): Promise<UserItemsParseResult> {
      try {
        const response = await fetchWithTimeout(
          fetchFn,
          url,
          {
            credentials: "include",
            redirect: "follow"
          },
          fetchTimeoutMs
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} fetching ${url}`);
        }

        const html = await response.text();
        if (isInterstitialHtml(html)) {
          throw new Error(`Interstitial or empty HTML received for ${url}`);
        }

        const parsed = await parseUserItemsFn(html, url, seller);
        if (
          parsed.stubs.length === 0 &&
          !parsed.hasEmptyState &&
          !html.toLowerCase().includes("items for sale")
        ) {
          throw new Error(`Incomplete seller page DOM received for ${url}`);
        }

        return parsed;
      } catch (primaryError) {
        if (!canUseTabFallback()) {
          throw primaryError;
        }
        const payload = await fetchViaBackgroundTab(url, "user_items", seller);
        if (payload.stubs.length === 0 && payload.pageType === "unsupported") {
          throw primaryError;
        }
        return {
          stubs: payload.stubs,
          nextPageUrl: null,
          hasEmptyState: payload.stubs.length === 0 && payload.pageType === "user_items"
        };
      }
    },

    async fetchItemDetailPage(
      url: string,
      seller?: string
    ): Promise<ListingDetail> {
      try {
        const response = await fetchWithTimeout(
          fetchFn,
          url,
          {
            credentials: "include",
            redirect: "follow"
          },
          fetchTimeoutMs
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} fetching ${url}`);
        }

        const html = await response.text();
        if (isInterstitialHtml(html)) {
          throw new Error(`Interstitial or empty HTML received for ${url}`);
        }

        return await parseItemDetailFn(html, url, seller);
      } catch (primaryError) {
        if (!canUseTabFallback()) {
          throw primaryError;
        }
        const payload = await fetchViaBackgroundTab(url, "item_detail", seller);
        const detail = payload.details[0];
        if (!detail) {
          throw primaryError;
        }
        return detail;
      }
    },

    async close(): Promise<void> {
      if (
        fallbackTabId !== null &&
        typeof chrome !== "undefined" &&
        chrome.tabs?.remove
      ) {
        const tabId = fallbackTabId;
        fallbackTabId = null;
        try {
          await chrome.tabs.remove(tabId);
        } catch {
          // Ignore if tab was already closed by user
        }
      }
    }
  };
}
