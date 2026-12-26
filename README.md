# TipidPC Laptop Tracker (Chrome Extension + Google Sheets)

A lightweight **Chrome Extension (Manifest V3)** + **Google Sheets** pipeline for tracking laptop listings from a configurable list of TipidPC sellers (default: 3 sellers), extracting core laptop specs, scoring **Laptop/Mobile GPUs** via a hybrid benchmark lookup + external refresh, and automatically ranking listings across formula-driven view tabs.

> **Current Status:** Blueprint & Teamwork Execution Plan complete. Ready to build using `/teamwork` or a multi-agent orchestrator.

---

## Architecture at a Glance

1. **Chrome Extension (MV3)** — Runs inside your real browser session (respecting normal session state and polite rate limits). Supports:
   - **Sync All Configured Sellers** (incremental: only opens `viewitem.php` detail pages for new or changed listings)
   - **Extract Current Page** (one-click capture on any TipidPC seller or listing page)
   - **Refresh GPU Benchmarks** (pulls updated public mobile GPU scores into the sheet)
2. **Google Apps Script Web App (`Code.gs`)** — Zero-OAuth HTTPS bridge that serves the known listing index (`GET`) and performs atomic upserts (`POST`) into `Raw_Listings`, tracking price drops and marking missing items as `Removed`.
3. **Google Sheets Database & Views** —
   - **Core Tabs:** `Config` (your 3 seller usernames — never committed to Git), `Raw_Listings` (database), `GPU_Benchmarks` (mobile GPU score lookup table)
   - **Auto-Sorted View Tabs:** `By_Price`, `By_GPU_Power`, `Best_Value` (GPU score per ₱1,000), `Price_Drops`, and `Unmatched_GPUs`

---

## Documentation

- **[Architecture Blueprint](docs/BLUEPRINT.md)** — Full technical specification: data flow, TipidPC DOM extraction strategy, laptop spec parser, hybrid mobile GPU benchmark system, complete Google Sheets column schema & verified formulas, Apps Script API contract, and security rules.
- **[Teamwork / Orchestrator Execution Plan](docs/EXECUTION_PLAN.md)** — Phased parallel workstreams, strict file-ownership matrix, shared TypeScript contracts, acceptance criteria, and copy-paste kickoff prompts for `/teamwork` or orchestrators.
- **[Local Config Template](config.example.json)** — Example structure for local seller usernames & webhook settings (`config.local.json` is gitignored).

---

## Privacy & Repo Hygiene

- Your **3 TipidPC seller usernames**, **Apps Script Web App URL**, and **shared sync token** are never hardcoded in source files or committed to Git. They live strictly in `chrome.storage.local` / `chrome.storage.sync` and/or your private Google Sheet `Config` tab.
- TipidPC HTML test fixtures placed in `tests/fixtures/` should be sanitized before committing.
