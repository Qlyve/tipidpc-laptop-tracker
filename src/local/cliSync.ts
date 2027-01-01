import { runFullSellerSync } from "../background/syncOrchestrator";
import {
  getLocalConfigPath,
  loadLocalSettings,
  saveLastSummary
} from "./configStore";
import { createNodePageFetcher } from "./nodeFetcher";

async function main(): Promise<void> {
  const settings = loadLocalSettings();

  if (!settings.appsScriptWebAppUrl || !settings.syncToken) {
    console.error("Missing Apps Script Web App URL or Sync Token.");
    console.error(
      `Run "Launch Tracker.bat" once to configure your settings, or edit: ${getLocalConfigPath()}`
    );
    process.exitCode = 1;
    return;
  }

  if (settings.sellers.length === 0 && !settings.syncSellersFromSheet) {
    console.error("No TipidPC sellers configured.");
    console.error(
      `Add sellers in "Launch Tracker.bat" Settings or in ${getLocalConfigPath()}`
    );
    process.exitCode = 1;
    return;
  }

  console.log("TipidPC Laptop Tracker — Starting sync...");
  const pageFetcher = createNodePageFetcher();
  try {
    const summary = await runFullSellerSync(settings, {
      pageFetcher,
      persistState: false,
      onProgress: (progress) => {
        if (progress.message) {
          console.log(`[${progress.stage}] ${progress.message}`);
        }
      }
    });

    saveLastSummary(summary);

    console.log("");
    console.log("=== Sync Summary ===");
    console.log(`Inserted:    +${summary.inserted}`);
    console.log(`Updated:     ${summary.updated}`);
    console.log(`Price Drops: ${summary.priceDrops}`);
    console.log(`Removed:     ${summary.markedRemoved}`);
    console.log(`Skipped:     ${summary.skippedAccessories}`);
    if (summary.failedSellers.length > 0) {
      console.log(
        `Failed Sellers: ${summary.failedSellers.map((f) => `${f.seller} (${f.reason})`).join(", ")}`
      );
    }
    if (settings.spreadsheetUrl) {
      console.log(`Google Sheet: ${settings.spreadsheetUrl}`);
    }
    if (summary.error) {
      console.error(`Sync error: ${summary.error}`);
      process.exitCode = 1;
    }
  } finally {
    await pageFetcher.close();
  }
}

void main();
