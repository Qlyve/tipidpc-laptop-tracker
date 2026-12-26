import type { ExtensionSettings, SyncProgressEvent } from "./types";

export const TIPIDPC_BASE_URL = "https://tipidpc.com";

export const TIPIDPC_ALLOWED_HOSTS = [
  "tipidpc.com",
  "www.tipidpc.com"
] as const;

export const DEFAULT_MIN_DELAY_MS = 1500;
export const DEFAULT_MAX_DELAY_MS = 2500;
export const DEFAULT_MAX_PAGES_PER_SELLER = 5;
export const DEFAULT_MIN_LAPTOP_PRICE_PHP = 5000;

export const STORAGE_KEYS = {
  SETTINGS: "settings",
  LAST_SYNC_SUMMARY: "lastSyncSummary",
  SYNC_PROGRESS: "syncProgress"
} as const;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  sellers: [],
  syncSellersFromSheet: false,
  appsScriptWebAppUrl: "",
  syncToken: "",
  spreadsheetUrl: "",
  maxPagesPerSeller: DEFAULT_MAX_PAGES_PER_SELLER,
  minDelayMs: DEFAULT_MIN_DELAY_MS,
  maxDelayMs: DEFAULT_MAX_DELAY_MS,
  skipAccessories: true,
  minLaptopPricePhp: DEFAULT_MIN_LAPTOP_PRICE_PHP,
  forceRefreshDetails: false,
  benchmarkSource: "notebookcheck"
};

export const DEFAULT_SYNC_PROGRESS: SyncProgressEvent = {
  inProgress: false,
  mode: null,
  stage: "idle",
  currentSellerIndex: 0,
  totalSellers: 0,
  detailCompleted: 0,
  detailTotal: 0,
  message: "Idle"
};
