import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_DELAY_MS,
  DEFAULT_MAX_PAGES_PER_SELLER,
  DEFAULT_MIN_DELAY_MS,
  DEFAULT_MIN_LAPTOP_PRICE_PHP,
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_PROGRESS,
  STORAGE_KEYS
} from "../../src/shared/constants";
import {
  computeListingHash,
  normalizeListingTitle
} from "../../src/shared/hash";
import {
  clearMemoryStorageFallback,
  getLastSyncSummary,
  getSettings,
  getSyncProgress,
  saveLastSyncSummary,
  saveSettings,
  saveSyncProgress
} from "../../src/shared/storage";
import {
  buildItemDetailUrl,
  buildSellerItemsUrl,
  extractListingIdFromUrl,
  isTipidPcUrl,
  parseTipidPcUrl
} from "../../src/shared/url";

describe("shared/constants", () => {
  it("exposes expected default limits and settings", () => {
    expect(DEFAULT_MIN_DELAY_MS).toBe(1500);
    expect(DEFAULT_MAX_DELAY_MS).toBe(2500);
    expect(DEFAULT_MAX_PAGES_PER_SELLER).toBe(5);
    expect(DEFAULT_MIN_LAPTOP_PRICE_PHP).toBe(5000);
    expect(DEFAULT_SETTINGS.benchmarkSource).toBe("notebookcheck");
    expect(DEFAULT_SETTINGS.skipAccessories).toBe(true);
    expect(DEFAULT_SETTINGS.forceRefreshDetails).toBe(false);
    expect(DEFAULT_SYNC_PROGRESS.stage).toBe("idle");
  });
});

describe("shared/url", () => {
  it("builds modern TipidPC seller and item URLs", () => {
    expect(buildSellerItemsUrl("sample_seller_1")).toBe(
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(buildSellerItemsUrl("sample_seller_1", 1)).toBe(
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(buildSellerItemsUrl("sample_seller_1", 2)).toBe(
      "https://tipidpc.com/users/sample_seller_1/items?page=2"
    );
    expect(buildItemDetailUrl("45181093")).toBe(
      "https://tipidpc.com/items/45181093"
    );
  });

  it("parses modern and legacy TipidPC routes on apex and www hosts", () => {
    expect(
      parseTipidPcUrl("https://tipidpc.com/users/sample_seller_1/items")
    ).toEqual({
      hostValid: true,
      pageType: "user_items",
      seller: "sample_seller_1"
    });

    expect(
      parseTipidPcUrl(
        "https://www.tipidpc.com/useritems.php?username=sample_seller_2"
      )
    ).toEqual({
      hostValid: true,
      pageType: "user_items",
      seller: "sample_seller_2"
    });

    expect(parseTipidPcUrl("https://www.tipidpc.com/items/45181660")).toEqual({
      hostValid: true,
      pageType: "item_detail",
      listingId: "45181660"
    });

    expect(
      parseTipidPcUrl("https://tipidpc.com/viewitem.php?iid=49812345")
    ).toEqual({
      hostValid: true,
      pageType: "item_detail",
      listingId: "49812345"
    });

    expect(parseTipidPcUrl("https://tipidpc.com/itemsearch.php?q=rog")).toEqual(
      {
        hostValid: true,
        pageType: "search"
      }
    );

    expect(parseTipidPcUrl("https://tipidpc.com/marketplace?sec=s")).toEqual({
      hostValid: true,
      pageType: "search"
    });
  });

  it("extracts listing IDs from absolute and relative URLs and rejects foreign hosts", () => {
    expect(extractListingIdFromUrl("/items/45181670")).toBe("45181670");
    expect(extractListingIdFromUrl("/viewitem.php?iid=123456")).toBe("123456");
    expect(
      extractListingIdFromUrl("https://www.tipidpc.com/items/987654")
    ).toBe("987654");
    expect(extractListingIdFromUrl("https://example.com/items/987654")).toBeNull();
    expect(isTipidPcUrl("https://tipidpc.com/about")).toBe(true);
    expect(isTipidPcUrl("https://evil-tipidpc.com/items/123")).toBe(false);
    expect(isTipidPcUrl("not a url")).toBe(false);
  });
});

describe("shared/hash", () => {
  it("normalizes listing titles deterministically", () => {
    expect(normalizeListingTitle("  Lenovo   LOQ 15\tRTX 4050  ")).toBe(
      "lenovo loq 15 rtx 4050"
    );
  });

  it("computes consistent SHA-256 hashes for exact and price-only checks", async () => {
    const h1 = await computeListingHash("Lenovo LOQ 15", 45000, true);
    const h2 = await computeListingHash("  lenovo   loq 15 ", 45000, true);
    const hNoDetail = await computeListingHash("Lenovo LOQ 15", 45000, false);
    const hNullPrice = await computeListingHash("Lenovo LOQ 15", null, true);

    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hNoDetail);
    expect(h1).not.toBe(hNullPrice);
  });
});

describe("shared/storage", () => {
  beforeEach(() => {
    clearMemoryStorageFallback();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("works with memory fallback when chrome.storage is unavailable", async () => {
    const initial = await getSettings();
    expect(initial).toEqual(DEFAULT_SETTINGS);

    const saved = await saveSettings({
      sellers: ["sample_seller_1"],
      minDelayMs: 1800
    });
    expect(saved.sellers).toEqual(["sample_seller_1"]);
    expect(saved.minDelayMs).toBe(1800);
    expect((await getSettings()).sellers).toEqual(["sample_seller_1"]);

    expect(await getLastSyncSummary()).toBeNull();
    await saveLastSyncSummary({
      mode: "full_seller_sync",
      startedAt: "2026-12-26T00:00:00.000Z",
      finishedAt: "2026-12-26T00:01:00.000Z",
      syncedSellers: ["sample_seller_1"],
      failedSellers: [],
      totalFound: 1,
      detailsFetched: 1,
      skippedAccessories: 0,
      inserted: 1,
      updated: 0,
      priceDrops: 0,
      markedRemoved: 0,
      unchanged: 0,
      cancelled: false
    });
    expect((await getLastSyncSummary())?.inserted).toBe(1);

    await saveSyncProgress({
      ...DEFAULT_SYNC_PROGRESS,
      inProgress: true,
      mode: "full_seller_sync",
      stage: "crawling_seller",
      message: "Crawling sample_seller_1"
    });
    expect((await getSyncProgress()).stage).toBe("crawling_seller");
  });

  it("delegates to chrome.storage.local when available", async () => {
    const backing: Record<string, unknown> = {};
    const getMock = vi.fn(async (key: string) => ({ [key]: backing[key] }));
    const setMock = vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(backing, items);
    });

    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: getMock,
          set: setMock
        }
      }
    });

    await saveSettings({ sellers: ["seller_a", "seller_b"] });
    expect(setMock).toHaveBeenCalledWith(
      expect.objectContaining({
        [STORAGE_KEYS.SETTINGS]: expect.objectContaining({
          sellers: ["seller_a", "seller_b"]
        })
      })
    );

    const loaded = await getSettings();
    expect(getMock).toHaveBeenCalledWith(STORAGE_KEYS.SETTINGS);
    expect(loaded.sellers).toEqual(["seller_a", "seller_b"]);
  });
});

describe("fixtures sanitization & DOM structure sanity", () => {
  const fixtureNames = [
    "tipidpc-user-items-page1.html",
    "tipidpc-user-items-page2.html",
    "tipidpc-item-detail.html",
    "tipidpc-item-detail-edge.html"
  ];

  it("uses sanitized placeholders and contains no real seller links or phone numbers", () => {
    for (const name of fixtureNames) {
      const content = readFileSync(
        resolve(process.cwd(), "tests", "fixtures", name),
        "utf8"
      );
      expect(content).toContain("sample_seller_1");
      expect(content).not.toMatch(/\b09(?!000000000)\d{9}\b/);
      expect(content).not.toMatch(/\/users\/(?!sample_seller_)[a-z0-9_-]+/i);
      expect(content).not.toMatch(/facebook\.com\//i);
      expect(content).not.toMatch(/\/cdn-cgi\//i);
    }
  });

  it("preserves calibrated TipidPC DOM selectors across fixtures", () => {
    const page1 = readFileSync(
      resolve(
        process.cwd(),
        "tests",
        "fixtures",
        "tipidpc-user-items-page1.html"
      ),
      "utf8"
    );
    const page2 = readFileSync(
      resolve(
        process.cwd(),
        "tests",
        "fixtures",
        "tipidpc-user-items-page2.html"
      ),
      "utf8"
    );
    const detail = readFileSync(
      resolve(process.cwd(), "tests", "fixtures", "tipidpc-item-detail.html"),
      "utf8"
    );
    const detailEdge = readFileSync(
      resolve(
        process.cwd(),
        "tests",
        "fixtures",
        "tipidpc-item-detail-edge.html"
      ),
      "utf8"
    );

    expect(page1).toContain("Items for Sale");
    expect(page1).toContain('aria-label="Pagination"');
    expect(page1).toContain("/users/sample_seller_1/items?page=2");
    expect(page2).toContain("Want to Buy (1)");
    expect(detail).toContain('class="bbcode-content"');
    expect(detail).toContain("Seller Info");
    expect(detailEdge).toContain("₱1.00");
  });
});
