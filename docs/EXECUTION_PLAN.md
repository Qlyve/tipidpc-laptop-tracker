# Teamwork / Orchestrator Execution Plan

This document turns [BLUEPRINT.md](BLUEPRINT.md) into a **parallelizable multi-agent build plan** designed for `/teamwork`, a swarm, or an orchestrator workflow. Each track owns disjoint files so parallel agents can work simultaneously with minimal merge conflicts.

---

## 1. Execution Dependency Graph

```mermaid
flowchart TD
    P0["Phase 0: Foundation & Contracts (Scaffold, shared/types.ts, TipidPC fixtures)"]
    TA["Track A: TipidPC Extractor & Sync Engine (src/extractor/, src/background/, src/offscreen/)"]
    TB["Track B: Laptop Parser & GPU Benchmarks (src/parser/, src/benchmarks/)"]
    TC["Track C: Google Sheets & Apps Script (apps-script/)"]
    TD["Track D: Extension Popup & Options UI (src/popup/, src/options/, public/)"]
    P2["Phase 2: Integration & Build Verification (Wire modules, MV3 build, E2E test)"]
    P3["Phase 3: Live Calibration (Test against 3 sellers + live Sheet)"]

    P0 --> TA
    P0 --> TB
    P0 --> TC
    P0 --> TD
    TA --> P2
    TB --> P2
    TC --> P2
    TD --> P2
    P2 --> P3
```

---

## 2. Phase 0 — Foundation & Frozen Contracts (Sequential, Single Agent)

**Goal:** Establish a compiling project skeleton and freeze every cross-module TypeScript interface before fanning out parallel workers.

### Deliverables
- `package.json`, `tsconfig.json`, `vite.config.ts` (configured with Vite + CRXJS or clean multi-entry MV3 build for `serviceWorker`, `contentScript`, `offscreen`, `popup`, `options`), Vitest test runner, ESLint.
- `src/shared/types.ts` — Frozen contracts:
  - `ListingStub`, `ListingDetail`, `LaptopSpecs`, `ParsedListing`
  - `GpuBenchmarkEntry`, `BenchmarkRefreshResult`
  - `SyncMode` (`"full_seller_sync"` | `"single_page_upsert"`), `SyncProgressEvent`, `SyncSummary`
  - `ExtensionSettings`, `SheetIndexResponse`, `UpsertListingsRequest`, `UpsertListingsResponse`
  - `RuntimeMessage` discriminated union (Popup/Options ↔ Background ↔ Content Script ↔ Offscreen)
- `src/shared/constants.ts` and `src/shared/storage.ts`.
- `tests/fixtures/` — Sanitized sample HTML for `useritems.php` (page 1 + paginated page 2) and `viewitem.php` (captured from live TipidPC markup so Track A selectors are grounded in real DOM).

### Exit Criteria
- `npm run typecheck` and `npm test` pass cleanly on the scaffold.
- No track needs to guess message shapes or payload schemas.

---

## 3. Phase 1 — Parallel Build Tracks (4 Independent Agents)

> **File Ownership Rule:** No two tracks edit the same directory. Any needed change to `src/shared/types.ts` must be raised to the coordinator/integrator.

### Track A — TipidPC Extractor & Incremental Sync Engine
- **Owned Paths:** `src/extractor/`, `src/background/`, `src/offscreen/`, `tests/extractor/`, `tests/background/`
- **Responsibilities:**
  1. Implement `src/extractor/selectors.ts`, `userItemsParser.ts`, `itemDetailParser.ts`, and `contentScript.ts` against the captured TipidPC HTML fixtures.
  2. Implement `src/offscreen/` DOMParser host + `src/background/pageFetcher.ts` (with `fetch` + offscreen primary and single background-tab fallback).
  3. Implement `src/background/sheetsClient.ts` (handles Apps Script `text/plain` POST + redirect handling + typed error reporting).
  4. Implement `src/background/syncOrchestrator.ts`:
     - Incremental diffing against `SheetIndexResponse.knownListings` (only fetches `viewitem.php` for new/changed listings).
     - Sequential polite queue with randomized `1500–2500ms` delay and cancellation support.
     - Safe `syncedSellers` tracking (never marks items `Removed` if a seller crawl failed).
     - Broadcasts live `SyncProgressEvent` messages to the Popup.
  5. Implement `src/background/serviceWorker.ts` routing all `RuntimeMessage` actions.
- **Verification & Acceptance:**
  - Unit tests for `userItemsParser` & `itemDetailParser` using HTML fixtures (including pagination and missing-price edge cases).
  - Unit tests for `syncOrchestrator` proving: unchanged items skip detail fetches, changed prices update without false removals, failed seller fetch excludes that seller from `syncedSellers`, and `single_page_upsert` never triggers removals.

### Track B — Laptop Spec Parser & Hybrid Mobile GPU Benchmarks
- **Owned Paths:** `src/parser/`, `src/benchmarks/`, `tests/parser/`, `tests/benchmarks/`
- **Responsibilities:**
  1. Build deterministic laptop spec extractors: `brandModel.ts`, `cpuParser.ts`, `gpuParser.ts`, `memoryStorage.ts`, `conditionParser.ts`, `accessoryFilter.ts`, orchestrated by `laptopParser.ts`.
  2. Implement VRAM-span masking so `"RTX 4060 8GB 16GB RAM"` always yields `ram_gb: 16`.
  3. Author `src/benchmarks/seed-laptop-gpus.json` with ~120+ mobile/laptop dGPUs & iGPUs (NVIDIA RTX 50/40/30/20, GTX 16/10, MX; AMD RX 7000M/6000M, Radeon 890M/780M/680M/Vega; Intel Arc/Iris Xe/UHD; Apple M1–M4) with baseline numeric scores, VRAM, tier, and alias list.
  4. Implement `src/benchmarks/aliasMatcher.ts` (longest/most-specific match first; differentiates `RTX 3050 4GB` vs `6GB`, `Ti`, `Super`, `Max-Q`, and infers iGPU from CPU when no dGPU is listed).
  5. Implement pluggable external score providers (`providers/notebookcheck.ts`, `providers/passmark.ts`) + `benchmarkSync.ts` with fixture-based HTML parsing tests.
- **Verification & Acceptance:**
  - Comprehensive test suite with **50+ realistic TipidPC Filipino laptop titles & descriptions** covering messy shorthand (`bnew`, `rush`, `38.5k`, `16gb/512gb`, `R7-7840HS`, `lady owned`, `w/ issue`, non-laptop charger/bag rejection).
  - 95%+ accuracy across the 50+ test corpus on `brand`, `cpu`, `gpu_parsed`, `ram_gb`, `storage_gb`, and `condition`.
  - Provider parser tests verifying clean numeric score extraction and graceful error handling on malformed HTML.

### Track C — Google Sheets Setup & Apps Script Upsert Backend
- **Owned Paths:** `apps-script/`
- **Responsibilities:**
  1. Write `apps-script/SetupSheet.gs` containing `initializeSpreadsheet()`:
     - Creates/resets all 8 tabs: `Config`, `GPU_Benchmarks`, `Raw_Listings`, `By_Price`, `By_GPU_Power`, `Best_Value`, `Price_Drops`, `Unmatched_GPUs`.
     - Populates Row-1 headers and Row-1 `ARRAYFORMULA` definitions for Columns `S:W` in `Raw_Listings` exactly per [BLUEPRINT.md §6.3](BLUEPRINT.md#63-core-tab-3-raw_listings-single-source-of-truth-database).
     - Populates live `IFNA(QUERY(...))` formulas in all 5 View tabs per [BLUEPRINT.md §6.4](BLUEPRINT.md#64-auto-sorted-view-tabs-read-only-live-formulas-in-a1).
     - Configures data validation dropdown on `Raw_Listings!R2:R` referencing `GPU_Benchmarks!A2:A`, hides Column `Q` (`meta_hash`), freezes Row 1 on all tabs, applies `₱#,##0` currency formatting and conditional formatting (green for negative `price_delta` price drops, muted gray for `Removed`).
  2. Write `apps-script/Code.gs`:
     - Token validation against `PropertiesService.getScriptProperties().getProperty('SYNC_TOKEN')`.
     - `doGet` (`action=index`) returning configured sellers, config flags, and `knownListings`.
     - `doPost` (`action=upsert_listings` & `action=upsert_benchmarks`) wrapped in `LockService.getScriptLock()`.
     - Strict preservation of Column `R` (`manual_gpu_override`), `first_seen`, and `GPU_Benchmarks` rows where `lock_manual === true`.
  3. Write `apps-script/README.md` with step-by-step setup (create Sheet → open Apps Script → paste files → set `SYNC_TOKEN` → run `initializeSpreadsheet()` → Deploy Web App → copy URL into Extension Options).
- **Verification & Acceptance:**
  - All formula strings verified column-by-column against `Raw_Listings!A:W` and `GPU_Benchmarks!A:I`.
  - Pure-JS unit tests (optional helper or dry-run test harness) verifying upsert merge logic: insert, price drop (`prev_price_php` updated), unchanged refresh, `Removed` transition, and `manual_gpu_override` preservation.

### Track D — Chrome Extension Popup, Options UI & Manifest
- **Owned Paths:** `src/popup/`, `src/options/`, `public/`
- **Responsibilities:**
  1. Author `public/manifest.json` (MV3, minimal permissions, `optional_host_permissions` for external benchmark sites) and clean extension icons.
  2. Build **Popup UI** (`src/popup/`):
     - **Sync All Sellers** button + live progress bar + cancel button.
     - **Extract Current Page** button (auto-disabled with helpful tooltip when not on `tipidpc.com`).
     - Last sync summary counters (`Inserted`, `Updated`, `Price Drops`, `Removed`, errors).
     - Quick links: Open Google Sheet, Refresh GPU Benchmarks (prompts optional host permission if needed), Open Settings.
  3. Build **Options Page** (`src/options/`):
     - Manage seller usernames (add/remove/validate) + toggle `"Sync seller list from Google Sheet Config tab"`.
     - Apps Script Web App URL, masked Sync Token, Spreadsheet URL, and **"Test Connection"** button (pings `action=index` and displays green/red status).
     - Sync settings (delay range, max pages, skip accessories, benchmark provider).
     - Local config import/export.
- **Verification & Acceptance:**
  - Clean, responsive popup (`360px` wide) and options layout with clear loading/error/empty states.
  - Strictly uses `src/shared/types.ts` message contracts; passes `npm run typecheck` and `npm run build`.

---

## 4. Phase 2 — Integration & Verification (Single Integrator Agent)

**Goal:** Connect Track B's parser & benchmarks into Track A's sync orchestrator, wire Track D's UI messages, and verify the full production extension bundle.

### Tasks
1. Wire `laptopParser` + `aliasMatcher` inside `src/background/syncOrchestrator.ts`.
2. Wire `benchmarkSync` into `src/background/serviceWorker.ts` (`REFRESH_BENCHMARKS` message + optional permission check).
3. Add an end-to-end integration test mocking `fetch` (TipidPC HTML fixtures + mock Apps Script endpoint) exercising a full 2-pass sync:
   - **Pass 1:** 3 sellers → inserts N laptops, skips accessories, pushes benchmarks.
   - **Pass 2:** 1 price drop, 1 new listing, 1 removed listing, N-2 unchanged (verify `viewitem.php` is ONLY fetched for the 1 new listing!).
4. Run full verification suite:
   - `npm run typecheck`
   - `npm run lint`
   - `npm test`
   - `npm run build` (confirm `dist/manifest.json` loads cleanly as an unpacked Chrome extension).

---

## 5. Phase 3 — Live Setup & Calibration (User + Agent)

1. Deploy `apps-script/SetupSheet.gs` & `apps-script/Code.gs` to your private Google Sheet and run `initializeSpreadsheet()`.
2. Load `dist/` in Chrome (`chrome://extensions` → Developer Mode → Load Unpacked).
3. Enter your **3 TipidPC seller usernames**, Apps Script URL, and Sync Token in the Extension Options page (or `Config` sheet tab) and click **Test Connection**.
4. Run **Sync All Sellers** once, then inspect:
   - `Raw_Listings` (confirm clean specs & zero `#REF!` / `#N/A` errors)
   - `By_Price`, `By_GPU_Power`, `Best_Value`
   - `Unmatched_GPUs` (add any missed GPU aliases to `src/benchmarks/seed-laptop-gpus.json` or override in Column `R`).

---

## 6. Copy-Paste Starter Prompt for `/teamwork` or Orchestrator

Once you're ready to build, start a `/teamwork` session in this workspace with:

> Read `docs/BLUEPRINT.md` and `docs/EXECUTION_PLAN.md`. Execute Phase 0 first to scaffold the Vite + TypeScript + Vitest Chrome MV3 project and freeze `src/shared/types.ts`. Then fan out Tracks A, B, C, and D in parallel respecting each track's strict file ownership. Once all four tracks pass their unit tests and typechecks, run Phase 2 integration, verify `npm run typecheck && npm test && npm run build`, and report back with setup instructions for loading the unpacked extension and deploying `apps-script/`.
