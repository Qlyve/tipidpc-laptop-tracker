export function renderLocalAppHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TipidPC Laptop Tracker</title>
    <style>
      :root {
        --bg: #0f172a;
        --surface: #1e293b;
        --surface-2: #0b1220;
        --border: #334155;
        --text: #f8fafc;
        --muted: #94a3b8;
        --primary: #3b82f6;
        --primary-hover: #2563eb;
        --success: #22c55e;
        --warn: #f59e0b;
        --danger: #ef4444;
        --radius: 12px;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        background: var(--bg);
        color: var(--text);
        line-height: 1.5;
      }
      .wrap {
        max-width: 820px;
        margin: 0 auto;
        padding: 24px 16px 48px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .title-group h1 { margin: 0; font-size: 22px; }
      .subtitle { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
      .header-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .pill {
        display: inline-flex;
        align-items: center;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        background: #1e293b;
        border: 1px solid var(--border);
        color: var(--muted);
      }
      .pill.running { background: rgba(59, 130, 246, 0.2); border-color: var(--primary); color: #93c5fd; }
      .pill.ok { background: rgba(34, 197, 94, 0.16); border-color: var(--success); color: #86efac; }
      .pill.err { background: rgba(239, 68, 68, 0.16); border-color: var(--danger); color: #fca5a5; }
      .card {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .card h2 { margin: 0; font-size: 16px; }
      .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
      .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
      button {
        cursor: pointer;
        border: 1px solid transparent;
        border-radius: 8px;
        font-weight: 600;
        font-size: 14px;
        padding: 10px 16px;
        transition: background 0.15s, opacity 0.15s;
      }
      button:disabled { opacity: 0.55; cursor: not-allowed; }
      .btn-primary { background: var(--primary); color: #fff; }
      .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
      .btn-big { font-size: 16px; padding: 13px 22px; flex: 1; min-width: 220px; }
      .btn-secondary { background: #334155; color: var(--text); }
      .btn-secondary:hover:not(:disabled) { background: #475569; }
      .btn-danger { background: rgba(239, 68, 68, 0.2); border-color: var(--danger); color: #fca5a5; }
      .btn-danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.35); }
      .btn-ghost { background: transparent; border-color: var(--border); color: var(--text); padding: 8px 12px; font-size: 13px; }
      .btn-ghost:hover:not(:disabled) { background: rgba(148, 163, 184, 0.12); }
      input[type="text"], input[type="password"], input[type="number"], select {
        width: 100%;
        padding: 9px 11px;
        border-radius: 8px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--text);
        font-size: 14px;
      }
      label.field { display: flex; flex-direction: column; gap: 5px; font-size: 13px; color: var(--muted); }
      label.check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; }
      .banner {
        padding: 10px 12px;
        border-radius: 8px;
        font-size: 13px;
        border: 1px solid var(--border);
        background: var(--surface-2);
      }
      .banner.success { border-color: var(--success); color: #86efac; }
      .banner.warn { border-color: var(--warn); color: #fde68a; }
      .banner.error { border-color: var(--danger); color: #fca5a5; }
      .banner.info { border-color: var(--primary); color: #93c5fd; }
      .hidden { display: none !important; }
      .progress-track {
        width: 100%;
        height: 10px;
        border-radius: 999px;
        background: var(--surface-2);
        overflow: hidden;
        border: 1px solid var(--border);
      }
      .progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #3b82f6, #22c55e);
        transition: width 0.25s ease;
      }
      .log-box {
        background: var(--surface-2);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 10px;
        font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
        font-size: 12px;
        color: #cbd5e1;
        max-height: 150px;
        overflow-y: auto;
        white-space: pre-wrap;
      }
      .stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
        gap: 8px;
      }
      .stat {
        background: var(--surface-2);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
      }
      .stat .val { font-size: 18px; font-weight: 700; }
      .stat .lbl { font-size: 11px; color: var(--muted); }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        background: rgba(59, 130, 246, 0.16);
        border: 1px solid rgba(59, 130, 246, 0.45);
        font-size: 13px;
      }
      .chip button {
        padding: 0 4px;
        font-size: 14px;
        background: transparent;
        color: #93c5fd;
        border: none;
      }
      .muted { color: var(--muted); font-size: 12px; }
      details summary { cursor: pointer; font-weight: 600; font-size: 15px; user-select: none; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <header>
        <div class="title-group">
          <h1>TipidPC Laptop Tracker</h1>
          <p class="subtitle" id="headerSub">Local One-Click App · No extension needed</p>
        </div>
        <div class="header-actions">
          <span class="pill" id="statusPill">Idle</span>
          <button type="button" class="btn-ghost" id="openSheetBtn">Open Google Sheet</button>
          <button type="button" class="btn-ghost" id="quitBtn" title="Stop local server">Quit App</button>
        </div>
      </header>

      <div id="banner" class="banner hidden"></div>

      <section class="card">
        <div class="row">
          <button type="button" class="btn-primary btn-big" id="syncBtn">Sync All Sellers</button>
          <button type="button" class="btn-danger hidden" id="cancelBtn">Cancel</button>
        </div>

        <div id="progressWrap" class="hidden">
          <div class="row" style="justify-content: space-between; margin-bottom: 6px;">
            <span id="progressStage" class="muted">Syncing...</span>
            <span id="progressPct" class="muted">0%</span>
          </div>
          <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
          <p id="progressMsg" class="muted" style="margin: 6px 0 0;"></p>
        </div>

        <div id="logBox" class="log-box hidden"></div>

        <div class="row">
          <input type="text" id="singleUrlInput" placeholder="Paste any TipidPC seller or item URL to extract one page..." style="flex: 1; min-width: 220px;" />
          <button type="button" class="btn-secondary" id="extractUrlBtn">Extract URL</button>
        </div>

        <div class="row">
          <button type="button" class="btn-ghost" id="refreshBenchBtn">Refresh GPU Benchmarks</button>
          <button type="button" class="btn-ghost" id="seedBenchBtn">Seed Default GPUs</button>
        </div>
      </section>

      <section class="card">
        <h2>Last Sync Summary</h2>
        <div id="summaryBody" class="muted">No sync run recorded yet.</div>
      </section>

      <section class="card">
        <details id="settingsDetails" open>
          <summary>Settings (saved locally in config.local.json)</summary>
          <div style="display: flex; flex-direction: column; gap: 14px; margin-top: 14px;">
            <div>
              <div class="muted" style="margin-bottom: 6px;">TipidPC Sellers</div>
              <div class="row" style="margin-bottom: 8px;">
                <input type="text" id="sellerInput" placeholder="Username or https://tipidpc.com/users/<name>/items" style="flex: 1;" />
                <button type="button" class="btn-secondary" id="addSellerBtn">Add</button>
              </div>
              <div id="sellerChips" class="chips"></div>
            </div>

            <label class="check">
              <input type="checkbox" id="syncSellersFromSheet" />
              <span>Also pull seller usernames from Google Sheet <code>Config</code> tab</span>
            </label>

            <label class="field">
              <span>Apps Script Web App URL</span>
              <input type="text" id="appsScriptWebAppUrl" placeholder="https://script.google.com/macros/s/.../exec" />
            </label>

            <label class="field">
              <span>Sync Token</span>
              <div class="row">
                <input type="password" id="syncToken" placeholder="Your SYNC_TOKEN secret" style="flex: 1;" />
                <button type="button" class="btn-ghost" id="toggleTokenBtn">Show</button>
              </div>
            </label>

            <label class="field">
              <span>Google Spreadsheet URL</span>
              <input type="text" id="spreadsheetUrl" placeholder="https://docs.google.com/spreadsheets/d/.../edit" />
            </label>

            <div class="row">
              <button type="button" class="btn-secondary" id="testConnBtn">Test Connection</button>
              <span id="connStatus" class="muted"></span>
            </div>

            <div class="grid-2">
              <label class="field">
                <span>Min Delay (ms)</span>
                <input type="number" id="minDelayMs" min="0" step="100" />
              </label>
              <label class="field">
                <span>Max Delay (ms)</span>
                <input type="number" id="maxDelayMs" min="0" step="100" />
              </label>
              <label class="field">
                <span>Max Pages / Seller</span>
                <input type="number" id="maxPagesPerSeller" min="1" max="50" />
              </label>
              <label class="field">
                <span>Min Laptop Price (PHP)</span>
                <input type="number" id="minLaptopPricePhp" min="0" step="500" />
              </label>
            </div>

            <label class="field">
              <span>GPU Benchmark Provider</span>
              <select id="benchmarkSource">
                <option value="notebookcheck">NotebookCheck (Time Spy Graphics)</option>
                <option value="passmark">PassMark (G3D Mark)</option>
              </select>
            </label>

            <label class="check">
              <input type="checkbox" id="skipAccessories" />
              <span>Skip non-laptop accessories &amp; items below Min Price</span>
            </label>
            <label class="check">
              <input type="checkbox" id="forceRefreshDetails" />
              <span>Force refresh item details even when unchanged</span>
            </label>

            <div class="row">
              <button type="button" class="btn-primary" id="saveBtn">Save Settings</button>
            </div>
          </div>
        </details>
      </section>
    </div>

    <script>
      const $ = (id) => document.getElementById(id);
      let sellers = [];
      let formLoaded = false;
      let isSyncing = false;
      let spreadsheetUrl = "";

      function showBanner(msg, tone = "info") {
        const el = $("banner");
        el.textContent = msg;
        el.className = "banner " + tone;
      }

      async function api(path, body) {
        const res = await fetch(path, body ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        } : undefined);
        return res.json();
      }

      function renderSellers() {
        const box = $("sellerChips");
        box.innerHTML = "";
        if (!sellers.length) {
          const span = document.createElement("span");
          span.className = "muted";
          span.textContent = "No local sellers added yet.";
          box.appendChild(span);
          return;
        }
        sellers.forEach((s, idx) => {
          const chip = document.createElement("span");
          chip.className = "chip";
          chip.textContent = s;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = "×";
          btn.onclick = () => { sellers.splice(idx, 1); renderSellers(); };
          chip.appendChild(btn);
          box.appendChild(chip);
        });
      }

      function renderSummary(s) {
        const box = $("summaryBody");
        if (!s) {
          box.className = "muted";
          box.textContent = "No sync run recorded yet.";
          return;
        }
        box.className = "";
        box.innerHTML = \`
          <div class="stats">
            <div class="stat"><div class="val">+\${s.inserted}</div><div class="lbl">Inserted</div></div>
            <div class="stat"><div class="val">\${s.updated}</div><div class="lbl">Updated</div></div>
            <div class="stat"><div class="val">\${s.priceDrops}</div><div class="lbl">Price Drops</div></div>
            <div class="stat"><div class="val">\${s.markedRemoved}</div><div class="lbl">Removed</div></div>
            <div class="stat"><div class="val">\${s.skippedAccessories}</div><div class="lbl">Skipped</div></div>
          </div>
          <p class="muted" style="margin: 8px 0 0;">
            Last run: \${new Date(s.finishedAt).toLocaleString()} · Found \${s.totalFound} · Details fetched \${s.detailsFetched}
            \${s.error ? " · Error: " + s.error : ""}
          </p>
        \`;
      }

      function computePct(p) {
        if (!p) return 0;
        if (p.stage === "completed" || p.stage === "cancelled" || p.stage === "error") return 100;
        if (p.stage === "uploading") return 92;
        if (p.stage === "fetching_details" && p.detailTotal > 0) {
          return Math.round(40 + (p.detailCompleted / p.detailTotal) * 50);
        }
        if (p.stage === "crawling_seller" && p.totalSellers > 0) {
          return Math.round(10 + (p.currentSellerIndex / p.totalSellers) * 30);
        }
        return p.inProgress ? 10 : 0;
      }

      function applyState(state) {
        if (!state || !state.ok) return;
        const { settings, progress, lastSummary, logs } = state;
        spreadsheetUrl = settings.spreadsheetUrl || "";

        if (!formLoaded) {
          formLoaded = true;
          sellers = [...(settings.sellers || [])];
          renderSellers();
          $("syncSellersFromSheet").checked = Boolean(settings.syncSellersFromSheet);
          $("appsScriptWebAppUrl").value = settings.appsScriptWebAppUrl || "";
          $("syncToken").value = settings.syncToken || "";
          $("spreadsheetUrl").value = settings.spreadsheetUrl || "";
          $("minDelayMs").value = settings.minDelayMs ?? 400;
          $("maxDelayMs").value = settings.maxDelayMs ?? 800;
          $("maxPagesPerSeller").value = settings.maxPagesPerSeller ?? 5;
          $("minLaptopPricePhp").value = settings.minLaptopPricePhp ?? 5000;
          $("benchmarkSource").value = settings.benchmarkSource || "notebookcheck";
          $("skipAccessories").checked = Boolean(settings.skipAccessories);
          $("forceRefreshDetails").checked = Boolean(settings.forceRefreshDetails);
          if (settings.appsScriptWebAppUrl && settings.syncToken) {
            $("settingsDetails").open = false;
          }
        }

        isSyncing = Boolean(progress && progress.inProgress);
        const pill = $("statusPill");
        pill.textContent = isSyncing ? "Syncing..." : (progress?.stage === "error" ? "Error" : "Idle");
        pill.className = "pill " + (isSyncing ? "running" : (progress?.stage === "error" ? "err" : "ok"));

        $("syncBtn").disabled = isSyncing;
        $("syncBtn").textContent = isSyncing
          ? "Syncing Sellers..."
          : \`Sync All Sellers (\${settings.sellers.length}\${settings.syncSellersFromSheet ? "+" : ""})\`;
        $("cancelBtn").classList.toggle("hidden", !isSyncing);

        const showProg = isSyncing || (progress && progress.stage !== "idle");
        $("progressWrap").classList.toggle("hidden", !showProg);
        if (showProg && progress) {
          const pct = computePct(progress);
          $("progressStage").textContent = progress.stage;
          $("progressPct").textContent = pct + "%";
          $("progressFill").style.width = pct + "%";
          $("progressMsg").textContent = progress.message || "";
        }

        const logBox = $("logBox");
        if (Array.isArray(logs) && logs.length > 0) {
          logBox.classList.remove("hidden");
          logBox.textContent = logs.join("\\n");
          logBox.scrollTop = logBox.scrollHeight;
        }

        renderSummary(lastSummary);
      }

      function readFormSettings() {
        return {
          sellers: [...sellers],
          syncSellersFromSheet: $("syncSellersFromSheet").checked,
          appsScriptWebAppUrl: $("appsScriptWebAppUrl").value.trim(),
          syncToken: $("syncToken").value.trim(),
          spreadsheetUrl: $("spreadsheetUrl").value.trim(),
          minDelayMs: Number($("minDelayMs").value || 400),
          maxDelayMs: Number($("maxDelayMs").value || 800),
          maxPagesPerSeller: Number($("maxPagesPerSeller").value || 5),
          minLaptopPricePhp: Number($("minLaptopPricePhp").value || 5000),
          benchmarkSource: $("benchmarkSource").value,
          skipAccessories: $("skipAccessories").checked,
          forceRefreshDetails: $("forceRefreshDetails").checked
        };
      }

      $("addSellerBtn").onclick = () => {
        const val = $("sellerInput").value.trim();
        if (!val) return;
        val.split(/[\\s,;]+/).forEach((part) => {
          const m = part.match(/\\/users\\/([^/?#]+)\\/items/i);
          const clean = (m ? decodeURIComponent(m[1]) : part).replace(/^@+/, "").trim();
          if (clean && !sellers.some((s) => s.toLowerCase() === clean.toLowerCase())) {
            sellers.push(clean);
          }
        });
        $("sellerInput").value = "";
        renderSellers();
      };

      $("toggleTokenBtn").onclick = () => {
        const inp = $("syncToken");
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        $("toggleTokenBtn").textContent = show ? "Hide" : "Show";
      };

      $("saveBtn").onclick = async () => {
        const res = await api("/api/settings", readFormSettings());
        if (res.ok) {
          sellers = [...res.settings.sellers];
          renderSellers();
          spreadsheetUrl = res.settings.spreadsheetUrl || "";
          showBanner("Settings saved to config.local.json.", "success");
        } else {
          showBanner(res.error || "Failed to save settings.", "error");
        }
      };

      $("testConnBtn").onclick = async () => {
        $("connStatus").textContent = "Testing...";
        const res = await api("/api/test-connection", {
          appsScriptWebAppUrl: $("appsScriptWebAppUrl").value.trim(),
          syncToken: $("syncToken").value.trim()
        });
        if (res.ok) {
          const known = Object.keys(res.knownListings || {}).length;
          $("connStatus").textContent = \`Connected! \${res.sellers.length} sheet seller(s), \${known} known listing(s), \${res.benchmarkCount ?? 0} GPU benchmarks.\`;
        } else {
          $("connStatus").textContent = "Failed: " + (res.error || "Unknown error");
        }
      };

      $("syncBtn").onclick = async () => {
        const res = await api("/api/sync/start", {});
        if (res.ok) {
          showBanner("Sync started — checkpoints save to Google Sheets every 15 laptops.", "info");
          await poll();
        } else {
          showBanner(res.error || "Could not start sync.", "error");
        }
      };

      $("cancelBtn").onclick = async () => {
        await api("/api/sync/cancel", {});
        showBanner("Cancelling sync and saving fetched items...", "warn");
      };

      $("extractUrlBtn").onclick = async () => {
        const url = $("singleUrlInput").value.trim();
        if (!url) return;
        $("extractUrlBtn").disabled = true;
        showBanner("Extracting single TipidPC page...", "info");
        try {
          const res = await api("/api/extract-url", { url });
          if (res.ok) {
            showBanner(\`Extracted: +\${res.summary.inserted} new, \${res.summary.updated} updated, \${res.summary.skippedAccessories} skipped.\`, "success");
            $("singleUrlInput").value = "";
            await poll();
          } else {
            showBanner(res.error || "Extract failed.", "error");
          }
        } finally {
          $("extractUrlBtn").disabled = false;
        }
      };

      $("refreshBenchBtn").onclick = async () => {
        $("refreshBenchBtn").disabled = true;
        showBanner("Refreshing mobile GPU benchmarks...", "info");
        try {
          const res = await api("/api/benchmarks/refresh", {});
          showBanner(res.message || res.error || "Done.", res.ok ? "success" : "error");
        } finally {
          $("refreshBenchBtn").disabled = false;
        }
      };

      $("seedBenchBtn").onclick = async () => {
        $("seedBenchBtn").disabled = true;
        showBanner("Seeding default mobile GPUs...", "info");
        try {
          const res = await api("/api/benchmarks/seed", {});
          showBanner(res.message || res.error || "Done.", res.ok ? "success" : "error");
        } finally {
          $("seedBenchBtn").disabled = false;
        }
      };

      $("openSheetBtn").onclick = () => {
        const url = ($("spreadsheetUrl").value || spreadsheetUrl || "").trim();
        if (!url) {
          showBanner("Add your Google Spreadsheet URL in Settings first.", "warn");
          return;
        }
        window.open(url, "_blank", "noopener");
      };

      $("quitBtn").onclick = async () => {
        await api("/api/shutdown", {});
        showBanner("Local app stopped. You can close this tab.", "warn");
      };

      async function poll() {
        try {
          const state = await api("/api/state");
          applyState(state);
        } catch {
          // Server may be shutting down
        }
        setTimeout(poll, isSyncing ? 1000 : 5000);
      }

      poll();
    </script>
  </body>
</html>`;
}
