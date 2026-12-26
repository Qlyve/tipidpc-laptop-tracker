# TipidPC Laptop Tracker — Technical Blueprint

## 1. Product Goal & Scope

Track **laptop listings** from a small, user-configured set of **TipidPC sellers** (initially 3 sellers) using a **Chrome Extension (Manifest V3)** synced to a **Google Spreadsheet** that acts as both a normalized database and an auto-sorting comparison dashboard.

### Locked-In Design Decisions

| Area | Decision |
| --- | --- |
| **Platform** | Chrome Extension (Manifest V3, TypeScript + Vite) + Google Sheets via Google Apps Script Web App |
| **Listing Domain** | **Laptops only** (tailored spec extraction + Laptop/Mobile GPU benchmarks) |
| **Extraction Depth** | **Incremental:** Crawl seller listing pages (`/users/<username>/items`, legacy fallback `useritems.php`), then fetch individual detail pages (`/items/<id>`, legacy fallback `viewitem.php`) **only for new or changed listings** |
| **Core Specs Parsed** | `Brand`, `Model`, `CPU`, `GPU (Mobile/Laptop)`, `RAM (GB)`, `Storage (GB)`, `Condition` |
| **History & Status** | Upsert by `listing_id`; track `prev_price_php`, `price_delta` (price drops), `first_seen`, `last_seen`, and `Active` vs `Removed` status |
| **GPU Power Scoring** | **Hybrid 3-layer system:** (1) Bundled mobile GPU seed table in `GPU_Benchmarks`, (2) optional external live score refresh from public benchmark databases (NotebookCheck / PassMark), (3) per-listing `manual_gpu_override` in Sheets |
| **Extension Triggers** | **Both:** One-click **"Sync All Sellers"** and **"Extract Current Page"** |
| **Seller Privacy** | Seller usernames live in local extension storage and/or the private Google Sheet `Config` tab — never committed to Git |

---

## 2. System Architecture & Data Flow

```mermaid
flowchart LR
    subgraph Browser["Chrome Browser (User Session)"]
        Popup["Extension Popup / Options UI"]
        BG["Background Service Worker (Sync + Parser)"]
        CS["Content Script (TipidPC DOM Extractor)"]
        Store["chrome.storage.local (Sellers, URL, Token)"]
    end

    subgraph External["External Web Sources"]
        TPC["TipidPC.com (/users/&lt;username&gt;/items &amp; /items/&lt;id&gt;, plus .php fallback)"]
        Bench["Public Mobile GPU Benchmarks (NotebookCheck / PassMark)"]
    end

    subgraph Google["Google Sheets + Apps Script"]
        GAS["Apps Script Web App (doGet / doPost JSON API)"]
        Cfg["Tab: Config"]
        Raw["Tab: Raw_Listings (Database)"]
        GpuTab["Tab: GPU_Benchmarks"]
        Views["Auto-Sorted View Tabs (By_Price, By_GPU_Power, Best_Value, Price_Drops, Unmatched_GPUs)"]
    end

    Popup <--> Store
    Popup -->|Trigger Sync / Extract| BG
    BG <-->|Read DOM / Open Tabs| CS
    CS <--> TPC
    BG -->|Optional Refresh| Bench
    BG <-->|GET Index / POST Upsert| GAS
    GAS <--> Cfg
    GAS <--> Raw
    GAS <--> GpuTab
    Raw --> Views
    GpuTab --> Raw
```

### Why This Stack Wins for 3 Sellers

1. **Zero hosting cost & zero OAuth friction:** Google Apps Script deploys as a free HTTPS Web App directly attached to your spreadsheet. Using a shared secret token avoids Google Cloud Console OAuth verification flows and expiring access tokens.
2. **Session-native reliability:** Running extraction inside the user's Chrome browser uses the user's normal browsing context without cloud-IP blocking or brittle headless setups. Polite randomized delays (1.5–2.5s between page loads) keep traffic gentle and respectful.
3. **Database + View separation:** Raw scraped data, user overrides, and formula-calculated columns occupy **strictly disjoint column ranges** in `Raw_Listings`, preventing `#REF!` errors and guaranteeing that re-syncing never overwrites manual edits.

---

## 3. TipidPC Extraction Strategy

### 3.1 Target Endpoints

| Page Type | Typical URL Pattern | Data Extracted |
| --- | --- | --- |
| **Seller Listing Index** | `https://tipidpc.com/users/<username>/items` (plus `?page=<n>` pagination; legacy fallback: `/useritems.php?username=<USER>`) | `listing_id`, `title`, `price_php`, `url`, `posted_or_updated_text`, next-page URL |
| **Item Detail Page** | `https://tipidpc.com/items/<ID>` (legacy fallback: `/viewitem.php?iid=<ID>`) | Full listing description, condition badge/field, location (optional), confirmed price & title |
| **Search / Marketplace** | `https://tipidpc.com/marketplace`, `/search`, `/itemsearch.php` | Listing stubs on active tab (`single_page_upsert`) |

> **Phase 0 Calibrated DOM Structure Summary (Live TipidPC):**
> - **Seller Items (`/users/<username>/items`):** Contains two `<section>` blocks: `Items for Sale (N)` and `Want to Buy (M)` (with `<p class="text-tpc-text-muted">No items found.</p>` on empty sections). Only the `Items for Sale` section is parsed for active seller listings. Each item is rendered inside `<div class="card bg-tpc-surface">` / `<div class="card bg-tpc-surface-alt">` with `<a href="/items/<id>" class="font-bold">` (title), `<span class="tag ...">Used|New</span>`, `<span class="font-bold text-tpc-success">₱54,999</span>` (price), category span, seller link `<a href="/users/<username>">`, optional location span, and date span (`MM/DD/YY`). Pagination (when present) uses `<nav aria-label="Pagination">` with `<a href="...?page=<n>">` / `"Next"` links.
> - **Item Detail (`/items/<id>`):** Uses `<h2 class="page-title">` for title, `<div class="card-info">` key/value `<p>` rows (`Section:`, `Location:`, `Condition:`, `Price:` with `<span class="font-bold text-tpc-success">₱...</span>`, `Posted:`), `<div class="bbcode-content">` for the full description, and a `Seller Info` `.card-info` block containing `<a href="/users/<username>">`.
> - All DOM selectors are centralized in `src/extractor/selectors.ts` and verified against sanitized snapshots in `tests/fixtures/` (supporting both `tipidpc.com` and `www.tipidpc.com`).

### 3.2 Two Sync Modes (Critical Edge-Case Distinction)

1. **`Sync All Sellers` (`mode: "full_seller_sync"`)**
   - Calls `GET <WEB_APP_URL>?action=index&token=<SECRET>` to fetch:
     - Active seller usernames (merged from local settings and/or `Config` tab).
     - `knownListings`: map of `{ [listing_id]: { seller, price_php, meta_hash, status } }`.
   - Iterates through each configured seller sequentially (never hammering TipidPC with parallel bursts):
     - Loads `/users/<seller>/items` (following pagination up to `maxPagesPerSeller`, default `5`; legacy `.php` fallback supported).
     - Collects all visible listing stubs + computes `meta_hash = sha256(normalizedTitle + "|" + (price_php ?? "") + "|" + (hasDetail ? "1" : "0"))`.
     - Compares each listing against `knownListings`:
       - **New listing** → add to `detailQueue`.
       - **Title changed or missing detail specs** → add to `detailQueue`.
       - **Price changed only (title unchanged & specs already parsed)** → update price directly without needing a detail-page fetch (unless `forceRefreshDetails` is enabled).
       - **Unchanged** → skip detail fetch; include `listing_id` in `seenIds`.
     - Processes `detailQueue` sequentially with jittered delay (`1500–2500ms`) to read full laptop descriptions from `/items/<id>`.
   - Sends `POST` payload with `mode: "full_seller_sync"`, `syncedSellers: [...]`, `seenIdsBySeller: {...}`, and `listings: [...]`.
   - **Removed/Sold detection:** Only listings belonging to `syncedSellers` that were previously `Active` and are **not** in `seenIdsBySeller[seller]` are transitioned to `status = "Removed"`.
   - **Safety guard:** If a seller's index page fails to load (HTTP error, empty DOM parse failure, or aborted sync), that seller is **excluded** from `syncedSellers` so existing listings are never falsely marked `Removed`.

2. **`Extract Current Page` (`mode: "single_page_upsert"`)**
   - Works on whatever TipidPC tab the user currently has open (`/users/<username>/items`, `/items/<id>`, `/marketplace`, `/search`, or legacy `useritems.php`, `viewitem.php`, `itemsearch.php`).
   - Extracts visible listing(s) from the active DOM via the content script, parses laptop specs, and sends `POST` with `mode: "single_page_upsert"`.
   - **Never** marks other listings as `Removed` because it only sees a partial slice.

### 3.3 Reading Pages Cleanly Inside Chrome MV3

The background service worker can fetch pages via one of two configurable strategies (abstracted behind `PageFetcher`):
- **Primary (`fetch` with `credentials: "include"`):** Fast, invisible, reuses the user's TipidPC session cookies; parses HTML in an Offscreen Document (`chrome.offscreen`) using `DOMParser` (since MV3 service workers lack `DOMParser`).
- **Fallback (`backgroundTab`):** Opens a single reusable inactive Chrome tab, navigates sequentially through queued URLs, and injects the content script to read the live rendered DOM. Automatically used if `fetch` returns an unexpected interstitial or incomplete DOM.

---

## 4. Laptop Spec Parser (`src/parser/`)

TipidPC laptop listings contain messy, inconsistent Filipino marketplace shorthand (e.g., `"ASUS ROG Strix G15 R7-6800H RTX3060 6GB 16gb/512gb ssd 99% smooth rush"`, `"Lenovo LOQ i5 12450hx rtx 4050 bnew sealed 42k"`).

The parser runs **deterministically** (pure TypeScript functions, zero runtime LLM dependency, 100% unit-testable) across `title` first, then falls back to `description` for missing fields.

### 4.1 Extraction Rules & Priority

| Field | Parsing Strategy | Examples / Edge Cases Handled |
| --- | --- | --- |
| **`price_php`** | Numeric parse from structured price element; fallback to title regex (`₱45,000`, `P45000`, `PHP 45,000`, `45k`). Reject placeholder prices (`<= 1000` or `123456` flagged as null/invalid). | `P38,500` → `38500`; `42.5k` → `42500` |
| **`brand`** | Explicit brand dictionary + sub-brand inference (`ROG`/`TUF`/`Zephyrus`/`Vivobook`/`Zenbook` → `ASUS`; `Legion`/`LOQ`/`ThinkPad`/`IdeaPad`/`Yoga` → `Lenovo`; `Predator`/`Nitro`/`Swift`/`Aspire` → `Acer`; `Victus`/`Omen`/`Pavilion`/`EliteBook` → `HP`; `Alienware`/`XPS`/`Latitude`/`Inspiron`/`G15` → `Dell`; `Katana`/`Cyborg`/`Stealth`/`Raider`/`Thin` → `MSI`; `MacBook` → `Apple`). | `"Legion 5 Pro"` → `Lenovo` |
| **`model`** | Extract model series + identifier immediately following brand/sub-brand, stripping spec tokens (`i7`, `RTX`, `16GB`, etc.). | `"ASUS TUF Gaming A15 FA507"` → `TUF Gaming A15` |
| **`cpu`** | Regex bank covering: Intel Core Ultra (`Ultra [579]\s*\d{3}[HUV]?`), Intel Core i-series (`i[3579][-\s]?\d{4,5}[HKUFPX]{0,2}`), AMD Ryzen (`Ryzen\s*[3579]\s*(?:AI\s*)?\d{4}[HUSX]{0,2}` / `R[3579][-\s]?\d{4}[HUSX]{0,2}`), Apple Silicon (`M[1-4]\s*(?:Pro|Max|Ultra)?`). | `"R7-7840HS"` → `Ryzen 7 7840HS`; `"i5 12450H"` → `Core i5-12450H` |
| **`gpu_parsed`** | Dedicated GPU matchers first (longest/most-specific match wins so `RTX 3050 Ti` beats `RTX 3050`, and `RTX 3050 6GB` differentiates from `4GB`). Always maps to canonical **Laptop/Mobile** key in `GPU_Benchmarks`. If no dGPU found, infer iGPU from CPU family (`Ryzen 7 7840HS` → `Radeon 780M`, `Intel Core 12th/13th` → `Intel Iris Xe`, `Apple M3` → `Apple M3 GPU`, else `Integrated / Unknown`). | `"RTX3060 6gb"` → `RTX 3060 Laptop`; `"GTX 1650ti"` → `GTX 1650 Ti Mobile`; `"RX 6700S"` → `RX 6700S` |
| **`ram_gb`** | Match explicit RAM context (`\b(4|8|12|16|20|24|32|40|48|64)\s*GB\b` near `RAM`/`DDR4`/`DDR5`/`LPDDR` or shorthand `16/512`, `16gb/1tb`), explicitly excluding VRAM numbers (`4GB`/`6GB`/`8GB`/`12GB`/`16GB` immediately next to `RTX`/`GTX`/`RX`/`VRAM`/`GDDR`). | `"RTX 4060 8GB 16GB RAM"` → `ram_gb: 16` (not `8`!) |
| **`storage_gb`** | Match SSD/NVMe/HDD tokens (`128GB`, `256GB`, `512GB`, `1TB`→`1000`, `2TB`→`2000`, `4TB`→`4000`). Supports dual drives (`512GB + 1TB` → `1512`). Excludes RAM and VRAM matches. | `"16gb/512gb nvme"` → `512`; `"1TB SSD"` → `1000` |
| **`condition`** | Priority keyword rules: (1) Defect signals (`issue`, `defect`, `for parts`, `broken`, `cracked`, `dead pixel`, `flicker`, `no batt`) → `Defective`; (2) Brand new signals (`bnew`, `bnib`, `brand new`, `sealed`, `brandnew`) → `Brand New`; (3) Open-box signals (`open box`, `like new`, `demo unit`) → `Open Box`; (4) Used signals (`used`, `2nd hand`, `second hand`, `preloved`, `lady owned`, `smooth`, `mint`, `lightly used`) → `Used`; fallback to TipidPC's structured Condition badge if present, else `Unknown`. | `"BNEW sealed"` → `Brand New` |

### 4.2 Laptop Spec Disambiguation Guardrails

- **VRAM vs. RAM collision prevention:** Run GPU extraction first and record matched token character spans (e.g., `RTX 4060 8GB`). Mask those spans before running RAM extraction so `8GB` VRAM is never misread as `8GB` system RAM.
- **Non-laptop filter (optional soft flag):** If a seller occasionally lists a charger, bag, or mouse, flag `is_laptop_likely = false` (or let the user toggle "Skip accessories" in Options) so a ₱800 laptop charger doesn't sit at the top of `By_Price`!

---

## 5. Hybrid Laptop GPU Benchmark System (`src/benchmarks/`)

Laptop GPUs perform very differently from desktop cards of the same name (e.g., an `RTX 4070 Laptop` is closer to a desktop `RTX 4060 Ti` than a desktop `RTX 4070`). This system strictly uses **Mobile/Laptop GPU scores**.

### 5.1 Three-Layer Scoring Model

1. **Layer 1 — Curated Bundled Seed (`src/benchmarks/seed-laptop-gpus.json`):**
   - Ships with ~120+ mobile GPUs across NVIDIA (RTX 50/40/30/20 Laptop, GTX 16/10 Mobile, Quadro/RTX Ada Mobile, MX series), AMD (RX 7000M/S, RX 6000M/S, Radeon 890M/880M/780M/680M/Vega), Intel (Arc Mobile, Arc iGPU, Iris Xe, UHD), and Apple Silicon (M1–M4 base/Pro/Max).
   - Seeded into the Google Sheet `GPU_Benchmarks` tab automatically on initial setup.

2. **Layer 2 — External Public Benchmark Sync (`BenchmarkProvider` interface):**
   - Clicking **"Refresh GPU Benchmarks"** in the extension fetches public mobile GPU scores from a pluggable external source and updates `GPU_Benchmarks` in Google Sheets:
     - **Primary Provider — NotebookCheck Mobile Graphics Cards Benchmark List:** Industry-standard laptop GPU database with **3DMark Time Spy Graphics** median scores (ideal numeric metric for comparing laptop gaming/GPU performance).
     - **Secondary / Fallback Provider — PassMark Video Card Benchmarks (G3D Mark):** Single-page HTML table containing numeric G3D scores for almost every `... Laptop GPU` / mobile GPU model.
   - Provider output normalizes names through `aliasMap` into canonical `gpu_key` values and sends a `POST` (`action: "upsert_benchmarks"`) to Apps Script.
   - Rows in `GPU_Benchmarks` with `lock_manual = TRUE` are preserved and never overwritten by external refreshes.

3. **Layer 3 — Per-Listing Manual Override:**
   - Every row in `Raw_Listings` has a dedicated `manual_gpu_override` cell (Column `R`). If a listing has an ambiguous title (e.g., `"Gaming Laptop with NVIDIA graphics"`), you type `RTX 3060 Laptop` once in Column `R` and all views (`By_GPU_Power`, `Best_Value`, `Unmatched_GPUs`) update instantly — and survive all future syncs.

---

## 6. Google Sheets Architecture (Database + Auto-Sorted Views)

The spreadsheet has **8 tabs**: 3 Core/Data tabs + 5 Formula-Driven View tabs.
An included Apps Script setup function (`initializeSpreadsheet()`) creates all tabs, headers, formulas, column widths, number formats (`₱#,##0`), frozen header rows, and conditional formatting in one click.

### 6.1 Core Tab 1: `Config`

Stores user-owned settings directly inside the private spreadsheet (never committed to Git).

| Cell / Range | Key | Example Value |
| --- | --- | --- |
| `A2:A10` | `seller_usernames` | `seller_one`, `seller_two`, `seller_three` |
| `C2` | `skip_accessories` | `TRUE` |
| `C3` | `min_laptop_price_php` | `5000` |
| `C4` | `benchmark_source` | `notebookcheck` |
| `C5` | `last_full_sync` | *(auto-updated ISO timestamp)* |

### 6.2 Core Tab 2: `GPU_Benchmarks`

Reference table queried by `Raw_Listings` formulas.

| Col | Header | Type | Notes |
| --- | --- | --- | --- |
| `A` | `gpu_key` | String (PK) | Canonical key, e.g., `RTX 4060 Laptop` |
| `B` | `display_name` | String | Human label, e.g., `NVIDIA GeForce RTX 4060 Laptop` |
| `C` | `benchmark_score` | Number | Numeric score (e.g., Time Spy Graphics or G3D Mark) |
| `D` | `gpu_class` | Enum | `dGPU` \| `iGPU` |
| `E` | `vram_gb` | Number / Text | e.g., `8`, `6`, `4`, `Shared` |
| `F` | `tier` | String | `S` \| `A` \| `B` \| `C` \| `D` \| `iGPU` |
| `G` | `source` | String | `seed` \| `notebookcheck` \| `passmark` \| `manual` |
| `H` | `lock_manual` | Boolean | `TRUE` protects row from automated benchmark refreshes |
| `I` | `last_updated` | Timestamp | ISO date of last score update |

### 6.3 Core Tab 3: `Raw_Listings` (Single Source of Truth Database)

**Critical Layout Principle:** Columns are strictly partitioned into three non-overlapping zones so Apps Script upserts NEVER clash with user overrides or auto-expanding `ARRAYFORMULA` columns.

#### Zone 1 — Script-Managed Data (`A:Q`, written contiguously by Apps Script)

| Col | Header | Type | Description |
| --- | --- | --- | --- |
| `A` | `listing_id` | String (PK) | TipidPC `iid` (upsert key) |
| `B` | `seller` | String | TipidPC seller username |
| `C` | `status` | Enum | `Active` \| `Removed` |
| `D` | `title` | String | Raw TipidPC listing title |
| `E` | `price_php` | Number | Current price in PHP (`₱#,##0`) |
| `F` | `prev_price_php` | Number | Previous price before last price change (blank if unchanged) |
| `G` | `brand` | String | Parsed laptop brand |
| `H` | `model` | String | Parsed laptop model line |
| `I` | `cpu` | String | Parsed CPU model |
| `J` | `gpu_parsed` | String | Auto-normalized canonical `gpu_key` |
| `K` | `ram_gb` | Number | Parsed RAM in GB |
| `L` | `storage_gb` | Number | Parsed total storage in GB |
| `M` | `condition` | Enum | `Brand New` \| `Open Box` \| `Used` \| `Defective` \| `Unknown` |
| `N` | `first_seen` | Timestamp | First sync timestamp (preserved on update) |
| `O` | `last_seen` | Timestamp | Most recent sync timestamp where listing was visible |
| `P` | `url` | URL | Direct link to `https://tipidpc.com/items/<id>` |
| `Q` | `meta_hash` | String | Hash of `title\|price\|has_detail` for incremental diffing (hidden column) |

#### Zone 2 — User-Managed Override (`R`, untouched on upsert)

| Col | Header | Type | Description |
| --- | --- | --- | --- |
| `R` | `manual_gpu_override` | String | Optional user-entered `gpu_key` (with data validation dropdown referencing `GPU_Benchmarks!A2:A`) |

#### Zone 3 — Auto-Expanding Formulas (`S:W`, placed in Row 1, never touched by Apps Script)

| Col | Cell | Formula (Row 1) |
| --- | --- | --- |
| `S` | `S1` | `={"price_delta"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(E2:E)*ISNUMBER(F2:F), E2:E-F2:F, )))}` |
| `T` | `T1` | `={"gpu_effective"; ARRAYFORMULA(IF(A2:A="", , IF(R2:R<>"", R2:R, J2:J)))}` |
| `U` | `U1` | `={"gpu_score"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 3, FALSE))))}` |
| `V` | `V1` | `={"gpu_vram_gb"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 5, FALSE))))}` |
| `W` | `W1` | `={"perf_per_1k_php"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(U2:U)*ISNUMBER(E2:E)*(E2:E>0), ROUND((U2:U/E2:E)*1000, 2), )))}` |

> **Why Row-1 `ARRAYFORMULA`, `*` Boolean Multiplication, and Omitted Blank Fallbacks?**
> - Placing the header and `ARRAYFORMULA` in Row 1 ensures deleting or inserting data rows never breaks formulas.
> - Using `ISNUMBER(...)*ISNUMBER(...)` instead of `AND(...)` avoids Google Sheets' `ARRAYFORMULA` scalar-collapse pitfall.
> - Omitting the empty-branch value (`, )` instead of `, ""` and single-argument `IFERROR(...)`) outputs a true blank (`NULL`) instead of a zero-length string `""`, keeping numeric columns (`S`, `U`, `W`) cleanly typed so `QUERY` clauses like `U IS NULL` and `S < 0` work reliably.

### 6.4 Auto-Sorted View Tabs (Read-Only, Live Formulas in `A1`)

| Tab Name | Purpose | Formula in Cell `A1` |
| --- | --- | --- |
| **`By_Price`** | All active laptops sorted cheapest → most expensive | `=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, V, I, K, L, M, E, S, W, P WHERE C = 'Active' AND E IS NOT NULL ORDER BY E ASC", 1), "No active listings yet.")` |
| **`By_GPU_Power`** | All active laptops ranked strongest GPU → weakest (tie-break: lowest price) | `=IFNA(QUERY(Raw_Listings!A:W, "SELECT T, U, V, W, E, S, B, G, H, I, K, L, M, P WHERE C = 'Active' AND U IS NOT NULL ORDER BY U DESC, E ASC", 1), "No scored GPU listings yet.")` |
| **`Best_Value`** | Best GPU performance per ₱1,000 spent | `=IFNA(QUERY(Raw_Listings!A:W, "SELECT W, T, U, E, S, B, G, H, I, K, L, M, P WHERE C = 'Active' AND W IS NOT NULL ORDER BY W DESC, E ASC", 1), "No scored listings yet.")` |
| **`Price_Drops`** | Active laptops whose price dropped since previously seen | `=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, F, E, S, M, O, P WHERE C = 'Active' AND S < 0 ORDER BY S ASC", 1), "No price drops detected yet.")` |
| **`Unmatched_GPUs`** | Active laptops missing a GPU score (action queue for alias or Col `R` override) | `=IFNA(QUERY(Raw_Listings!A:W, "SELECT A, B, D, J, R, E, P WHERE C = 'Active' AND U IS NULL ORDER BY O DESC", 1), "All active laptops have GPU scores!")` |

---

## 7. Google Apps Script Backend Contract (`apps-script/`)

Deployed as a Google Apps Script Web App (`Execute as: Me`, `Who has access: Anyone` — authenticated via a 32+ character shared secret stored in `ScriptProperties` as `SYNC_TOKEN`, never committed to code).

### 7.1 `GET` Endpoint — Read Index & Config

- **Request:** `GET <WEB_APP_URL>?action=index&token=<SECRET>`
- **Response (`200 OK`):**
```json
{
  "ok": true,
  "sellers": ["seller_1", "seller_2", "seller_3"],
  "config": {
    "skipAccessories": true,
    "minLaptopPricePhp": 5000,
    "benchmarkSource": "notebookcheck"
  },
  "knownListings": {
    "49812345": {
      "seller": "seller_1",
      "price_php": 42000,
      "meta_hash": "a1b2c3...",
      "status": "Active"
    }
  }
}
```

### 7.2 `POST` Endpoint — Upsert Listings (`action: "upsert_listings"`)

- **Request Body:**
```json
{
  "token": "<SECRET>",
  "action": "upsert_listings",
  "mode": "full_seller_sync",
  "syncedAt": "2026-12-26T07:00:00Z",
  "syncedSellers": ["seller_1", "seller_2", "seller_3"],
  "seenIdsBySeller": {
    "seller_1": ["49812345", "49812399"]
  },
  "listings": [
    {
      "listing_id": "49812345",
      "seller": "seller_1",
      "title": "Lenovo LOQ 15 i5-12450HX RTX 4050 6GB 16GB/512GB",
      "price_php": 40500,
      "brand": "Lenovo",
      "model": "LOQ 15",
      "cpu": "Core i5-12450HX",
      "gpu_parsed": "RTX 4050 Laptop",
      "ram_gb": 16,
      "storage_gb": 512,
      "condition": "Used",
      "url": "https://tipidpc.com/items/49812345",
      "meta_hash": "d4e5f6..."
    }
  ]
}
```
- **Upsert Semantics (Protected by `LockService.getScriptLock()`):**
  1. Match each incoming item by `listing_id` (Column `A`).
  2. **Existing row:**
     - If `new.price_php !== existing.price_php` and both are valid numbers: set `prev_price_php = existing.price_php`, `price_php = new.price_php`.
     - Preserve `first_seen` (Column `N`) and **never modify Column `R` (`manual_gpu_override`)**.
     - Update `status = "Active"`, `last_seen = syncedAt`, and updated spec fields (if `listings` contains newly parsed specs; if an unchanged item is only in `seenIdsBySeller`, just bump `last_seen` and ensure `status = "Active"`).
  3. **New row:**
     - Append to `A:Q` with `status = "Active"`, `prev_price_php = ""`, `first_seen = syncedAt`, `last_seen = syncedAt`.
  4. **Removed detection (ONLY when `mode === "full_seller_sync"`):**
     - For every row where `seller` is in `syncedSellers`, `status === "Active"`, and `listing_id` is NOT in `seenIdsBySeller[seller]`: set `status = "Removed"`.
- **Response (`200 OK`):**
```json
{
  "ok": true,
  "summary": {
    "inserted": 2,
    "updated": 1,
    "priceDrops": 1,
    "markedRemoved": 1,
    "unchanged": 14
  }
}
```

### 7.3 `POST` Endpoint — Upsert Benchmarks (`action: "upsert_benchmarks"`)

- Accepts an array of `{ gpu_key, display_name, benchmark_score, gpu_class, vram_gb, tier, source }`.
- Upserts into `GPU_Benchmarks` by `gpu_key`, skipping any row where `lock_manual === true`.

---

## 8. Chrome Extension Architecture (`src/`)

### 8.1 Manifest V3 Configuration (`public/manifest.json`)

- `manifest_version`: `3`
- `permissions`: `["storage", "tabs", "activeTab", "scripting", "offscreen"]`
- `host_permissions`:
  - `"https://tipidpc.com/*"`
  - `"https://script.google.com/*"`
  - `"https://script.googleusercontent.com/*"` *(Apps Script redirects `doGet`/`doPost` responses here!)*
- `optional_host_permissions`:
  - `"https://www.notebookcheck.net/*"`
  - `"https://www.videocardbenchmark.net/*"` *(requested only if/when the user clicks "Refresh GPU Benchmarks"!)*

### 8.2 UI Surfaces

1. **Popup (`src/popup/`):**
   - Primary button: **Sync All Sellers** (shows seller count, live per-seller progress bar: `"Seller 2/3 — fetching 3 new details..."`, cancel button).
   - Secondary button: **Extract Current Page** (enabled when active tab is on `tipidpc.com`).
   - Last Sync Summary card (`+2 new`, `1 price drop`, `1 removed`, timestamp).
   - Quick Actions row: **Open Google Sheet**, **Refresh GPU Benchmarks**, **Settings (⚙)**.
2. **Options Page (`src/options/`):**
   - Seller list editor (add/remove/reorder usernames + toggle "Pull seller list from Sheet `Config` tab").
   - Google Apps Script Web App URL + Masked Sync Token + **"Test Connection"** button.
   - Spreadsheet URL (for the quick-open button).
   - Sync tuning: throttle delay (default `1500–2500ms`), max pages per seller (default `5`), skip likely non-laptop accessories toggle, benchmark provider selector (`NotebookCheck` / `PassMark`).
   - Import/Export local settings JSON (excluding token option).

---

## 9. Planned Repository File Tree

```text
tipidpc-laptop-tracker/
├── README.md
├── .gitignore
├── config.example.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── docs/
│   ├── BLUEPRINT.md
│   └── EXECUTION_PLAN.md
├── public/
│   ├── manifest.json
│   └── icons/
├── src/
│   ├── shared/
│   │   ├── types.ts              # Frozen cross-module data & messaging contracts
│   │   ├── constants.ts          # Default throttle, URLs, sheet limits
│   │   ├── hash.ts               # Deterministic SHA-256 meta_hash helper
│   │   ├── url.ts                # Modern & legacy TipidPC URL builders/parsers
│   │   └── storage.ts            # Typed chrome.storage wrapper
│   ├── extractor/
│   │   ├── selectors.ts          # Single source of truth for TipidPC DOM selectors
│   │   ├── userItemsParser.ts    # Parses /users/<username>/items (+ legacy .php) -> ListingStub[] + nextPageUrl
│   │   ├── itemDetailParser.ts   # Parses /items/<id> (+ legacy .php) -> ListingDetail
│   │   └── contentScript.ts      # Live-page DOM extractor for active tabs
│   ├── parser/
│   │   ├── laptopParser.ts       # Main pipeline: raw listing -> LaptopSpecs
│   │   ├── brandModel.ts         # Brand & sub-brand/model extraction
│   │   ├── cpuParser.ts          # Intel / AMD / Apple CPU normalization
│   │   ├── gpuParser.ts          # Mobile GPU extraction + VRAM span masking + iGPU inference
│   │   ├── memoryStorage.ts      # RAM & Storage GB normalizer
│   │   ├── conditionParser.ts    # TipidPC PH slang + condition badge parser
│   │   └── accessoryFilter.ts    # Filters out non-laptop accessories (chargers, bags, etc.)
│   ├── benchmarks/
│   │   ├── seed-laptop-gpus.json # ~120+ mobile GPU baseline scores & aliases
│   │   ├── aliasMatcher.ts       # Maps parsed GPU strings -> canonical gpu_key
│   │   ├── providers/
│   │   │   ├── types.ts          # BenchmarkProvider interface
│   │   │   ├── notebookcheck.ts  # NotebookCheck mobile GPU table parser
│   │   │   └── passmark.ts       # PassMark G3D mobile GPU table parser
│   │   └── benchmarkSync.ts      # Orchestrates external refresh -> Apps Script
│   ├── background/
│   │   ├── serviceWorker.ts      # MV3 message router & lifecycle
│   │   ├── pageFetcher.ts        # Offscreen fetch + background-tab fallback
│   │   ├── syncOrchestrator.ts   # Incremental diffing, polite queue, progress broadcast
│   │   └── sheetsClient.ts       # Typed client for Apps Script GET/POST API
│   ├── offscreen/
│   │   ├── offscreen.html
│   │   └── offscreen.ts          # DOMParser host for MV3 HTML parsing
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.tsx (or .ts)
│   │   └── styles.css
│   └── options/
│       ├── index.html
│       ├── main.tsx (or .ts)
│       └── styles.css
├── apps-script/
│   ├── Code.gs                   # doGet / doPost JSON API + LockService upsert engine
│   ├── SetupSheet.gs             # One-click initializeSpreadsheet() creating all 8 tabs & formulas
│   └── README.md                 # 5-minute deployment & token setup guide
└── tests/
    ├── fixtures/                 # Sanitized TipidPC HTML & benchmark table snapshots
    ├── extractor/
    ├── parser/
    ├── benchmarks/
    └── background/
```

---

## 10. Risks, Edge Cases & Mitigations

| Risk / Edge Case | Mitigation |
| --- | --- |
| **TipidPC HTML structure differs from expectations** | Capture real sanitized `/users/<username>/items` & `/items/<id>` snapshots in Phase 0; isolate all DOM selectors in `src/extractor/selectors.ts` with snapshot tests (supporting legacy `.php` fallbacks). |
| **TipidPC returns an interstitial or requires active tab rendering** | `PageFetcher` falls back cleanly from `fetch`+Offscreen to a single inactive browser tab inside the user's real session; pauses and prompts user if login/check is needed (never attempts to bypass challenges). |
| **Apps Script `302` redirect on `POST` drops body in `fetch`** | Explicitly include `https://script.googleusercontent.com/*` in `host_permissions` and send `Content-Type: text/plain;charset=utf-8` (standard Apps Script CORS-safe JSON pattern so Chrome avoids preflight issues and follows redirects cleanly). |
| **VRAM misparsed as System RAM** | Mask matched GPU+VRAM character spans before running RAM extraction; cover with unit tests (e.g., `"RTX 4060 8GB 16GB RAM"`). |
| **External benchmark site changes HTML layout** | `BenchmarkProvider` fails softly without breaking listing sync; bundled `seed-laptop-gpus.json` + `GPU_Benchmarks` sheet tab remain fully functional offline, and PassMark serves as secondary provider. |
| **Partial/failed seller crawl accidentally marks items `Removed`** | Seller is only added to `syncedSellers` if page 1 parsed cleanly with `> 0` listing containers (or an explicit "no active items" empty-state indicator) and no unhandled fetch errors occurred. |
| **Accidental secret/seller leak to public GitHub repo** | `.gitignore` blocks `config.local.json` and `.env*`; sellers and tokens live only in `chrome.storage` and the private Google Sheet `Config` tab. |
