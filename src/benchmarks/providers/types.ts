import type { BenchmarkSource, GpuBenchmarkEntry } from "../../shared/types";

export interface BenchmarkProviderResult {
  ok: boolean;
  provider: BenchmarkSource;
  entries: GpuBenchmarkEntry[];
  totalParsed: number;
  matchedCount: number;
  error?: string;
}

export interface BenchmarkProvider {
  readonly id: BenchmarkSource;
  readonly name: string;
  readonly url: string;
  parseHtml(html: string, updatedAt?: string): BenchmarkProviderResult;
}

export interface ParsedHtmlTable {
  headers: string[];
  rows: string[][];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  trade: "",
  reg: ""
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(#x?[0-9a-f]+|[a-z]+);/gi,
    (full, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith("#x")) {
        const code = Number.parseInt(lower.slice(2), 16);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      if (lower.startsWith("#")) {
        const code = Number.parseInt(lower.slice(1), 10);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      return NAMED_ENTITIES[lower] ?? full;
    }
  );
}

export function stripHtmlTags(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function extractHtmlTables(html: string): ParsedHtmlTable[] {
  if (!html || typeof html !== "string") {
    return [];
  }

  const sanitized = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");

  const tables: ParsedHtmlTable[] = [];
  const tableRegex = /<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/gi;
  let tableMatch: RegExpExecArray | null;

  while ((tableMatch = tableRegex.exec(sanitized)) !== null) {
    const tableBody = tableMatch[1] ?? "";
    const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let headers: string[] = [];
    const rows: string[][] = [];
    let trMatch: RegExpExecArray | null;

    while ((trMatch = trRegex.exec(tableBody)) !== null) {
      const rowHtml = trMatch[1] ?? "";
      const cells: string[] = [];
      let thCount = 0;
      const cellRegex = /<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let cellMatch: RegExpExecArray | null;

      while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
        const tag = (cellMatch[1] ?? "").toLowerCase();
        if (tag === "th") {
          thCount++;
        }
        cells.push(stripHtmlTags(cellMatch[2] ?? ""));
      }

      if (cells.length === 0) {
        continue;
      }

      if (headers.length === 0 && thCount > 0) {
        headers = cells;
      } else {
        rows.push(cells);
      }
    }

    if (headers.length > 0 || rows.length > 0) {
      tables.push({ headers, rows });
    }
  }

  return tables;
}

export function parseNumericScore(rawCell: string): number | null {
  if (!rawCell) {
    return null;
  }
  const cleaned = rawCell.trim();
  if (!cleaned || /^(?:n\/?a|-+|—|\?)$/i.test(cleaned)) {
    return null;
  }

  // Match first reasonable integer/comma-separated score, ignoring trailing "(min: ...)" or "%"
  const match = /^~?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?!\s*%)/.exec(cleaned);
  if (!match?.[1]) {
    return null;
  }
  const value = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}
