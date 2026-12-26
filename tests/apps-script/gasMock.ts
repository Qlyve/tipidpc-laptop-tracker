import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

export interface MockDataValidation {
  sourceRangeA1: string;
  sourceSheetName: string;
  showDropdown: boolean;
  allowInvalid: boolean;
}

export interface MockConditionalFormatRule {
  formula: string;
  background?: string;
  fontColor?: string;
  ranges: string[];
}

export interface RangeBounds {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

function colLettersToNumber(letters: string): number {
  let num = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

function numberToColLetters(col: number): string {
  let n = col;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function parseA1Range(a1: string, maxRows: number, maxCols: number): RangeBounds {
  const trimmed = a1.trim();
  const rowOnlyMatch = /^(\d+):(\d+)$/.exec(trimmed);
  if (rowOnlyMatch) {
    const r1 = Number(rowOnlyMatch[1]);
    const r2 = Number(rowOnlyMatch[2]);
    return { r1, c1: 1, r2, c2: maxCols };
  }

  const parts = trimmed.split(":");
  const startMatch = /^([A-Za-z]+)(\d+)$/.exec(parts[0] ?? "");
  if (!startMatch) {
    throw new Error(`Unsupported A1 notation: ${a1}`);
  }
  const c1 = colLettersToNumber(startMatch[1] ?? "A");
  const r1 = Number(startMatch[2]);

  if (parts.length === 1) {
    return { r1, c1, r2: r1, c2: c1 };
  }

  const endPart = parts[1] ?? "";
  const endCellMatch = /^([A-Za-z]+)(\d+)$/.exec(endPart);
  if (endCellMatch) {
    return {
      r1,
      c1,
      r2: Number(endCellMatch[2]),
      c2: colLettersToNumber(endCellMatch[1] ?? "A")
    };
  }

  const endColOnlyMatch = /^([A-Za-z]+)$/.exec(endPart);
  if (endColOnlyMatch) {
    return {
      r1,
      c1,
      r2: Math.max(maxRows, r1),
      c2: colLettersToNumber(endColOnlyMatch[1] ?? "A")
    };
  }

  throw new Error(`Unsupported A1 range end: ${a1}`);
}

export class MockRange {
  constructor(
    private readonly sheet: MockSheet,
    public readonly bounds: RangeBounds
  ) {}

  getSheet(): MockSheet {
    return this.sheet;
  }

  getA1Notation(): string {
    const start = `${numberToColLetters(this.bounds.c1)}${this.bounds.r1}`;
    const end = `${numberToColLetters(this.bounds.c2)}${this.bounds.r2}`;
    return start === end ? start : `${start}:${end}`;
  }

  getValues(): unknown[][] {
    const out: unknown[][] = [];
    for (let r = this.bounds.r1; r <= this.bounds.r2; r++) {
      const row: unknown[] = [];
      for (let c = this.bounds.c1; c <= this.bounds.c2; c++) {
        row.push(this.sheet.getCellValue(r, c));
      }
      out.push(row);
    }
    return out;
  }

  getValue(): unknown {
    return this.sheet.getCellValue(this.bounds.r1, this.bounds.c1);
  }

  setValues(values: unknown[][]): MockRange {
    const expectedRows = this.bounds.r2 - this.bounds.r1 + 1;
    const expectedCols = this.bounds.c2 - this.bounds.c1 + 1;
    if (values.length !== expectedRows) {
      throw new Error(
        `setValues row count mismatch on ${this.getA1Notation()}: expected ${expectedRows}, got ${values.length}`
      );
    }
    this.sheet.recordValueWrite(this.bounds);
    for (let r = 0; r < expectedRows; r++) {
      const row = values[r] ?? [];
      if (row.length !== expectedCols) {
        throw new Error(
          `setValues col count mismatch on ${this.getA1Notation()}: expected ${expectedCols}, got ${row.length}`
        );
      }
      for (let c = 0; c < expectedCols; c++) {
        this.sheet.setCellValue(this.bounds.r1 + r, this.bounds.c1 + c, row[c]);
      }
    }
    return this;
  }

  setValue(val: unknown): MockRange {
    this.sheet.recordValueWrite(this.bounds);
    for (let r = this.bounds.r1; r <= this.bounds.r2; r++) {
      for (let c = this.bounds.c1; c <= this.bounds.c2; c++) {
        this.sheet.setCellValue(r, c, val);
      }
    }
    return this;
  }

  getFormula(): string {
    return this.sheet.getCellFormula(this.bounds.r1, this.bounds.c1);
  }

  setFormula(formula: string): MockRange {
    this.sheet.recordValueWrite(this.bounds);
    for (let r = this.bounds.r1; r <= this.bounds.r2; r++) {
      for (let c = this.bounds.c1; c <= this.bounds.c2; c++) {
        this.sheet.setCellFormula(r, c, formula);
      }
    }
    return this;
  }

  setNumberFormat(fmt: string): MockRange {
    for (let r = this.bounds.r1; r <= this.bounds.r2; r++) {
      for (let c = this.bounds.c1; c <= this.bounds.c2; c++) {
        this.sheet.numberFormats.set(`${r},${c}`, fmt);
      }
    }
    return this;
  }

  setFontWeight(weight: string): MockRange {
    for (let r = this.bounds.r1; r <= this.bounds.r2; r++) {
      for (let c = this.bounds.c1; c <= this.bounds.c2; c++) {
        this.sheet.fontWeights.set(`${r},${c}`, weight);
      }
    }
    return this;
  }

  setDataValidation(rule: MockDataValidation): MockRange {
    this.sheet.validations.set(this.getA1Notation(), rule);
    return this;
  }
}

export class MockSheet {
  private readonly values = new Map<string, unknown>();
  private readonly formulas = new Map<string, string>();
  public readonly numberFormats = new Map<string, string>();
  public readonly fontWeights = new Map<string, string>();
  public readonly validations = new Map<string, MockDataValidation>();
  public readonly hiddenCols = new Set<number>();
  public readonly colWidths = new Map<number, number>();
  public readonly writtenRanges: RangeBounds[] = [];
  public conditionalFormatRules: MockConditionalFormatRule[] = [];
  public frozenRows = 0;
  public appendRowCalls = 0;
  private maxRowUsed = 0;
  private maxColUsed = 23;

  constructor(public readonly name: string) {}

  getName(): string {
    return this.name;
  }

  getMaxRows(): number {
    return Math.max(1000, this.maxRowUsed);
  }

  getMaxColumns(): number {
    return Math.max(26, this.maxColUsed);
  }

  getLastRow(): number {
    let last = 0;
    for (const [key, val] of this.values.entries()) {
      if (val !== "" && val !== null && val !== undefined) {
        const row = Number(key.split(",")[0]);
        if (row > last) last = row;
      }
    }
    for (const [key, f] of this.formulas.entries()) {
      if (f !== "") {
        const row = Number(key.split(",")[0]);
        if (row > last) last = row;
      }
    }
    return last;
  }

  getCellValue(row: number, col: number): unknown {
    const val = this.values.get(`${row},${col}`);
    return val === undefined ? "" : val;
  }

  setCellValue(row: number, col: number, val: unknown): void {
    const key = `${row},${col}`;
    if (val === "" || val === null || val === undefined) {
      this.values.set(key, "");
    } else {
      this.values.set(key, val);
    }
    if (row > this.maxRowUsed) this.maxRowUsed = row;
    if (col > this.maxColUsed) this.maxColUsed = col;
  }

  getCellFormula(row: number, col: number): string {
    return this.formulas.get(`${row},${col}`) ?? "";
  }

  setCellFormula(row: number, col: number, formula: string): void {
    this.formulas.set(`${row},${col}`, formula);
    if (row > this.maxRowUsed) this.maxRowUsed = row;
    if (col > this.maxColUsed) this.maxColUsed = col;
  }

  recordValueWrite(bounds: RangeBounds): void {
    this.writtenRanges.push(bounds);
  }

  clearWriteLog(): void {
    this.writtenRanges.length = 0;
  }

  getRange(
    rowOrA1: number | string,
    col?: number,
    numRows?: number,
    numCols?: number
  ): MockRange {
    if (typeof rowOrA1 === "string") {
      const bounds = parseA1Range(
        rowOrA1,
        this.getMaxRows(),
        this.getMaxColumns()
      );
      return new MockRange(this, bounds);
    }
    const r1 = rowOrA1;
    const c1 = col ?? 1;
    const r2 = r1 + (numRows ?? 1) - 1;
    const c2 = c1 + (numCols ?? 1) - 1;
    return new MockRange(this, { r1, c1, r2, c2 });
  }

  setFrozenRows(rows: number): void {
    this.frozenRows = rows;
  }

  getFrozenRows(): number {
    return this.frozenRows;
  }

  hideColumns(columnIndex: number, numColumns = 1): void {
    for (let i = 0; i < numColumns; i++) {
      this.hiddenCols.add(columnIndex + i);
    }
  }

  setColumnWidth(columnPosition: number, width: number): void {
    this.colWidths.set(columnPosition, width);
  }

  setConditionalFormatRules(rules: MockConditionalFormatRule[]): void {
    this.conditionalFormatRules = rules;
  }

  getConditionalFormatRules(): MockConditionalFormatRule[] {
    return this.conditionalFormatRules;
  }

  appendRow(rowContents: unknown[]): void {
    this.appendRowCalls++;
    const nextRow = this.getLastRow() + 1;
    this.getRange(nextRow, 1, 1, rowContents.length).setValues([rowContents]);
  }
}

export class MockSpreadsheet {
  private readonly sheets: MockSheet[] = [];

  constructor(initialSheetNames: string[] = ["Sheet1"]) {
    for (const name of initialSheetNames) {
      this.sheets.push(new MockSheet(name));
    }
  }

  getSheetByName(name: string): MockSheet | null {
    return this.sheets.find((s) => s.name === name) ?? null;
  }

  insertSheet(name: string): MockSheet {
    const existing = this.getSheetByName(name);
    if (existing) {
      throw new Error(`Sheet ${name} already exists`);
    }
    const sheet = new MockSheet(name);
    this.sheets.push(sheet);
    return sheet;
  }

  getSheets(): MockSheet[] {
    return [...this.sheets];
  }
}

export interface GasRuntime {
  spreadsheet: MockSpreadsheet;
  scriptProperties: Map<string, string>;
  lockStats: {
    waitLockCalls: number;
    releaseLockCalls: number;
    locked: boolean;
  };
  initializeSpreadsheet: () => void;
  doGet: (e: { parameter?: Record<string, string> }) => { getContent: () => string };
  doPost: (e: { postData?: { contents?: string } }) => { getContent: () => string };
}

export function createGasRuntime(options?: {
  syncToken?: string | null;
  initialSheets?: string[];
}): GasRuntime {
  const spreadsheet = new MockSpreadsheet(options?.initialSheets ?? ["Sheet1"]);
  const scriptProperties = new Map<string, string>();
  if (options?.syncToken !== null) {
    scriptProperties.set("SYNC_TOKEN", options?.syncToken ?? "test-secret-token-32-chars-minimum!");
  }

  const lockStats = {
    waitLockCalls: 0,
    releaseLockCalls: 0,
    locked: false
  };

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => spreadsheet,
    newDataValidation: () => {
      let sourceRangeA1 = "";
      let sourceSheetName = "";
      let showDropdown = true;
      let allowInvalid = true;
      const builder = {
        requireValueInRange(range: MockRange, dropdown = true) {
          sourceRangeA1 = range.getA1Notation();
          sourceSheetName = range.getSheet().getName();
          showDropdown = dropdown;
          return builder;
        },
        setAllowInvalid(allow: boolean) {
          allowInvalid = allow;
          return builder;
        },
        build(): MockDataValidation {
          return { sourceRangeA1, sourceSheetName, showDropdown, allowInvalid };
        }
      };
      return builder;
    },
    newConditionalFormatRule: () => {
      let formula = "";
      let background: string | undefined;
      let fontColor: string | undefined;
      let ranges: string[] = [];
      const builder = {
        whenFormulaSatisfied(f: string) {
          formula = f;
          return builder;
        },
        setBackground(bg: string) {
          background = bg;
          return builder;
        },
        setFontColor(fc: string) {
          fontColor = fc;
          return builder;
        },
        setRanges(r: MockRange[]) {
          ranges = r.map((rng) => rng.getA1Notation());
          return builder;
        },
        build(): MockConditionalFormatRule {
          return { formula, background, fontColor, ranges };
        }
      };
      return builder;
    }
  };

  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (key: string) => scriptProperties.get(key) ?? null,
      setProperty: (key: string, val: string) => {
        scriptProperties.set(key, val);
      }
    })
  };

  const LockService = {
    getScriptLock: () => ({
      waitLock: (_timeoutMs: number) => {
        lockStats.waitLockCalls++;
        lockStats.locked = true;
      },
      releaseLock: () => {
        lockStats.releaseLockCalls++;
        lockStats.locked = false;
      }
    })
  };

  const ContentService = {
    MimeType: { JSON: "JSON" },
    createTextOutput: (content: string) => {
      let mimeType = "TEXT";
      const output = {
        setMimeType(type: string) {
          mimeType = type;
          return output;
        },
        getContent: () => content,
        getMimeType: () => mimeType
      };
      return output;
    }
  };

  const context = vm.createContext({
    SpreadsheetApp,
    PropertiesService,
    LockService,
    ContentService,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    Math,
    JSON,
    Error,
    isFinite,
    isNaN
  });

  const setupPath = path.resolve(process.cwd(), "apps-script/SetupSheet.gs");
  const codePath = path.resolve(process.cwd(), "apps-script/Code.gs");
  vm.runInContext(fs.readFileSync(setupPath, "utf8"), context, { filename: "SetupSheet.gs" });
  vm.runInContext(fs.readFileSync(codePath, "utf8"), context, { filename: "Code.gs" });

  return {
    spreadsheet,
    scriptProperties,
    lockStats,
    initializeSpreadsheet: context.initializeSpreadsheet as GasRuntime["initializeSpreadsheet"],
    doGet: context.doGet as GasRuntime["doGet"],
    doPost: context.doPost as GasRuntime["doPost"]
  };
}
