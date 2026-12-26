import { describe, expect, it } from "vitest";
import type { PageFetcher } from "../src/background/pageFetcher";
import type { SheetsClient } from "../src/background/sheetsClient";
import { runFullSellerSync } from "../src/background/syncOrchestrator";
import { parseNotebookCheckHtml } from "../src/benchmarks/providers/notebookcheck";
import { decodeHtmlEntities } from "../src/benchmarks/providers/types";
import { parseUserItemsPage } from "../src/extractor/userItemsParser";
import { DEFAULT_SETTINGS } from "../src/shared/constants";
import { computeListingHash } from "../src/shared/hash";
import type {
  ExtensionSettings,
  SheetIndexResponse,
  UpsertListingsResponse
} from "../src/shared/types";
import { createGasRuntime } from "./apps-script/gasMock";

const TOKEN = "test-secret-token-32-chars-minimum!";

function makeSettings(
  overrides: Partial<ExtensionSettings> = {}
): ExtensionSettings {
  return {
    ...DEFAULT_SETTINGS,
    sellers: ["seller_1"],
    appsScriptWebAppUrl: "https://script.google.com/macros/s/test/exec",
    syncToken: TOKEN,
    minDelayMs: 0,
    maxDelayMs: 0,
    ...overrides
  };
}

describe("challenger regressions: extractor", () => {
  it("excludes Want to Buy listings when a seller page has only a Want to Buy section", () => {
    const wtbOnlyHtml = `
      <html><body><main>
        <section>
          <h2 class="page-title mb-3">Want to Buy (1)</h2>
          <div class="card">
            <a href="/items/9001">ASUS ROG Strix G16 RTX 4060 16GB 1TB</a>
            <span class="text-tpc-success">₱55,000</span>
          </div>
        </section>
      </main></body></html>
    `;

    const result = parseUserItemsPage(
      wtbOnlyHtml,
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(result.stubs).toEqual([]);
  });

  it("ignores fragment '#', javascript:, and off-site pagination next links", () => {
    for (const href of [
      "#",
      "javascript:void(0)",
      "https://evil.example/users/sample_seller_1/items?page=2"
    ]) {
      const html = `
        <html><body><main><section>
          <h2>Items for Sale (1)</h2>
          <div class="card"><a href="/items/1001">Lenovo ThinkPad T14</a></div>
          <nav aria-label="Pagination"><a href="${href}" rel="next">Next</a></nav>
        </section></main></body></html>
      `;
      const result = parseUserItemsPage(
        html,
        "https://tipidpc.com/users/sample_seller_1/items"
      );
      expect(result.nextPageUrl, `href=${href}`).toBeNull();
    }
  });
});

describe("challenger regressions: benchmark HTML entity decoding", () => {
  it("handles out-of-range numeric HTML entities without throwing RangeError", () => {
    expect(() =>
      decodeHtmlEntities("RTX 4060 &#999999999; &#x110000;")
    ).not.toThrow();

    const html = `
      <table>
        <tr><th>Model</th><th>Time Spy Graphics</th></tr>
        <tr><td>NVIDIA GeForce RTX 4060 Laptop GPU &#999999999;</td><td>10,500</td></tr>
        <tr><td>NVIDIA GeForce RTX 4050 Laptop GPU</td><td>8,600</td></tr>
      </table>
    `;
    const res = parseNotebookCheckHtml(html);
    expect(res.ok).toBe(true);
    expect(res.entries.some((e) => e.gpu_key === "RTX 4050 Laptop")).toBe(true);
  });
});

describe("challenger regressions: syncOrchestrator + Code.gs", () => {
  it("updates Raw_Listings!E when priceOnly changes price_php between null and a valid number", async () => {
    const gas = createGasRuntime({ syncToken: TOKEN });
    gas.initializeSpreadsheet();

    const title = "Lenovo LOQ 15 i5-12450HX RTX 4050 16GB/512GB";
    const nullHash = await computeListingHash(title, null, true);

    gas.doPost({
      postData: {
        contents: JSON.stringify({
          token: TOKEN,
          action: "upsert_listings",
          mode: "full_seller_sync",
          syncedAt: "2026-12-26T00:00:00Z",
          syncedSellers: ["seller_1"],
          seenIdsBySeller: { seller_1: ["501"] },
          listings: [
            {
              listing_id: "501",
              seller: "seller_1",
              title,
              price_php: null,
              brand: "Lenovo",
              model: "LOQ 15",
              cpu: "Core i5-12450HX",
              gpu_parsed: "RTX 4050 Laptop",
              ram_gb: 16,
              storage_gb: 512,
              condition: "Used",
              url: "https://tipidpc.com/items/501",
              meta_hash: nullHash
            }
          ]
        })
      }
    });

    const sheetsClient: SheetsClient = {
      fetchSheetIndex: async () =>
        JSON.parse(
          gas.doGet({ parameter: { action: "index", token: TOKEN } }).getContent()
        ) as SheetIndexResponse,
      upsertListings: async (_url, req) =>
        JSON.parse(
          gas.doPost({ postData: { contents: JSON.stringify(req) } }).getContent()
        ) as UpsertListingsResponse,
      upsertBenchmarks: async () => ({ ok: true })
    };

    const pageFetcherNullToValid: PageFetcher = {
      fetchUserItemsPage: async () => ({
        stubs: [
          {
            listing_id: "501",
            seller: "seller_1",
            title,
            price_php: 42000,
            url: "https://tipidpc.com/items/501"
          }
        ],
        nextPageUrl: null,
        hasEmptyState: false
      }),
      fetchItemDetailPage: async () => {
        throw new Error("Unexpected detail fetch");
      },
      close: async () => {}
    };

    await runFullSellerSync(makeSettings(), {
      pageFetcher: pageFetcherNullToValid,
      sheetsClient,
      persistState: false
    });

    const rawSheet = gas.spreadsheet.getSheetByName("Raw_Listings")!;
    expect(rawSheet.getRange("E2").getValue()).toBe(42000);

    // Reverse transition: 42000 -> null (e.g. seller switched to placeholder ₱1)
    const pageFetcherValidToNull: PageFetcher = {
      fetchUserItemsPage: async () => ({
        stubs: [
          {
            listing_id: "501",
            seller: "seller_1",
            title,
            price_php: null,
            url: "https://tipidpc.com/items/501"
          }
        ],
        nextPageUrl: null,
        hasEmptyState: false
      }),
      fetchItemDetailPage: async () => {
        throw new Error("Unexpected detail fetch");
      },
      close: async () => {}
    };

    await runFullSellerSync(makeSettings(), {
      pageFetcher: pageFetcherValidToNull,
      sheetsClient,
      persistState: false
    });

    expect(rawSheet.getRange("E2").getValue()).toBe("");
  });

  it("handles seller username casing mismatch between configured sellers and DOM seller links", async () => {
    const gas = createGasRuntime({ syncToken: TOKEN });
    gas.initializeSpreadsheet();

    const sheetsClient: SheetsClient = {
      fetchSheetIndex: async () =>
        JSON.parse(
          gas.doGet({ parameter: { action: "index", token: TOKEN } }).getContent()
        ) as SheetIndexResponse,
      upsertListings: async (_url, req) =>
        JSON.parse(
          gas.doPost({ postData: { contents: JSON.stringify(req) } }).getContent()
        ) as UpsertListingsResponse,
      upsertBenchmarks: async () => ({ ok: true })
    };

    const title = "Lenovo ThinkPad T14 i5-1240P 16GB/512GB";

    // Pass 1: settings has "SampleSeller" while DOM seller link extracts "sampleseller"
    await runFullSellerSync(makeSettings({ sellers: ["SampleSeller"] }), {
      pageFetcher: {
        fetchUserItemsPage: async () => ({
          stubs: [
            {
              listing_id: "701",
              seller: "sampleseller",
              title,
              price_php: 35000,
              url: "https://tipidpc.com/items/701"
            }
          ],
          nextPageUrl: null,
          hasEmptyState: false
        }),
        fetchItemDetailPage: async () => ({
          listing_id: "701",
          seller: "sampleseller",
          title,
          price_php: 35000,
          url: "https://tipidpc.com/items/701",
          description: "Used laptop"
        }),
        close: async () => {}
      },
      sheetsClient,
      persistState: false
    });

    // Pass 2: listing disappears from seller's page -> must be marked Removed
    const summary2 = await runFullSellerSync(
      makeSettings({ sellers: ["SampleSeller"] }),
      {
        pageFetcher: {
          fetchUserItemsPage: async () => ({
            stubs: [],
            nextPageUrl: null,
            hasEmptyState: true
          }),
          fetchItemDetailPage: async () => {
            throw new Error("Unexpected detail fetch");
          },
          close: async () => {}
        },
        sheetsClient,
        persistState: false
      }
    );

    expect(summary2.markedRemoved).toBe(1);
    const rawSheet = gas.spreadsheet.getSheetByName("Raw_Listings")!;
    expect(rawSheet.getRange("C2").getValue()).toBe("Removed");
  });
});
