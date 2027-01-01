import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SheetsClient } from "../../src/background/sheetsClient";
import {
  getLocalConfigPath,
  loadLocalSettings,
  saveLocalSettings
} from "../../src/local/configStore";
import { createNodePageFetcher } from "../../src/local/nodeFetcher";
import {
  createLocalAppServer,
  type LocalAppServerHandle
} from "../../src/local/server";

describe("local/configStore", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("loads defaults when config.local.json is missing and saves normalized sellers", () => {
    const dir = mkdtempSync(join(tmpdir(), "tpc-local-cfg-"));
    tempDirs.push(dir);

    const initial = loadLocalSettings(dir);
    expect(initial.sellers).toEqual([]);
    expect(initial.minDelayMs).toBe(400);

    const saved = saveLocalSettings(
      {
        sellers: [
          "@SellerOne",
          "https://tipidpc.com/users/seller_two/items",
          "sellerone"
        ],
        appsScriptWebAppUrl: " https://script.google.com/macros/s/abc/exec ",
        syncToken: " secret-123 "
      },
      dir
    );

    expect(saved.sellers).toEqual(["SellerOne", "seller_two"]);
    expect(saved.appsScriptWebAppUrl).toBe(
      "https://script.google.com/macros/s/abc/exec"
    );
    expect(saved.syncToken).toBe("secret-123");

    const reloaded = loadLocalSettings(dir);
    expect(reloaded.sellers).toEqual(["SellerOne", "seller_two"]);
  });

  it("supports legacy config.example.json nested syncSettings shape", () => {
    const dir = mkdtempSync(join(tmpdir(), "tpc-local-legacy-"));
    tempDirs.push(dir);

    writeFileSync(
      getLocalConfigPath(dir),
      JSON.stringify({
        sellers: ["seller_a"],
        appsScriptWebAppUrl: "https://script.google.com/macros/s/x/exec",
        syncToken: "tok",
        syncSettings: {
          maxPagesPerSeller: 3,
          minDelayMs: 500,
          maxDelayMs: 900,
          benchmarkSource: "passmark"
        }
      }),
      "utf8"
    );

    const loaded = loadLocalSettings(dir);
    expect(loaded.maxPagesPerSeller).toBe(3);
    expect(loaded.minDelayMs).toBe(500);
    expect(loaded.maxDelayMs).toBe(900);
    expect(loaded.benchmarkSource).toBe("passmark");
  });
});

describe("local/nodeFetcher", () => {
  it("parses real sanitized TipidPC HTML fixtures using JSDOM", async () => {
    const userItemsHtml = readFileSync(
      resolve(process.cwd(), "tests/fixtures/tipidpc-user-items-page1.html"),
      "utf8"
    );
    const detailHtml = readFileSync(
      resolve(process.cwd(), "tests/fixtures/tipidpc-item-detail.html"),
      "utf8"
    );

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/users/")) {
        return new Response(userItemsHtml, { status: 200 });
      }
      return new Response(detailHtml, { status: 200 });
    }) as unknown as typeof fetch;

    const fetcher = createNodePageFetcher({ fetchFn: mockFetch });
    const listRes = await fetcher.fetchUserItemsPage(
      "https://tipidpc.com/users/sample_seller_1/items",
      "sample_seller_1"
    );
    expect(listRes.stubs.length).toBeGreaterThan(0);

    const detail = await fetcher.fetchItemDetailPage(
      "https://tipidpc.com/items/45181093",
      "sample_seller_1"
    );
    expect(detail.listing_id).toBe("45181093");
    expect(detail.description.length).toBeGreaterThan(10);
  });
});

describe("local/server", () => {
  const handles: LocalAppServerHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) {
        await h.close();
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("serves UI, health, settings, connection test, and runs a full sync on 127.0.0.1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tpc-local-srv-"));
    tempDirs.push(dir);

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

    const app = createLocalAppServer({
      baseDir: dir,
      sheetsClient,
      pageFetcherFactory: () => ({
        fetchUserItemsPage: vi.fn(async () => ({
          stubs: [
            {
              listing_id: "9001",
              seller: "sample_seller_1",
              title: "Lenovo LOQ 15 RTX 4050 16GB/512GB",
              price_php: 44000,
              url: "https://tipidpc.com/items/9001"
            }
          ],
          nextPageUrl: null,
          hasEmptyState: false
        })),
        fetchItemDetailPage: vi.fn(async () => ({
          listing_id: "9001",
          seller: "sample_seller_1",
          title: "Lenovo LOQ 15 RTX 4050 16GB/512GB",
          price_php: 44000,
          url: "https://tipidpc.com/items/9001",
          description: "Used Lenovo LOQ 15 i5-12450HX RTX 4050 16GB 512GB",
          condition_raw: "Used"
        })),
        close: vi.fn(async () => {})
      }),
      orchestratorDeps: {
        sleepFn: async () => {}
      }
    });
    handles.push(app);

    const { url } = await app.listen(0, "127.0.0.1");

    const htmlRes = await fetch(`${url}/`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain("TipidPC Laptop Tracker");

    const healthRes = await fetch(`${url}/api/health`);
    expect(await healthRes.json()).toEqual({
      ok: true,
      app: "tipidpc-laptop-tracker"
    });

    const saveRes = await fetch(`${url}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sellers: ["sample_seller_1"],
        appsScriptWebAppUrl: "https://script.google.com/macros/s/demo/exec",
        syncToken: "tok-123",
        minDelayMs: 0,
        maxDelayMs: 0
      })
    });
    expect((await saveRes.json()).ok).toBe(true);

    const testConnRes = await fetch(`${url}/api/test-connection`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    expect((await testConnRes.json()).ok).toBe(true);

    const startRes = await fetch(`${url}/api/sync/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    expect((await startRes.json()).started).toBe(true);

    // Poll until background sync completes
    let finalState: {
      progress: { inProgress: boolean; stage: string };
      lastSummary: { inserted: number } | null;
    } | null = null;
    for (let i = 0; i < 30; i++) {
      const stateRes = await fetch(`${url}/api/state`);
      const data = (await stateRes.json()) as {
        progress: { inProgress: boolean; stage: string };
        lastSummary: { inserted: number } | null;
      };
      if (!data.progress.inProgress && data.progress.stage === "completed") {
        finalState = data;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    expect(finalState).not.toBeNull();
    expect(finalState?.lastSummary?.inserted).toBe(1);
  });
});
