import { CORE_HOST_ORIGINS, ensureHostPermissions } from "../shared/permissions";
import { getSettings } from "../shared/storage";
import type {
  BenchmarkSource,
  ExtensionSettings,
  RuntimeMessage,
  RuntimeMessageResponseMap,
  SyncProgressEvent,
  SyncStage,
  SyncSummary
} from "../shared/types";
import { isTipidPcUrl, parseTipidPcUrl } from "../shared/url";

type BannerTone = "info" | "success" | "warn" | "error";

const BENCHMARK_ORIGINS: Record<BenchmarkSource, string[]> = {
  notebookcheck: ["https://www.notebookcheck.net/*"],
  passmark: ["https://www.videocardbenchmark.net/*"]
};

const BENCHMARK_LABELS: Record<BenchmarkSource, string> = {
  notebookcheck: "NotebookCheck",
  passmark: "PassMark"
};

const STAGE_LABELS: Record<SyncStage, string> = {
  idle: "Idle",
  fetching_index: "Loading sheet index",
  crawling_seller: "Crawling sellers",
  fetching_details: "Fetching listing details",
  parsing: "Parsing laptop specs",
  uploading: "Syncing to Google Sheets",
  completed: "Completed",
  cancelled: "Cancelled",
  error: "Sync error"
};

const els = {
  configSubtitle: document.getElementById("configSubtitle") as HTMLParagraphElement,
  settingsIconBtn: document.getElementById("settingsIconBtn") as HTMLButtonElement,
  statusBanner: document.getElementById("statusBanner") as HTMLDivElement,
  syncAllBtn: document.getElementById("syncAllBtn") as HTMLButtonElement,
  progressPanel: document.getElementById("progressPanel") as HTMLDivElement,
  progressStageLabel: document.getElementById("progressStageLabel") as HTMLSpanElement,
  cancelSyncBtn: document.getElementById("cancelSyncBtn") as HTMLButtonElement,
  progressFill: document.getElementById("progressFill") as HTMLDivElement,
  progressMessage: document.getElementById("progressMessage") as HTMLParagraphElement,
  extractPageBtn: document.getElementById("extractPageBtn") as HTMLButtonElement,
  extractNote: document.getElementById("extractNote") as HTMLParagraphElement,
  summaryModeBadge: document.getElementById("summaryModeBadge") as HTMLSpanElement,
  summaryContent: document.getElementById("summaryContent") as HTMLDivElement,
  summaryWarnings: document.getElementById("summaryWarnings") as HTMLDivElement,
  summaryTimestamp: document.getElementById("summaryTimestamp") as HTMLParagraphElement,
  openSheetBtn: document.getElementById("openSheetBtn") as HTMLButtonElement,
  refreshBenchmarksBtn: document.getElementById("refreshBenchmarksBtn") as HTMLButtonElement,
  openSettingsBtn: document.getElementById("openSettingsBtn") as HTMLButtonElement
};

let currentSettings: ExtensionSettings | null = null;
let currentProgress: SyncProgressEvent | null = null;
let activeTabId: number | undefined;
let activeTabTipidPc = false;
let isExtractingPage = false;
let isRefreshingBenchmarks = false;

async function sendRuntimeMessage<
  K extends keyof RuntimeMessageResponseMap
>(
  message: Extract<RuntimeMessage, { type: K }>
): Promise<RuntimeMessageResponseMap[K]> {
  return (await chrome.runtime.sendMessage(
    message
  )) as RuntimeMessageResponseMap[K];
}

function showBanner(message: string, tone: BannerTone): void {
  els.statusBanner.textContent = message;
  els.statusBanner.className = `banner banner-${tone}`;
}

function clearBanner(): void {
  els.statusBanner.textContent = "";
  els.statusBanner.className = "banner hidden";
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function computeProgressPercent(progress: SyncProgressEvent): number {
  switch (progress.stage) {
    case "idle":
      return 0;
    case "fetching_index":
      return 8;
    case "crawling_seller": {
      if (progress.totalSellers <= 0) {
        return 25;
      }
      const ratio = Math.min(
        1,
        Math.max(0, progress.currentSellerIndex / progress.totalSellers)
      );
      return Math.round(12 + ratio * 38);
    }
    case "fetching_details": {
      if (progress.detailTotal <= 0) {
        return 55;
      }
      const ratio = Math.min(
        1,
        Math.max(0, progress.detailCompleted / progress.detailTotal)
      );
      return Math.round(50 + ratio * 35);
    }
    case "parsing":
      return 88;
    case "uploading":
      return 95;
    case "completed":
    case "cancelled":
    case "error":
      return 100;
  }
}

function renderSettingsHeader(settings: ExtensionSettings): void {
  const sellerCount = settings.sellers.length;
  const sellerLabel =
    sellerCount === 1 ? "1 seller" : `${sellerCount} sellers`;
  const sheetSuffix = settings.syncSellersFromSheet ? " + Sheet Config" : "";
  const webAppState = settings.appsScriptWebAppUrl.trim()
    ? "Web App ready"
    : "Setup needed";

  els.configSubtitle.textContent = `${sellerLabel}${sheetSuffix} · ${webAppState}`;

  const btnCountLabel =
    sellerCount > 0
      ? `(${sellerCount}${settings.syncSellersFromSheet ? "+" : ""})`
      : settings.syncSellersFromSheet
        ? "(Sheet)"
        : "(0)";

  els.syncAllBtn.textContent = currentProgress?.inProgress
    ? "Syncing Sellers..."
    : `Sync All Sellers ${btnCountLabel}`;
}

function renderActionButtons(): void {
  const inProgress = Boolean(currentProgress?.inProgress);
  els.syncAllBtn.disabled = inProgress || isExtractingPage;
  els.extractPageBtn.disabled =
    inProgress || isExtractingPage || !activeTabTipidPc;
  els.refreshBenchmarksBtn.disabled = inProgress || isRefreshingBenchmarks;

  if (currentSettings) {
    renderSettingsHeader(currentSettings);
  }
}

function renderProgress(progress: SyncProgressEvent): void {
  currentProgress = progress;

  if (progress.inProgress) {
    els.progressPanel.classList.remove("hidden");
    const stageText = STAGE_LABELS[progress.stage] ?? progress.stage;
    const sellerSuffix =
      progress.totalSellers > 0 && progress.currentSeller
        ? ` (${progress.currentSellerIndex}/${progress.totalSellers}: ${progress.currentSeller})`
        : "";
    els.progressStageLabel.textContent = `${stageText}${sellerSuffix}`;
    els.progressFill.style.width = `${computeProgressPercent(progress)}%`;

    const detailPrefix =
      progress.detailTotal > 0
        ? `[${progress.detailCompleted}/${progress.detailTotal}] `
        : "";
    els.progressMessage.textContent = `${detailPrefix}${progress.message}`;
    els.cancelSyncBtn.disabled = false;
  } else {
    els.progressPanel.classList.add("hidden");
    els.progressFill.style.width = "0%";
    els.progressMessage.textContent = "";
  }

  renderActionButtons();
}

function createStatElement(
  value: number,
  label: string,
  extraClass = "",
  displayValue?: string
): HTMLDivElement {
  const stat = document.createElement("div");
  stat.className = `stat ${extraClass}`.trim();

  const valEl = document.createElement("span");
  valEl.className = "stat-value";
  valEl.textContent = displayValue ?? String(value);

  const labelEl = document.createElement("span");
  labelEl.className = "stat-label";
  labelEl.textContent = label;

  stat.append(valEl, labelEl);
  return stat;
}

function renderSummary(summary: SyncSummary | null): void {
  els.summaryWarnings.innerHTML = "";
  els.summaryWarnings.classList.add("hidden");

  if (!summary) {
    els.summaryModeBadge.className = "badge hidden";
    els.summaryContent.className = "summary-empty";
    els.summaryContent.textContent =
      "No syncs yet. Configure sellers & Web App URL in Settings to begin.";
    els.summaryTimestamp.classList.add("hidden");
    return;
  }

  const modeLabel =
    summary.mode === "full_seller_sync" ? "Full Sync" : "Current Page";
  if (summary.error) {
    els.summaryModeBadge.className = "badge badge-error";
    els.summaryModeBadge.textContent = `${modeLabel} · Error`;
  } else if (summary.cancelled) {
    els.summaryModeBadge.className = "badge badge-warn";
    els.summaryModeBadge.textContent = `${modeLabel} · Cancelled`;
  } else {
    els.summaryModeBadge.className = "badge";
    els.summaryModeBadge.textContent = modeLabel;
  }

  els.summaryContent.className = "summary-grid";
  els.summaryContent.innerHTML = "";

  const insertedStat = createStatElement(
    summary.inserted,
    "Inserted",
    summary.inserted > 0 ? "stat-positive" : "",
    `+${summary.inserted}`
  );

  const updatedStat = createStatElement(summary.updated, "Updated");
  const dropsStat = createStatElement(
    summary.priceDrops,
    "Price Drops",
    summary.priceDrops > 0 ? "stat-drop" : ""
  );
  const removedStat = createStatElement(
    summary.markedRemoved,
    "Removed",
    summary.markedRemoved > 0 ? "stat-muted" : ""
  );
  const skippedStat = createStatElement(
    summary.skippedAccessories,
    "Skipped Acc."
  );
  const unchangedStat = createStatElement(summary.unchanged, "Unchanged");

  els.summaryContent.append(
    insertedStat,
    updatedStat,
    dropsStat,
    removedStat,
    skippedStat,
    unchangedStat
  );

  const warnings: string[] = [];
  if (summary.error) {
    warnings.push(summary.error);
  }
  if (summary.failedSellers.length > 0) {
    for (const failed of summary.failedSellers) {
      warnings.push(`${failed.seller}: ${failed.reason}`);
    }
  }

  if (warnings.length > 0) {
    const title = document.createElement("strong");
    title.textContent =
      summary.failedSellers.length > 0
        ? `Warnings (${summary.failedSellers.length} failed seller${summary.failedSellers.length === 1 ? "" : "s"}):`
        : "Sync warning:";
    const list = document.createElement("ul");
    for (const msg of warnings) {
      const li = document.createElement("li");
      li.textContent = msg;
      list.appendChild(li);
    }
    els.summaryWarnings.append(title, list);
    els.summaryWarnings.classList.remove("hidden");
  }

  els.summaryTimestamp.textContent = `Last finished: ${formatTimestamp(summary.finishedAt)}`;
  els.summaryTimestamp.classList.remove("hidden");
}

async function inspectActiveTab(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    activeTabId = tab?.id;
    const rawUrl = tab?.url ?? "";

    if (!rawUrl || !isTipidPcUrl(rawUrl)) {
      activeTabTipidPc = false;
      els.extractNote.textContent =
        "Open a tipidpc.com seller or item page to extract.";
      renderActionButtons();
      return;
    }

    activeTabTipidPc = true;
    const parsed = parseTipidPcUrl(rawUrl);
    switch (parsed.pageType) {
      case "user_items":
        els.extractNote.textContent = parsed.seller
          ? `Ready on seller page (${parsed.seller}).`
          : "Ready on TipidPC seller items page.";
        break;
      case "item_detail":
        els.extractNote.textContent = parsed.listingId
          ? `Ready on item #${parsed.listingId}.`
          : "Ready on TipidPC item detail page.";
        break;
      case "search":
        els.extractNote.textContent = "Ready on TipidPC marketplace/search page.";
        break;
      default:
        els.extractNote.textContent =
          "On tipidpc.com — navigate to a seller or item page for best results.";
        break;
    }
  } catch {
    activeTabTipidPc = false;
    els.extractNote.textContent = "Unable to inspect active tab URL.";
  }
  renderActionButtons();
}

async function refreshSyncStatus(): Promise<void> {
  try {
    const status = await sendRuntimeMessage<"GET_SYNC_STATUS">({
      type: "GET_SYNC_STATUS"
    });
    if (status?.ok) {
      renderProgress(status.progress);
      renderSummary(status.lastSummary);
    }
  } catch {
    // Service worker may still be waking up or unavailable during isolated UI inspection
  }
}

async function handleSyncAll(): Promise<void> {
  clearBanner();
  const granted = await ensureHostPermissions(CORE_HOST_ORIGINS);
  if (!granted) {
    showBanner(
      "Site permissions for TipidPC and Google Apps Script are required to sync.",
      "warn"
    );
    return;
  }

  const settings = await getSettings();
  currentSettings = settings;
  renderSettingsHeader(settings);

  if (!settings.appsScriptWebAppUrl.trim() || !settings.syncToken.trim()) {
    showBanner(
      "Configure your Apps Script Web App URL and Sync Token in Settings first.",
      "warn"
    );
    return;
  }

  if (settings.sellers.length === 0 && !settings.syncSellersFromSheet) {
    showBanner(
      "Add at least one TipidPC seller (or enable Sheet Config sellers) in Settings.",
      "warn"
    );
    return;
  }

  try {
    const response = await sendRuntimeMessage<"START_FULL_SYNC">({
      type: "START_FULL_SYNC"
    });
    if (!response?.ok) {
      showBanner(response?.error || "Failed to start sync.", "error");
      await refreshSyncStatus();
      return;
    }
    showBanner("Full seller sync started.", "info");
    await refreshSyncStatus();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    showBanner(`Could not start sync: ${msg}`, "error");
  }
}

async function handleCancelSync(): Promise<void> {
  els.cancelSyncBtn.disabled = true;
  try {
    const response = await sendRuntimeMessage<"CANCEL_SYNC">({
      type: "CANCEL_SYNC"
    });
    if (response?.cancelled) {
      showBanner("Cancelling sync after current step...", "warn");
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    showBanner(`Cancel request failed: ${msg}`, "error");
  }
}

async function handleExtractCurrentPage(): Promise<void> {
  if (!activeTabTipidPc) {
    return;
  }
  clearBanner();
  const granted = await ensureHostPermissions(CORE_HOST_ORIGINS);
  if (!granted) {
    showBanner(
      "Site permissions for TipidPC and Google Apps Script are required to extract.",
      "warn"
    );
    return;
  }

  isExtractingPage = true;
  els.extractPageBtn.textContent = "Extracting...";
  renderActionButtons();

  try {
    const response = await sendRuntimeMessage<"EXTRACT_CURRENT_PAGE">({
      type: "EXTRACT_CURRENT_PAGE",
      tabId: activeTabId
    });
    if (!response?.ok) {
      showBanner(
        response?.error || "Could not extract listings from current page.",
        "error"
      );
    } else if (response.summary) {
      const s = response.summary;
      showBanner(
        `Extracted page: +${s.inserted} new, ${s.updated} updated, ${s.priceDrops} drops, ${s.skippedAccessories} skipped.`,
        "success"
      );
    } else {
      showBanner("Current page extracted.", "success");
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    showBanner(`Extraction failed: ${msg}`, "error");
  } finally {
    isExtractingPage = false;
    els.extractPageBtn.textContent = "Extract Current Page";
    await refreshSyncStatus();
    renderActionButtons();
  }
}

async function handleOpenSheet(): Promise<void> {
  clearBanner();
  const settings = currentSettings ?? (await getSettings());
  const url = settings.spreadsheetUrl.trim();
  if (!url) {
    showBanner(
      "No Spreadsheet URL configured yet. Add it in Settings.",
      "warn"
    );
    return;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      showBanner("Spreadsheet URL must start with https:// or http://.", "error");
      return;
    }
    await chrome.tabs.create({ url: parsed.toString() });
  } catch {
    showBanner("Configured Spreadsheet URL is not a valid URL.", "error");
  }
}

async function handleRefreshBenchmarks(): Promise<void> {
  clearBanner();
  const provider: BenchmarkSource =
    currentSettings?.benchmarkSource ?? "notebookcheck";
  const origins = BENCHMARK_ORIGINS[provider];
  const providerLabel = BENCHMARK_LABELS[provider];

  isRefreshingBenchmarks = true;
  els.refreshBenchmarksBtn.textContent = "Refreshing...";
  renderActionButtons();

  try {
    // Request optional host permission directly inside the user click handler
    const granted = await chrome.permissions.request({ origins });
    if (!granted) {
      showBanner(
        `Permission for ${providerLabel} was denied. Bundled seed GPUs remain active.`,
        "warn"
      );
      return;
    }

    const result = await sendRuntimeMessage<"REFRESH_BENCHMARKS">({
      type: "REFRESH_BENCHMARKS",
      provider
    });

    if (!result?.ok) {
      showBanner(
        result?.error || result?.message || "Benchmark refresh failed.",
        "error"
      );
      return;
    }

    const tone: BannerTone = result.usedFallback ? "warn" : "success";
    showBanner(
      result.message ||
        `${providerLabel}: ${result.inserted} inserted, ${result.updated} updated (${result.skippedLocked} locked).`,
      tone
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    showBanner(`Benchmark refresh failed: ${msg}`, "error");
  } finally {
    isRefreshingBenchmarks = false;
    els.refreshBenchmarksBtn.textContent = "Refresh GPUs";
    renderActionButtons();
  }
}

function handleOpenSettings(): void {
  void chrome.runtime.openOptionsPage();
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
  if (message?.type !== "SYNC_PROGRESS") {
    return;
  }

  const progress = message.payload;
  renderProgress(progress);

  if (
    progress.stage === "completed" ||
    progress.stage === "cancelled" ||
    progress.stage === "error"
  ) {
    if (progress.stage === "completed") {
      showBanner(progress.message || "Sync completed.", "success");
    } else if (progress.stage === "cancelled") {
      showBanner(progress.message || "Sync cancelled.", "warn");
    } else if (progress.stage === "error") {
      showBanner(progress.message || "Sync failed.", "error");
    }
    void refreshSyncStatus();
  }
});

async function init(): Promise<void> {
  els.syncAllBtn.addEventListener("click", () => void handleSyncAll());
  els.cancelSyncBtn.addEventListener("click", () => void handleCancelSync());
  els.extractPageBtn.addEventListener(
    "click",
    () => void handleExtractCurrentPage()
  );
  els.openSheetBtn.addEventListener("click", () => void handleOpenSheet());
  els.refreshBenchmarksBtn.addEventListener(
    "click",
    () => void handleRefreshBenchmarks()
  );
  els.openSettingsBtn.addEventListener("click", handleOpenSettings);
  els.settingsIconBtn.addEventListener("click", handleOpenSettings);

  currentSettings = await getSettings();
  renderSettingsHeader(currentSettings);

  await Promise.all([inspectActiveTab(), refreshSyncStatus()]);
}

void init();
