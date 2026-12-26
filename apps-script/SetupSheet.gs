/**
 * TipidPC Laptop Tracker — Google Sheets Initializer
 *
 * Non-destructive setup script that creates any missing tabs and configures
 * headers, disjoint zones, Row-1 ARRAYFORMULAs, QUERY views, data validation,
 * number formats, column widths, and conditional formatting.
 */

var SHEET_TABS = [
  "Config",
  "GPU_Benchmarks",
  "Raw_Listings",
  "By_Price",
  "By_GPU_Power",
  "Best_Value",
  "Price_Drops",
  "Unmatched_GPUs"
];

var CONFIG_DEFAULTS = [
  ["skip_accessories", true],
  ["min_laptop_price_php", 5000],
  ["benchmark_source", "notebookcheck"],
  ["last_full_sync", ""]
];

var GPU_BENCHMARKS_HEADERS = [
  "gpu_key",
  "display_name",
  "benchmark_score",
  "gpu_class",
  "vram_gb",
  "tier",
  "source",
  "lock_manual",
  "last_updated"
];

var RAW_LISTINGS_ZONE1_HEADERS = [
  "listing_id",
  "seller",
  "status",
  "title",
  "price_php",
  "prev_price_php",
  "brand",
  "model",
  "cpu",
  "gpu_parsed",
  "ram_gb",
  "storage_gb",
  "condition",
  "first_seen",
  "last_seen",
  "url",
  "meta_hash"
];

var RAW_LISTINGS_ZONE3_FORMULAS = {
  S1: '={"price_delta"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(E2:E)*ISNUMBER(F2:F), E2:E-F2:F, )))}',
  T1: '={"gpu_effective"; ARRAYFORMULA(IF(A2:A="", , IF(R2:R<>"", R2:R, J2:J)))}',
  U1: '={"gpu_score"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 3, FALSE))))}',
  V1: '={"gpu_vram_gb"; ARRAYFORMULA(IF(A2:A="", , IFERROR(VLOOKUP(T2:T, GPU_Benchmarks!$A$2:$F, 5, FALSE))))}',
  W1: '={"perf_per_1k_php"; ARRAYFORMULA(IF(A2:A="", , IF(ISNUMBER(U2:U)*ISNUMBER(E2:E)*(E2:E>0), ROUND((U2:U/E2:E)*1000, 2), )))}'
};

var VIEW_FORMULAS = {
  By_Price: '=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, V, I, K, L, M, E, S, W, P WHERE C = \'Active\' AND E IS NOT NULL ORDER BY E ASC", 1), "No active listings yet.")',
  By_GPU_Power: '=IFNA(QUERY(Raw_Listings!A:W, "SELECT T, U, V, W, E, S, B, G, H, I, K, L, M, P WHERE C = \'Active\' AND U IS NOT NULL ORDER BY U DESC, E ASC", 1), "No scored GPU listings yet.")',
  Best_Value: '=IFNA(QUERY(Raw_Listings!A:W, "SELECT W, T, U, E, S, B, G, H, I, K, L, M, P WHERE C = \'Active\' AND W IS NOT NULL ORDER BY W DESC, E ASC", 1), "No scored listings yet.")',
  Price_Drops: '=IFNA(QUERY(Raw_Listings!A:W, "SELECT B, G, H, T, U, F, E, S, M, O, P WHERE C = \'Active\' AND S < 0 ORDER BY S ASC", 1), "No price drops detected yet.")',
  Unmatched_GPUs: '=IFNA(QUERY(Raw_Listings!A:W, "SELECT A, B, D, J, R, E, P WHERE C = \'Active\' AND U IS NULL ORDER BY O DESC", 1), "All active laptops have GPU scores!")'
};

/**
 * Entry point to initialize or repair the TipidPC Laptop Tracker spreadsheet.
 * Safe to re-run on existing spreadsheets: never wipes user settings or data rows.
 */
function initializeSpreadsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error("No active spreadsheet found.");
  }

  var sheets = {};
  for (var i = 0; i < SHEET_TABS.length; i++) {
    var name = SHEET_TABS[i];
    sheets[name] = ensureSheet_(ss, name);
  }

  setupConfigTab_(sheets.Config);
  setupGpuBenchmarksTab_(sheets.GPU_Benchmarks);
  setupRawListingsTab_(sheets.Raw_Listings, sheets.GPU_Benchmarks);
  setupViewTabs_(sheets);
}

function ensureSheet_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function isEmptyCell_(val) {
  return val === "" || val === null || val === undefined;
}

function setupConfigTab_(sheet) {
  sheet.getRange("A1:C1").setValues([["seller_usernames", "setting", "value"]]);
  sheet.getRange("A1:C1").setFontWeight("bold");
  sheet.setFrozenRows(1);

  var existingRange = sheet.getRange("B2:C5");
  var existingValues = existingRange.getValues();
  var updatedValues = [];

  for (var i = 0; i < CONFIG_DEFAULTS.length; i++) {
    var row = existingValues[i] || ["", ""];
    var settingName = isEmptyCell_(row[0]) ? CONFIG_DEFAULTS[i][0] : row[0];
    var settingValue = isEmptyCell_(row[1]) ? CONFIG_DEFAULTS[i][1] : row[1];
    updatedValues.push([settingName, settingValue]);
  }
  existingRange.setValues(updatedValues);

  sheet.setColumnWidth(1, 200);
  sheet.setColumnWidth(2, 200);
  sheet.setColumnWidth(3, 220);
}

function setupGpuBenchmarksTab_(sheet) {
  sheet.getRange(1, 1, 1, GPU_BENCHMARKS_HEADERS.length).setValues([GPU_BENCHMARKS_HEADERS]);
  sheet.getRange(1, 1, 1, GPU_BENCHMARKS_HEADERS.length).setFontWeight("bold");
  sheet.setFrozenRows(1);

  sheet.getRange("C2:C").setNumberFormat("#,##0");

  var widths = [200, 280, 130, 90, 90, 70, 120, 100, 190];
  for (var c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
}

function setupRawListingsTab_(sheet, gpuSheet) {
  // Zone 1: Script-managed headers A1:Q1
  sheet.getRange(1, 1, 1, RAW_LISTINGS_ZONE1_HEADERS.length).setValues([RAW_LISTINGS_ZONE1_HEADERS]);

  // Zone 2: User-managed override header R1 + validation dropdown on R2:R
  sheet.getRange("R1").setValue("manual_gpu_override");
  var gpuKeyRange = gpuSheet.getRange("A2:A");
  var validationRule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(gpuKeyRange, true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange("R2:R").setDataValidation(validationRule);

  // Zone 3: Row-1 ARRAYFORMULAs in S1:W1
  sheet.getRange("S1").setFormula(RAW_LISTINGS_ZONE3_FORMULAS.S1);
  sheet.getRange("T1").setFormula(RAW_LISTINGS_ZONE3_FORMULAS.T1);
  sheet.getRange("U1").setFormula(RAW_LISTINGS_ZONE3_FORMULAS.U1);
  sheet.getRange("V1").setFormula(RAW_LISTINGS_ZONE3_FORMULAS.V1);
  sheet.getRange("W1").setFormula(RAW_LISTINGS_ZONE3_FORMULAS.W1);

  sheet.getRange("A1:W1").setFontWeight("bold");
  sheet.setFrozenRows(1);

  // Hide Column Q (meta_hash, column 17)
  sheet.hideColumns(17);

  // Number formats
  sheet.getRange("E2:F").setNumberFormat("₱#,##0");
  sheet.getRange("S2:S").setNumberFormat("+#,##0;-#,##0;0");
  sheet.getRange("U2:U").setNumberFormat("#,##0");
  sheet.getRange("W2:W").setNumberFormat("#,##0.00");

  // Conditional formatting: muted gray for Removed, green tint for price drops
  var fullDataRange = sheet.getRange("A2:W");
  var removedRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=$C2="Removed"')
    .setBackground("#f3f4f6")
    .setFontColor("#6b7280")
    .setRanges([fullDataRange])
    .build();
  var priceDropRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied("=$S2<0")
    .setBackground("#dcfce7")
    .setRanges([fullDataRange])
    .build();
  sheet.setConditionalFormatRules([removedRule, priceDropRule]);

  var widths = [
    100, // A listing_id
    130, // B seller
    90,  // C status
    300, // D title
    110, // E price_php
    110, // F prev_price_php
    100, // G brand
    160, // H model
    170, // I cpu
    160, // J gpu_parsed
    80,  // K ram_gb
    95,  // L storage_gb
    110, // M condition
    170, // N first_seen
    170, // O last_seen
    220, // P url
    140, // Q meta_hash (hidden)
    180, // R manual_gpu_override
    110, // S price_delta
    160, // T gpu_effective
    100, // U gpu_score
    100, // V gpu_vram_gb
    120  // W perf_per_1k_php
  ];
  for (var c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
}

function setupViewTabs_(sheets) {
  var viewNames = Object.keys(VIEW_FORMULAS);
  for (var i = 0; i < viewNames.length; i++) {
    var tabName = viewNames[i];
    var viewSheet = sheets[tabName];
    viewSheet.getRange("A1").setFormula(VIEW_FORMULAS[tabName]);
    viewSheet.getRange("1:1").setFontWeight("bold");
    viewSheet.setFrozenRows(1);
  }
}
