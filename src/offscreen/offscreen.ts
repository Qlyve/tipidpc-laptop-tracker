import { parseItemDetailPage } from "../extractor/itemDetailParser";
import { parseUserItemsPage } from "../extractor/userItemsParser";
import type {
  OffscreenParseRequest,
  OffscreenParseResponse
} from "../shared/types";

export function isOffscreenParseRequest(
  message: unknown
): message is OffscreenParseRequest {
  return (
    Boolean(message) &&
    typeof message === "object" &&
    (message as { type?: unknown }).type === "PARSE_HTML_IN_OFFSCREEN"
  );
}

export function handleOffscreenParseRequest(
  request: OffscreenParseRequest
): OffscreenParseResponse {
  try {
    if (request.pageType === "user_items") {
      const result = parseUserItemsPage(
        request.html,
        request.url,
        request.seller
      );
      return {
        ok: true,
        pageType: "user_items",
        stubs: result.stubs,
        nextPageUrl: result.nextPageUrl,
        hasEmptyState: result.hasEmptyState
      };
    }

    if (request.pageType === "item_detail") {
      const detail = parseItemDetailPage(
        request.html,
        request.url,
        request.seller
      );
      return {
        ok: true,
        pageType: "item_detail",
        detail
      };
    }

    return {
      ok: false,
      error: "Unsupported offscreen pageType"
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

if (
  typeof chrome !== "undefined" &&
  chrome.runtime?.onMessage?.addListener
) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isOffscreenParseRequest(message)) {
      return false;
    }

    const response = handleOffscreenParseRequest(message);
    sendResponse(response);
    return false;
  });
}
