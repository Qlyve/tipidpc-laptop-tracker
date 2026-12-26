import type { GpuBenchmarkEntry } from "../../shared/types";
import { matchMobileGpuEntry } from "../aliasMatcher";
import {
  extractHtmlTables,
  parseNumericScore,
  type BenchmarkProvider,
  type BenchmarkProviderResult
} from "./types";

export const PASSMARK_URL = "https://www.videocardbenchmark.net/gpu_list.php";

function findColumnIndex(headers: string[], candidates: RegExp[]): number {
  for (const pattern of candidates) {
    const idx = headers.findIndex((h) => pattern.test(h));
    if (idx !== -1) {
      return idx;
    }
  }
  return -1;
}

/**
 * PassMark's gpu_list.php mixes desktop and mobile GPUs.
 * Reject desktop cards (e.g. "GeForce RTX 4060" without "Laptop"/"Mobile")
 * so desktop scores never overwrite mobile GPU benchmarks.
 */
export function isLikelyMobilePassMarkName(rawName: string): boolean {
  const lower = rawName
    .toLowerCase()
    .replace(/\(r\)|\(tm\)|®|™/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (/\b(?:laptop|mobile|max-q|max q|notebook)\b/.test(lower)) {
    return true;
  }
  if (/\bmx\s*\d{3}\b/.test(lower)) {
    return true;
  }
  if (/\brx\s*\d{4}[ms]\b/.test(lower) || /\bradeon\s+pro\s+\d{4}m\b/.test(lower)) {
    return true;
  }
  if (/\b(?:890m|880m|860m|780m|760m|740m|680m|660m|610m|vega\s*[3678])\b/.test(lower)) {
    return true;
  }
  if (/\barc\s+a\d{3}m\b/.test(lower) || /\barc\s+1[34]0[vt]\b/.test(lower)) {
    return true;
  }
  if (/\b(?:iris\s+xe|intel\s+uhd|apple\s+m[1-4])\b/.test(lower)) {
    return true;
  }
  if (/\b(?:t2000|t1200|t1000|t600|t550|t500|p2000|p1000|p620|p520)\b/.test(lower)) {
    // PassMark labels desktop Quadro T1000/P2000 without Mobile unless specified
    return /\b(?:mobile|laptop|max-q)\b/.test(lower);
  }

  return false;
}

export function parsePassMarkHtml(
  html: string,
  updatedAt = new Date().toISOString()
): BenchmarkProviderResult {
  try {
    const tables = extractHtmlTables(html);
    if (tables.length === 0) {
      return {
        ok: false,
        provider: "passmark",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error: "No HTML benchmark tables found in PassMark response"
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
        /videocard\s*name/i,
        /video\s*card/i,
        /\bgpu\b/i,
        /\bname\b/i
      ]);
      const sIdx = findColumnIndex(table.headers, [
        /passmark\s*g3d/i,
        /g3d\s*mark/i,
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
        provider: "passmark",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error:
          "PassMark table headers missing expected Videocard Name or G3D Mark columns"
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
      if (!isLikelyMobilePassMarkName(rawName)) {
        continue;
      }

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
          source: "passmark",
          last_updated: updatedAt
        });
      }
    }

    const entries = Array.from(deduped.values());
    if (totalParsed === 0) {
      return {
        ok: false,
        provider: "passmark",
        entries: [],
        totalParsed: 0,
        matchedCount: 0,
        error: "PassMark benchmark table contained zero numeric scores"
      };
    }

    return {
      ok: true,
      provider: "passmark",
      entries,
      totalParsed,
      matchedCount: entries.length
    };
  } catch (err) {
    return {
      ok: false,
      provider: "passmark",
      entries: [],
      totalParsed: 0,
      matchedCount: 0,
      error: err instanceof Error ? err.message : "Failed to parse PassMark HTML"
    };
  }
}

export const passMarkProvider: BenchmarkProvider = {
  id: "passmark",
  name: "PassMark Video Card Benchmarks (G3D Mark)",
  url: PASSMARK_URL,
  parseHtml: parsePassMarkHtml
};
