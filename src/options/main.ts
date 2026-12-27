import { DEFAULT_SETTINGS } from "../shared/constants";
import { ensureHostPermissions, SHEETS_HOST_ORIGINS } from "../shared/permissions";
import { getSettings, saveSettings } from "../shared/storage";
import type {
  BenchmarkSource,
  ExtensionSettings,
  RuntimeMessage,
  RuntimeMessageResponseMap
} from "../shared/types";

type StatusTone = "info" | "success" | "warn" | "error";

const els = {
  form: document.getElementById("optionsForm") as HTMLFormElement,
  saveTopBtn: document.getElementById("saveTopBtn") as HTMLButtonElement,
  saveBottomBtn: document.getElementById("saveBottomBtn") as HTMLButtonElement,
  resetDefaultsBtn: document.getElementById("resetDefaultsBtn") as HTMLButtonElement,
  globalBanner: document.getElementById("globalBanner") as HTMLDivElement,
  sellerCountBadge: document.getElementById("sellerCountBadge") as HTMLSpanElement,
  sellerInput: document.getElementById("sellerInput") as HTMLInputElement,
  addSellerBtn: document.getElementById("addSellerBtn") as HTMLButtonElement,
  sellerList: document.getElementById("sellerList") as HTMLDivElement,
  syncSellersFromSheet: document.getElementById("syncSellersFromSheet") as HTMLInputElement,
  appsScriptWebAppUrl: document.getElementById("appsScriptWebAppUrl") as HTMLInputElement,
  syncToken: document.getElementById("syncToken") as HTMLInputElement,
  toggleTokenBtn: document.getElementById("toggleTokenBtn") as HTMLButtonElement,
  spreadsheetUrl: document.getElementById("spreadsheetUrl") as HTMLInputElement,
  testConnectionBtn: document.getElementById("testConnectionBtn") as HTMLButtonElement,
  connectionStatus: document.getElementById("connectionStatus") as HTMLDivElement,
  minDelayMs: document.getElementById("minDelayMs") as HTMLInputElement,
  maxDelayMs: document.getElementById("maxDelayMs") as HTMLInputElement,
  maxPagesPerSeller: document.getElementById("maxPagesPerSeller") as HTMLInputElement,
  minLaptopPricePhp: document.getElementById("minLaptopPricePhp") as HTMLInputElement,
  skipAccessories: document.getElementById("skipAccessories") as HTMLInputElement,
  forceRefreshDetails: document.getElementById("forceRefreshDetails") as HTMLInputElement,
  benchmarkSource: document.getElementById("benchmarkSource") as HTMLSelectElement,
  seedBenchmarksBtn: document.getElementById("seedBenchmarksBtn") as HTMLButtonElement,
  seedStatus: document.getElementById("seedStatus") as HTMLDivElement,
  includeTokenInExport: document.getElementById("includeTokenInExport") as HTMLInputElement,
  exportBtn: document.getElementById("exportBtn") as HTMLButtonElement,
  importBtn: document.getElementById("importBtn") as HTMLButtonElement,
  importFileInput: document.getElementById("importFileInput") as HTMLInputElement
};

let sellersState: string[] = [];

async function sendRuntimeMessage<
  K extends keyof RuntimeMessageResponseMap
>(
  message: Extract<RuntimeMessage, { type: K }>
): Promise<RuntimeMessageResponseMap[K]> {
  return (await chrome.runtime.sendMessage(
    message
  )) as RuntimeMessageResponseMap[K];
}

function showGlobalBanner(message: string, tone: StatusTone): void {
  els.globalBanner.textContent = message;
  els.globalBanner.className = `banner banner-${tone}`;
}

function setInlineStatus(
  el: HTMLElement,
  message: string,
  tone: StatusTone
): void {
  el.textContent = message;
  el.className = `inline-status status-${tone}`;
}

function clearInlineStatus(el: HTMLElement): void {
  el.textContent = "";
  el.className = "inline-status hidden";
}

function normalizeSellerUsername(raw: string): string {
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

function addSellersFromInput(rawInput: string): number {
  const parts = rawInput
    .split(/[\s,;]+/)
    .map((part) => normalizeSellerUsername(part))
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return 0;
  }

  const existingLower = new Set(sellersState.map((s) => s.toLowerCase()));
  let added = 0;

  for (const candidate of parts) {
    const key = candidate.toLowerCase();
    if (!existingLower.has(key)) {
      existingLower.add(key);
      sellersState.push(candidate);
      added++;
    }
  }

  if (added > 0) {
    renderSellers();
  }
  return added;
}

function renderSellers(): void {
  const count = sellersState.length;
  els.sellerCountBadge.textContent =
    count === 1 ? "1 seller" : `${count} sellers`;
  els.sellerList.innerHTML = "";

  if (count === 0) {
    const empty = document.createElement("span");
    empty.className = "seller-empty";
    empty.textContent = "No local sellers added yet.";
    els.sellerList.appendChild(empty);
    return;
  }

  sellersState.forEach((seller, index) => {
    const chip = document.createElement("span");
    chip.className = "chip";

    const label = document.createElement("span");
    label.textContent = seller;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "chip-remove";
    removeBtn.textContent = "×";
    removeBtn.title = `Remove ${seller}`;
    removeBtn.setAttribute("aria-label", `Remove ${seller}`);
    removeBtn.addEventListener("click", () => {
      sellersState.splice(index, 1);
      renderSellers();
    });

    chip.append(label, removeBtn);
    els.sellerList.appendChild(chip);
  });
}

function applySettingsToForm(settings: ExtensionSettings): void {
  sellersState = [...settings.sellers];
  renderSellers();

  els.syncSellersFromSheet.checked = settings.syncSellersFromSheet;
  els.appsScriptWebAppUrl.value = settings.appsScriptWebAppUrl;
  els.syncToken.value = settings.syncToken;
  els.spreadsheetUrl.value = settings.spreadsheetUrl;
  els.minDelayMs.value = String(settings.minDelayMs);
  els.maxDelayMs.value = String(settings.maxDelayMs);
  els.maxPagesPerSeller.value = String(settings.maxPagesPerSeller);
  els.minLaptopPricePhp.value = String(settings.minLaptopPricePhp);
  els.skipAccessories.checked = settings.skipAccessories;
  els.forceRefreshDetails.checked = settings.forceRefreshDetails;
  els.benchmarkSource.value = settings.benchmarkSource;
}

function parseIntField(
  input: HTMLInputElement,
  fallback: number,
  minValue: number
): number {
  const parsed = Number.parseInt(input.value, 10);
  if (Number.isNaN(parsed) || parsed < minValue) {
    return fallback;
  }
  return parsed;
}

function readSettingsFromForm(): {
  settings: ExtensionSettings;
  validationError?: string;
} {
  const minDelayMs = parseIntField(
    els.minDelayMs,
    DEFAULT_SETTINGS.minDelayMs,
    250
  );
  const maxDelayMs = parseIntField(
    els.maxDelayMs,
    DEFAULT_SETTINGS.maxDelayMs,
    250
  );
  if (minDelayMs > maxDelayMs) {
    return {
      settings: DEFAULT_SETTINGS,
      validationError:
        "Min Delay (ms) must be less than or equal to Max Delay (ms)."
    };
  }

  const maxPagesPerSeller = Math.min(
    50,
    parseIntField(els.maxPagesPerSeller, DEFAULT_SETTINGS.maxPagesPerSeller, 1)
  );
  const minLaptopPricePhp = parseIntField(
    els.minLaptopPricePhp,
    DEFAULT_SETTINGS.minLaptopPricePhp,
    0
  );

  const webAppUrl = els.appsScriptWebAppUrl.value.trim();
  if (webAppUrl) {
    try {
      const parsed = new URL(webAppUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return {
          settings: DEFAULT_SETTINGS,
          validationError:
            "Apps Script Web App URL must start with https:// or http://."
        };
      }
    } catch {
      return {
        settings: DEFAULT_SETTINGS,
        validationError: "Apps Script Web App URL is not a valid URL."
      };
    }
  }

  const sheetUrl = els.spreadsheetUrl.value.trim();
  if (sheetUrl) {
    try {
      const parsed = new URL(sheetUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return {
          settings: DEFAULT_SETTINGS,
          validationError:
            "Google Spreadsheet URL must start with https:// or http://."
        };
      }
    } catch {
      return {
        settings: DEFAULT_SETTINGS,
        validationError: "Google Spreadsheet URL is not a valid URL."
      };
    }
  }

  const benchmarkSource: BenchmarkSource =
    els.benchmarkSource.value === "passmark" ? "passmark" : "notebookcheck";

  return {
    settings: {
      sellers: [...sellersState],
      syncSellersFromSheet: els.syncSellersFromSheet.checked,
      appsScriptWebAppUrl: webAppUrl,
      syncToken: els.syncToken.value.trim(),
      spreadsheetUrl: sheetUrl,
      maxPagesPerSeller,
      minDelayMs,
      maxDelayMs,
      skipAccessories: els.skipAccessories.checked,
      minLaptopPricePhp,
      forceRefreshDetails: els.forceRefreshDetails.checked,
      benchmarkSource
    }
  };
}

async function handleSave(): Promise<void> {
  // Commit any pending typed seller before saving
  if (els.sellerInput.value.trim()) {
    addSellersFromInput(els.sellerInput.value);
    els.sellerInput.value = "";
  }

  const { settings, validationError } = readSettingsFromForm();
  if (validationError) {
    showGlobalBanner(validationError, "error");
    return;
  }

  const saved = await saveSettings(settings);
  applySettingsToForm(saved);
  showGlobalBanner("Settings saved.", "success");
}

async function handleTestConnection(): Promise<void> {
  const appsScriptWebAppUrl = els.appsScriptWebAppUrl.value.trim();
  const syncToken = els.syncToken.value.trim();

  if (!appsScriptWebAppUrl || !syncToken) {
    setInlineStatus(
      els.connectionStatus,
      "Enter both Apps Script Web App URL and Sync Token to test.",
      "warn"
    );
    return;
  }

  const granted = await ensureHostPermissions(SHEETS_HOST_ORIGINS);
  if (!granted) {
    setInlineStatus(
      els.connectionStatus,
      "Permission to access Google Apps Script is required.",
      "warn"
    );
    return;
  }

  els.testConnectionBtn.disabled = true;
  setInlineStatus(els.connectionStatus, "Testing connection...", "info");

  try {
    const result = await sendRuntimeMessage<"TEST_CONNECTION">({
      type: "TEST_CONNECTION",
      settings: { appsScriptWebAppUrl, syncToken }
    });

    if (!result?.ok) {
      setInlineStatus(
        els.connectionStatus,
        result?.error || "Connection failed.",
        "error"
      );
      return;
    }

    const sellerCount = result.sellers.length;
    const knownCount = Object.keys(result.knownListings ?? {}).length;
    const benchSuffix =
      typeof result.benchmarkCount === "number"
        ? `, ${result.benchmarkCount} GPU benchmarks`
        : "";

    setInlineStatus(
      els.connectionStatus,
      `Connected! Sheet Config: ${sellerCount} seller${sellerCount === 1 ? "" : "s"}, ${knownCount} known listing${knownCount === 1 ? "" : "s"}${benchSuffix}.`,
      "success"
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    setInlineStatus(els.connectionStatus, `Connection error: ${msg}`, "error");
  } finally {
    els.testConnectionBtn.disabled = false;
  }
}

async function handleSeedBenchmarks(): Promise<void> {
  clearInlineStatus(els.seedStatus);
  const { settings, validationError } = readSettingsFromForm();
  if (validationError) {
    setInlineStatus(els.seedStatus, validationError, "error");
    return;
  }

  if (!settings.appsScriptWebAppUrl || !settings.syncToken) {
    setInlineStatus(
      els.seedStatus,
      "Configure & save Apps Script Web App URL and Sync Token first.",
      "warn"
    );
    return;
  }

  const granted = await ensureHostPermissions(SHEETS_HOST_ORIGINS);
  if (!granted) {
    setInlineStatus(
      els.seedStatus,
      "Permission to access Google Apps Script is required.",
      "warn"
    );
    return;
  }

  await saveSettings(settings);
  els.seedBenchmarksBtn.disabled = true;
  setInlineStatus(
    els.seedStatus,
    "Seeding default mobile GPUs to Google Sheet...",
    "info"
  );

  try {
    const result = await sendRuntimeMessage<"SEED_BENCHMARKS">({
      type: "SEED_BENCHMARKS"
    });
    if (!result?.ok) {
      setInlineStatus(
        els.seedStatus,
        result?.error || result?.message || "Failed to seed GPU benchmarks.",
        "error"
      );
      return;
    }
    setInlineStatus(
      els.seedStatus,
      result.message ||
        `Seeded GPUs: ${result.inserted} inserted, ${result.updated} updated (${result.skippedLocked} locked).`,
      "success"
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    setInlineStatus(els.seedStatus, `Seed failed: ${msg}`, "error");
  } finally {
    els.seedBenchmarksBtn.disabled = false;
  }
}

function handleExportJson(): void {
  const { settings, validationError } = readSettingsFromForm();
  if (validationError) {
    showGlobalBanner(validationError, "error");
    return;
  }

  const includeToken = els.includeTokenInExport.checked;
  const exportPayload: Partial<ExtensionSettings> = {
    sellers: settings.sellers,
    syncSellersFromSheet: settings.syncSellersFromSheet,
    appsScriptWebAppUrl: settings.appsScriptWebAppUrl,
    spreadsheetUrl: settings.spreadsheetUrl,
    maxPagesPerSeller: settings.maxPagesPerSeller,
    minDelayMs: settings.minDelayMs,
    maxDelayMs: settings.maxDelayMs,
    skipAccessories: settings.skipAccessories,
    minLaptopPricePhp: settings.minLaptopPricePhp,
    forceRefreshDetails: settings.forceRefreshDetails,
    benchmarkSource: settings.benchmarkSource
  };

  if (includeToken) {
    exportPayload.syncToken = settings.syncToken;
  }

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "tipidpc-tracker-settings.json";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);

  showGlobalBanner(
    includeToken
      ? "Settings exported (Sync Token included)."
      : "Settings exported (Sync Token excluded).",
    "info"
  );
}

function coerceImportedSettings(
  raw: unknown,
  current: ExtensionSettings
): ExtensionSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("JSON root must be an object.");
  }

  const obj = raw as Record<string, unknown>;
  let sellers = current.sellers;
  if (Array.isArray(obj.sellers)) {
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const item of obj.sellers) {
      if (typeof item !== "string") continue;
      const normalized = normalizeSellerUsername(item);
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(normalized);
      }
    }
    sellers = deduped;
  }

  const minDelayMs =
    typeof obj.minDelayMs === "number" && obj.minDelayMs >= 250
      ? Math.round(obj.minDelayMs)
      : current.minDelayMs;
  const maxDelayMs =
    typeof obj.maxDelayMs === "number" && obj.maxDelayMs >= minDelayMs
      ? Math.round(obj.maxDelayMs)
      : Math.max(minDelayMs, current.maxDelayMs);

  const importedToken =
    typeof obj.syncToken === "string" && obj.syncToken.trim().length > 0
      ? obj.syncToken.trim()
      : current.syncToken;

  const benchmarkSource: BenchmarkSource =
    obj.benchmarkSource === "passmark"
      ? "passmark"
      : obj.benchmarkSource === "notebookcheck"
        ? "notebookcheck"
        : current.benchmarkSource;

  return {
    sellers,
    syncSellersFromSheet:
      typeof obj.syncSellersFromSheet === "boolean"
        ? obj.syncSellersFromSheet
        : current.syncSellersFromSheet,
    appsScriptWebAppUrl:
      typeof obj.appsScriptWebAppUrl === "string"
        ? obj.appsScriptWebAppUrl.trim()
        : current.appsScriptWebAppUrl,
    syncToken: importedToken,
    spreadsheetUrl:
      typeof obj.spreadsheetUrl === "string"
        ? obj.spreadsheetUrl.trim()
        : current.spreadsheetUrl,
    maxPagesPerSeller:
      typeof obj.maxPagesPerSeller === "number" && obj.maxPagesPerSeller >= 1
        ? Math.min(50, Math.round(obj.maxPagesPerSeller))
        : current.maxPagesPerSeller,
    minDelayMs,
    maxDelayMs,
    skipAccessories:
      typeof obj.skipAccessories === "boolean"
        ? obj.skipAccessories
        : current.skipAccessories,
    minLaptopPricePhp:
      typeof obj.minLaptopPricePhp === "number" && obj.minLaptopPricePhp >= 0
        ? Math.round(obj.minLaptopPricePhp)
        : current.minLaptopPricePhp,
    forceRefreshDetails:
      typeof obj.forceRefreshDetails === "boolean"
        ? obj.forceRefreshDetails
        : current.forceRefreshDetails,
    benchmarkSource
  };
}

async function handleImportFile(file: File): Promise<void> {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as unknown;
    const current = await getSettings();
    const merged = coerceImportedSettings(parsed, current);
    const saved = await saveSettings(merged);
    applySettingsToForm(saved);
    showGlobalBanner("Imported and saved settings from JSON.", "success");
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    showGlobalBanner(`Import failed: ${msg}`, "error");
  } finally {
    els.importFileInput.value = "";
  }
}

function handleToggleToken(): void {
  const isMasked = els.syncToken.type === "password";
  els.syncToken.type = isMasked ? "text" : "password";
  els.toggleTokenBtn.textContent = isMasked ? "Hide" : "Show";
}

function handleResetTuningDefaults(): void {
  els.minDelayMs.value = String(DEFAULT_SETTINGS.minDelayMs);
  els.maxDelayMs.value = String(DEFAULT_SETTINGS.maxDelayMs);
  els.maxPagesPerSeller.value = String(DEFAULT_SETTINGS.maxPagesPerSeller);
  els.minLaptopPricePhp.value = String(DEFAULT_SETTINGS.minLaptopPricePhp);
  els.skipAccessories.checked = DEFAULT_SETTINGS.skipAccessories;
  els.forceRefreshDetails.checked = DEFAULT_SETTINGS.forceRefreshDetails;
  els.benchmarkSource.value = DEFAULT_SETTINGS.benchmarkSource;
  showGlobalBanner(
    "Tuning fields reset to defaults. Click Save Settings to apply.",
    "info"
  );
}

async function init(): Promise<void> {
  const settings = await getSettings();
  applySettingsToForm(settings);

  els.addSellerBtn.addEventListener("click", () => {
    const added = addSellersFromInput(els.sellerInput.value);
    if (added > 0) {
      els.sellerInput.value = "";
    }
    els.sellerInput.focus();
  });

  els.sellerInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const added = addSellersFromInput(els.sellerInput.value);
      if (added > 0) {
        els.sellerInput.value = "";
      }
    }
  });

  els.toggleTokenBtn.addEventListener("click", handleToggleToken);
  els.testConnectionBtn.addEventListener(
    "click",
    () => void handleTestConnection()
  );
  els.seedBenchmarksBtn.addEventListener(
    "click",
    () => void handleSeedBenchmarks()
  );
  els.exportBtn.addEventListener("click", handleExportJson);
  els.importBtn.addEventListener("click", () => els.importFileInput.click());
  els.importFileInput.addEventListener("change", () => {
    const file = els.importFileInput.files?.[0];
    if (file) {
      void handleImportFile(file);
    }
  });
  els.resetDefaultsBtn.addEventListener("click", handleResetTuningDefaults);

  els.saveTopBtn.addEventListener("click", () => void handleSave());
  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    void handleSave();
  });
}

void init();
