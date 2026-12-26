import type { GpuBenchmarkEntry } from "../../shared/types";
import { matchMobileGpuEntry } from "../aliasMatcher";
import {
  extractHtmlTables,
  parseNumericScore,
  type BenchmarkProvider,
  type BenchmarkProviderResult
} from "./types";

export const NOTEBOOKCHECK_URL =
  "https://www.notebookcheck.net/Mobile-Graphics-Cards-Benchmark-List.844.0.html";

function findColumnIndex(headers: string[], candidates: RegExp[]): number {
  for (const pattern of candidates) {
    const idx = headers.findIndex((h) => pattern.test(h));
    if (idx !== -1) {
      return idx;
    }
  }
  return -1;
}

export function parseNotebookCheckHtml(
  html: string,
  updatedAt = new Date().toISOString()
): BenchmarkProviderResult {
  try {
    const tables = extractHtmlTables(html);
    if (tables.length === 0) {
      return {
        ok: false,
        provider: "notebookcheck",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error: "No HTML benchmark tables found in NotebookCheck response"
      };
    }

    let bestTable = null as (typeof tables)[number] | null;
    let nameCol = -1;
    let scoreCol = -1;

    for (const table of tables) {
      if (table.headers.length === 0 || table.rows.length === 0) {
        continue;
      }
      const nIdx = findColumnIndex(table.headers, [
        /\bmodel\b/i,
        /\bgraphics\s*card\b/i,
        /\bgpu\b/i,
        /\bname\b/i
      ]);
      const sIdx = findColumnIndex(table.headers, [
        /time\s*spy\s*graphics/i,
        /3dmark\s*time\s*spy/i,
        /time\s*spy/i,
        /\bscore\b/i
      ]);

      if (nIdx !== -1 && sIdx !== -1) {
        if (!bestTable || table.rows.length > bestTable.rows.length) {
          bestTable = table;
          nameCol = nIdx;
          scoreCol = sIdx;
        }
      }
    }

    if (!bestTable || nameCol === -1 || scoreCol === -1) {
      return {
        ok: false,
        provider: "notebookcheck",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error:
          "NotebookCheck table headers missing expected GPU Model or Time Spy Graphics columns"
      };
    }

    const deduped = new Map<string, GpuBenchmarkEntry>();
    let totalParsed = 0;

    for (const row of bestTable.rows) {
      const rawName = row[nameCol]?.trim() ?? "";
      const rawScore = row[scoreCol]?.trim() ?? "";
      if (!rawName) {
        continue;
      }
      const score = parseNumericScore(rawScore);
      if (score === null) {
        continue;
      }

      totalParsed++;
      const matched = matchMobileGpuEntry(rawName);
      if (!matched) {
        continue;
      }

      if (!deduped.has(matched.gpu_key)) {
        deduped.set(matched.gpu_key, {
          gpu_key: matched.gpu_key,
          display_name: matched.display_name,
          benchmark_score: score,
          gpu_class: matched.gpu_class,
          vram_gb: matched.vram_gb,
          tier: matched.tier,
          source: "notebookcheck",
          last_updated: updatedAt
        });
      }
    }

    const entries = Array.from(deduped.values());
    if (totalParsed === 0) {
      return {
        ok: false,
        provider: "notebookcheck",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error: "NotebookCheck benchmark table contained zero numeric scores"
      };
    }

    return {
      ok: true,
      provider: "notebookcheck",
      entries,
      totalParsed,
      matchedCount: entries.length
    };
  } catch (err) {
    return {
      ok: false,
      provider: "notebookcheck",
      entries: [],
      totalParsed: 0,
      matchedCount: 0,
      error: err instanceof Error ? err.message : "Failed to parse NotebookCheck HTML"
    };
  }
}

export const notebookCheckProvider: BenchmarkProvider = {
  id: "notebookcheck",
  name: "NotebookCheck Mobile Graphics Cards",
  url: NOTEBOOKCHECK_URL,
  parseHtml: parseNotebookCheckHtml
};
