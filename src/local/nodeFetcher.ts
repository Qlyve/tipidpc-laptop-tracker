import { JSDOM } from "jsdom";
import { createPageFetcher, type PageFetcher } from "../background/pageFetcher";
import { parseItemDetailPage } from "../extractor/itemDetailParser";
import {
  parseUserItemsPage,
  type UserItemsParseResult
} from "../extractor/userItemsParser";
import type {
  ActiveTabExtractionPayload,
  ListingDetail
} from "../shared/types";
import { parseTipidPcUrl } from "../shared/url";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface NodeFetcherDeps {
  fetchFn?: typeof fetch;
  fetchTimeoutMs?: number;
}

function createBrowserHeadersFetch(
  baseFetch: typeof fetch
): typeof fetch {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (!headers.has("User-Agent")) {
      headers.set("User-Agent", BROWSER_USER_AGENT);
    }
    if (!headers.has("Accept")) {
      headers.set(
        "Accept",
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      );
    }
    return baseFetch(input, {
      ...init,
      headers
    });
  };
}

export async function parseUserItemsWithJsdom(
  html: string,
  url: string,
  seller: string
): Promise<UserItemsParseResult> {
  const dom = new JSDOM(html, { url });
  return parseUserItemsPage(dom.window.document, url, seller);
}

export async function parseItemDetailWithJsdom(
  html: string,
  url: string,
  seller?: string
): Promise<ListingDetail> {
  const dom = new JSDOM(html, { url });
  return parseItemDetailPage(dom.window.document, url, seller);
}

export function createNodePageFetcher(deps: NodeFetcherDeps = {}): PageFetcher {
  const baseFetch = deps.fetchFn ?? globalThis.fetch.bind(globalThis);
  const fetchFn = createBrowserHeadersFetch(baseFetch);

  return createPageFetcher({
    fetchFn,
    parseUserItemsFn: parseUserItemsWithJsdom,
    parseItemDetailFn: parseItemDetailWithJsdom,
    useTabFallback: false,
    fetchTimeoutMs: deps.fetchTimeoutMs ?? 12000
  });
}

export async function extractSingleTipidPcUrl(
  rawUrl: string,
  fetcher: PageFetcher
): Promise<ActiveTabExtractionPayload> {
  const trimmed = rawUrl.trim();
  const parsed = parseTipidPcUrl(trimmed);
  if (!parsed.hostValid || parsed.pageType === "unsupported") {
    throw new Error(
      "Enter a valid TipidPC seller (/users/<name>/items) or item (/items/<id>) URL."
    );
  }

  if (parsed.pageType === "item_detail") {
    const detail = await fetcher.fetchItemDetailPage(trimmed);
    return {
      pageType: "item_detail",
      url: trimmed,
      stubs: [],
      details: [detail]
    };
  }

  const seller = parsed.seller ?? "";
  const page = await fetcher.fetchUserItemsPage(trimmed, seller);
  return {
    pageType: parsed.pageType === "search" ? "search" : "user_items",
    url: trimmed,
    stubs: page.stubs,
    details: []
  };
}
