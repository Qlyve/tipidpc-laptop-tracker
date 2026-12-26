import type { ListingStub } from "../shared/types";
import { isTipidPcUrl, parseTipidPcUrl } from "../shared/url";
import {
  collapseWhitespace,
  extractSellerFromHref,
  parseHtmlToDocument,
  parseTipidPcPrice,
  resolveCanonicalItemUrl,
  USER_ITEMS_SELECTORS
} from "./selectors";

export interface UserItemsParseResult {
  stubs: ListingStub[];
  nextPageUrl: string | null;
  hasEmptyState: boolean;
}

function getSectionHeadingText(section: Element): string {
  return collapseWhitespace(
    section.querySelector(USER_ITEMS_SELECTORS.sectionHeading)?.textContent
  ).toLowerCase();
}

function isWantToBuySection(section: Element): boolean {
  const heading = getSectionHeadingText(section);
  return heading.includes("want to buy") || heading.startsWith("wtb");
}

function isItemsForSaleSection(section: Element): boolean {
  const heading = getSectionHeadingText(section);
  return heading.includes("items for sale");
}

function resolveTargetContainers(doc: Document): {
  containers: Element[];
  hasExplicitSaleSection: boolean;
} {
  const sections = Array.from(
    doc.querySelectorAll(USER_ITEMS_SELECTORS.sections)
  );
  const saleSections = sections.filter((section) =>
    isItemsForSaleSection(section)
  );
  if (saleSections.length > 0) {
    return { containers: saleSections, hasExplicitSaleSection: true };
  }

  if (sections.some((section) => isWantToBuySection(section))) {
    return { containers: [], hasExplicitSaleSection: false };
  }

  const nonWtbSections = sections.filter(
    (section) => !isWantToBuySection(section)
  );
  if (nonWtbSections.length > 0) {
    return { containers: nonWtbSections, hasExplicitSaleSection: false };
  }

  return {
    containers: doc.body ? [doc.body] : [doc.documentElement],
    hasExplicitSaleSection: false
  };
}

function extractPostedDateFromCard(card: Element): string | undefined {
  const spans = Array.from(card.querySelectorAll("span"));
  for (let i = spans.length - 1; i >= 0; i--) {
    const text = collapseWhitespace(spans[i]?.textContent);
    if (!text) {
      continue;
    }
    if (
      /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(text) ||
      /\b(?:ago|today|yesterday)\b/i.test(text)
    ) {
      return text;
    }
  }
  return undefined;
}

function extractStubFromContainerElement(
  element: Element,
  pageUrl: string,
  defaultSeller: string
): ListingStub | null {
  const anchor = element.querySelector(USER_ITEMS_SELECTORS.itemLink);
  if (!anchor) {
    return null;
  }

  const resolvedItem = resolveCanonicalItemUrl(
    anchor.getAttribute("href"),
    pageUrl
  );
  if (!resolvedItem) {
    return null;
  }

  const title = collapseWhitespace(anchor.textContent);
  if (!title) {
    return null;
  }

  const priceElement = element.querySelector(USER_ITEMS_SELECTORS.price);
  const price_php = parseTipidPcPrice(priceElement?.textContent);

  const sellerAnchor = element.querySelector(USER_ITEMS_SELECTORS.sellerLink);
  const seller =
    extractSellerFromHref(sellerAnchor?.getAttribute("href"), pageUrl) ??
    (collapseWhitespace(sellerAnchor?.textContent) || defaultSeller);

  const posted_or_updated_text = extractPostedDateFromCard(element);

  return {
    listing_id: resolvedItem.listingId,
    seller,
    title,
    price_php,
    url: resolvedItem.url,
    ...(posted_or_updated_text ? { posted_or_updated_text } : {})
  };
}

function detectEmptyState(
  containers: Element[],
  hasExplicitSaleSection: boolean,
  stubCount: number
): boolean {
  if (stubCount > 0) {
    return false;
  }

  for (const container of containers) {
    const text = collapseWhitespace(container.textContent).toLowerCase();
    if (text.includes("no items found")) {
      return true;
    }
    if (hasExplicitSaleSection) {
      const heading = getSectionHeadingText(container);
      if (/items for sale\s*\(\s*0\s*\)/i.test(heading)) {
        return true;
      }
    }
  }

  return false;
}

function extractNextPageUrl(
  containers: Element[],
  doc: Document,
  pageUrl: string
): string | null {
  const navs: Element[] = [];
  for (const container of containers) {
    navs.push(
      ...Array.from(container.querySelectorAll(USER_ITEMS_SELECTORS.paginationNav))
    );
  }
  if (navs.length === 0) {
    navs.push(
      ...Array.from(doc.querySelectorAll(USER_ITEMS_SELECTORS.paginationNav))
    );
  }

  for (const nav of navs) {
    const links = Array.from(
      nav.querySelectorAll(USER_ITEMS_SELECTORS.paginationLinks)
    );
    const nextAnchor =
      links.find((a) => a.getAttribute("rel")?.toLowerCase() === "next") ??
      links.find((a) => {
        const text = collapseWhitespace(a.textContent).toLowerCase();
        return (
          text === "next" ||
          text === "next »" ||
          text === "next >" ||
          text === "»" ||
          text === ">"
        );
      });

    if (!nextAnchor) {
      continue;
    }
    if (
      nextAnchor.getAttribute("aria-disabled") === "true" ||
      nextAnchor.classList.contains("disabled")
    ) {
      continue;
    }

    const href = nextAnchor.getAttribute("href")?.trim();
    if (!href || href.startsWith("#")) {
      continue;
    }

    try {
      const parsedResolved = new URL(href, pageUrl);
      const resolved = `${parsedResolved.origin}${parsedResolved.pathname}${parsedResolved.search}`;
      if (!isTipidPcUrl(resolved)) {
        continue;
      }
      const parsedPage = new URL(pageUrl);
      const pageNoHash = `${parsedPage.origin}${parsedPage.pathname}${parsedPage.search}`;
      if (resolved !== pageNoHash) {
        return resolved;
      }
    } catch {
      continue;
    }
  }

  return null;
}

export function parseUserItemsPage(
  docOrHtml: Document | string,
  pageUrl: string,
  fallbackSeller?: string
): UserItemsParseResult {
  const doc = parseHtmlToDocument(docOrHtml);
  const urlParsed = parseTipidPcUrl(pageUrl);
  const defaultSeller = (fallbackSeller ?? urlParsed.seller ?? "").trim();

  const { containers, hasExplicitSaleSection } = resolveTargetContainers(doc);
  const stubs: ListingStub[] = [];
  const seenIds = new Set<string>();

  for (const container of containers) {
    const cards = Array.from(container.querySelectorAll(USER_ITEMS_SELECTORS.cards));
    if (cards.length > 0) {
      for (const card of cards) {
        const stub = extractStubFromContainerElement(
          card,
          pageUrl,
          defaultSeller
        );
        if (stub && !seenIds.has(stub.listing_id)) {
          seenIds.add(stub.listing_id);
          stubs.push(stub);
        }
      }
      continue;
    }

    // Fallback for legacy .php tables/lists without .card wrappers
    const legacyAnchors = Array.from(
      container.querySelectorAll(USER_ITEMS_SELECTORS.legacyLinks)
    );
    for (const anchor of legacyAnchors) {
      const row = anchor.closest("tr, li, div") ?? anchor.parentElement;
      if (!row) {
        continue;
      }
      const stub = extractStubFromContainerElement(row, pageUrl, defaultSeller);
      if (stub && !seenIds.has(stub.listing_id)) {
        seenIds.add(stub.listing_id);
        stubs.push(stub);
      }
    }
  }

  const hasEmptyState = detectEmptyState(
    containers,
    hasExplicitSaleSection,
    stubs.length
  );
  const nextPageUrl = extractNextPageUrl(containers, doc, pageUrl);

  return {
    stubs,
    nextPageUrl,
    hasEmptyState
  };
}
