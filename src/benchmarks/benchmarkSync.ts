import type {
  BenchmarkRefreshResult,
  BenchmarkSource,
  GpuBenchmarkEntry,
  UpsertBenchmarkItem,
  UpsertBenchmarksRequest,
  UpsertBenchmarksResponse
} from "../shared/types";
import { getSeedBenchmarks } from "./aliasMatcher";
import { notebookCheckProvider } from "./providers/notebookcheck";
import { passMarkProvider } from "./providers/passmark";
import type { BenchmarkProvider } from "./providers/types";

export type BenchmarkFetchFn = (url: string) => Promise<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

export type BenchmarkUpsertFn = (
  request: UpsertBenchmarksRequest
) => Promise<UpsertBenchmarksResponse>;

export interface RefreshBenchmarksOptions {
  provider: BenchmarkSource;
  webAppUrl: string;
  token: string;
  fetchFn?: BenchmarkFetchFn;
  upsertFn?: BenchmarkUpsertFn;
}

export interface SeedBenchmarksOptions {
  webAppUrl: string;
  token: string;
  upsertFn?: BenchmarkUpsertFn;
}

function toUpsertItems(entries: GpuBenchmarkEntry[]): UpsertBenchmarkItem[] {
  return entries.map((entry) => ({
    gpu_key: entry.gpu_key,
    display_name: entry.display_name,
    benchmark_score: entry.benchmark_score,
    gpu_class: entry.gpu_class,
    vram_gb: entry.vram_gb,
    tier: entry.tier,
    source: entry.source
  }));
}

export function buildSeedBenchmarks(): UpsertBenchmarkItem[] {
  return toUpsertItems(getSeedBenchmarks());
}

function getProviderInstance(source: BenchmarkSource): BenchmarkProvider {
  return source === "passmark" ? passMarkProvider : notebookCheckProvider;
}

function createDefaultFetch(): BenchmarkFetchFn {
  return async (url: string) => {
    const response = await globalThis.fetch(url, { method: "GET" });
    return {
      ok: response.ok,
      status: response.status,
      text: () => response.text()
    };
  };
}

function createDefaultUpsert(webAppUrl: string): BenchmarkUpsertFn {
  return async (request: UpsertBenchmarksRequest) => {
    const response = await globalThis.fetch(webAppUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(request)
    });
    if (!response.ok) {
      return {
        ok: false,
        error: `Apps Script HTTP ${response.status}`
      };
    }
    return (await response.json()) as UpsertBenchmarksResponse;
  };
}

async function fetchAndParseProvider(
  provider: BenchmarkProvider,
  fetchFn: BenchmarkFetchFn
) {
  try {
    const res = await fetchFn(provider.url);
    if (!res.ok) {
      return {
        ok: false as const,
        provider: provider.id,
        entries: [] as GpuBenchmarkEntry[],
        totalParsed: 0,
        matchedCount: 0,
        error: `${provider.name} returned HTTP ${res.status}`
      };
    }
    const html = await res.text();
    return provider.parseHtml(html);
  } catch (err) {
    return {
      ok: false as const,
      provider: provider.id,
      entries: [] as GpuBenchmarkEntry[],
      totalParsed: 0,
      matchedCount: 0,
      error:
        err instanceof Error
          ? err.message
          : `Failed to fetch ${provider.name}`
    };
  }
}

export async function pushSeedBenchmarks(
  options: SeedBenchmarksOptions
): Promise<BenchmarkRefreshResult> {
  const { webAppUrl, token } = options;
  if (!webAppUrl.trim() || !token.trim()) {
    return {
      ok: false,
      provider: "seed",
      totalParsed: 0,
      matchedCount: 0,
      inserted: 0,
      updated: 0,
      skippedLocked: 0,
      usedFallback: false,
      message: "Missing Apps Script Web App URL or Sync Token.",
      error: "Missing configuration"
    };
  }

  const seedItems = buildSeedBenchmarks();
  const upsertFn = options.upsertFn ?? createDefaultUpsert(webAppUrl);

  try {
    const response = await upsertFn({
      token,
      action: "upsert_benchmarks",
      benchmarks: seedItems
    });

    if (!response.ok) {
      return {
        ok: false,
        provider: "seed",
        totalParsed: seedItems.length,
        matchedCount: seedItems.length,
        inserted: 0,
        updated: 0,
        skippedLocked: 0,
        usedFallback: false,
        message: response.error ?? "Failed to upload seed benchmarks.",
        error: response.error ?? "Upsert failed"
      };
    }

    const inserted = response.inserted ?? 0;
    const updated = response.updated ?? 0;
    const skippedLocked = response.skippedLocked ?? 0;

    return {
      ok: true,
      provider: "seed",
      totalParsed: seedItems.length,
      matchedCount: seedItems.length,
      inserted,
      updated,
      skippedLocked,
      usedFallback: false,
      message: `Seeded ${seedItems.length} mobile GPUs (+${inserted} new, ${updated} updated, ${skippedLocked} locked).`
    };
  } catch (err) {
    const errorMsg =
      err instanceof Error ? err.message : "Failed to upload seed benchmarks";
    return {
      ok: false,
      provider: "seed",
      totalParsed: seedItems.length,
      matchedCount: seedItems.length,
      inserted: 0,
      updated: 0,
      skippedLocked: 0,
      usedFallback: false,
      message: errorMsg,
      error: errorMsg
    };
  }
}

export async function refreshBenchmarks(
  options: RefreshBenchmarksOptions
): Promise<BenchmarkRefreshResult> {
  const { provider: primaryId, webAppUrl, token } = options;
  if (!webAppUrl.trim() || !token.trim()) {
    return {
      ok: false,
      provider: primaryId,
      totalParsed: 0,
      matchedCount: 0,
      inserted: 0,
      updated: 0,
      skippedLocked: 0,
      usedFallback: false,
      message: "Missing Apps Script Web App URL or Sync Token.",
      error: "Missing configuration"
    };
  }

  const fetchFn = options.fetchFn ?? createDefaultFetch();
  const upsertFn = options.upsertFn ?? createDefaultUpsert(webAppUrl);

  const primary = getProviderInstance(primaryId);
  const secondaryId: BenchmarkSource =
    primaryId === "notebookcheck" ? "passmark" : "notebookcheck";
  const secondary = getProviderInstance(secondaryId);

  const primaryResult = await fetchAndParseProvider(primary, fetchFn);
  let activeResult = primaryResult;
  let usedFallback = false;

  if (!primaryResult.ok || primaryResult.entries.length === 0) {
    const secondaryResult = await fetchAndParseProvider(secondary, fetchFn);
    if (secondaryResult.ok && secondaryResult.entries.length > 0) {
      activeResult = secondaryResult;
      usedFallback = true;
    } else {
      const errorDetail = [primaryResult.error, secondaryResult.error]
        .filter(Boolean)
        .join("; ");
      return {
        ok: false,
        provider: primaryId,
        totalParsed: 0,
        matchedCount: 0,
        inserted: 0,
        updated: 0,
        skippedLocked: 0,
        usedFallback: true,
        message:
          "External benchmark refresh failed on both providers; bundled seed benchmarks remain active.",
        error: errorDetail || "Both benchmark providers failed"
      };
    }
  }

  const items = toUpsertItems(activeResult.entries);
  try {
    const upsertResponse = await upsertFn({
      token,
      action: "upsert_benchmarks",
      benchmarks: items
    });

    if (!upsertResponse.ok) {
      return {
        ok: false,
        provider: activeResult.provider,
        totalParsed: activeResult.totalParsed,
        matchedCount: activeResult.matchedCount,
        inserted: 0,
        updated: 0,
        skippedLocked: 0,
        usedFallback,
        message:
          upsertResponse.error ?? "Failed to upsert benchmark scores to Sheet.",
        error: upsertResponse.error ?? "Upsert failed"
      };
    }

    const inserted = upsertResponse.inserted ?? 0;
    const updated = upsertResponse.updated ?? 0;
    const skippedLocked = upsertResponse.skippedLocked ?? 0;

    return {
      ok: true,
      provider: activeResult.provider,
      totalParsed: activeResult.totalParsed,
      matchedCount: activeResult.matchedCount,
      inserted,
      updated,
      skippedLocked,
      usedFallback,
      message: `Refreshed ${activeResult.matchedCount} GPUs via ${activeResult.provider}${usedFallback ? " (fallback)" : ""} (+${inserted} new, ${updated} updated, ${skippedLocked} locked).`
    };
  } catch (err) {
    const errorMsg =
      err instanceof Error ? err.message : "Failed to upsert benchmarks";
    return {
      ok: false,
      provider: activeResult.provider,
      totalParsed: activeResult.totalParsed,
      matchedCount: activeResult.matchedCount,
      inserted: 0,
      updated: 0,
      skippedLocked: 0,
      usedFallback,
      message: errorMsg,
      error: errorMsg
    };
  }
}
