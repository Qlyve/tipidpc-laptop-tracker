import { describe, expect, it } from "vitest";
import { createPageFetcher } from "../../src/background/pageFetcher";
import { createSheetsClient } from "../../src/background/sheetsClient";
import { runFullSellerSync } from "../../src/background/syncOrchestrator";
import { parseItemDetailPage } from "../../src/extractor/itemDetailParser";
import {
  parseUserItemsPage,
  type UserItemsParseResult
} from "../../src/extractor/userItemsParser";
import { DEFAULT_SETTINGS } from "../../src/shared/constants";
import type { ExtensionSettings, ListingDetail } from "../../src/shared/types";
import { createGasRuntime, type GasRuntime } from "../apps-script/gasMock";

const WEB_APP_URL = "https://script.google.com/macros/s/e2e-test-deploy/exec";
const SYNC_TOKEN = "test-secret-token-32-chars-minimum!";

interface MockStubInput {
  listing_id: string;
  seller: string;
  title: string;
  price_php: number;
  conditionLabel: string;
  postedDate: string;
}

interface MockDetailInput extends MockStubInput {
  location: string;
  descriptionHtml: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderUserItemsHtml(params: {
  seller: string;
  itemsForSale: MockStubInput[];
  wantToBuy?: MockStubInput[];
  nextPageHref?: string | null;
}): string {
  const renderCard = (item: MockStubInput, idx: number): string => {
    const surfaceClass = idx % 2 === 0 ? "bg-tpc-surface" : "bg-tpc-surface-alt";
    const tagClass =
      item.conditionLabel.toLowerCase() === "new"
        ? "bg-tpc-success text-tpc-text-inverted"
        : "tag-muted";
    return `<div class="card ${surfaceClass}"><div><a href="/items/${item.listing_id}" class="font-bold">${escapeHtml(item.title)}</a><span class="tag ml-2 ${tagClass}">${escapeHtml(item.conditionLabel)}</span></div><div class="text-tpc-text-muted"><span class="font-bold text-tpc-success">₱${item.price_php.toLocaleString("en-US")}</span><span class="mx-1">·</span><span>Notebooks</span><span class="mx-1">·</span>by <a href="/users/${escapeHtml(item.seller)}" class="text-tpc-text-muted">${escapeHtml(item.seller)}</a><span> (Quezon City, Metro Manila)</span><span class="mx-1">·</span><span>${escapeHtml(item.postedDate)}</span></div></div>`;
  };

  const saleCards = params.itemsForSale.map(renderCard).join("");
  const paginationHtml = params.nextPageHref
    ? `<nav class="flex items-center gap-1 py-3" aria-label="Pagination"><a href="${escapeHtml(params.nextPageHref)}" rel="next">Next</a></nav>`
    : "";

  const wtbItems = params.wantToBuy ?? [];
  const wtbBody =
    wtbItems.length > 0
      ? `<div class="space-y-2">${wtbItems.map(renderCard).join("")}</div>`
      : `<p class="text-tpc-text-muted">No items found.</p>`;

  return `<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(params.seller)}'s Items - TipidPC</title></head><body class="bg-tpc-bg text-tpc-text"><main class="max-w-5xl mx-auto"><h2 class="page-title">${escapeHtml(params.seller)}'s Items</h2><div class="space-y-6"><section><h2 class="page-title mb-3">Items for Sale (${params.itemsForSale.length})</h2><div class="space-y-2">${saleCards}</div>${paginationHtml}</section><section><h2 class="page-title mb-3">Want to Buy (${wtbItems.length})</h2>${wtbBody}</section></div></main></body></html>`;
}

function renderItemDetailHtml(item: MockDetailInput): string {
  return `<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(item.title)} - TipidPC</title><meta property="og:title" content="${escapeHtml(item.title)}"><meta property="og:url" content="https://tipidpc.com/items/${item.listing_id}"></head><body class="bg-tpc-bg text-tpc-text"><main class="max-w-5xl mx-auto"><div class="space-y-4"><nav class="breadcrumb"><a href="/marketplace?sec=s">Items for Sale</a><span class="mx-1">&#8250;</span><a href="/marketplace?sec=s&amp;cat=laptop">Notebooks</a></nav><h2 class="page-title mb-3">${escapeHtml(item.title)}</h2><div class="card-info"><div class="space-y-1 mb-3"><p><span class="text-tpc-text-muted">Section:</span> Items for Sale</p><p><span class="text-tpc-text-muted">Location:</span> ${escapeHtml(item.location)}</p><p><span class="text-tpc-text-muted">Condition:</span> ${escapeHtml(item.conditionLabel)}</p><p><span class="text-tpc-text-muted">Price:</span> <span class="font-bold text-tpc-success">₱${item.price_php.toLocaleString("en-US")}.00</span></p><p><span class="text-tpc-text-muted">Posted:</span> ${escapeHtml(item.postedDate)}</p></div><div class="border-t border-tpc-border py-3"><div class="bbcode-content">${item.descriptionHtml}</div></div></div><div class="card-info"><h3 class="text-tpc-orange font-bold mb-2">Seller Info</h3><div class="space-y-1"><p><a href="/users/${escapeHtml(item.seller)}">${escapeHtml(item.seller)}</a></p></div></div></div></main></body></html>`;
}

async function parseUserItemsHtml(
  html: string,
  url: string,
  seller: string
): Promise<UserItemsParseResult> {
  return parseUserItemsPage(html, url, seller);
}

async function parseItemDetailHtml(
  html: string,
  url: string,
  seller?: string
): Promise<ListingDetail> {
  return parseItemDetailPage(html, url, seller);
}

interface FetchTracker {
  allUrls: string[];
  userItemsUrls: string[];
  itemDetailUrls: string[];
  sheetsGetActions: string[];
  sheetsPostActions: string[];
  reset: () => void;
}

function createMockEndpointFetch(
  htmlRoutes: Map<string, string>,
  gasRuntime: GasRuntime
): { fetchFn: typeof fetch; tracker: FetchTracker } {
  const tracker: FetchTracker = {
    allUrls: [],
    userItemsUrls: [],
    itemDetailUrls: [],
    sheetsGetActions: [],
    sheetsPostActions: [],
    reset() {
      this.allUrls = [];
      this.userItemsUrls = [];
      this.itemDetailUrls = [];
      this.sheetsGetActions = [];
      this.sheetsPostActions = [];
    }
  };

  const fetchFn = (async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input.toString();
    tracker.allUrls.push(urlStr);

    if (urlStr.startsWith(WEB_APP_URL)) {
      const parsed = new URL(urlStr);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET") {
        const parameter = Object.fromEntries(parsed.searchParams.entries());
        tracker.sheetsGetActions.push(parameter.action ?? "");
        const output = gasRuntime.doGet({ parameter });
        return new Response(output.getContent(), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }

      const rawBody = typeof init?.body === "string" ? init.body : "";
      const bodyParsed = JSON.parse(rawBody) as { action?: string };
      tracker.sheetsPostActions.push(bodyParsed.action ?? "");
      const output = gasRuntime.doPost({
        postData: { contents: rawBody }
      });
      return new Response(output.getContent(), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (urlStr.includes("/users/")) {
      tracker.userItemsUrls.push(urlStr);
    } else if (urlStr.includes("/items/")) {
      tracker.itemDetailUrls.push(urlStr);
    }

    const html = htmlRoutes.get(urlStr);
    if (html === undefined) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" }
    });
  }) as typeof fetch;

  return { fetchFn, tracker };
}

describe("integration: 2-pass mocked-fetch E2E full seller sync", () => {
  it("runs Pass 1 (seed + initial 3-seller crawl + accessory/WTB filter) and Pass 2 (incremental price drop, new item, removal, Col R preservation)", async () => {
    // Initialize real Apps Script sheet runtime via gasMock
    const gasRuntime = createGasRuntime({ syncToken: SYNC_TOKEN });
    gasRuntime.initializeSpreadsheet();

    // Realistic Filipino TipidPC listings across 3 sellers
    const dellPrecision: MockDetailInput = {
      listing_id: "45181093",
      seller: "sample_seller_1",
      title:
        "Dell Precision 5570 Workstation (4K Display,Nvidia RTX A2000,16GB RAM & 512 SSD)",
      price_php: 49999,
      conditionLabel: "Used",
      postedDate: "11/28/26",
      location: "Quezon City, Metro Manila",
      descriptionHtml:
        "Model : Dell Precision 5570 Workstation<br>Condition : Slightly Used<br>Processor : Intel Core i7 12800H 12 Cores 20 Threads<br>Ram : 16 GB DDR5 Ram 4800Mhz<br>Storage : 512 GB SSD PCIE Gen 4<br>Graphic Card : Nvidia RTX A2000 8GB GDDR6"
    };

    const msiThin: MockDetailInput = {
      listing_id: "45181657",
      seller: "sample_seller_1",
      title:
        "MSI Thin 15 B12UCX (Intel Core i5-12450H, 8GB Ram, 512GB SSD, Nvidia RTX2050 4GB)",
      price_php: 29999,
      conditionLabel: "Used",
      postedDate: "12/22/26",
      location: "Quezon City, Metro Manila",
      descriptionHtml:
        "MSI Thin 15 B12UCX gaming laptop<br>Processor: Core i5-12450H<br>Memory: 8GB DDR4<br>Storage: 512GB NVMe SSD<br>Graphics: NVIDIA RTX 2050 4GB"
    };

    const usbCCharger: MockDetailInput = {
      listing_id: "45181010",
      seller: "sample_seller_1",
      title: "Original 65W USB-C Laptop Charger Adapter",
      price_php: 850,
      conditionLabel: "New",
      postedDate: "11/20/26",
      location: "Quezon City, Metro Manila",
      descriptionHtml:
        "Brand new original 65W USB-C laptop charger adapter for ThinkPad / Dell / HP."
    };

    const wtbLaptop: MockStubInput = {
      listing_id: "44981689",
      seller: "sample_seller_1",
      title: "WTB Lenovo ThinkPad X1 Carbon Gen 11 Core i7 16GB 512GB",
      price_php: 35000,
      conditionLabel: "Used",
      postedDate: "12/10/26"
    };

    const lenovoLoq: MockDetailInput = {
      listing_id: "45176632",
      seller: "sample_seller_2",
      title:
        "Lenovo LOQ 15ARP9 (20GB Ram, Nvidia RTX4050 6GB, AMD Ryzen 7 7435HS, 512GB SSD)",
      price_php: 47999,
      conditionLabel: "Used",
      postedDate: "12/23/26",
      location: "Makati City, Metro Manila",
      descriptionHtml:
        "Lenovo LOQ 15ARP9<br>CPU: AMD Ryzen 7 7435HS<br>GPU: NVIDIA GeForce RTX 4050 6GB<br>RAM: 20GB DDR5<br>Storage: 512GB NVMe SSD<br>Condition: Used, smooth"
    };

    const asusStrix: MockDetailInput = {
      listing_id: "45176610",
      seller: "sample_seller_2",
      title:
        "ASUS ROG Strix G16 G614 (i7-13650HX, RTX 4060 8GB, 16GB/1TB SSD)",
      price_php: 62500,
      conditionLabel: "Used",
      postedDate: "12/20/26",
      location: "Makati City, Metro Manila",
      descriptionHtml:
        "ASUS ROG Strix G16 G614<br>Processor: Intel Core i7-13650HX<br>GPU: RTX 4060 8GB<br>RAM: 16GB DDR5<br>Storage: 1TB SSD"
    };

    const acerNitro: MockDetailInput = {
      listing_id: "45190001",
      seller: "sample_seller_3",
      title:
        "Acer Nitro V 15 ANV15-51 (Core i5-13420H, RTX 4050 6GB, 16GB RAM, 512GB SSD)",
      price_php: 39500,
      conditionLabel: "New",
      postedDate: "12/24/26",
      location: "Pasig City, Metro Manila",
      descriptionHtml:
        "Brand New Sealed Acer Nitro V 15 ANV15-51<br>CPU: Intel Core i5-13420H<br>GPU: RTX 4050 6GB<br>RAM: 16GB DDR5<br>Storage: 512GB NVMe SSD"
    };

    const htmlRoutes = new Map<string, string>([
      [
        "https://tipidpc.com/users/sample_seller_1/items",
        renderUserItemsHtml({
          seller: "sample_seller_1",
          itemsForSale: [dellPrecision, msiThin, usbCCharger],
          wantToBuy: [wtbLaptop]
        })
      ],
      [
        "https://tipidpc.com/users/sample_seller_2/items",
        renderUserItemsHtml({
          seller: "sample_seller_2",
          itemsForSale: [lenovoLoq, asusStrix]
        })
      ],
      [
        "https://tipidpc.com/users/sample_seller_3/items",
        renderUserItemsHtml({
          seller: "sample_seller_3",
          itemsForSale: [acerNitro]
        })
      ],
      ["https://tipidpc.com/items/45181093", renderItemDetailHtml(dellPrecision)],
      ["https://tipidpc.com/items/45181657", renderItemDetailHtml(msiThin)],
      ["https://tipidpc.com/items/45181010", renderItemDetailHtml(usbCCharger)],
      ["https://tipidpc.com/items/45176632", renderItemDetailHtml(lenovoLoq)],
      ["https://tipidpc.com/items/45176610", renderItemDetailHtml(asusStrix)],
      ["https://tipidpc.com/items/45190001", renderItemDetailHtml(acerNitro)]
    ]);

    const { fetchFn, tracker } = createMockEndpointFetch(htmlRoutes, gasRuntime);
    const pageFetcher = createPageFetcher({
      fetchFn,
      parseUserItemsFn: parseUserItemsHtml,
      parseItemDetailFn: parseItemDetailHtml,
      useTabFallback: false
    });
    const sheetsClient = createSheetsClient(fetchFn);

    let clockTick = 0;
    const baseTimeMs = Date.parse("2026-12-26T01:00:00.000Z");
    const settings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      sellers: ["sample_seller_1", "sample_seller_2", "sample_seller_3"],
      appsScriptWebAppUrl: WEB_APP_URL,
      syncToken: SYNC_TOKEN,
      minDelayMs: 0,
      maxDelayMs: 0
    };

    // ==================== PASS 1: Initial Sync ====================
    const summary1 = await runFullSellerSync(settings, {
      pageFetcher,
      sheetsClient,
      sleepFn: async () => {},
      nowFn: () => new Date(baseTimeMs + clockTick++ * 1000),
      persistState: false
    });

    expect(summary1.error).toBeUndefined();
    expect(summary1.cancelled).toBe(false);
    expect(summary1.syncedSellers).toEqual([
      "sample_seller_1",
      "sample_seller_2",
      "sample_seller_3"
    ]);
    expect(summary1.failedSellers).toEqual([]);
    expect(summary1.totalFound).toBe(6); // 5 laptops + 1 charger (WTB ignored)
    expect(summary1.skippedAccessories).toBeGreaterThanOrEqual(1);
    expect(summary1.skippedAccessories).toBe(1);
    expect(summary1.inserted).toBe(5);
    expect(summary1.updated).toBe(0);
    expect(summary1.priceDrops).toBe(0);
    expect(summary1.markedRemoved).toBe(0);

    // Want to Buy item must never be fetched as an item detail
    expect(tracker.itemDetailUrls).not.toContain("https://tipidpc.com/items/44981689");

    // benchmarkCount === 0 triggered automatic seed upload of 120+ mobile GPUs
    expect(tracker.sheetsGetActions).toEqual(["index"]);
    expect(tracker.sheetsPostActions).toEqual([
      "upsert_benchmarks",
      "upsert_listings"
    ]);

    const gpuSheet = gasRuntime.spreadsheet.getSheetByName("GPU_Benchmarks")!;
    const gpuCount = gpuSheet.getLastRow() - 1;
    expect(gpuCount).toBeGreaterThanOrEqual(120);

    // Verify Raw_Listings rows from Pass 1
    const rawSheet = gasRuntime.spreadsheet.getSheetByName("Raw_Listings")!;
    expect(rawSheet.getLastRow()).toBe(6); // Header + 5 active laptops
    const pass1Rows = rawSheet.getRange(2, 1, 5, 18).getValues();
    const pass1ById = new Map(pass1Rows.map((r) => [String(r[0]), r]));

    // Accessory and WTB excluded
    expect(pass1ById.has("45181010")).toBe(false);
    expect(pass1ById.has("44981689")).toBe(false);

    // Check parsed specs and first_seen on all 5 laptops
    for (const id of ["45181093", "45181657", "45176632", "45176610", "45190001"]) {
      const row = pass1ById.get(id)!;
      expect(row).toBeDefined();
      expect(row[2]).toBe("Active"); // status
      expect(String(row[13])).toMatch(/^2026-12-26T/); // first_seen populated
      expect(String(row[14])).toMatch(/^2026-12-26T/); // last_seen populated
      expect(row[5]).toBe(""); // prev_price_php blank on insert
    }

    const rowDell = pass1ById.get("45181093")!;
    expect(rowDell[6]).toBe("Dell");
    expect(rowDell[8]).toBe("Core i7-12800H");
    expect(rowDell[9]).toBe("RTX A2000 Laptop");
    expect(rowDell[10]).toBe(16);
    expect(rowDell[11]).toBe(512);
    expect(rowDell[12]).toBe("Used");

    const rowMsi = pass1ById.get("45181657")!;
    expect(rowMsi[6]).toBe("MSI");
    expect(rowMsi[8]).toBe("Core i5-12450H");
    expect(rowMsi[9]).toBe("RTX 2050 Laptop");
    expect(rowMsi[10]).toBe(8);
    expect(rowMsi[11]).toBe(512);
    expect(rowMsi[12]).toBe("Used");

    const rowLoq = pass1ById.get("45176632")!;
    expect(rowLoq[6]).toBe("Lenovo");
    expect(rowLoq[8]).toBe("Ryzen 7 7435HS");
    expect(rowLoq[9]).toBe("RTX 4050 Laptop");
    expect(rowLoq[10]).toBe(20);
    expect(rowLoq[11]).toBe(512);
    expect(rowLoq[12]).toBe("Used");

    const rowStrix = pass1ById.get("45176610")!;
    expect(rowStrix[6]).toBe("ASUS");
    expect(rowStrix[8]).toBe("Core i7-13650HX");
    expect(rowStrix[9]).toBe("RTX 4060 Laptop");
    expect(rowStrix[10]).toBe(16);
    expect(rowStrix[11]).toBe(1000);
    expect(rowStrix[12]).toBe("Used");

    const rowNitro = pass1ById.get("45190001")!;
    expect(rowNitro[6]).toBe("Acer");
    expect(rowNitro[8]).toBe("Core i5-13420H");
    expect(rowNitro[9]).toBe("RTX 4050 Laptop");
    expect(rowNitro[10]).toBe(16);
    expect(rowNitro[11]).toBe(512);
    expect(rowNitro[12]).toBe("Brand New");

    // Record Pass 1 first_seen and specs G:M for price-dropped item (45176632)
    const loqPass1FirstSeen = rowLoq[13];
    const loqPass1SpecsGM = rowLoq.slice(6, 13);

    // Place a manual_gpu_override (Column R) on the price-dropped row between Pass 1 and Pass 2
    const loqRowNumber =
      pass1Rows.findIndex((r) => String(r[0]) === "45176632") + 2;
    expect(loqRowNumber).toBeGreaterThanOrEqual(2);
    rawSheet.getRange(`R${loqRowNumber}`).setValue("RTX 4060 Laptop");

    // ==================== PASS 2: Incremental Sync ====================
    // Simulate:
    // - 1 price drop: 45176632 drops from ₱47,999 to ₱44,500 (same title)
    // - 1 brand-new laptop: 45190002 added to sample_seller_3
    // - 1 removed listing: 45181657 absent from sample_seller_1
    // - Remaining N-2 (3) listings unchanged: 45181093, 45176610, 45190001
    const lenovoLoqDropped: MockDetailInput = {
      ...lenovoLoq,
      price_php: 44500
    };

    const hpVictusNew: MockDetailInput = {
      listing_id: "45190002",
      seller: "sample_seller_3",
      title:
        "HP Victus 16-s0000 (Ryzen 7 7840HS, RTX 4060 8GB, 16GB RAM, 1TB SSD)",
      price_php: 53000,
      conditionLabel: "Open Box",
      postedDate: "12/26/26",
      location: "Pasig City, Metro Manila",
      descriptionHtml:
        "Open Box HP Victus 16-s0000<br>Processor: AMD Ryzen 7 7840HS<br>GPU: NVIDIA GeForce RTX 4060 8GB<br>RAM: 16GB DDR5<br>Storage: 1TB NVMe SSD"
    };

    htmlRoutes.set(
      "https://tipidpc.com/users/sample_seller_1/items",
      renderUserItemsHtml({
        seller: "sample_seller_1",
        itemsForSale: [dellPrecision],
        wantToBuy: [wtbLaptop]
      })
    );
    htmlRoutes.set(
      "https://tipidpc.com/users/sample_seller_2/items",
      renderUserItemsHtml({
        seller: "sample_seller_2",
        itemsForSale: [lenovoLoqDropped, asusStrix]
      })
    );
    htmlRoutes.set(
      "https://tipidpc.com/users/sample_seller_3/items",
      renderUserItemsHtml({
        seller: "sample_seller_3",
        itemsForSale: [acerNitro, hpVictusNew]
      })
    );
    htmlRoutes.set(
      "https://tipidpc.com/items/45176632",
      renderItemDetailHtml(lenovoLoqDropped)
    );
    htmlRoutes.set(
      "https://tipidpc.com/items/45190002",
      renderItemDetailHtml(hpVictusNew)
    );

    // Reset fetch call counter before Pass 2
    tracker.reset();

    const summary2 = await runFullSellerSync(settings, {
      pageFetcher,
      sheetsClient,
      sleepFn: async () => {},
      nowFn: () => new Date(baseTimeMs + 3600_000 + clockTick++ * 1000),
      persistState: false
    });

    expect(summary2.error).toBeUndefined();
    expect(summary2.cancelled).toBe(false);

    // Item detail URL (/items/<id>) fetched ONLY for the 1 brand-new listing (45190002)
    expect(tracker.itemDetailUrls).toEqual([
      "https://tipidpc.com/items/45190002"
    ]);
    expect(summary2.detailsFetched).toBe(1);

    // Benchmarks already seeded (>0), so Pass 2 does NOT re-upload seed benchmarks
    expect(tracker.sheetsPostActions).toEqual(["upsert_listings"]);

    expect(summary2.priceDrops).toBe(1);
    expect(summary2.markedRemoved).toBe(1);
    expect(summary2.inserted).toBe(1);
    expect(summary2.updated).toBe(1);
    expect(summary2.unchanged).toBe(3);

    // Verify Raw_Listings state after Pass 2
    expect(rawSheet.getLastRow()).toBe(7); // Header + 5 original + 1 brand-new
    const pass2Rows = rawSheet.getRange(2, 1, 6, 18).getValues();
    const pass2ById = new Map(pass2Rows.map((r) => [String(r[0]), r]));

    // Price-dropped item: price_php updated, prev_price_php/first_seen/G:M/Col R preserved
    const loqAfter = pass2ById.get("45176632")!;
    expect(loqAfter[2]).toBe("Active");
    expect(loqAfter[4]).toBe(44500);
    expect(loqAfter[5]).toBe(47999);
    expect(loqAfter[13]).toBe(loqPass1FirstSeen);
    expect(loqAfter.slice(6, 13)).toEqual(loqPass1SpecsGM);
    expect(loqAfter[17]).toBe("RTX 4060 Laptop"); // manual_gpu_override untouched

    // Removed item status becomes "Removed"
    const msiAfter = pass2ById.get("45181657")!;
    expect(msiAfter[2]).toBe("Removed");

    // Surviving items stay "Active"
    for (const activeId of ["45181093", "45176632", "45176610", "45190001", "45190002"]) {
      expect(pass2ById.get(activeId)![2]).toBe("Active");
    }

    // Verify newly inserted item specs
    const victusAfter = pass2ById.get("45190002")!;
    expect(victusAfter[4]).toBe(53000);
    expect(victusAfter[5]).toBe("");
    expect(victusAfter[6]).toBe("HP");
    expect(victusAfter[8]).toBe("Ryzen 7 7840HS");
    expect(victusAfter[9]).toBe("RTX 4060 Laptop");
    expect(victusAfter[10]).toBe(16);
    expect(victusAfter[11]).toBe(1000);
    expect(victusAfter[12]).toBe("Open Box");
  }, 20000);
});
