import {
  buildItemDetailUrl,
  extractListingIdFromUrl,
  parseTipidPcUrl
} from "../shared/url";

export const USER_ITEMS_SELECTORS = {
  sections: "main section, section",
  sectionHeading: "h2.page-title, h2, h3",
  cards: ".card",
  legacyLinks: 'a[href*="viewitem.php"], a[href*="/items/"]',
  itemLink: 'a[href*="/items/"], a[href*="viewitem.php"]',
  price: ".text-tpc-success, .price",
  sellerLink: 'a[href*="/users/"], a[href*="useritems.php"]',
  paginationNav: 'nav[aria-label="Pagination"], .pagination',
  paginationLinks: "a[href]"
} as const;

export const ITEM_DETAIL_SELECTORS = {
  title: "h2.page-title, h1.page-title, h2",
  infoCards: ".card-info",
  infoRows: ".card-info p",
  infoRowLabel: "span.text-tpc-text-muted, span",
  price: ".card-info .text-tpc-success, .text-tpc-success",
  description: ".bbcode-content",
  sellerLink:
    '.card-info a[href*="/users/"]:not([href*="/ratings"]), .card-info a[href*="useritems.php"]'
} as const;

const PLACEHOLDER_PRICES = new Set<number>([
  123,
  1234,
  12345,
  123456,
  1234567,
  12345678,
  123456789,
  999999,
  9999999,
  111111,
  1111111
]);

export function parseHtmlToDocument(docOrHtml: Document | string): Document {
  if (typeof docOrHtml !== "string") {
    return docOrHtml;
  }
  if (typeof DOMParser === "undefined") {
    throw new Error("DOMParser is not available in this environment");
  }
  return new DOMParser().parseFromString(docOrHtml, "text/html");
}

export function collapseWhitespace(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

export function parseTipidPcPrice(
  rawText: string | null | undefined
): number | null {
  const cleaned = collapseWhitespace(rawText);
  if (!cleaned) {
    return null;
  }

  const currencyMatch = cleaned.match(
    /(?:₱|php|p)\s*(-?[\d,]+(?:\.\d{1,2})?)/i
  );
  const numericText =
    currencyMatch?.[1] ??
    cleaned.match(/^(-?[\d,]+(?:\.\d{1,2})?)$/)?.[1];

  if (!numericText) {
    return null;
  }

  const parsed = Number(numericText.replace(/,/g, ""));
  if (!Number.isFinite(parsed) || parsed <= 1) {
    return null;
  }

  const normalized = Number.isInteger(parsed) ? parsed : Math.round(parsed);
  if (normalized <= 1) {
    return null;
  }

  const intStr = String(Math.trunc(normalized));
  if (
    PLACEHOLDER_PRICES.has(normalized) ||
    /^12345+$/.test(intStr) ||
    /^9{5,}$/.test(intStr)
  ) {
    return null;
  }

  return normalized;
}

export function resolveCanonicalItemUrl(
  href: string | null | undefined,
  pageUrl: string
): { listingId: string; url: string } | null {
  if (!href) {
    return null;
  }

  let resolved: string;
  try {
    resolved = new URL(href, pageUrl).toString();
  } catch {
    return null;
  }

  const listingId = extractListingIdFromUrl(resolved);
  if (!listingId) {
    return null;
  }

  return {
    listingId,
    url: buildItemDetailUrl(listingId)
  };
}

export function extractSellerFromHref(
  href: string | null | undefined,
  pageUrl: string
): string | undefined {
  if (!href) {
    return undefined;
  }

  try {
    const resolved = new URL(href, pageUrl).toString();
    const parsed = parseTipidPcUrl(resolved);
    if (parsed.seller) {
      return parsed.seller;
    }

    const url = new URL(resolved);
    const userMatch = url.pathname.match(/^\/users\/([^/]+)$/i);
    if (userMatch?.[1]) {
      try {
        return decodeURIComponent(userMatch[1]);
      } catch {
        return userMatch[1];
      }
    }
  } catch {
    return undefined;
  }

  return undefined;
}
