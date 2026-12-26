/**
 * TipidPC Laptop Tracker — Google Apps Script Web App API
 *
 * Exposes doGet (action=index) and doPost (action=upsert_listings, upsert_benchmarks).
 * Authenticated via ScriptProperties SYNC_TOKEN and serialized with LockService.
 */

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function isAuthorized_(token) {
  var expected = PropertiesService.getScriptProperties().getProperty("SYNC_TOKEN");
  if (!expected || typeof token !== "string" || token.length === 0) {
    return false;
  }
  if (token.length !== expected.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < expected.length; i++) {
    diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function isValidNumber_(val) {
  return typeof val === "number" && isFinite(val);
}

function toSheetValue_(val) {
  if (val === null || val === undefined) {
    return "";
  }
  return val;
}

function normalizePrice_(val) {
  if (val === "" || val === null || val === undefined) {
    return null;
  }
  if (typeof val === "number") {
    return isFinite(val) ? val : null;
  }
  var num = Number(val);
  return isFinite(num) ? num : null;
}

function parseBooleanConfig_(val, fallback) {
  if (val === "" || val === null || val === undefined) {
    return fallback;
  }
  if (typeof val === "boolean") {
    return val;
  }
  var str = String(val).trim().toUpperCase();
  if (str === "TRUE") {
    return true;
  }
  if (str === "FALSE") {
    return false;
  }
  return fallback;
}

function trimTrailingEmptyRows_(rows) {
  var lastNonEmpty = -1;
  for (var i = rows.length - 1; i >= 0; i--) {
    var row = rows[i];
    for (var c = 0; c < row.length; c++) {
      if (row[c] !== "" && row[c] !== null && row[c] !== undefined) {
        lastNonEmpty = i;
        break;
      }
    }
    if (lastNonEmpty !== -1) {
      break;
    }
  }
  return lastNonEmpty === -1 ? [] : rows.slice(0, lastNonEmpty + 1);
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (!isAuthorized_(params.token)) {
    return jsonResponse_({ ok: false, error: "Unauthorized" });
  }

  var action = String(params.action || "index");
  if (action !== "index") {
    return jsonResponse_({ ok: false, error: "Unknown action: " + action });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    return jsonResponse_({ ok: false, error: "No active spreadsheet found" });
  }

  return jsonResponse_(handleGetIndex_(ss));
}

function handleGetIndex_(ss) {
  var configSheet = ss.getSheetByName("Config");
  var gpuSheet = ss.getSheetByName("GPU_Benchmarks");
  var rawSheet = ss.getSheetByName("Raw_Listings");

  var sellers = [];
  var skipAccessories = true;
  var minLaptopPricePhp = 5000;
  var benchmarkSource = "notebookcheck";

  if (configSheet) {
    var configLastRow = configSheet.getLastRow();
    if (configLastRow >= 2) {
      var sellerValues = configSheet.getRange(2, 1, configLastRow - 1, 1).getValues();
      for (var i = 0; i < sellerValues.length; i++) {
        var seller = String(sellerValues[i][0] || "").trim();
        if (seller) {
          sellers.push(seller);
        }
      }
    }

    var cfgValues = configSheet.getRange("C2:C4").getValues();
    skipAccessories = parseBooleanConfig_(cfgValues[0][0], true);
    var parsedMinPrice = normalizePrice_(cfgValues[1][0]);
    if (parsedMinPrice !== null) {
      minLaptopPricePhp = parsedMinPrice;
    }
    var src = String(cfgValues[2][0] || "").trim().toLowerCase();
    if (src === "passmark" || src === "notebookcheck") {
      benchmarkSource = src;
    }
  }

  var benchmarkCount = 0;
  if (gpuSheet) {
    var gpuLastRow = gpuSheet.getLastRow();
    if (gpuLastRow >= 2) {
      var gpuKeyValues = gpuSheet.getRange(2, 1, gpuLastRow - 1, 1).getValues();
      for (var g = 0; g < gpuKeyValues.length; g++) {
        if (String(gpuKeyValues[g][0] || "").trim() !== "") {
          benchmarkCount++;
        }
      }
    }
  }

  var knownListings = {};
  if (rawSheet) {
    var rawLastRow = rawSheet.getLastRow();
    if (rawLastRow >= 2) {
      var rawValues = rawSheet.getRange(2, 1, rawLastRow - 1, 17).getValues();
      for (var r = 0; r < rawValues.length; r++) {
        var row = rawValues[r];
        var listingId = String(row[0] || "").trim();
        if (!listingId) {
          continue;
        }
        var statusRaw = String(row[2] || "").trim();
        knownListings[listingId] = {
          seller: String(row[1] || "").trim(),
          price_php: normalizePrice_(row[4]),
          meta_hash: String(row[16] || ""),
          status: statusRaw === "Removed" ? "Removed" : "Active"
        };
      }
    }
  }

  return {
    ok: true,
    sellers: sellers,
    config: {
      skipAccessories: skipAccessories,
      minLaptopPricePhp: minLaptopPricePhp,
      benchmarkSource: benchmarkSource
    },
    knownListings: knownListings,
    benchmarkCount: benchmarkCount
  };
}

function doPost(e) {
  var payload;
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "";
    payload = JSON.parse(rawBody);
  } catch (err) {
    return jsonResponse_({ ok: false, error: "Invalid JSON payload" });
  }

  if (!payload || !isAuthorized_(payload.token)) {
    return jsonResponse_({ ok: false, error: "Unauthorized" });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) {
      return jsonResponse_({ ok: false, error: "No active spreadsheet found" });
    }

    if (payload.action === "upsert_listings") {
      return jsonResponse_(handleUpsertListings_(ss, payload));
    }
    if (payload.action === "upsert_benchmarks") {
      return jsonResponse_(handleUpsertBenchmarks_(ss, payload));
    }

    return jsonResponse_({ ok: false, error: "Unknown action: " + String(payload.action || "") });
  } finally {
    lock.releaseLock();
  }
}

function handleUpsertListings_(ss, payload) {
  var rawSheet = ss.getSheetByName("Raw_Listings");
  if (!rawSheet) {
    return { ok: false, error: "Missing Raw_Listings sheet" };
  }

  var mode = String(payload.mode || "single_page_upsert");
  var syncedAt = String(payload.syncedAt || new Date().toISOString());
  var syncedSellers = Array.isArray(payload.syncedSellers) ? payload.syncedSellers : [];
  var seenIdsBySeller = payload.seenIdsBySeller && typeof payload.seenIdsBySeller === "object"
    ? payload.seenIdsBySeller
    : {};
  var listings = Array.isArray(payload.listings) ? payload.listings : [];

  var syncedSellersSet = {};
  for (var s = 0; s < syncedSellers.length; s++) {
    var sellerName = String(syncedSellers[s] || "").trim().toLowerCase();
    if (sellerName) {
      syncedSellersSet[sellerName] = true;
    }
  }

  var seenSetBySeller = {};
  var seenSellers = Object.keys(seenIdsBySeller);
  for (var ssIdx = 0; ssIdx < seenSellers.length; ssIdx++) {
    var keySeller = String(seenSellers[ssIdx]).trim().toLowerCase();
    if (!keySeller) {
      continue;
    }
    var idList = seenIdsBySeller[seenSellers[ssIdx]];
    var idSet = seenSetBySeller[keySeller] || {};
    if (Array.isArray(idList)) {
      for (var k = 0; k < idList.length; k++) {
        var seenId = String(idList[k] || "").trim();
        if (seenId) {
          idSet[seenId] = true;
        }
      }
    }
    seenSetBySeller[keySeller] = idSet;
  }

  var rawLastRow = rawSheet.getLastRow();
  var existingRows = [];
  if (rawLastRow >= 2) {
    existingRows = trimTrailingEmptyRows_(rawSheet.getRange(2, 1, rawLastRow - 1, 17).getValues());
  }

  var indexByListingId = {};
  for (var i = 0; i < existingRows.length; i++) {
    var existingId = String(existingRows[i][0] || "").trim();
    if (existingId) {
      indexByListingId[existingId] = i;
    }
  }

  var inserted = 0;
  var updated = 0;
  var priceDrops = 0;
  var markedRemoved = 0;
  var unchanged = 0;

  var processedIds = {};
  var newRows = [];

  for (var idx = 0; idx < listings.length; idx++) {
    var item = listings[idx];
    if (!item) {
      continue;
    }
    var listingId = String(item.listing_id || "").trim();
    if (!listingId) {
      continue;
    }

    processedIds[listingId] = true;
    var existingRowIdx = indexByListingId[listingId];

    if (existingRowIdx !== undefined) {
      var row = existingRows[existingRowIdx];
      var existingPrice = normalizePrice_(row[4]);
      var newPrice = normalizePrice_(item.price_php);
      var priceChanged = existingPrice !== null && newPrice !== null && newPrice !== existingPrice;
      var isPriceDrop = priceChanged && newPrice < existingPrice;

      if (item.priceOnly === true) {
        row[2] = "Active";
        if (newPrice !== existingPrice) {
          row[4] = newPrice === null ? "" : newPrice;
        }
        if (priceChanged) {
          row[5] = existingPrice;
          if (isPriceDrop) {
            priceDrops++;
          }
        }
        row[14] = syncedAt;
        if (item.meta_hash !== undefined && item.meta_hash !== null) {
          row[16] = String(item.meta_hash);
        }
      } else {
        row[1] = item.seller !== undefined && item.seller !== null ? String(item.seller) : row[1];
        row[2] = "Active";
        row[3] = toSheetValue_(item.title);
        if (newPrice !== existingPrice) {
          row[4] = newPrice === null ? "" : newPrice;
        }
        if (priceChanged) {
          row[5] = existingPrice;
          if (isPriceDrop) {
            priceDrops++;
          }
        }
        row[6] = toSheetValue_(item.brand);
        row[7] = toSheetValue_(item.model);
        row[8] = toSheetValue_(item.cpu);
        row[9] = toSheetValue_(item.gpu_parsed);
        row[10] = toSheetValue_(item.ram_gb);
        row[11] = toSheetValue_(item.storage_gb);
        row[12] = toSheetValue_(item.condition);
        if (row[13] === "" || row[13] === null || row[13] === undefined) {
          row[13] = syncedAt;
        }
        row[14] = syncedAt;
        row[15] = toSheetValue_(item.url);
        row[16] = toSheetValue_(item.meta_hash);
      }

      updated++;
    } else {
      var appendPrice = normalizePrice_(item.price_php);
      var newRow = [
        listingId,
        String(item.seller || ""),
        "Active",
        toSheetValue_(item.title),
        toSheetValue_(appendPrice),
        "",
        toSheetValue_(item.brand),
        toSheetValue_(item.model),
        toSheetValue_(item.cpu),
        toSheetValue_(item.gpu_parsed),
        toSheetValue_(item.ram_gb),
        toSheetValue_(item.storage_gb),
        toSheetValue_(item.condition),
        syncedAt,
        syncedAt,
        toSheetValue_(item.url),
        toSheetValue_(item.meta_hash)
      ];
      newRows.push(newRow);
      inserted++;
    }
  }

  for (var r = 0; r < existingRows.length; r++) {
    var existingRow = existingRows[r];
    var rowId = String(existingRow[0] || "").trim();
    if (!rowId || processedIds[rowId]) {
      continue;
    }

    var rowSeller = String(existingRow[1] || "").trim().toLowerCase();
    var seenForSeller = seenSetBySeller[rowSeller];
    if (seenForSeller && seenForSeller[rowId]) {
      existingRow[2] = "Active";
      existingRow[14] = syncedAt;
      unchanged++;
    } else if (
      mode === "full_seller_sync" &&
      syncedSellersSet[rowSeller] &&
      String(existingRow[2] || "").trim() === "Active"
    ) {
      existingRow[2] = "Removed";
      markedRemoved++;
    }
  }

  if (existingRows.length > 0) {
    rawSheet.getRange(2, 1, existingRows.length, 17).setValues(existingRows);
  }
  if (newRows.length > 0) {
    var appendStartRow = 2 + existingRows.length;
    rawSheet.getRange(appendStartRow, 1, newRows.length, 17).setValues(newRows);
  }

  if (mode === "full_seller_sync") {
    var configSheet = ss.getSheetByName("Config");
    if (configSheet) {
      configSheet.getRange("C5").setValue(syncedAt);
    }
  }

  return {
    ok: true,
    summary: {
      inserted: inserted,
      updated: updated,
      priceDrops: priceDrops,
      markedRemoved: markedRemoved,
      unchanged: unchanged
    }
  };
}

function handleUpsertBenchmarks_(ss, payload) {
  var gpuSheet = ss.getSheetByName("GPU_Benchmarks");
  if (!gpuSheet) {
    return { ok: false, error: "Missing GPU_Benchmarks sheet" };
  }

  var benchmarks = Array.isArray(payload.benchmarks) ? payload.benchmarks : [];
  var lastRow = gpuSheet.getLastRow();
  var rows = [];
  if (lastRow >= 2) {
    rows = trimTrailingEmptyRows_(gpuSheet.getRange(2, 1, lastRow - 1, 9).getValues());
  }

  var indexByKey = {};
  for (var i = 0; i < rows.length; i++) {
    var existingKey = String(rows[i][0] || "").trim();
    if (existingKey) {
      indexByKey[existingKey] = i;
    }
  }

  var nowIso = new Date().toISOString();
  var inserted = 0;
  var updated = 0;
  var skippedLocked = 0;

  for (var b = 0; b < benchmarks.length; b++) {
    var item = benchmarks[b];
    if (!item) {
      continue;
    }
    var gpuKey = String(item.gpu_key || "").trim();
    if (!gpuKey) {
      continue;
    }

    var rowIdx = indexByKey[gpuKey];
    if (rowIdx !== undefined) {
      var existingRow = rows[rowIdx];
      var lockVal = existingRow[7];
      var isLocked = lockVal === true || String(lockVal).trim().toUpperCase() === "TRUE";
      if (isLocked) {
        skippedLocked++;
        continue;
      }

      rows[rowIdx] = [
        gpuKey,
        toSheetValue_(item.display_name || gpuKey),
        isValidNumber_(item.benchmark_score) ? item.benchmark_score : 0,
        toSheetValue_(item.gpu_class),
        toSheetValue_(item.vram_gb),
        toSheetValue_(item.tier),
        toSheetValue_(item.source),
        lockVal === "" || lockVal === null || lockVal === undefined ? false : lockVal,
        nowIso
      ];
      updated++;
    } else {
      indexByKey[gpuKey] = rows.length;
      rows.push([
        gpuKey,
        toSheetValue_(item.display_name || gpuKey),
        isValidNumber_(item.benchmark_score) ? item.benchmark_score : 0,
        toSheetValue_(item.gpu_class),
        toSheetValue_(item.vram_gb),
        toSheetValue_(item.tier),
        toSheetValue_(item.source),
        false,
        nowIso
      ]);
      inserted++;
    }
  }

  if (rows.length > 0) {
    gpuSheet.getRange(2, 1, rows.length, 9).setValues(rows);
  }

  return {
    ok: true,
    inserted: inserted,
    updated: updated,
    skippedLocked: skippedLocked
  };
}
