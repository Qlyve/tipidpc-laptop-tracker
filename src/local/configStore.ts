import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_SETTINGS } from "../shared/constants";
import type {
  BenchmarkSource,
  ExtensionSettings,
  SyncSummary
} from "../shared/types";

export const LOCAL_CONFIG_FILENAME = "config.local.json";
export const LOCAL_STATE_FILENAME = ".local-state.json";

interface LegacyNestedConfig {
  syncSettings?: {
    maxPagesPerSeller?: number;
    minDelayMs?: number;
    maxDelayMs?: number;
    benchmarkSource?: BenchmarkSource;
  };
}

interface LocalStateFile {
  lastSummary: SyncSummary | null;
}

export function normalizeSellerUsername(raw: string): string {
  let trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  const urlMatch = trimmed.match(/\/users\/([^/?#]+)\/items/i);
  if (urlMatch?.[1]) {
    try {
      trimmed = decodeURIComponent(urlMatch[1]).trim();
    } catch {
      trimmed = urlMatch[1].trim();
    }
  }
  return trimmed.replace(/^@+/, "");
}

export function normalizeSellerList(sellers: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of sellers) {
    const normalized = normalizeSellerUsername(raw);
    const key = normalized.toLowerCase();
    if (normalized && !seen.has(key)) {
      seen.add(key);
      result.push(normalized);
    }
  }
  return result;
}

export function getLocalConfigPath(baseDir = process.cwd()): string {
  return resolve(baseDir, LOCAL_CONFIG_FILENAME);
}

export function getLocalStatePath(baseDir = process.cwd()): string {
  return resolve(baseDir, LOCAL_STATE_FILENAME);
}

export function loadLocalSettings(baseDir = process.cwd()): ExtensionSettings {
  const configPath = getLocalConfigPath(baseDir);
  if (!existsSync(configPath)) {
    return {
      ...DEFAULT_SETTINGS,
      sellers: []
    };
  }

  try {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as Partial<
      ExtensionSettings
    > &
      LegacyNestedConfig;
    const nested = raw.syncSettings;
    const benchmarkSource: BenchmarkSource =
      raw.benchmarkSource === "passmark" ||
      nested?.benchmarkSource === "passmark"
        ? "passmark"
        : "notebookcheck";

    return {
      ...DEFAULT_SETTINGS,
      sellers: Array.isArray(raw.sellers)
        ? normalizeSellerList(raw.sellers.map((s) => String(s)))
        : [],
      syncSellersFromSheet:
        typeof raw.syncSellersFromSheet === "boolean"
          ? raw.syncSellersFromSheet
          : DEFAULT_SETTINGS.syncSellersFromSheet,
      appsScriptWebAppUrl:
        typeof raw.appsScriptWebAppUrl === "string"
          ? raw.appsScriptWebAppUrl.trim()
          : "",
      syncToken:
        typeof raw.syncToken === "string" ? raw.syncToken.trim() : "",
      spreadsheetUrl:
        typeof raw.spreadsheetUrl === "string" ? raw.spreadsheetUrl.trim() : "",
      maxPagesPerSeller:
        typeof raw.maxPagesPerSeller === "number" &&
        Number.isFinite(raw.maxPagesPerSeller)
          ? Math.max(1, Math.min(50, Math.round(raw.maxPagesPerSeller)))
          : typeof nested?.maxPagesPerSeller === "number"
            ? Math.max(1, Math.min(50, Math.round(nested.maxPagesPerSeller)))
            : DEFAULT_SETTINGS.maxPagesPerSeller,
      minDelayMs:
        typeof raw.minDelayMs === "number" && Number.isFinite(raw.minDelayMs)
          ? Math.max(0, Math.round(raw.minDelayMs))
          : typeof nested?.minDelayMs === "number"
            ? Math.max(0, Math.round(nested.minDelayMs))
            : DEFAULT_SETTINGS.minDelayMs,
      maxDelayMs:
        typeof raw.maxDelayMs === "number" && Number.isFinite(raw.maxDelayMs)
          ? Math.max(0, Math.round(raw.maxDelayMs))
          : typeof nested?.maxDelayMs === "number"
            ? Math.max(0, Math.round(nested.maxDelayMs))
            : DEFAULT_SETTINGS.maxDelayMs,
      skipAccessories:
        typeof raw.skipAccessories === "boolean"
          ? raw.skipAccessories
          : DEFAULT_SETTINGS.skipAccessories,
      minLaptopPricePhp:
        typeof raw.minLaptopPricePhp === "number" &&
        Number.isFinite(raw.minLaptopPricePhp)
          ? Math.max(0, Math.round(raw.minLaptopPricePhp))
          : DEFAULT_SETTINGS.minLaptopPricePhp,
      forceRefreshDetails:
        typeof raw.forceRefreshDetails === "boolean"
          ? raw.forceRefreshDetails
          : DEFAULT_SETTINGS.forceRefreshDetails,
      benchmarkSource
    };
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      sellers: []
    };
  }
}

export function saveLocalSettings(
  updates: Partial<ExtensionSettings>,
  baseDir = process.cwd()
): ExtensionSettings {
  const current = loadLocalSettings(baseDir);
  const next: ExtensionSettings = {
    ...current,
    ...updates,
    sellers: Array.isArray(updates.sellers)
      ? normalizeSellerList(updates.sellers)
      : [...current.sellers],
    appsScriptWebAppUrl:
      typeof updates.appsScriptWebAppUrl === "string"
        ? updates.appsScriptWebAppUrl.trim()
        : current.appsScriptWebAppUrl,
    syncToken:
      typeof updates.syncToken === "string"
        ? updates.syncToken.trim()
        : current.syncToken,
    spreadsheetUrl:
      typeof updates.spreadsheetUrl === "string"
        ? updates.spreadsheetUrl.trim()
        : current.spreadsheetUrl
  };

  if (next.minDelayMs > next.maxDelayMs) {
    next.maxDelayMs = next.minDelayMs;
  }

  writeFileSync(
    getLocalConfigPath(baseDir),
    `${JSON.stringify(next, null, 2)}\n`,
    "utf8"
  );
  return next;
}

export function loadLastSummary(baseDir = process.cwd()): SyncSummary | null {
  const statePath = getLocalStatePath(baseDir);
  if (!existsSync(statePath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      readFileSync(statePath, "utf8")
    ) as Partial<LocalStateFile>;
    return parsed.lastSummary ?? null;
  } catch {
    return null;
  }
}

export function saveLastSummary(
  summary: SyncSummary | null,
  baseDir = process.cwd()
): void {
  const state: LocalStateFile = { lastSummary: summary };
  writeFileSync(
    getLocalStatePath(baseDir),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8"
  );
}
