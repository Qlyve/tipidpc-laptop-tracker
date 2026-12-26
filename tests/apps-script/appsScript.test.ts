import { describe, expect, it } from "vitest";
import type {
  SheetIndexResponse,
  UpsertBenchmarksRequest,
  UpsertBenchmarksResponse,
  UpsertListingsRequest,
  UpsertListingsResponse
} from "../../src/shared/types";
import { createGasRuntime, type GasRuntime } from "./gasMock";

const TOKEN = "test-secret-token-32-chars-minimum!";

function callGetIndex(runtime: GasRuntime, token: string | null = TOKEN): SheetIndexResponse {
  const parameter: Record<string, string> = { action: "index" };
  if (token !== null) {
    parameter.token = token;
  }
  const output = runtime.doGet({ parameter });
  return JSON.parse(output.getContent()) as SheetIndexResponse;
}

function callPost<TResp>(runtime: GasRuntime, body: unknown): TResp {
  const output = runtime.doPost({
    postData: { contents: JSON.stringify(body) }
  });
  return JSON.parse(output.getContent()) as TResp;
}

describe("SetupSheet.gs (initializeSpreadsheet)", () => {
  it("creates all 8 tabs with exact headers, S1:W1 ARRAYFORMULAs, A1 QUERY views, validation, and formatting", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    const expectedTabs = [
      "Config",
      "GPU_Benchmarks",
      "Raw_Listings",
      "By_Price",
      "By_GPU_Power",
      "Best_Value",
      "Price_Drops",
      "Unmatched_GPUs"
    ];
    for (const tabName of expectedTabs) {
      expect(runtime.spreadsheet.getSheetByName(tabName)).not.toBeNull();
    }

    // Config tab
    const configSheet = runtime.spreadsheet.getSheetByName("Config")!;
    expect(configSheet.getRange("A1:C1").getValues()).toEqual([
      ["seller_usernames", "setting", "value"]
    ]);
    expect(configSheet.getRange("B2:C5").getValues()).toEqual([
      ["skip_accessories", true],
      ["min_laptop_price_php", 5000],
      ["benchmark_source", "notebookcheck"],
      ["last_full_sync", ""]
    ]);
    expect(configSheet.getFrozenRows()).toBe(1);

    // GPU_Benchmarks tab
    const gpuSheet = runtime.spreadsheet.getSheetByName("GPU_Benchmarks")!;
    expect(gpuSheet.getRange("A1:I1").getValues()).toEqual([
      [
        "gpu_key",
        "display_name",
        "benchmark_score",
        "gpu_class",
        "vram_gb",
        "tier",
        "source",
        "lock_manual",
        "last_updated"
      ]
    ]);
    expect(gpuSheet.getFrozenRows()).toBe(1);
    expect(gpuSheet.numberFormats.get("2,3")).toBe("#,##0");

    // Raw_Listings tab: Zone 1 (A1:Q1), Zone 2 (R1 + validation), Zone 3 (S1:W1)
    const rawSheet = runtime.spreadsheet.getSheetByName("Raw_Listings")!;
    expect(rawSheet.getRange("A1:R1").getValues()).toEqual([
      [
        "listing_id",
        "seller",
        "status",
        "title",
        "price_php",
        "prev_price_php",
        "brand",
        "model",
        "cpu",
        "gpu_parsed",
        "ram_gb",
        "storage_gb",
        "condition",
        "first_seen",
        "last_seen",
        "url",
        "meta_hash",
        "manual_gpu_override"
      ]
    ]);
    expect(rawSheet.getFrozenRows()).toBe(1);
    expect(rawSheet.hiddenCols.has(17)).toBe(true); // Column Q hidden

    const r2Validation = rawSheet.validations.get("R2:R1000") ?? Array.from(rawSheet.validations.values())[0];
    expect(r2Validation).toBeDefined();
    expect(r2Validation?.sourceSheetName).toBe("GPU_Benchmarks");
    expect(r2Validation?.sourceRangeA1).toMatch(/^A2:A/);
    expect(r2Validation?.allowInvalid).toBe(true);

    expect(rawSheet.getRange("S1").getFormula()).toBe(
      '={"price_delta"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(E2:E)*ISNUMBER(F2:F), E2:E-F2:F, )))}'
    );
    expect(rawSheet.getRange("T1").getFormula()).toBe(
      '={"gpu_effective"; ARRAYFORMULA(IF(A2:A="", , IF(R2:R<>"", R2:R, J2:J)))}'
    );
    expect(rawSheet.getRange("U1").getFormula()).toBe(
      '={"gpu_score"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 3, FALSE))))}'
    );
    expect(rawSheet.getRange("V1").getFormula()).toBe(
      '={"gpu_vram_gb"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 5, FALSE))))}'
    );
    expect(rawSheet.getRange("W1").getFormula()).toBe(
      '={"perf_per_1k_php"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(U2:U)*ISNUMBER(E2:E)*(E2:E>0), ROUND((U2:U/E2:E)*1000, 2), )))}'
    );

    expect(rawSheet.numberFormats.get("2,5")).toBe("₱#,##0");
    expect(rawSheet.numberFormats.get("2,6")).toBe("₱#,##0");
    expect(rawSheet.numberFormats.get("2,19")).toBe("+#,##0;-#,##0;0");
    expect(rawSheet.numberFormats.get("2,21")).toBe("#,##0");
    expect(rawSheet.numberFormats.get("2,23")).toBe("#,##0.00");

    const rules = rawSheet.getConditionalFormatRules();
    expect(rules.length).toBe(2);
    expect(rules.some((r) => r.formula.includes('"Removed"'))).toBe(true);
    expect(rules.some((r) => r.formula.includes("$S2<0"))).toBe(true);

    // 5 View tabs exact A1 formulas + frozen row 1
    expect(runtime.spreadsheet.getSheetByName("By_Price")!.getRange("A1").getFormula()).toBe(
      '=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, V, I, K, L, M, E, S, W, P WHERE C = \'Active\' AND E IS NOT NULL ORDER BY E ASC", 1), "No active listings yet.")'
    );
    expect(runtime.spreadsheet.getSheetByName("By_GPU_Power")!.getRange("A1").getFormula()).toBe(
      '=IFNA(QUERY(Raw_Listings!A:W, "SELECT T, U, V, W, E, S, B, G, H, I, K, L, M, P WHERE C = \'Active\' AND U IS NOT NULL ORDER BY U DESC, E ASC", 1), "No scored GPU listings yet.")'
    );
    expect(runtime.spreadsheet.getSheetByName("Best_Value")!.getRange("A1").getFormula()).toBe(
      '=IFNA(QUERY(Raw_Listings!A:W, "SELECT W, T, U, E, S, B, G, H, I, K, L, M, P WHERE C = \'Active\' AND W IS NOT NULL ORDER BY W DESC, E ASC", 1), "No scored listings yet.")'
    );
    expect(runtime.spreadsheet.getSheetByName("Price_Drops")!.getRange("A1").getFormula()).toBe(
      '=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, F, E, S, M, O, P WHERE C = \'Active\' AND S < 0 ORDER BY S ASC", 1), "No price drops detected yet.")'
    );
    expect(runtime.spreadsheet.getSheetByName("Unmatched_GPUs")!.getRange("A1").getFormula()).toBe(
      '=IFNA(QUERY(Raw_Listings!A:W, "SELECT A, B, D, J, R, E, P WHERE C = \'Active\' AND U IS NULL ORDER BY O DESC", 1), "All active laptops have GPU scores!")'
    );

    for (const viewTab of ["By_Price", "By_GPU_Power", "Best_Value", "Price_Drops", "Unmatched_GPUs"]) {
      expect(runtime.spreadsheet.getSheetByName(viewTab)!.getFrozenRows()).toBe(1);
    }
  });

  it("is non-destructive when re-run on an existing spreadsheet with custom Config and data rows", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    const configSheet = runtime.spreadsheet.getSheetByName("Config")!;
    configSheet.getRange("A2:A4").setValues([["seller_a"], ["seller_b"], ["seller_c"]]);
    configSheet.getRange("C2:C5").setValues([
      [false],
      [12000],
      ["passmark"],
      ["2026-12-26T05:00:00Z"]
    ]);

    const gpuSheet = runtime.spreadsheet.getSheetByName("GPU_Benchmarks")!;
    gpuSheet.getRange(2, 1, 1, 9).setValues([
      ["RTX 4060 Laptop", "NVIDIA GeForce RTX 4060 Laptop", 10500, "dGPU", 8, "A", "manual", true, "2026-12-26T05:00:00Z"]
    ]);

    const rawSheet = runtime.spreadsheet.getSheetByName("Raw_Listings")!;
    rawSheet.getRange(2, 1, 1, 18).setValues([
      [
        "45181093",
        "seller_a",
        "Active",
        "Lenovo LOQ 15",
        42000,
        "",
        "Lenovo",
        "LOQ 15",
        "Core i5-12450HX",
        "RTX 4050 Laptop",
        16,
        512,
        "Used",
        "2026-12-20T00:00:00Z",
        "2026-12-25T00:00:00Z",
        "https://tipidpc.com/items/45181093",
        "hash-1",
        "RTX 4060 Laptop"
      ]
    ]);

    // Re-run setup
    runtime.initializeSpreadsheet();

    expect(configSheet.getRange("A2:A4").getValues()).toEqual([
      ["seller_a"],
      ["seller_b"],
      ["seller_c"]
    ]);
    expect(configSheet.getRange("C2:C5").getValues()).toEqual([
      [false],
      [12000],
      ["passmark"],
      ["2026-12-26T05:00:00Z"]
    ]);
    expect(gpuSheet.getRange(2, 1, 1, 9).getValues()).toEqual([
      ["RTX 4060 Laptop", "NVIDIA GeForce RTX 4060 Laptop", 10500, "dGPU", 8, "A", "manual", true, "2026-12-26T05:00:00Z"]
    ]);
    expect(rawSheet.getRange(2, 1, 1, 18).getValues()[0]?.[0]).toBe("45181093");
    expect(rawSheet.getRange(2, 18, 1, 1).getValue()).toBe("RTX 4060 Laptop");
  });
});

describe("Code.gs (auth, doGet, doPost)", () => {
  it("rejects unauthorized doGet and doPost requests when token is missing, wrong, or unconfigured", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    expect(callGetIndex(runtime, null)).toEqual({ ok: false, error: "Unauthorized" });
    expect(callGetIndex(runtime, "")).toEqual({ ok: false, error: "Unauthorized" });
    expect(callGetIndex(runtime, "wrong-token")).toEqual({ ok: false, error: "Unauthorized" });
    expect(callPost<UpsertListingsResponse>(runtime, { token: "wrong", action: "upsert_listings" })).toEqual({
      ok: false,
      error: "Unauthorized"
    });
    expect(runtime.lockStats.waitLockCalls).toBe(0);

    const unconfiguredRuntime = createGasRuntime({ syncToken: null });
    unconfiguredRuntime.initializeSpreadsheet();
    expect(callGetIndex(unconfiguredRuntime, TOKEN)).toEqual({ ok: false, error: "Unauthorized" });
    expect(callPost<UpsertListingsResponse>(unconfiguredRuntime, { token: TOKEN, action: "upsert_listings" })).toEqual({
      ok: false,
      error: "Unauthorized"
    });
  });

  it("doGet reads >10 sellers dynamically, parses config, counts benchmarks, and normalizes empty prices to null", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    const configSheet = runtime.spreadsheet.getSheetByName("Config")!;
    const sellers = Array.from({ length: 12 }, (_, idx) => [`seller_${idx + 1}`]);
    sellers.splice(5, 0, [""]); // blank row in the middle should be filtered out
    configSheet.getRange(2, 1, sellers.length, 1).setValues(sellers);
    configSheet.getRange("C2:C4").setValues([[false], [8500], ["passmark"]]);

    const gpuSheet = runtime.spreadsheet.getSheetByName("GPU_Benchmarks")!;
    gpuSheet.getRange(2, 1, 2, 9).setValues([
      ["RTX 4060 Laptop", "RTX 4060 Laptop", 10500, "dGPU", 8, "A", "seed", false, "2026-12-26T00:00:00Z"],
      ["RTX 4050 Laptop", "RTX 4050 Laptop", 8400, "dGPU", 6, "B", "seed", false, "2026-12-26T00:00:00Z"]
    ]);

    const rawSheet = runtime.spreadsheet.getSheetByName("Raw_Listings")!;
    rawSheet.getRange(2, 1, 2, 17).setValues([
      [
        "1001",
        "seller_1",
        "Active",
        "ASUS ROG",
        45000,
        "",
        "ASUS",
        "ROG",
        "i7",
        "RTX 4060 Laptop",
        16,
        512,
        "Used",
        "2026-12-20T00:00:00Z",
        "2026-12-20T00:00:00Z",
        "https://tipidpc.com/items/1001",
        "hash1001"
      ],
      [
        "1002",
        "seller_2",
        "Removed",
        "Lenovo ThinkPad",
        "",
        "",
        "Lenovo",
        "ThinkPad",
        "i5",
        "Intel Iris Xe",
        16,
        512,
        "Used",
        "2026-12-20T00:00:00Z",
        "2026-12-21T00:00:00Z",
        "https://tipidpc.com/items/1002",
        "hash1002"
      ]
    ]);

    const index = callGetIndex(runtime);
    expect(index.ok).toBe(true);
    expect(index.sellers).toHaveLength(12);
    expect(index.sellers[11]).toBe("seller_12");
    expect(index.config).toEqual({
      skipAccessories: false,
      minLaptopPricePhp: 8500,
      benchmarkSource: "passmark"
    });
    expect(index.benchmarkCount).toBe(2);
    expect(index.knownListings).toEqual({
      "1001": {
        seller: "seller_1",
        price_php: 45000,
        meta_hash: "hash1001",
        status: "Active"
      },
      "1002": {
        seller: "seller_2",
        price_php: null,
        meta_hash: "hash1002",
        status: "Removed"
      }
    });
  });

  it("upsert_listings inserts, tracks price drops, handles priceOnly updates, preserves first_seen & Col R, and uses LockService", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();
    const rawSheet = runtime.spreadsheet.getSheetByName("Raw_Listings")!;
    rawSheet.clearWriteLog();

    // Pass 1: Insert 2 items for seller_1 and 1 item for seller_2
    const pass1Req: UpsertListingsRequest = {
      token: TOKEN,
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T01:00:00Z",
      syncedSellers: ["seller_1", "seller_2"],
      seenIdsBySeller: {
        seller_1: ["101", "102"],
        seller_2: ["201"]
      },
      listings: [
        {
          listing_id: "101",
          seller: "seller_1",
          title: "Lenovo LOQ 15 i5-12450HX RTX 4050",
          price_php: 42000,
          brand: "Lenovo",
          model: "LOQ 15",
          cpu: "Core i5-12450HX",
          gpu_parsed: "RTX 4050 Laptop",
          ram_gb: 16,
          storage_gb: 512,
          condition: "Used",
          url: "https://tipidpc.com/items/101",
          meta_hash: "h101-v1"
        },
        {
          listing_id: "102",
          seller: "seller_1",
          title: "ASUS TUF A15 R7-7735HS",
          price_php: 48000,
          brand: "ASUS",
          model: "TUF A15",
          cpu: "Ryzen 7 7735HS",
          gpu_parsed: "RTX 4060 Laptop",
          ram_gb: 16,
          storage_gb: 1000,
          condition: "Brand New",
          url: "https://tipidpc.com/items/102",
          meta_hash: "h102-v1"
        },
        {
          listing_id: "201",
          seller: "seller_2",
          title: "Acer Nitro 5 i5-12500H RTX 3050",
          price_php: 35000,
          brand: "Acer",
          model: "Nitro 5",
          cpu: "Core i5-12500H",
          gpu_parsed: "RTX 3050 Laptop",
          ram_gb: 8,
          storage_gb: 512,
          condition: "Used",
          url: "https://tipidpc.com/items/201",
          meta_hash: "h201-v1"
        }
      ]
    };

    const res1 = callPost<UpsertListingsResponse>(runtime, pass1Req);
    expect(res1).toEqual({
      ok: true,
      summary: {
        inserted: 3,
        updated: 0,
        priceDrops: 0,
        markedRemoved: 0,
        unchanged: 0
      }
    });
    expect(runtime.lockStats.waitLockCalls).toBe(1);
    expect(runtime.lockStats.releaseLockCalls).toBe(1);
    expect(runtime.lockStats.locked).toBe(false);
    expect(rawSheet.appendRowCalls).toBe(0);
    // Verify Code.gs never writes beyond Column Q (col 17)
    expect(rawSheet.writtenRanges.every((b) => b.c2 <= 17)).toBe(true);

    // User sets manual_gpu_override in Col R on row 2 (listing 101)
    rawSheet.getRange("R2").setValue("RTX 4070 Laptop");
    rawSheet.clearWriteLog();

    // Pass 2:
    // - 101: priceOnly drop 42000 -> 39500 (must preserve G:M, N first_seen, and Col R!)
    // - 102: omitted from seenIdsBySeller for synced seller_1 -> markedRemoved
    // - 201: unchanged (present in seenIdsBySeller.seller_2, not in listings) -> bumps last_seen
    // - 202: new listing inserted
    const pass2Req: UpsertListingsRequest = {
      token: TOKEN,
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T02:00:00Z",
      syncedSellers: ["seller_1", "seller_2"],
      seenIdsBySeller: {
        seller_1: ["101"],
        seller_2: ["201", "202"]
      },
      listings: [
        {
          listing_id: "101",
          seller: "seller_1",
          title: "Lenovo LOQ 15 i5-12450HX RTX 4050",
          price_php: 39500,
          url: "https://tipidpc.com/items/101",
          meta_hash: "h101-v2",
          priceOnly: true
        },
        {
          listing_id: "202",
          seller: "seller_2",
          title: "HP Victus 16 R5-7640HS RTX 4050",
          price_php: 46000,
          brand: "HP",
          model: "Victus 16",
          cpu: "Ryzen 5 7640HS",
          gpu_parsed: "RTX 4050 Laptop",
          ram_gb: 16,
          storage_gb: 512,
          condition: "Open Box",
          url: "https://tipidpc.com/items/202",
          meta_hash: "h202-v1"
        }
      ]
    };

    const res2 = callPost<UpsertListingsResponse>(runtime, pass2Req);
    expect(res2).toEqual({
      ok: true,
      summary: {
        inserted: 1,
        updated: 1,
        priceDrops: 1,
        markedRemoved: 1,
        unchanged: 1
      }
    });
    expect(rawSheet.writtenRanges.every((b) => b.c2 <= 17)).toBe(true);

    // Check row 2 (listing 101): price dropped, prev_price_php=42000, specs & first_seen & Col R preserved
    const row101 = rawSheet.getRange(2, 1, 1, 18).getValues()[0]!;
    expect(row101[2]).toBe("Active");
    expect(row101[4]).toBe(39500);
    expect(row101[5]).toBe(42000);
    expect(row101[6]).toBe("Lenovo");
    expect(row101[9]).toBe("RTX 4050 Laptop");
    expect(row101[10]).toBe(16);
    expect(row101[13]).toBe("2026-12-26T01:00:00Z"); // first_seen preserved
    expect(row101[14]).toBe("2026-12-26T02:00:00Z"); // last_seen updated
    expect(row101[16]).toBe("h101-v2");
    expect(row101[17]).toBe("RTX 4070 Laptop"); // Col R preserved

    // Check row 3 (listing 102): Removed
    expect(rawSheet.getRange("C3").getValue()).toBe("Removed");

    // Check row 4 (listing 201): unchanged, last_seen bumped
    expect(rawSheet.getRange("O4").getValue()).toBe("2026-12-26T02:00:00Z");

    // Check Config!C5 last_full_sync updated
    expect(runtime.spreadsheet.getSheetByName("Config")!.getRange("C5").getValue()).toBe(
      "2026-12-26T02:00:00Z"
    );

    // Pass 3: Listing 102 reappears unchanged in seenIdsBySeller -> reactivated to Active;
    // Listing 201 gets a full update with unchanged price -> preserves prev_price_php (or blank) and first_seen
    rawSheet.getRange("F4").setValue(38000); // simulate earlier prev_price_php on listing 201
    const pass3Req: UpsertListingsRequest = {
      token: TOKEN,
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T03:00:00Z",
      syncedSellers: ["seller_1", "seller_2"],
      seenIdsBySeller: {
        seller_1: ["101", "102"],
        seller_2: ["201", "202"]
      },
      listings: [
        {
          listing_id: "201",
          seller: "seller_2",
          title: "Acer Nitro 5 i5-12500H RTX 3050 (Updated Desc)",
          price_php: 35000,
          brand: "Acer",
          model: "Nitro 5",
          cpu: "Core i5-12500H",
          gpu_parsed: "RTX 3050 Laptop",
          ram_gb: 16,
          storage_gb: 512,
          condition: "Used",
          url: "https://tipidpc.com/items/201",
          meta_hash: "h201-v2"
        }
      ]
    };

    const res3 = callPost<UpsertListingsResponse>(runtime, pass3Req);
    expect(res3).toEqual({
      ok: true,
      summary: {
        inserted: 0,
        updated: 1,
        priceDrops: 0,
        markedRemoved: 0,
        unchanged: 3
      }
    });
    expect(rawSheet.getRange("C3").getValue()).toBe("Active"); // 102 reactivated
    expect(rawSheet.getRange("F4").getValue()).toBe(38000); // 201 prev_price_php preserved when price unchanged
    expect(rawSheet.getRange("K4").getValue()).toBe(16); // 201 ram updated
    expect(rawSheet.getRange("N4").getValue()).toBe("2026-12-26T01:00:00Z"); // 201 first_seen preserved
  });

  it("never marks items Removed on single_page_upsert or for sellers omitted from syncedSellers", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    // Seed listings for seller_1 and seller_2
    callPost<UpsertListingsResponse>(runtime, {
      token: TOKEN,
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T01:00:00Z",
      syncedSellers: ["seller_1", "seller_2"],
      seenIdsBySeller: { seller_1: ["101"], seller_2: ["201"] },
      listings: [
        {
          listing_id: "101",
          seller: "seller_1",
          title: "Laptop 101",
          price_php: 30000,
          url: "https://tipidpc.com/items/101",
          meta_hash: "h101"
        },
        {
          listing_id: "201",
          seller: "seller_2",
          title: "Laptop 201",
          price_php: 32000,
          url: "https://tipidpc.com/items/201",
          meta_hash: "h201"
        }
      ]
    });

    // 1) single_page_upsert with empty seenIdsBySeller must NOT mark anything Removed or overwrite Config!C5
    const singlePageRes = callPost<UpsertListingsResponse>(runtime, {
      token: TOKEN,
      action: "upsert_listings",
      mode: "single_page_upsert",
      syncedAt: "2026-12-26T03:00:00Z",
      syncedSellers: [],
      seenIdsBySeller: {},
      listings: [
        {
          listing_id: "101",
          seller: "seller_1",
          title: "Laptop 101 Updated",
          price_php: 30000,
          url: "https://tipidpc.com/items/101",
          meta_hash: "h101-u"
        }
      ]
    });
    expect(singlePageRes.summary?.markedRemoved).toBe(0);
    expect(runtime.spreadsheet.getSheetByName("Raw_Listings")!.getRange("C3").getValue()).toBe("Active");
    expect(runtime.spreadsheet.getSheetByName("Config")!.getRange("C5").getValue()).toBe(
      "2026-12-26T01:00:00Z"
    );

    // 2) full_seller_sync where seller_2 failed (omitted from syncedSellers) must NOT mark 201 Removed
    const partialSyncRes = callPost<UpsertListingsResponse>(runtime, {
      token: TOKEN,
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T04:00:00Z",
      syncedSellers: ["seller_1"],
      seenIdsBySeller: { seller_1: ["101"] },
      listings: []
    });
    expect(partialSyncRes.summary?.markedRemoved).toBe(0);
    expect(runtime.spreadsheet.getSheetByName("Raw_Listings")!.getRange("C3").getValue()).toBe("Active");
  });

  it("upsert_benchmarks inserts, updates unlocked rows, and skips rows with lock_manual = TRUE", () => {
    const runtime = createGasRuntime();
    runtime.initializeSpreadsheet();

    const gpuSheet = runtime.spreadsheet.getSheetByName("GPU_Benchmarks")!;
    gpuSheet.getRange(2, 1, 3, 9).setValues([
      ["RTX 4060 Laptop", "Custom RTX 4060", 11111, "dGPU", 8, "A", "manual", true, "2026-12-25T00:00:00Z"],
      ["RTX 3060 Laptop", "Custom RTX 3060", 9999, "dGPU", 6, "B", "manual", "TRUE", "2026-12-25T00:00:00Z"],
      ["RTX 4050 Laptop", "Old RTX 4050", 8000, "dGPU", 6, "B", "seed", false, "2026-12-25T00:00:00Z"]
    ]);

    const req: UpsertBenchmarksRequest = {
      token: TOKEN,
      action: "upsert_benchmarks",
      benchmarks: [
        {
          gpu_key: "RTX 4060 Laptop",
          display_name: "NVIDIA RTX 4060 Laptop",
          benchmark_score: 10500,
          gpu_class: "dGPU",
          vram_gb: 8,
          tier: "A",
          source: "notebookcheck"
        },
        {
          gpu_key: "RTX 3060 Laptop",
          display_name: "NVIDIA RTX 3060 Laptop",
          benchmark_score: 8500,
          gpu_class: "dGPU",
          vram_gb: 6,
          tier: "B",
          source: "notebookcheck"
        },
        {
          gpu_key: "RTX 4050 Laptop",
          display_name: "NVIDIA GeForce RTX 4050 Laptop",
          benchmark_score: 8650,
          gpu_class: "dGPU",
          vram_gb: 6,
          tier: "B",
          source: "notebookcheck"
        },
        {
          gpu_key: "RTX 4070 Laptop",
          display_name: "NVIDIA GeForce RTX 4070 Laptop",
          benchmark_score: 12400,
          gpu_class: "dGPU",
          vram_gb: 8,
          tier: "S",
          source: "notebookcheck"
        }
      ]
    };

    const resp = callPost<UpsertBenchmarksResponse>(runtime, req);
    expect(resp).toEqual({
      ok: true,
      inserted: 1,
      updated: 1,
      skippedLocked: 2
    });

    const rows = gpuSheet.getRange(2, 1, 4, 9).getValues();
    // Locked rows untouched (both boolean true and string "TRUE")
    expect(rows[0]?.[1]).toBe("Custom RTX 4060");
    expect(rows[0]?.[2]).toBe(11111);
    expect(rows[0]?.[7]).toBe(true);
    expect(rows[1]?.[1]).toBe("Custom RTX 3060");
    expect(rows[1]?.[2]).toBe(9999);
    expect(rows[1]?.[7]).toBe("TRUE");
    // Unlocked row updated
    expect(rows[2]?.[1]).toBe("NVIDIA GeForce RTX 4050 Laptop");
    expect(rows[2]?.[2]).toBe(8650);
    expect(rows[2]?.[6]).toBe("notebookcheck");
    // New row inserted
    expect(rows[3]?.[0]).toBe("RTX 4070 Laptop");
    expect(rows[3]?.[2]).toBe(12400);
    expect(rows[3]?.[7]).toBe(false);
  });
});
