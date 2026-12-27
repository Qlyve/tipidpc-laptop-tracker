# TipidPC Laptop Tracker — Google Sheets & Apps Script Setup (5-Minute Guide)

This folder contains the Google Apps Script backend for your private TipidPC Laptop Tracker Google Sheet:

- **`SetupSheet.gs`** — Non-destructive initializer (`initializeSpreadsheet()`) that creates all 8 tabs, Row-1 `ARRAYFORMULA` columns, `QUERY` views, data validation, number formats, and conditional formatting.
- **`Code.gs`** — Web App JSON API (`doGet` & `doPost`) protected by `SYNC_TOKEN` and `LockService.getScriptLock()`.

---

## Step 1: Create Your Private Google Sheet

1. Go to [Google Sheets](https://sheets.google.com) and create a **Blank spreadsheet** (e.g., `TipidPC Laptop Tracker`).
2. Keep the spreadsheet **Private** (do not share it publicly; your seller list and `SYNC_TOKEN` stay private).
3. Copy the spreadsheet URL from your browser address bar for Step 6.

## Step 2: Add `SetupSheet.gs` and `Code.gs`

1. In your spreadsheet, open **Extensions → Apps Script**.
2. Rename the default `Code.gs` or replace its contents with the contents of `apps-script/Code.gs`.
3. Click the **+** icon next to **Files → Script**, name it `SetupSheet` (creating `SetupSheet.gs`), and paste the contents of `apps-script/SetupSheet.gs`.
4. Press **Ctrl+S** (or **Cmd+S**) to save both files.

## Step 3: Set `SYNC_TOKEN` in Script Properties

1. Generate a random 32+ character secret token (never commit this token to Git):
   - PowerShell: `[guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")`
   - macOS/Linux: `openssl rand -hex 24`
2. In the Apps Script editor, click the **Project Settings** gear icon on the left sidebar.
3. Scroll to **Script Properties → Add script property**:
   - **Property:** `SYNC_TOKEN`
   - **Value:** `<your-generated-32+-char-token>`
4. Click **Save script properties**.

## Step 4: Run `initializeSpreadsheet()`

1. Open `SetupSheet.gs` in the Apps Script editor.
2. In the top toolbar, select **`initializeSpreadsheet`** from the function dropdown and click **Run**.
3. When prompted for permissions:
   - Click **Review permissions** → choose your Google account → **Advanced → Go to ... (unsafe) → Allow** (standard prompt for your own personal unverified script).
4. Switch back to your Google Sheet and verify all 8 tabs exist:
   - `Config`, `GPU_Benchmarks`, `Raw_Listings`, `By_Price`, `By_GPU_Power`, `Best_Value`, `Price_Drops`, `Unmatched_GPUs`.
5. *(Optional)* Add TipidPC seller usernames in **`Config!A2:A`** (one username per row, no `@` or URL). You can also manage sellers directly in the Chrome Extension Options page.

> Re-running `initializeSpreadsheet()` later is safe — it repairs headers, formulas, and formatting without wiping existing `Config` values, `GPU_Benchmarks`, or `Raw_Listings!A2:R`.

## Step 5: Deploy as a Web App

1. In the Apps Script editor, click **Deploy → New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Configure:
   - **Description:** `TipidPC Laptop Tracker API`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(requests still require your `SYNC_TOKEN` secret)*
4. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

> If you update `Code.gs` later, use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy** so the Web App URL stays unchanged.

## Step 6: Connect the Browser Extension

1. Load the extension and open its **Options** page:
   - **Firefox:** Run `npm run build:firefox`, open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on...** → pick `dist-firefox/manifest.json`, then click the toolbar icon → **⚙ Settings** (or `about:addons` → **Preferences** / **Options**).
   - **Chrome / Edge / Brave:** Open `chrome://extensions` → **Developer mode** → **Load unpacked** → pick `dist/`, then click the toolbar icon → **⚙ Settings** (or **Details → Extension options**).
2. Paste:
   - **Apps Script Web App URL** (from Step 5)
   - **Sync Token** (`SYNC_TOKEN` from Step 3)
   - **Spreadsheet URL** (from Step 1)
3. Click **Test Connection** — it should report success and show your sheet seller count / config (on Firefox, approve the one-time site-permission prompt when asked).
4. Add your TipidPC seller usernames (or enable **Pull seller list from Sheet `Config` tab**) and click **Save**.
5. Run **Sync All Sellers** from the extension popup (the first full sync automatically seeds `GPU_Benchmarks` if empty).
