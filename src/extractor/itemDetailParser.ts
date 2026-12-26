import type { ListingDetail } from "../shared/types";
import { buildItemDetailUrl, extractListingIdFromUrl } from "../shared/url";
import {
  collapseWhitespace,
  extractSellerFromHref,
  ITEM_DETAIL_SELECTORS,
  parseHtmlToDocument,
  parseTipidPcPrice
} from "./selectors";

const BLOCK_TAGS = new Set([
  "P",
  "DIV",
  "LI",
  "TR",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "BLOCKQUOTE"
]);

function serializeDescriptionNode(node: Node): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? "";
  }
  if (node.nodeType !== 1) {
    return "";
  }

  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === "BR") {
    return "\n";
  }

  let inner = "";
  for (const child of Array.from(el.childNodes)) {
    inner += serializeDescriptionNode(child);
  }

  if (BLOCK_TAGS.has(tag) && inner && !inner.endsWith("\n")) {
    return `${inner}\n`;
  }
  return inner;
}

function extractDescription(doc: Document): string {
  const el = doc.querySelector(ITEM_DETAIL_SELECTORS.description);
  if (!el) {
    return "";
  }

  const raw = serializeDescriptionNode(el)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return raw;
}

function resolveListingId(doc: Document, pageUrl: string): string {
  const fromPageUrl = extractListingIdFromUrl(pageUrl);
  if (fromPageUrl) {
    return fromPageUrl;
  }

  const ogUrl = doc
    .querySelector('meta[property="og:url"]')
    ?.getAttribute("content");
  if (ogUrl) {
    const fromOg = extractListingIdFromUrl(ogUrl);
    if (fromOg) {
      return fromOg;
    }
  }

  const canonicalUrl = doc
    .querySelector('link[rel="canonical"]')
    ?.getAttribute("href");
  if (canonicalUrl) {
    const fromCanonical = extractListingIdFromUrl(canonicalUrl);
    if (fromCanonical) {
      return fromCanonical;
    }
  }

  throw new Error(`Unable to extract listing_id from URL: ${pageUrl}`);
}

export function parseItemDetailPage(
  docOrHtml: Document | string,
  pageUrl: string,
  fallbackSeller?: string
): ListingDetail {
  const doc = parseHtmlToDocument(docOrHtml);
  const listing_id = resolveListingId(doc, pageUrl);
  const url = buildItemDetailUrl(listing_id);

  const headingTitle = collapseWhitespace(
    doc.querySelector(ITEM_DETAIL_SELECTORS.title)?.textContent
  );
  const ogTitle = collapseWhitespace(
    doc
      .querySelector('meta[property="og:title"]')
      ?.getAttribute("content")
  );
  const title = headingTitle || ogTitle;

  let price_php: number | null = null;
  let condition_raw: string | undefined;
  let location: string | undefined;
  let posted_or_updated_text: string | undefined;

  const infoRows = Array.from(doc.querySelectorAll(ITEM_DETAIL_SELECTORS.infoRows));
  for (const row of infoRows) {
    const text = collapseWhitespace(row.textContent);
    if (!text) {
      continue;
    }

    const match = text.match(/^([A-Za-z ]+):\s*(.+)$/);
    if (!match?.[1] || !match[2]) {
      continue;
    }

    const label = match[1].trim().toLowerCase();
    const value = match[2].trim();

    if (label === "price") {
      const priceEl = row.querySelector(".text-tpc-success");
      price_php = parseTipidPcPrice(priceEl?.textContent ?? value);
    } else if (label === "condition") {
      condition_raw = value;
    } else if (label === "location") {
      location = value;
    } else if (label === "posted" || label === "updated") {
      posted_or_updated_text = value;
    }
  }

  if (price_php === null) {
    const fallbackPriceEl = doc.querySelector(ITEM_DETAIL_SELECTORS.price);
    if (fallbackPriceEl) {
      price_php = parseTipidPcPrice(fallbackPriceEl.textContent);
    }
  }

  const sellerAnchor = doc.querySelector(ITEM_DETAIL_SELECTORS.sellerLink);
  const sellerFromAnchor = extractSellerFromHref(
    sellerAnchor?.getAttribute("href"),
    pageUrl
  );
  const seller =
    sellerFromAnchor ??
    (collapseWhitespace(sellerAnchor?.textContent) || (fallbackSeller ?? "").trim());

  const description = extractDescription(doc);

  if (!title && !description && infoRows.length === 0) {
    throw new Error(`Incomplete item detail DOM for ${pageUrl}`);
  }

  return {
    listing_id,
    seller,
    title,
    price_php,
    url,
    description,
    ...(condition_raw ? { condition_raw } : {}),
    ...(location ? { location } : {}),
    ...(posted_or_updated_text ? { posted_or_updated_text } : {})
  };
}
