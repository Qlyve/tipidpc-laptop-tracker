import {
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_PROGRESS,
  STORAGE_KEYS
} from "./constants";
import type {
  ExtensionSettings,
  SyncProgressEvent,
  SyncSummary
} from "./types";

const memoryFallbackStore = new Map<string, unknown>();

function hasChromeStorage(): boolean {
  return (
    typeof globalThis.chrome !== "undefined" &&
    Boolean(globalThis.chrome.storage?.local)
  );
}

async function readLocal<T>(key: string): Promise<T | undefined> {
  if (hasChromeStorage()) {
    const result = await globalThis.chrome.storage.local.get(key);
    return result[key] as T | undefined;
  }
  return memoryFallbackStore.get(key) as T | undefined;
}

async function writeLocal(key: string, value: unknown): Promise<void> {
  if (hasChromeStorage()) {
    await globalThis.chrome.storage.local.set({ [key]: value });
    return;
  }
  memoryFallbackStore.set(key, value);
}

export function clearMemoryStorageFallback(): void {
  memoryFallbackStore.clear();
}

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await readLocal<Partial<ExtensionSettings>>(
    STORAGE_KEYS.SETTINGS
  );
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    sellers: Array.isArray(stored?.sellers) ? [...stored.sellers] : []
  };
}

export async function saveSettings(
  updates: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    ...updates,
    sellers: Array.isArray(updates.sellers)
      ? [...updates.sellers]
      : [...current.sellers]
  };
  await writeLocal(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export async function getLastSyncSummary(): Promise<SyncSummary | null> {
  const stored = await readLocal<SyncSummary | null>(
    STORAGE_KEYS.LAST_SYNC_SUMMARY
  );
  return stored ?? null;
}

export async function saveLastSyncSummary(
  summary: SyncSummary | null
): Promise<void> {
  await writeLocal(STORAGE_KEYS.LAST_SYNC_SUMMARY, summary);
}

export async function getSyncProgress(): Promise<SyncProgressEvent> {
  const stored = await readLocal<SyncProgressEvent>(STORAGE_KEYS.SYNC_PROGRESS);
  if (!stored) {
    return { ...DEFAULT_SYNC_PROGRESS };
  }
  return {
    ...DEFAULT_SYNC_PROGRESS,
    ...stored
  };
}

export async function saveSyncProgress(
  progress: SyncProgressEvent
): Promise<void> {
  await writeLocal(STORAGE_KEYS.SYNC_PROGRESS, progress);
}
