import { describe, expect, it, vi } from "vitest";
import {
  fetchSheetIndex,
  upsertBenchmarks,
  upsertListings
} from "../../src/background/sheetsClient";
import type {
  UpsertBenchmarksRequest,
  UpsertListingsRequest
} from "../../src/shared/types";

describe("background/sheetsClient", () => {
  it("fetchSheetIndex sends GET with encoded action=index and token", async () => {
    const payload = {
      ok: true,
      sellers: ["seller_1", "seller_2"],
      config: {
        skipAccessories: true,
        minLaptopPricePhp: 5000,
        benchmarkSource: "notebookcheck"
      },
      knownListings: {},
      benchmarkCount: 120
    };

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }) as unknown as typeof fetch;

    const result = await fetchSheetIndex(
      "https://script.google.com/macros/s/abc/exec",
      "secret+token/123",
      fetchMock
    );

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0] as [string, RequestInit];
    const parsedUrl = new URL(calledUrl);
    expect(parsedUrl.searchParams.get("action")).toBe("index");
    expect(parsedUrl.searchParams.get("token")).toBe("secret+token/123");
    expect(init.method).toBe("GET");
  });

  it("upsertListings sends POST with Content-Type text/plain;charset=utf-8 and JSON body", async () => {
    const request: UpsertListingsRequest = {
      token: "tok",
      action: "upsert_listings",
      mode: "full_seller_sync",
      syncedAt: "2026-12-26T00:00:00.000Z",
      syncedSellers: ["seller_1"],
      seenIdsBySeller: { seller_1: ["1001"] },
      listings: [
        {
          listing_id: "1001",
          seller: "seller_1",
          title: "Lenovo LOQ 15",
          price_php: 45000,
          url: "https://tipidpc.com/items/1001",
          meta_hash: "abc123"
        }
      ]
    };

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          summary: {
            inserted: 1,
            updated: 0,
            priceDrops: 0,
            markedRemoved: 0,
            unchanged: 0
          }
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const result = await upsertListings(
      "https://script.google.com/macros/s/abc/exec",
      request,
      fetchMock
    );

    expect(result.ok).toBe(true);
    expect(result.summary?.inserted).toBe(1);

    const [calledUrl, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe("https://script.google.com/macros/s/abc/exec");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "text/plain;charset=utf-8"
    });
    expect(init.body).toBe(JSON.stringify(request));
  });

  it("upsertBenchmarks sends POST with Content-Type text/plain;charset=utf-8", async () => {
    const request: UpsertBenchmarksRequest = {
      token: "tok",
      action: "upsert_benchmarks",
      benchmarks: [
        {
          gpu_key: "RTX 4060 Laptop",
          display_name: "NVIDIA GeForce RTX 4060 Laptop",
          benchmark_score: 10500,
          gpu_class: "dGPU",
          vram_gb: 8,
          tier: "A",
          source: "seed"
        }
      ]
    };

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ ok: true, inserted: 1, updated: 0, skippedLocked: 0 }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const result = await upsertBenchmarks(
      "https://script.google.com/macros/s/abc/exec",
      request,
      fetchMock
    );

    expect(result).toEqual({
      ok: true,
      inserted: 1,
      updated: 0,
      skippedLocked: 0
    });
    const [, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({
      "Content-Type": "text/plain;charset=utf-8"
    });
  });

  it("throws descriptive errors on HTTP errors, invalid JSON, or missing URL", async () => {
    const httpErrorFetch = vi.fn(
      async () => new Response("Server Error", { status: 500 })
    ) as unknown as typeof fetch;
    await expect(
      fetchSheetIndex(
        "https://script.google.com/macros/s/abc/exec",
        "tok",
        httpErrorFetch
      )
    ).rejects.toThrow("HTTP 500");

    const badJsonFetch = vi.fn(
      async () => new Response("<html>Login</html>", { status: 200 })
    ) as unknown as typeof fetch;
    await expect(
      fetchSheetIndex(
        "https://script.google.com/macros/s/abc/exec",
        "tok",
        badJsonFetch
      )
    ).rejects.toThrow("invalid JSON");

    await expect(fetchSheetIndex("", "tok", httpErrorFetch)).rejects.toThrow(
      "Web App URL is required"
    );
  });
});
