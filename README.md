# TipidPC Laptop Tracker (Chrome Extension + Google Sheets)

A lightweight **Chrome Extension (Manifest V3)** + **Google Sheets** pipeline for tracking laptop listings from a configurable list of TipidPC sellers (default: 3 sellers), extracting normalized laptop specs, scoring **Laptop/Mobile GPUs** via a bundled 120+ GPU seed + optional NotebookCheck/PassMark refresh, and ranking listings across formula-driven Sheet views.

> **Status:** Extension, parser, GPU benchmark engine, and Google Apps Script backend built and verified locally. Ready for live Google Sheet + Chrome extension setup (Phase 3 below).

---

## Architecture & Project Layout

1. **Chrome Extension (`src/` → `dist/`)** — Runs in your normal Chrome session with polite sequential delays (`1500–2500ms`):
   - **Sync All Sellers (`full_seller_sync`)**: Crawls `/users/<username>/items` (plus legacy `useritems.php` URLs), compares `meta_hash` against `Raw_Listings`, fetches `/items/<id>` detail pages only for new or title-changed listings, filters accessories, and uploads updates.
   - **Extract Current Page (`single_page_upsert`)**: One-click upsert for any open TipidPC seller, item, or search page without marking other listings as removed.
   - **Hybrid Mobile GPU Benchmarks (`src/benchmarks/`)**: Auto-seeds 120+ laptop GPUs when `GPU_Benchmarks` is empty, and supports manual refresh from NotebookCheck or PassMark via optional host permissions.
2. **Google Apps Script Web App (`apps-script/`)** — Zero-OAuth HTTPS bridge (`SetupSheet.gs` + `Code.gs`) using `SYNC_TOKEN` auth and `LockService`, keeping `Raw_Listings!A:Q` (script-managed), `R` (`manual_gpu_override`), and `S:W` (Row-1 `ARRAYFORMULA`s) strictly disjoint.
3. **Google Sheets Views** — `Config`, `GPU_Benchmarks`, `Raw_Listings`, plus auto-sorted query tabs: `By_Price`, `By_GPU_Power`, `Best_Value`, `Price_Drops`, and `Unmatched_GPUs`.

```text
src/
├── background/    # Service worker, sync orchestrator, page fetcher, Sheets client
├── benchmarks/    # 120+ mobile GPU seed, alias matcher, NotebookCheck/PassMark parsers
├── extractor/     # Content script & DOM parsers for TipidPC seller/item pages
├── offscreen/     # Offscreen DOMParser document for background HTML parsing
├── options/       # Extension Options page (sellers, Web App URL, token, tuning)
├── parser/        # Deterministic laptop spec parser & accessory filter
├── popup/         # 360px Extension Popup (Sync All, Extract Page, Refresh GPUs)
└── shared/        # Frozen types, storage helpers, URL parser, SHA-256 listing hash
apps-script/       # SetupSheet.gs, Code.gs, and Apps Script setup guide
tests/             # Unit, parser corpus, Apps Script contract, and E2E tests
```

---

## Local Development & Verification

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

`npm run build` outputs the loadable MV3 extension bundle to `dist/` (`dist/manifest.json`, `dist/serviceWorker.js`, `dist/contentScript.js`, `dist/popup.html`, `dist/options.html`, `dist/offscreen.html`, and `dist/icons/`).

---

## Setup Guide (Phase 3)

### 1. Deploy Google Sheet & Apps Script
Follow **[apps-script/README.md](apps-script/README.md)** to:
- Create a private Google Sheet and add `apps-script/Code.gs` and `apps-script/SetupSheet.gs`
- Set `SYNC_TOKEN` in **Project Settings → Script Properties**
- Run `initializeSpreadsheet()` to create all 8 tabs and formulas
- Deploy as a **Web app** (`Execute as: Me`, `Who has access: Anyone`) and copy the `/exec` Web App URL

### 2. Run It (Choose Local One-Click App OR Browser Extension)

#### Option A (Easiest — No Extension Importing): Local One-Click App
1. Double-click **`Launch Tracker.bat`** in this folder (or run `npm run app`).
   - Opens a clean local page (`http://127.0.0.1:4173`) in your default browser (Firefox/Chrome/Edge).
   - Enter your 3 TipidPC seller usernames, Apps Script Web App URL, `SYNC_TOKEN`, and Spreadsheet URL once in **Settings** → click **Test Connection** → **Save Settings** (stored privately in `config.local.json`, never committed to Git).
   - Click **Sync All Sellers** anytime — runs in Node.js (never gets killed after 30s when you go AFK, auto-saves checkpoints every 15 laptops).
2. After saving settings once, you can also double-click **`Sync Now.bat`** (or run `npm run sync`) for a headless one-click sync without opening a browser UI.

#### Option B: Browser Extension (Firefox or Chrome)

##### Firefox
1. Build the Firefox bundle: `npm run build:firefox` (outputs to `dist-firefox/`)
2. Open `about:debugging#/runtime/this-firefox` in Firefox
3. Click **Load Temporary Add-on...** and select **`dist-firefox/manifest.json`**
   - *(Temporary add-ons unload when Firefox restarts, though your settings stay saved thanks to the fixed `gecko.id`. For a permanent install in standard Firefox, you can self-sign a `.xpi` for free as an unlisted add-on on [addons.mozilla.org](https://addons.mozilla.org/developers/).)*

##### Chrome / Edge / Brave
1. Build the Chrome bundle: `npm run build` (outputs to `dist/`)
2. Open `chrome://extensions` and enable **Developer mode** (top right)
3. Click **Load unpacked** and select the **`dist/`** folder inside this repository

### 3. Configure Extension Options & Test Connection
1. Open the extension's **Options** page:
   - **Firefox:** Click the **Extensions** puzzle icon → **TipidPC Laptop Tracker** → **⚙** / **Settings**, or open `about:addons` → **TipidPC Laptop Tracker** → **...** → **Preferences** / **Options**
   - **Chrome:** Click the gear icon in the popup, or `chrome://extensions` → **Details** → **Extension options**
2. Add your **3 TipidPC seller usernames** (or enable **Pull seller list from Sheet `Config` tab** if listed in `Config!A2:A`)
3. Paste your **Apps Script Web App URL**, **Sync Token**, and **Google Spreadsheet URL**
4. Click **Test Connection** to verify the Apps Script endpoint responds (on Firefox, click **Allow** on the one-time site-permission prompt), then click **Save Settings**

### 4. Run Your First Sync & Inspect the Views
1. Click the **TipidPC Laptop Tracker** toolbar icon and click **Sync All Sellers** (the first sync automatically seeds `GPU_Benchmarks` if empty)
   - Alternatively, browse to any TipidPC seller or item page and click **Extract Current Page**
2. Click **Open Sheet** in the popup and inspect the generated tabs:
   - **`By_Price`** — Active laptops sorted lowest to highest price
   - **`By_GPU_Power`** — Active laptops ranked by mobile GPU benchmark score
   - **`Best_Value`** — Active laptops ranked by GPU score per ₱1,000 (`perf_per_1k_php`)
   - **`Price_Drops`** — Active listings where `price_php < prev_price_php` (`price_delta < 0`)
   - **`Unmatched_GPUs`** — Active laptops needing a manual override in `Raw_Listings!R`

---

## Documentation & Privacy

- **[Apps Script Setup Guide](apps-script/README.md)** — Detailed Google Sheets & Web App deployment steps
- **[Architecture Blueprint](docs/BLUEPRINT.md)** — Full technical specification, schema, and parser design
- **[Local Config Template](config.example.json)** — Reference shape for local configuration (`config.local.json` is gitignored)

Your TipidPC seller usernames, Apps Script Web App URL, and `SYNC_TOKEN` are never committed to Git; they stay in `chrome.storage.local` and your private Google Sheet.
