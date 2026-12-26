import { TIPIDPC_ALLOWED_HOSTS, TIPIDPC_BASE_URL } from "./constants";

export type TipidPcPageType =
  | "user_items"
  | "item_detail"
  | "search"
  | "unsupported";

export interface ParsedTipidPcUrl {
  hostValid: boolean;
  pageType: TipidPcPageType;
  listingId?: string;
  seller?: string;
}

function isAllowedHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (TIPIDPC_ALLOWED_HOSTS as readonly string[]).includes(normalized);
}

export function buildSellerItemsUrl(username: string, page?: number): string {
  const cleaned = username.trim();
  const base = `${TIPIDPC_BASE_URL}/users/${encodeURIComponent(cleaned)}/items`;
  if (page !== undefined && Number.isInteger(page) && page > 1) {
    return `${base}?page=${page}`;
  }
  return base;
}

export function buildItemDetailUrl(listingId: string): string {
  const cleaned = listingId.trim();
  return `${TIPIDPC_BASE_URL}/items/${encodeURIComponent(cleaned)}`;
}

export function parseTipidPcUrl(rawUrl: string): ParsedTipidPcUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { hostValid: false, pageType: "unsupported" };
  }

  let parsed: URL;
  try {
    parsed = trimmed.startsWith("/")
      ? new URL(trimmed, TIPIDPC_BASE_URL)
      : new URL(trimmed);
  } catch {
    return { hostValid: false, pageType: "unsupported" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { hostValid: false, pageType: "unsupported" };
  }

  if (!isAllowedHost(parsed.hostname)) {
    return { hostValid: false, pageType: "unsupported" };
  }

  const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

  // Modern seller items route: /users/<username>/items
  const modernSellerMatch = pathname.match(/^\/users\/([^/]+)\/items$/i);
  if (modernSellerMatch?.[1]) {
    let seller = modernSellerMatch[1];
    try {
      seller = decodeURIComponent(seller);
    } catch {
      // Keep raw segment if percent-encoding is malformed
    }
    return {
      hostValid: true,
      pageType: "user_items",
      seller
    };
  }

  // Legacy seller items route: /useritems.php?username=<username>
  if (pathname.toLowerCase() === "/useritems.php") {
    const seller = parsed.searchParams.get("username")?.trim();
    return seller
      ? { hostValid: true, pageType: "user_items", seller }
      : { hostValid: true, pageType: "user_items" };
  }

  // Modern item detail route: /items/<id>
  const modernItemMatch = pathname.match(/^\/items\/(\d+)$/i);
  if (modernItemMatch?.[1]) {
    return {
      hostValid: true,
      pageType: "item_detail",
      listingId: modernItemMatch[1]
    };
  }

  // Legacy item detail route: /viewitem.php?iid=<id>
  if (pathname.toLowerCase() === "/viewitem.php") {
    const iid = parsed.searchParams.get("iid")?.trim();
    if (iid && /^\d+$/.test(iid)) {
      return {
        hostValid: true,
        pageType: "item_detail",
        listingId: iid
      };
    }
    return { hostValid: true, pageType: "item_detail" };
  }

  // Search / marketplace browse routes (supported for single_page_upsert)
  const lowerPath = pathname.toLowerCase();
  if (
    lowerPath === "/itemsearch.php" ||
    lowerPath === "/search" ||
    lowerPath === "/marketplace"
  ) {
    return { hostValid: true, pageType: "search" };
  }

  return { hostValid: true, pageType: "unsupported" };
}

export function extractListingIdFromUrl(rawUrl: string): string | null {
  const parsed = parseTipidPcUrl(rawUrl);
  if (!parsed.hostValid || parsed.pageType !== "item_detail") {
    return null;
  }
  return parsed.listingId ?? null;
}

export function isTipidPcUrl(rawUrl: string): boolean {
  return parseTipidPcUrl(rawUrl).hostValid;
}
