import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PageFetcher } from "../../src/background/pageFetcher";
import { createPageFetcher } from "../../src/background/pageFetcher";
import { createServiceWorkerController } from "../../src/background/serviceWorker";
import type { SheetsClient } from "../../src/background/sheetsClient";
import {
  runFullSellerSync,
  runSinglePageUpsert
} from "../../src/background/syncOrchestrator";
import { handleOffscreenParseRequest, isOffscreenParseRequest } from "../../src/offscreen/offscreen";
import { DEFAULT_SETTINGS } from "../../src/shared/constants";
import { computeListingHash } from "../../src/shared/hash";
import { clearMemoryStorageFallback } from "../../src/shared/storage";
import type {
  ActiveTabExtractionPayload,
  ExtensionSettings,
  ListingDetail,
  ListingStub,
  SheetIndexResponse,
  UpsertListingsRequest
} from "../../src/shared/types";

function makeSettings(
  overrides: Partial<ExtensionSettings> = {}
): ExtensionSettings {
  return {
    ...DEFAULT_SETTINGS,
    sellers: ["seller_1"],
    appsScriptWebAppUrl: "https://script.google.com/macros/s/test/exec",
    syncToken: "test-token-123",
    minDelayMs: 0,
    maxDelayMs: 0,
    ...overrides
  };
}

function makeStub(overrides: Partial<ListingStub> = {}): ListingStub {
  const listing_id = overrides.listing_id ?? "1001";
  return {
    listing_id,
    seller: "seller_1",
    title: "Lenovo LOQ 15 RTX 4050 16GB/512GB",
    price_php: 45000,
    url: `https://tipidpc.com/items/${listing_id}`,
    ...overrides
  };
}

function makeDetail(overrides: Partial<ListingDetail> = {}): ListingDetail {
  const listing_id = overrides.listing_id ?? "1001";
  return {
    listing_id,
    seller: "seller_1",
    title: "Lenovo LOQ 15 RTX 4050 16GB/512GB",
    price_php: 45000,
    url: `https://tipidpc.com/items/${listing_id}`,
    description: "Mint condition RTX 4050 laptop",
    condition_raw: "Used",
    ...overrides
  };
}

describe("background/syncOrchestrator", () => {
  beforeEach(() => {
    clearMemoryStorageFallback();
  });

  it("applies 3-branch incremental diffing: unchanged skip, price-only update without detail fetch, and detail fetch for new", async () => {
    const unchangedStub = makeStub({
      listing_id: "1001",
      title: "Lenovo ThinkPad T14",
      price_php: 30000
    });
    const priceDropStub = makeStub({
      listing_id: "1002",
      title: "ASUS ROG Zephyrus G14",
      price_php: 52000 // dropped from 55000
    });
    const newStub = makeStub({
      listing_id: "1003",
      title: "Dell Precision 5570",
      price_php: 49999
    });

    const unchangedHash = await computeListingHash("Lenovo ThinkPad T14", 30000, true);
    const oldPriceHash = await computeListingHash("ASUS ROG Zephyrus G14", 55000, true);

    const fetchItemDetailPage = vi.fn(async (url: string) => {
      if (url.endsWith("/1003")) {
        return makeDetail({
          listing_id: "1003",
          title: "Dell Precision 5570",
          price_php: 49999,
          url
        });
      }
      throw new Error(`Unexpected detail fetch for ${url}`);
    });

    const pageFetcher: PageFetcher = {
      fetchUserItemsPage: vi.fn(async () => ({
        stubs: [unchangedStub, priceDropStub, newStub],
        nextPageUrl: null,
        hasEmptyState: false
      })),
      fetchItemDetailPage,
      close: vi.fn(async () => {})
    };

    const upsertCalls: UpsertListingsRequest[] = [];
    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async (): Promise<SheetIndexResponse> => ({
        ok: true,
        sellers: [],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck"
        },
        knownListings: {
          "1001": {
            seller: "seller_1",
            price_php: 30000,
            meta_hash: unchangedHash,
            status: "Active"
          },
          "1002": {
            seller: "seller_1",
            price_php: 55000,
            meta_hash: oldPriceHash,
            status: "Active"
          }
        },
        benchmarkCount: 120
      })),
      upsertListings: vi.fn(async (_url, req) => {
        upsertCalls.push(req);
        return {
          ok: true,
          summary: {
            inserted: 1,
            updated: 1,
            priceDrops: 1,
            markedRemoved: 0,
            unchanged: 1
          }
        };
      }),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    const summary = await runFullSellerSync(makeSettings(), {
      pageFetcher,
      sheetsClient,
      persistState: false
    });

    // Only 1003 (new) should trigger detail fetch
    expect(fetchItemDetailPage).toHaveBeenCalledTimes(1);
    expect(fetchItemDetailPage).toHaveBeenCalledWith(
      "https://tipidpc.com/items/1003",
      "seller_1"
    );

    expect(summary.detailsFetched).toBe(1);
    expect(summary.syncedSellers).toEqual(["seller_1"]);
    expect(upsertCalls).toHaveLength(1);
    const req = upsertCalls[0]!;
    expect(req.seenIdsBySeller.seller_1).toEqual(["1001", "1002", "1003"]);
    expect(req.listings).toHaveLength(2);

    const priceOnlyItem = req.listings.find((l) => l.listing_id === "1002");
    expect(priceOnlyItem?.priceOnly).toBe(true);
    expect(priceOnlyItem?.price_php).toBe(52000);

    const newItem = req.listings.find((l) => l.listing_id === "1003");
    expect(newItem?.priceOnly).toBeUndefined();
  });

  it("excludes sellers from syncedSellers if page 1 fails OR paginated page 2 fails", async () => {
    const fetchUserItemsPage = vi.fn(async (url: string) => {
      if (url.includes("seller_ok")) {
        return {
          stubs: [makeStub({ listing_id: "1001", seller: "seller_ok" })],
          nextPageUrl: null,
          hasEmptyState: false
        };
      }
      if (url.includes("seller_fail_p1")) {
        throw new Error("HTTP 503");
      }
      if (url.includes("seller_fail_p2") && !url.includes("page=2")) {
        return {
          stubs: [makeStub({ listing_id: "2001", seller: "seller_fail_p2" })],
          nextPageUrl: "https://tipidpc.com/users/seller_fail_p2/items?page=2",
          hasEmptyState: false
        };
      }
      if (url.includes("seller_fail_p2") && url.includes("page=2")) {
        throw new Error("Timeout on page 2");
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const pageFetcher: PageFetcher = {
      fetchUserItemsPage,
      fetchItemDetailPage: vi.fn(async (url, seller) =>
        makeDetail({ listing_id: "1001", seller: seller ?? "seller_ok", url })
      ),
      close: vi.fn(async () => {})
    };

    const upsertCalls: UpsertListingsRequest[] = [];
    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async () => ({
        ok: true,
        sellers: [],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck" as const
        },
        knownListings: {},
        benchmarkCount: 10
      })),
      upsertListings: vi.fn(async (_url, req) => {
        upsertCalls.push(req);
        return {
          ok: true,
          summary: {
            inserted: 1,
            updated: 0,
            priceDrops: 0,
            markedRemoved: 0,
            unchanged: 0
          }
        };
      }),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    const summary = await runFullSellerSync(
      makeSettings({
        sellers: ["seller_ok", "seller_fail_p1", "seller_fail_p2"]
      }),
      {
        pageFetcher,
        sheetsClient,
        persistState: false
      }
    );

    expect(summary.syncedSellers).toEqual(["seller_ok"]);
    expect(summary.failedSellers).toHaveLength(2);
    expect(summary.failedSellers.map((f) => f.seller)).toEqual([
      "seller_fail_p1",
      "seller_fail_p2"
    ]);
    expect(upsertCalls[0]?.syncedSellers).toEqual(["seller_ok"]);
  });

  it("stops cleanly on cancellation without marking un-crawled sellers as syncedSellers", async () => {
    let cancel = false;
    const pageFetcher: PageFetcher = {
      fetchUserItemsPage: vi.fn(async (_url, seller) => {
        if (seller === "seller_1") {
          return {
            stubs: [makeStub({ listing_id: "1001", seller: "seller_1" })],
            nextPageUrl: null,
            hasEmptyState: false
          };
        }
        throw new Error("Should not crawl seller_2 after cancellation");
      }),
      fetchItemDetailPage: vi.fn(async (url, seller) => {
        cancel = true;
        return makeDetail({ listing_id: "1001", seller: seller ?? "seller_1", url });
      }),
      close: vi.fn(async () => {})
    };

    const upsertCalls: UpsertListingsRequest[] = [];
    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async () => ({
        ok: true,
        sellers: [],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck" as const
        },
        knownListings: {},
        benchmarkCount: 5
      })),
      upsertListings: vi.fn(async (_url, req) => {
        upsertCalls.push(req);
        return {
          ok: true,
          summary: {
            inserted: 1,
            updated: 0,
            priceDrops: 0,
            markedRemoved: 0,
            unchanged: 0
          }
        };
      }),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    const summary = await runFullSellerSync(
      makeSettings({ sellers: ["seller_1", "seller_2"] }),
      {
        pageFetcher,
        sheetsClient,
        shouldCancel: () => cancel,
        persistState: false
      }
    );

    expect(summary.cancelled).toBe(true);
    expect(summary.syncedSellers).toEqual(["seller_1"]);
    expect(summary.syncedSellers).not.toContain("seller_2");
    expect(upsertCalls[0]?.syncedSellers).toEqual(["seller_1"]);
  });

  it("triggers seedBenchmarksFn automatically when index.benchmarkCount === 0", async () => {
    const seedBenchmarksFn = vi.fn(async () => ({
      ok: true,
      provider: "seed" as const,
      totalParsed: 120,
      matchedCount: 120,
      inserted: 120,
      updated: 0,
      skippedLocked: 0,
      usedFallback: false,
      message: "Seeded"
    }));

    const pageFetcher: PageFetcher = {
      fetchUserItemsPage: vi.fn(async () => ({
        stubs: [],
        nextPageUrl: null,
        hasEmptyState: true
      })),
      fetchItemDetailPage: vi.fn(async () => makeDetail()),
      close: vi.fn(async () => {})
    };

    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async () => ({
        ok: true,
        sellers: [],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck" as const
        },
        knownListings: {},
        benchmarkCount: 0
      })),
      upsertListings: vi.fn(async () => ({
        ok: true,
        summary: {
          inserted: 0,
          updated: 0,
          priceDrops: 0,
          markedRemoved: 0,
          unchanged: 0
        }
      })),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    await runFullSellerSync(makeSettings(), {
      pageFetcher,
      sheetsClient,
      seedBenchmarksFn,
      persistState: false
    });

    expect(seedBenchmarksFn).toHaveBeenCalledTimes(1);
  });

  it("runSinglePageUpsert sends mode=single_page_upsert with empty syncedSellers and never marks removals", async () => {
    const payload: ActiveTabExtractionPayload = {
      pageType: "user_items",
      url: "https://tipidpc.com/users/seller_1/items",
      stubs: [
        makeStub({ listing_id: "3001", title: "Lenovo Legion 5 Pro", price_php: 60000 }),
        makeStub({ listing_id: "3002", title: "Original 65W Laptop Charger", price_php: 850 })
      ],
      details: []
    };

    const upsertCalls: UpsertListingsRequest[] = [];
    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(),
      upsertListings: vi.fn(async (_url, req) => {
        upsertCalls.push(req);
        return {
          ok: true,
          summary: {
            inserted: 1,
            updated: 0,
            priceDrops: 0,
            markedRemoved: 0,
            unchanged: 0
          }
        };
      }),
      upsertBenchmarks: vi.fn()
    };

    const summary = await runSinglePageUpsert(payload, makeSettings(), {
      sheetsClient,
      persistState: false
    });

    expect(summary.mode).toBe("single_page_upsert");
    expect(summary.markedRemoved).toBe(0);
    expect(summary.skippedAccessories).toBe(1);
    expect(upsertCalls).toHaveLength(1);
    expect(upsertCalls[0]?.mode).toBe("single_page_upsert");
    expect(upsertCalls[0]?.syncedSellers).toEqual([]);
    expect(upsertCalls[0]?.seenIdsBySeller).toEqual({});
    expect(upsertCalls[0]?.listings).toHaveLength(1);
    expect(upsertCalls[0]?.listings[0]?.listing_id).toBe("3001");
  });

  it("pageFetcher falls back to backgroundTab when primary fetch returns interstitial HTML", async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response("<html><body>Just a moment... cf-browser-verification</body></html>", {
          status: 200
        })
    ) as unknown as typeof fetch;

    const fetchViaTabFn = vi.fn(
      async (): Promise<ActiveTabExtractionPayload> => ({
        pageType: "user_items",
        url: "https://tipidpc.com/users/seller_1/items",
        stubs: [makeStub({ listing_id: "9001" })],
        details: []
      })
    );

    const fetcher = createPageFetcher({
      fetchFn,
      fetchViaTabFn
    });

    const result = await fetcher.fetchUserItemsPage(
      "https://tipidpc.com/users/seller_1/items",
      "seller_1"
    );
    expect(fetchViaTabFn).toHaveBeenCalledTimes(1);
    expect(result.stubs).toHaveLength(1);
    expect(result.stubs[0]?.listing_id).toBe("9001");
  });

  it("offscreen and serviceWorker respect strict message ownership boundaries", () => {
    // Offscreen ignores non-PARSE_HTML_IN_OFFSCREEN messages
    expect(isOffscreenParseRequest({ type: "START_FULL_SYNC" })).toBe(false);
    expect(
      isOffscreenParseRequest({
        type: "PARSE_HTML_IN_OFFSCREEN",
        html: "<html></html>",
        pageType: "user_items",
        url: "https://tipidpc.com/users/seller_1/items",
        seller: "seller_1"
      })
    ).toBe(true);

    const offscreenRes = handleOffscreenParseRequest({
      type: "PARSE_HTML_IN_OFFSCREEN",
      html: `<section><h2>Items for Sale (0)</h2><p>No items found.</p></section>`,
      pageType: "user_items",
      url: "https://tipidpc.com/users/seller_1/items",
      seller: "seller_1"
    });
    expect(offscreenRes).toEqual({
      ok: true,
      pageType: "user_items",
      stubs: [],
      nextPageUrl: null,
      hasEmptyState: true
    });

    // Service worker ignores PARSE_HTML_IN_OFFSCREEN and returns false without calling sendResponse
    const controller = createServiceWorkerController();
    const sendResponse = vi.fn();
    const keepChannelOpen = controller.handleMessage(
      {
        type: "PARSE_HTML_IN_OFFSCREEN",
        html: "<html></html>",
        pageType: "user_items",
        url: "https://tipidpc.com/users/seller_1/items",
        seller: "seller_1"
      },
      {} as chrome.runtime.MessageSender,
      sendResponse
    );
    expect(keepChannelOpen).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("excludes seller if page 1 returns 0 stubs without hasEmptyState and guards pagination cycles", async () => {
    const fetchUserItemsPage = vi.fn(async (url: string) => {
      if (url.includes("empty_suspect")) {
        return {
          stubs: [],
          nextPageUrl: null,
          hasEmptyState: false
        };
      }
      // Cyclic pagination pointing back to page 1
      return {
        stubs: [makeStub({ listing_id: "7001", seller: "cyclic_seller" })],
        nextPageUrl: "https://tipidpc.com/users/cyclic_seller/items",
        hasEmptyState: false
      };
    });

    const pageFetcher: PageFetcher = {
      fetchUserItemsPage,
      fetchItemDetailPage: vi.fn(async (url, seller) =>
        makeDetail({ listing_id: "7001", seller: seller ?? "cyclic_seller", url })
      ),
      close: vi.fn(async () => {})
    };

    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async () => ({
        ok: true,
        sellers: [],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck" as const
        },
        knownListings: {},
        benchmarkCount: 10
      })),
      upsertListings: vi.fn(async () => ({
        ok: true,
        summary: {
          inserted: 1,
          updated: 0,
          priceDrops: 0,
          markedRemoved: 0,
          unchanged: 0
        }
      })),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    const summary = await runFullSellerSync(
      makeSettings({ sellers: ["empty_suspect", "cyclic_seller"] }),
      {
        pageFetcher,
        sheetsClient,
        persistState: false
      }
    );

    expect(summary.syncedSellers).toEqual(["cyclic_seller"]);
    expect(summary.failedSellers).toHaveLength(1);
    expect(summary.failedSellers[0]?.seller).toBe("empty_suspect");
    // cyclic_seller page 1 should only be fetched once due to visitedUrls cycle guard
    expect(
      fetchUserItemsPage.mock.calls.filter((c) =>
        String(c[0]).includes("cyclic_seller")
      )
    ).toHaveLength(1);
  });

  it("serviceWorker EXTRACT_CURRENT_PAGE injects contentScript.js on Receiving end does not exist and retries", async () => {
    const sendMessageMock = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Could not establish connection. Receiving end does not exist.")
      )
      .mockResolvedValueOnce({
        pageType: "item_detail",
        url: "https://tipidpc.com/items/8888",
        stubs: [],
        details: [makeDetail({ listing_id: "8888", title: "ASUS TUF A15", price_php: 42000 })]
      } satisfies ActiveTabExtractionPayload);

    const executeScriptMock = vi.fn(async () => []);
    vi.stubGlobal("chrome", {
      tabs: {
        query: vi.fn(async () => [{ id: 42 }]),
        sendMessage: sendMessageMock
      },
      scripting: {
        executeScript: executeScriptMock
      }
    });

    const upsertMock = vi.fn(async () => ({
      ok: true,
      summary: {
        inserted: 1,
        updated: 0,
        priceDrops: 0,
        markedRemoved: 0,
        unchanged: 0
      }
    }));

    const controller = createServiceWorkerController({
      orchestratorDeps: {
        persistState: false,
        sheetsClient: {
          fetchSheetIndex: vi.fn(),
          upsertListings: upsertMock,
          upsertBenchmarks: vi.fn()
        }
      }
    });

    // Save settings in memory fallback
    const { saveSettings } = await import("../../src/shared/storage");
    await saveSettings(makeSettings());

    const response = await new Promise<unknown>((resolve) => {
      const keepOpen = controller.handleMessage(
        { type: "EXTRACT_CURRENT_PAGE" },
        {} as chrome.runtime.MessageSender,
        resolve
      );
      expect(keepOpen).toBe(true);
    });

    vi.unstubAllGlobals();

    expect(executeScriptMock).toHaveBeenCalledWith({
      target: { tabId: 42 },
      files: ["contentScript.js"]
    });
    expect(sendMessageMock).toHaveBeenCalledTimes(2);
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(response).toMatchObject({
      ok: true,
      summary: {
        mode: "single_page_upsert",
        inserted: 1
      }
    });
  });

  it("normalizes seller casing to configured seller across listings and syncedSellers", async () => {
    const upsertCalls: UpsertListingsRequest[] = [];
    const pageFetcher: PageFetcher = {
      fetchUserItemsPage: vi.fn(async () => ({
        stubs: [
          makeStub({ listing_id: "701", seller: "sampleseller" })
        ],
        nextPageUrl: null,
        hasEmptyState: false
      })),
      fetchItemDetailPage: vi.fn(async () =>
        makeDetail({ listing_id: "701", seller: "sampleseller" })
      ),
      close: vi.fn(async () => {})
    };

    const sheetsClient: SheetsClient = {
      fetchSheetIndex: vi.fn(async () => ({
        ok: true,
        sellers: ["sampleseller"],
        config: {
          skipAccessories: true,
          minLaptopPricePhp: 5000,
          benchmarkSource: "notebookcheck" as const
        },
        knownListings: {},
        benchmarkCount: 10
      })),
      upsertListings: vi.fn(async (_url, req) => {
        upsertCalls.push(req);
        return {
          ok: true,
          summary: {
            inserted: 1,
            updated: 0,
            priceDrops: 0,
            markedRemoved: 0,
            unchanged: 0
          }
        };
      }),
      upsertBenchmarks: vi.fn(async () => ({ ok: true }))
    };

    await runFullSellerSync(
      makeSettings({ sellers: ["SampleSeller"], syncSellersFromSheet: true }),
      { pageFetcher, sheetsClient, persistState: false }
    );

    expect(upsertCalls).toHaveLength(1);
    expect(upsertCalls[0]?.syncedSellers).toEqual(["SampleSeller"]);
    expect(upsertCalls[0]?.seenIdsBySeller.SampleSeller).toEqual(["701"]);
    expect(upsertCalls[0]?.listings[0]?.seller).toBe("SampleSeller");
  });
});
