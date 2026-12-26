import type { ActiveTabExtractionPayload } from "../shared/types";
import { parseTipidPcUrl } from "../shared/url";
import { parseItemDetailPage } from "./itemDetailParser";
import { parseUserItemsPage } from "./userItemsParser";

const INJECTED_FLAG = "__tpcExtractorRegistered";

export function extractFromDocument(
  doc: Document,
  url: string
): ActiveTabExtractionPayload {
  const parsed = parseTipidPcUrl(url);
  if (!parsed.hostValid) {
    return {
      pageType: "unsupported",
      url,
      stubs: [],
      details: []
    };
  }

  if (parsed.pageType === "user_items") {
    const result = parseUserItemsPage(doc, url, parsed.seller);
    return {
      pageType: "user_items",
      url,
      stubs: result.stubs,
      details: []
    };
  }

  if (parsed.pageType === "item_detail") {
    const detail = parseItemDetailPage(doc, url);
    return {
      pageType: "item_detail",
      url,
      stubs: [],
      details: [detail]
    };
  }

  if (parsed.pageType === "search") {
    const result = parseUserItemsPage(doc, url);
    return {
      pageType: "search",
      url,
      stubs: result.stubs,
      details: []
    };
  }

  return {
    pageType: "unsupported",
    url,
    stubs: [],
    details: []
  };
}

function registerContentScriptListener(): void {
  const globalObj = globalThis as Record<string, unknown>;
  if (globalObj[INJECTED_FLAG]) {
    return;
  }
  if (
    typeof chrome === "undefined" ||
    !chrome.runtime?.onMessage?.addListener
  ) {
    return;
  }

  globalObj[INJECTED_FLAG] = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (
      !message ||
      typeof message !== "object" ||
      (message as { type?: unknown }).type !== "EXTRACT_ACTIVE_TAB_DOM"
    ) {
      return false;
    }

    const currentUrl =
      typeof window !== "undefined" ? window.location.href : "";
    try {
      const payload = extractFromDocument(document, currentUrl);
      sendResponse(payload);
    } catch {
      sendResponse({
        pageType: "unsupported",
        url: currentUrl,
        stubs: [],
        details: []
      } satisfies ActiveTabExtractionPayload);
    }

    return false;
  });
}

registerContentScriptListener();
