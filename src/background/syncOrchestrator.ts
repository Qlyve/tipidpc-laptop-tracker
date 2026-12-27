import { pushSeedBenchmarks } from "../benchmarks/benchmarkSync";
import { parseListingToParsedListing } from "../parser/laptopParser";
import { DEFAULT_SYNC_PROGRESS } from "../shared/constants";
import { computeListingHash } from "../shared/hash";
import { saveLastSyncSummary, saveSyncProgress } from "../shared/storage";
import type {
  ActiveTabExtractionPayload,
  BenchmarkRefreshResult,
  ExtensionSettings,
  ListingDetail,
  ListingStub,
  ParsedListing,
  SyncProgressEvent,
  SyncSummary,
  UpsertListingItem
} from "../shared/types";
import { buildSellerItemsUrl } from "../shared/url";
import { createPageFetcher, type PageFetcher } from "./pageFetcher";
import { createSheetsClient, type SheetsClient } from "./sheetsClient";

export type ParseListingFn = (
  stub: ListingStub,
  detail: ListingDetail | null,
  settings: ExtensionSettings
) => Promise<ParsedListing> | ParsedListing;

export type SeedBenchmarksFn = (
  settings: ExtensionSettings,
  sheetsClient: SheetsClient
) => Promise<BenchmarkRefreshResult>;

export interface SyncOrchestratorDeps {
  pageFetcher?: PageFetcher;
  sheetsClient?: SheetsClient;
  parseListingFn?: ParseListingFn;
  seedBenchmarksFn?: SeedBenchmarksFn;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
  nowFn?: () => Date;
  onProgress?: (progress: SyncProgressEvent) => Promise<void> | void;
  shouldCancel?: () => boolean;
  persistState?: boolean;
  checkpointBatchSize?: number;
}

export async function defaultParseListing(
  stub: ListingStub,
  detail: ListingDetail | null
): Promise<ParsedListing> {
  const input = detail
    ? {
        ...detail,
        seller: detail.seller || stub.seller,
        title: detail.title || stub.title,
        url: detail.url || stub.url,
        price_php: detail.price_php ?? stub.price_php
      }
    : stub;

  return parseListingToParsedListing(input, Boolean(detail));
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeJitteredDelayMs(
  settings: ExtensionSettings,
  randomFn: () => number
): number {
  const min = Math.max(0, settings.minDelayMs);
  const max = Math.max(min, settings.maxDelayMs);
  if (max === 0) {
    return 0;
  }
  return Math.round(min + randomFn() * (max - min));
}

function dedupeSellers(sellers: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of sellers) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function shouldSkipAsAccessory(
  parsed: ParsedListing,
  settings: ExtensionSettings
): boolean {
  if (!settings.skipAccessories) {
    return false;
  }
  if (!parsed.is_laptop_likely) {
    return true;
  }
  if (
    parsed.price_php !== null &&
    parsed.price_php < settings.minLaptopPricePhp
  ) {
    return true;
  }
  return false;
}

function toUpsertListingItem(parsed: ParsedListing): UpsertListingItem {
  return {
    listing_id: parsed.listing_id,
    seller: parsed.seller,
    title: parsed.title,
    price_php: parsed.price_php,
    url: parsed.url,
    meta_hash: parsed.meta_hash,
    brand: parsed.brand,
    model: parsed.model,
    cpu: parsed.cpu,
    gpu_parsed: parsed.gpu_parsed,
    ram_gb: parsed.ram_gb,
    storage_gb: parsed.storage_gb,
    condition: parsed.condition
  };
}

async function emitProgress(
  progress: SyncProgressEvent,
  deps: SyncOrchestratorDeps
): Promise<void> {
  if (deps.persistState !== false) {
    await saveSyncProgress(progress);
  }
  if (deps.onProgress) {
    await deps.onProgress(progress);
  }
}

export async function runFullSellerSync(
  settings: ExtensionSettings,
  deps: SyncOrchestratorDeps = {}
): Promise<SyncSummary> {
  const ownsFetcher = !deps.pageFetcher;
  const pageFetcher = deps.pageFetcher ?? createPageFetcher();
  const sheetsClient = deps.sheetsClient ?? createSheetsClient();
  const parseListingFn = deps.parseListingFn ?? defaultParseListing;
  const seedBenchmarksFn: SeedBenchmarksFn =
    deps.seedBenchmarksFn ??
    ((cfg, client) =>
      pushSeedBenchmarks({
        webAppUrl: cfg.appsScriptWebAppUrl,
        token: cfg.syncToken,
        upsertFn: (req) => client.upsertBenchmarks(cfg.appsScriptWebAppUrl, req)
      }));
  const sleepFn = deps.sleepFn ?? defaultSleep;
  const randomFn = deps.randomFn ?? Math.random;
  const nowFn = deps.nowFn ?? (() => new Date());
  const shouldCancel = deps.shouldCancel ?? (() => false);
  const checkpointBatchSize = Math.max(1, deps.checkpointBatchSize ?? 15);

  const startedAt = nowFn().toISOString();
  const syncedSellers: string[] = [];
  const failedSellers: Array<{ seller: string; reason: string }> = [];
  const seenIdsBySeller: Record<string, string[]> = {};
  const upsertItems: UpsertListingItem[] = [];

  let totalFound = 0;
  let detailsFetched = 0;
  let skippedAccessories = 0;
  let unchanged = 0;
  let inserted = 0;
  let updated = 0;
  let priceDrops = 0;
  let markedRemoved = 0;
  let cancelled = false;

  let checkpointInserted = 0;
  let checkpointUpdated = 0;
  let checkpointPriceDrops = 0;
  let checkpointFlushedCount = 0;
  let activePendingUpserts: UpsertListingItem[] = [];

  async function flushCheckpoint(
    items: UpsertListingItem[],
    progressContext?: {
      sellerIdx: number;
      totalSellers: number;
      seller: string;
      detailCompleted: number;
      detailTotal: number;
    }
  ): Promise<void> {
    if (items.length === 0) {
      return;
    }
    const batch = items.splice(0, items.length);
    if (progressContext) {
      await emitProgress(
        {
          inProgress: true,
          mode: "full_seller_sync",
          stage: "uploading",
          currentSellerIndex: progressContext.sellerIdx + 1,
          totalSellers: progressContext.totalSellers,
          currentSeller: progressContext.seller,
          detailCompleted: progressContext.detailCompleted,
          detailTotal: progressContext.detailTotal,
          message: `Saving checkpoint (${batch.length} laptops) for ${progressContext.seller}...`
        },
        deps
      );
    }

    const resp = await sheetsClient.upsertListings(
      settings.appsScriptWebAppUrl,
      {
        token: settings.syncToken,
        action: "upsert_listings",
        mode: "single_page_upsert",
        syncedAt: nowFn().toISOString(),
        syncedSellers: [],
        seenIdsBySeller: {},
        listings: batch
      }
    );

    if (!resp.ok) {
      // Restore items so a later upload or error handler can retry
      items.unshift(...batch);
      throw new Error(resp.error ?? "Apps Script checkpoint upsert failed");
    }

    checkpointFlushedCount += batch.length;
    if (resp.summary) {
      checkpointInserted += resp.summary.inserted;
      checkpointUpdated += resp.summary.updated;
      checkpointPriceDrops += resp.summary.priceDrops;
    }
  }

  try {
    if (!settings.appsScriptWebAppUrl.trim() || !settings.syncToken.trim()) {
      throw new Error(
        "Apps Script Web App URL and Sync Token must be configured in Options."
      );
    }

    await emitProgress(
      {
        ...DEFAULT_SYNC_PROGRESS,
        inProgress: true,
        mode: "full_seller_sync",
        stage: "fetching_index",
        message: "Fetching sheet index..."
      },
      deps
    );

    const index = await sheetsClient.fetchSheetIndex(
      settings.appsScriptWebAppUrl,
      settings.syncToken
    );
    if (!index.ok) {
      throw new Error(index.error ?? "Apps Script index request failed");
    }

    if (index.benchmarkCount === 0) {
      await emitProgress(
        {
          ...DEFAULT_SYNC_PROGRESS,
          inProgress: true,
          mode: "full_seller_sync",
          stage: "fetching_index",
          message: "Seeding initial GPU benchmarks..."
        },
        deps
      );
      await seedBenchmarksFn(settings, sheetsClient);
    }

    const sellers = dedupeSellers(
      settings.syncSellersFromSheet
        ? [...settings.sellers, ...(index.sellers ?? [])]
        : settings.sellers
    );

    const knownListings = index.knownListings ?? {};
    const maxPages = Math.max(1, settings.maxPagesPerSeller || 5);

    for (let sellerIdx = 0; sellerIdx < sellers.length; sellerIdx++) {
      const seller = sellers[sellerIdx];
      if (!seller) {
        continue;
      }

      if (shouldCancel()) {
        cancelled = true;
        break;
      }

      await emitProgress(
        {
          inProgress: true,
          mode: "full_seller_sync",
          stage: "crawling_seller",
          currentSellerIndex: sellerIdx + 1,
          totalSellers: sellers.length,
          currentSeller: seller,
          detailCompleted: 0,
          detailTotal: 0,
          message: `Seller ${sellerIdx + 1}/${sellers.length} (${seller}) — crawling listings...`
        },
        deps
      );

      const visitedUrls = new Set<string>();
      const sellerStubs: ListingStub[] = [];
      const sellerStubIds = new Set<string>();
      let currentUrl: string | null = buildSellerItemsUrl(seller);
      let pageCount = 0;
      let sellerFailed = false;
      let failureReason = "";

      while (currentUrl && pageCount < maxPages) {
        if (shouldCancel()) {
          cancelled = true;
          sellerFailed = true;
          failureReason = "Cancelled";
          break;
        }

        if (visitedUrls.has(currentUrl)) {
          break;
        }
        visitedUrls.add(currentUrl);
        pageCount++;

        if (pageCount > 1) {
          const delayMs = computeJitteredDelayMs(settings, randomFn);
          if (delayMs > 0) {
            await sleepFn(delayMs);
          }
          if (shouldCancel()) {
            cancelled = true;
            sellerFailed = true;
            failureReason = "Cancelled";
            break;
          }
        }

        try {
          const pageResult = await pageFetcher.fetchUserItemsPage(
            currentUrl,
            seller
          );
          if (
            pageCount === 1 &&
            pageResult.stubs.length === 0 &&
            !pageResult.hasEmptyState
          ) {
            throw new Error(
              `Seller "${seller}" page 1 returned 0 listings without an empty-state marker`
            );
          }

          for (const stub of pageResult.stubs) {
            if (!sellerStubIds.has(stub.listing_id)) {
              sellerStubIds.add(stub.listing_id);
              sellerStubs.push({
                ...stub,
                seller
              });
            }
          }

          currentUrl = pageResult.nextPageUrl;
        } catch (error) {
          sellerFailed = true;
          failureReason =
            error instanceof Error ? error.message : String(error);
          break;
        }
      }

      if (cancelled) {
        break;
      }

      if (sellerFailed) {
        failedSellers.push({ seller, reason: failureReason });
        continue;
      }

      const sellerSeenIds: string[] = [];
      const sellerPendingUpserts: UpsertListingItem[] = [];
      activePendingUpserts = sellerPendingUpserts;
      const detailQueue: ListingStub[] = [];
      let sellerUnchanged = 0;
      let sellerSkippedAccessories = 0;

      for (const stub of sellerStubs) {
        const known = knownListings[stub.listing_id];
        const exactHash = await computeListingHash(
          stub.title,
          stub.price_php,
          true
        );

        if (known && exactHash === known.meta_hash) {
          sellerSeenIds.push(stub.listing_id);
          sellerUnchanged++;
          continue;
        }

        if (known && !settings.forceRefreshDetails) {
          const priceOnlyProbeHash = await computeListingHash(
            stub.title,
            known.price_php,
            true
          );
          if (priceOnlyProbeHash === known.meta_hash) {
            sellerSeenIds.push(stub.listing_id);
            sellerPendingUpserts.push({
              listing_id: stub.listing_id,
              seller,
              title: stub.title,
              price_php: stub.price_php,
              url: stub.url,
              meta_hash: exactHash,
              priceOnly: true
            });
            continue;
          }
        }

        if (settings.skipAccessories) {
          if (
            stub.price_php !== null &&
            stub.price_php < settings.minLaptopPricePhp
          ) {
            sellerSkippedAccessories++;
            continue;
          }
          const stubPreview = await parseListingToParsedListing(stub, false);
          if (!stubPreview.is_laptop_likely) {
            sellerSkippedAccessories++;
            continue;
          }
        }

        detailQueue.push(stub);
      }

      let sellerCancelledDuringDetails = false;
      for (let dIdx = 0; dIdx < detailQueue.length; dIdx++) {
        if (shouldCancel()) {
          cancelled = true;
          sellerCancelledDuringDetails = true;
          break;
        }

        const stub = detailQueue[dIdx];
        if (!stub) {
          continue;
        }

        const delayMs = computeJitteredDelayMs(settings, randomFn);
        if (delayMs > 0) {
          await sleepFn(delayMs);
        }

        if (shouldCancel()) {
          cancelled = true;
          sellerCancelledDuringDetails = true;
          break;
        }

        await emitProgress(
          {
            inProgress: true,
            mode: "full_seller_sync",
            stage: "fetching_details",
            currentSellerIndex: sellerIdx + 1,
            totalSellers: sellers.length,
            currentSeller: seller,
            detailCompleted: dIdx,
            detailTotal: detailQueue.length,
            message: `Seller ${sellerIdx + 1}/${sellers.length} (${seller}) — fetching detail ${dIdx + 1}/${detailQueue.length}...`
          },
          deps
        );

        let detail: ListingDetail | null = null;
        try {
          detail = await pageFetcher.fetchItemDetailPage(stub.url, seller);
          detailsFetched++;
        } catch {
          // Fallback to stub-only parse with hasDetail=false so next sync retries detail fetch
          detail = null;
        }

        const normalizedDetail = detail ? { ...detail, seller } : null;
        const parsed = await parseListingFn(stub, normalizedDetail, settings);
        if (shouldSkipAsAccessory(parsed, settings)) {
          sellerSkippedAccessories++;
          continue;
        }

        sellerSeenIds.push(stub.listing_id);
        sellerPendingUpserts.push(toUpsertListingItem({ ...parsed, seller }));

        if (sellerPendingUpserts.length >= checkpointBatchSize) {
          await flushCheckpoint(sellerPendingUpserts, {
            sellerIdx,
            totalSellers: sellers.length,
            seller,
            detailCompleted: dIdx + 1,
            detailTotal: detailQueue.length
          });
        }
      }

      if (sellerCancelledDuringDetails || cancelled) {
        if (sellerPendingUpserts.length > 0) {
          await flushCheckpoint(sellerPendingUpserts);
        }
        activePendingUpserts = [];
        break;
      }

      syncedSellers.push(seller);
      seenIdsBySeller[seller] = sellerSeenIds;
      upsertItems.push(...sellerPendingUpserts);
      sellerPendingUpserts.length = 0;
      activePendingUpserts = [];
      totalFound += sellerStubs.length;
      unchanged += sellerUnchanged;
      skippedAccessories += sellerSkippedAccessories;
    }

    if (syncedSellers.length > 0 || upsertItems.length > 0) {
      await emitProgress(
        {
          inProgress: true,
          mode: "full_seller_sync",
          stage: "uploading",
          currentSellerIndex: sellers.length,
          totalSellers: sellers.length,
          detailCompleted: detailsFetched,
          detailTotal: detailsFetched,
          message: `Uploading ${upsertItems.length} listing update(s) to Google Sheets...`
        },
        deps
      );

      const syncedAt = nowFn().toISOString();
      const upsertResp = await sheetsClient.upsertListings(
        settings.appsScriptWebAppUrl,
        {
          token: settings.syncToken,
          action: "upsert_listings",
          mode: "full_seller_sync",
          syncedAt,
          syncedSellers,
          seenIdsBySeller,
          listings: upsertItems
        }
      );

      if (!upsertResp.ok) {
        throw new Error(
          upsertResp.error ?? "Apps Script upsert_listings failed"
        );
      }

      if (upsertResp.summary) {
        inserted = checkpointInserted + upsertResp.summary.inserted;
        updated = checkpointUpdated + upsertResp.summary.updated;
        priceDrops = checkpointPriceDrops + upsertResp.summary.priceDrops;
        markedRemoved = upsertResp.summary.markedRemoved;
        unchanged = Math.max(
          0,
          upsertResp.summary.unchanged - checkpointFlushedCount
        );
      }
    } else if (checkpointFlushedCount > 0) {
      inserted = checkpointInserted;
      updated = checkpointUpdated;
      priceDrops = checkpointPriceDrops;
    }

    const finishedAt = nowFn().toISOString();
    const summary: SyncSummary = {
      mode: "full_seller_sync",
      startedAt,
      finishedAt,
      syncedSellers,
      failedSellers,
      totalFound,
      detailsFetched,
      skippedAccessories,
      inserted,
      updated,
      priceDrops,
      markedRemoved,
      unchanged,
      cancelled
    };

    if (deps.persistState !== false) {
      await saveLastSyncSummary(summary);
    }

    await emitProgress(
      {
        inProgress: false,
        mode: "full_seller_sync",
        stage: cancelled ? "cancelled" : "completed",
        currentSellerIndex: sellers.length,
        totalSellers: sellers.length,
        detailCompleted: detailsFetched,
        detailTotal: detailsFetched,
        message: cancelled
          ? "Sync cancelled."
          : `Sync complete: +${inserted} new, ${updated} updated, ${priceDrops} price drop(s).`
      },
      deps
    );

    return summary;
  } catch (error) {
    const remainingForBestEffort = [...upsertItems, ...activePendingUpserts];
    if (remainingForBestEffort.length > 0) {
      try {
        await flushCheckpoint(remainingForBestEffort);
      } catch {
        // Best-effort checkpoint flush must never mask the primary sync error
      }
    }
    inserted = checkpointInserted;
    updated = checkpointUpdated;
    priceDrops = checkpointPriceDrops;

    const errorMessage =
      error instanceof Error ? error.message : String(error);
    const finishedAt = nowFn().toISOString();
    const summary: SyncSummary = {
      mode: "full_seller_sync",
      startedAt,
      finishedAt,
      syncedSellers,
      failedSellers,
      totalFound,
      detailsFetched,
      skippedAccessories,
      inserted,
      updated,
      priceDrops,
      markedRemoved,
      unchanged,
      cancelled,
      error: errorMessage
    };

    if (deps.persistState !== false) {
      await saveLastSyncSummary(summary);
    }

    await emitProgress(
      {
        ...DEFAULT_SYNC_PROGRESS,
        inProgress: false,
        mode: "full_seller_sync",
        stage: "error",
        message: errorMessage
      },
      deps
    );

    return summary;
  } finally {
    if (ownsFetcher) {
      await pageFetcher.close();
    }
  }
}

export async function runSinglePageUpsert(
  payload: ActiveTabExtractionPayload,
  settings: ExtensionSettings,
  deps: SyncOrchestratorDeps = {}
): Promise<SyncSummary> {
  const sheetsClient = deps.sheetsClient ?? createSheetsClient();
  const parseListingFn = deps.parseListingFn ?? defaultParseListing;
  const nowFn = deps.nowFn ?? (() => new Date());
  const startedAt = nowFn().toISOString();

  if (!settings.appsScriptWebAppUrl.trim() || !settings.syncToken.trim()) {
    throw new Error(
      "Apps Script Web App URL and Sync Token must be configured in Options."
    );
  }

  if (payload.pageType === "unsupported") {
    throw new Error("Current page is not a supported TipidPC listing page.");
  }

  const upsertItems: UpsertListingItem[] = [];
  let totalFound = 0;
  let skippedAccessories = 0;

  if (payload.pageType === "item_detail" && payload.details.length > 0) {
    totalFound = payload.details.length;
    for (const detail of payload.details) {
      const stub: ListingStub = {
        listing_id: detail.listing_id,
        seller: detail.seller,
        title: detail.title,
        price_php: detail.price_php,
        url: detail.url,
        ...(detail.posted_or_updated_text
          ? { posted_or_updated_text: detail.posted_or_updated_text }
          : {})
      };
      const parsed = await parseListingFn(stub, detail, settings);
      if (shouldSkipAsAccessory(parsed, settings)) {
        skippedAccessories++;
        continue;
      }
      upsertItems.push(toUpsertListingItem(parsed));
    }
  } else {
    const detailsById = new Map(
      payload.details.map((d) => [d.listing_id, d])
    );
    totalFound = payload.stubs.length;
    for (const stub of payload.stubs) {
      const detail = detailsById.get(stub.listing_id) ?? null;
      const parsed = await parseListingFn(stub, detail, settings);
      if (shouldSkipAsAccessory(parsed, settings)) {
        skippedAccessories++;
        continue;
      }
      upsertItems.push(toUpsertListingItem(parsed));
    }
  }

  let inserted = 0;
  let updated = 0;
  let priceDrops = 0;
  let unchanged = 0;

  if (upsertItems.length > 0) {
    const syncedAt = nowFn().toISOString();
    const response = await sheetsClient.upsertListings(
      settings.appsScriptWebAppUrl,
      {
        token: settings.syncToken,
        action: "upsert_listings",
        mode: "single_page_upsert",
        syncedAt,
        syncedSellers: [],
        seenIdsBySeller: {},
        listings: upsertItems
      }
    );

    if (!response.ok) {
      throw new Error(response.error ?? "Apps Script upsert_listings failed");
    }

    if (response.summary) {
      inserted = response.summary.inserted;
      updated = response.summary.updated;
      priceDrops = response.summary.priceDrops;
      unchanged = response.summary.unchanged;
    }
  }

  const summary: SyncSummary = {
    mode: "single_page_upsert",
    startedAt,
    finishedAt: nowFn().toISOString(),
    syncedSellers: [],
    failedSellers: [],
    totalFound,
    detailsFetched: payload.pageType === "item_detail" ? payload.details.length : 0,
    skippedAccessories,
    inserted,
    updated,
    priceDrops,
    markedRemoved: 0,
    unchanged,
    cancelled: false
  };

  if (deps.persistState !== false) {
    await saveLastSyncSummary(summary);
  }

  return summary;
}
