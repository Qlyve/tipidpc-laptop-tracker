export type ListingStatus = "Active" | "Removed";

export type ListingCondition =
  | "Brand New"
  | "Open Box"
  | "Used"
  | "Defective"
  | "Unknown";

export type GpuClass = "dGPU" | "iGPU";

export type GpuTier = "S" | "A" | "B" | "C" | "D" | "iGPU";

export type BenchmarkSource = "notebookcheck" | "passmark";

export type BenchmarkOrigin = "seed" | "notebookcheck" | "passmark" | "manual";

export type SyncMode = "full_seller_sync" | "single_page_upsert";

export interface ListingStub {
  listing_id: string;
  seller: string;
  title: string;
  price_php: number | null;
  url: string;
  posted_or_updated_text?: string;
}

export interface ListingDetail {
  listing_id: string;
  seller: string;
  title: string;
  price_php: number | null;
  url: string;
  description: string;
  condition_raw?: string;
  location?: string;
  posted_or_updated_text?: string;
}

export interface LaptopSpecs {
  price_php: number | null;
  brand: string;
  model: string;
  cpu: string;
  gpu_raw: string;
  gpu_parsed: string;
  ram_gb: number | null;
  storage_gb: number | null;
  condition: ListingCondition;
  is_laptop_likely: boolean;
  accessory_reason?: string;
}

export interface ParsedListing {
  listing_id: string;
  seller: string;
  title: string;
  price_php: number | null;
  url: string;
  brand: string;
  model: string;
  cpu: string;
  gpu_parsed: string;
  ram_gb: number | null;
  storage_gb: number | null;
  condition: ListingCondition;
  is_laptop_likely: boolean;
  meta_hash: string;
}

export interface GpuBenchmarkEntry {
  gpu_key: string;
  display_name: string;
  benchmark_score: number;
  gpu_class: GpuClass;
  vram_gb: number | "Shared";
  tier: GpuTier;
  source: BenchmarkOrigin;
  lock_manual?: boolean;
  last_updated?: string;
  aliases?: string[];
}

export interface BenchmarkRefreshResult {
  ok: boolean;
  provider: BenchmarkSource | "seed";
  totalParsed: number;
  matchedCount: number;
  inserted: number;
  updated: number;
  skippedLocked: number;
  usedFallback: boolean;
  message: string;
  error?: string;
}

export type SyncStage =
  | "idle"
  | "fetching_index"
  | "crawling_seller"
  | "fetching_details"
  | "parsing"
  | "uploading"
  | "completed"
  | "cancelled"
  | "error";

export interface SyncProgressEvent {
  inProgress: boolean;
  mode: SyncMode | null;
  stage: SyncStage;
  currentSellerIndex: number;
  totalSellers: number;
  currentSeller?: string;
  detailCompleted: number;
  detailTotal: number;
  message: string;
}

export interface SyncSummary {
  mode: SyncMode;
  startedAt: string;
  finishedAt: string;
  syncedSellers: string[];
  failedSellers: Array<{ seller: string; reason: string }>;
  totalFound: number;
  detailsFetched: number;
  skippedAccessories: number;
  inserted: number;
  updated: number;
  priceDrops: number;
  markedRemoved: number;
  unchanged: number;
  cancelled: boolean;
  error?: string;
}

export interface ExtensionSettings {
  sellers: string[];
  syncSellersFromSheet: boolean;
  appsScriptWebAppUrl: string;
  syncToken: string;
  spreadsheetUrl: string;
  maxPagesPerSeller: number;
  minDelayMs: number;
  maxDelayMs: number;
  skipAccessories: boolean;
  minLaptopPricePhp: number;
  forceRefreshDetails: boolean;
  benchmarkSource: BenchmarkSource;
}

export interface KnownListingRecord {
  seller: string;
  price_php: number | null;
  meta_hash: string;
  status: ListingStatus;
}

export interface SheetIndexResponse {
  ok: boolean;
  sellers: string[];
  config: {
    skipAccessories: boolean;
    minLaptopPricePhp: number;
    benchmarkSource: BenchmarkSource;
  };
  knownListings: Record<string, KnownListingRecord>;
  benchmarkCount?: number;
  error?: string;
}

export interface UpsertListingItem {
  listing_id: string;
  seller: string;
  title: string;
  price_php: number | null;
  url: string;
  meta_hash: string;
  priceOnly?: boolean;
  brand?: string;
  model?: string;
  cpu?: string;
  gpu_parsed?: string;
  ram_gb?: number | null;
  storage_gb?: number | null;
  condition?: ListingCondition;
}

export interface UpsertListingsRequest {
  token: string;
  action: "upsert_listings";
  mode: SyncMode;
  syncedAt: string;
  syncedSellers: string[];
  seenIdsBySeller: Record<string, string[]>;
  listings: UpsertListingItem[];
}

export interface UpsertListingsSummary {
  inserted: number;
  updated: number;
  priceDrops: number;
  markedRemoved: number;
  unchanged: number;
}

export interface UpsertListingsResponse {
  ok: boolean;
  summary?: UpsertListingsSummary;
  error?: string;
}

export interface UpsertBenchmarkItem {
  gpu_key: string;
  display_name: string;
  benchmark_score: number;
  gpu_class: GpuClass;
  vram_gb: number | "Shared";
  tier: GpuTier;
  source: BenchmarkOrigin;
}

export interface UpsertBenchmarksRequest {
  token: string;
  action: "upsert_benchmarks";
  benchmarks: UpsertBenchmarkItem[];
}

export interface UpsertBenchmarksResponse {
  ok: boolean;
  inserted?: number;
  updated?: number;
  skippedLocked?: number;
  error?: string;
}

export interface ActiveTabExtractionPayload {
  pageType: "user_items" | "item_detail" | "search" | "unsupported";
  url: string;
  stubs: ListingStub[];
  details: ListingDetail[];
}

export type OffscreenParseRequest =
  | {
      type: "PARSE_HTML_IN_OFFSCREEN";
      html: string;
      pageType: "user_items";
      url: string;
      seller: string;
    }
  | {
      type: "PARSE_HTML_IN_OFFSCREEN";
      html: string;
      pageType: "item_detail";
      url: string;
      seller?: string;
    };

export type OffscreenParseResponse =
  | {
      ok: true;
      pageType: "user_items";
      stubs: ListingStub[];
      nextPageUrl: string | null;
      hasEmptyState: boolean;
    }
  | {
      ok: true;
      pageType: "item_detail";
      detail: ListingDetail;
    }
  | {
      ok: false;
      error: string;
    };

export type RuntimeMessage =
  | { type: "START_FULL_SYNC" }
  | { type: "CANCEL_SYNC" }
  | { type: "EXTRACT_CURRENT_PAGE"; tabId?: number }
  | { type: "GET_SYNC_STATUS" }
  | {
      type: "TEST_CONNECTION";
      settings?: Partial<
        Pick<ExtensionSettings, "appsScriptWebAppUrl" | "syncToken">
      >;
    }
  | { type: "REFRESH_BENCHMARKS"; provider?: BenchmarkSource }
  | { type: "SEED_BENCHMARKS" }
  | { type: "SYNC_PROGRESS"; payload: SyncProgressEvent }
  | { type: "EXTRACT_ACTIVE_TAB_DOM" }
  | OffscreenParseRequest;

export interface StartSyncResponse {
  ok: boolean;
  started?: boolean;
  error?: string;
}

export interface CancelSyncResponse {
  ok: boolean;
  cancelled: boolean;
}

export interface GetSyncStatusResponse {
  ok: boolean;
  progress: SyncProgressEvent;
  lastSummary: SyncSummary | null;
}

export interface ExtractPageResponse {
  ok: boolean;
  summary?: SyncSummary;
  error?: string;
}

export interface RuntimeMessageResponseMap {
  START_FULL_SYNC: StartSyncResponse;
  CANCEL_SYNC: CancelSyncResponse;
  EXTRACT_CURRENT_PAGE: ExtractPageResponse;
  GET_SYNC_STATUS: GetSyncStatusResponse;
  TEST_CONNECTION: SheetIndexResponse;
  REFRESH_BENCHMARKS: BenchmarkRefreshResult;
  SEED_BENCHMARKS: BenchmarkRefreshResult;
  EXTRACT_ACTIVE_TAB_DOM: ActiveTabExtractionPayload;
  PARSE_HTML_IN_OFFSCREEN: OffscreenParseResponse;
}
