import type { GpuBenchmarkEntry } from "../shared/types";
import seedData from "./seed-laptop-gpus.json";

export const SEED_GPU_BENCHMARKS: readonly GpuBenchmarkEntry[] =
  seedData as GpuBenchmarkEntry[];

interface IndexedAlias {
  normalizedAlias: string;
  tokenCount: number;
  entry: GpuBenchmarkEntry;
}

const ENTRY_BY_KEY = new Map<string, GpuBenchmarkEntry>();
const INDEXED_ALIASES: IndexedAlias[] = [];

export function normalizeGpuQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(r\)|\(tm\)|®|™/gi, " ")
    .replace(/\bm\.2\b/g, "m_dot_2")
    .replace(/(\b(?:rtx|gtx|rx|mx))\s*(\d{3,4})\b/gi, "$1 $2")
    .replace(/(\d{3,4})\s*(ti|xt|m|s)\b/gi, (_, num: string, suf: string) => {
      const lowerSuf = suf.toLowerCase();
      if (lowerSuf === "ti" || lowerSuf === "xt") {
        return `${num} ${lowerSuf}`;
      }
      return `${num}${lowerSuf}`;
    })
    .replace(/\bmax[\s-]+q\b/g, "max-q")
    .replace(/\b(\d+)\s*gb\b/g, "$1gb")
    .replace(/\b(\d+)\s*-\s*core\b/g, "$1-core")
    .replace(/[_/|,;()[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildIndex(): void {
  if (INDEXED_ALIASES.length > 0) {
    return;
  }

  const seenPerEntry = new Map<string, Set<string>>();

  for (const entry of SEED_GPU_BENCHMARKS) {
    ENTRY_BY_KEY.set(entry.gpu_key, entry);
    const aliasSet = new Set<string>();
    seenPerEntry.set(entry.gpu_key, aliasSet);

    const candidates = [
      entry.gpu_key,
      entry.display_name,
      ...(entry.aliases ?? [])
    ];

    for (const candidate of candidates) {
      const normalized = normalizeGpuQuery(candidate);
      if (!normalized || aliasSet.has(normalized)) {
        continue;
      }
      aliasSet.add(normalized);
      INDEXED_ALIASES.push({
        normalizedAlias: normalized,
        tokenCount: normalized.split(" ").length,
        entry
      });

      // Also index a stripped vendor/suffix variant when safe (length >= 6)
      const stripped = normalized
        .replace(/^(?:nvidia|amd|intel)\s+/g, "")
        .replace(/^(?:geforce|radeon|quadro)\s+/g, "")
        .replace(/\s+gpu$/g, "")
        .replace(/\s+generation\s+laptop$/g, " laptop")
        .trim();

      if (stripped.length >= 6 && !aliasSet.has(stripped)) {
        aliasSet.add(stripped);
        INDEXED_ALIASES.push({
          normalizedAlias: stripped,
          tokenCount: stripped.split(" ").length,
          entry
        });
      }
    }
  }

  // Prefer dGPU specificity, then longer / more token-dense aliases
  INDEXED_ALIASES.sort((a, b) => {
    if (b.tokenCount !== a.tokenCount) {
      return b.tokenCount - a.tokenCount;
    }
    return b.normalizedAlias.length - a.normalizedAlias.length;
  });
}

buildIndex();

export function getSeedBenchmarks(): GpuBenchmarkEntry[] {
  return SEED_GPU_BENCHMARKS.map((entry) => ({
    ...entry,
    aliases: entry.aliases ? [...entry.aliases] : undefined
  }));
}

export function findBenchmarkEntryByKey(
  gpuKey: string
): GpuBenchmarkEntry | undefined {
  return ENTRY_BY_KEY.get(gpuKey);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findTokenMatchIndex(haystack: string, needle: string): number {
  const pattern = new RegExp(
    `(?:^|\\s)${escapeRegExp(needle)}(?=$|\\s)`,
    "i"
  );
  const match = pattern.exec(haystack);
  return match ? match.index : -1;
}

export function inferIgpuFromCpu(cpuNormalized?: string): string | null {
  if (!cpuNormalized) {
    return null;
  }
  const cpu = cpuNormalized.toLowerCase();

  // Apple Silicon
  if (/\bm4\s+max\b/.test(cpu)) return "Apple M4 Max 40-core";
  if (/\bm4\s+pro\b/.test(cpu)) return "Apple M4 Pro 20-core";
  if (/\b(?:apple\s+)?m4\b/.test(cpu)) return "Apple M4 GPU";
  if (/\bm3\s+max\b/.test(cpu)) return "Apple M3 Max 40-core";
  if (/\bm3\s+pro\b/.test(cpu)) return "Apple M3 Pro 18-core";
  if (/\b(?:apple\s+)?m3\b/.test(cpu)) return "Apple M3 GPU";
  if (/\bm2\s+max\b/.test(cpu)) return "Apple M2 Max";
  if (/\bm2\s+pro\b/.test(cpu)) return "Apple M2 Pro";
  if (/\b(?:apple\s+)?m2\b/.test(cpu)) return "Apple M2 GPU";
  if (/\bm1\s+max\b/.test(cpu)) return "Apple M1 Max";
  if (/\bm1\s+pro\b/.test(cpu)) return "Apple M1 Pro";
  if (/\b(?:apple\s+)?m1\b/.test(cpu)) return "Apple M1 GPU";

  // AMD Ryzen AI 300 series
  if (/ryzen\s+ai\s+9\s+hx\s*37[05]\b/.test(cpu)) return "Radeon 890M";
  if (/ryzen\s+ai\s+9\s+365\b/.test(cpu)) return "Radeon 880M";
  if (/ryzen\s+ai\s+[57]\s+3[456]0\b/.test(cpu)) return "Radeon 860M";

  // AMD Ryzen 7040 / 8040 series (Phoenix / Hawk Point)
  if (/\b[78][89]4[05]\s*(?:hs|hx|h|u)\b/.test(cpu)) return "Radeon 780M";
  if (/\b[78]64[05]\s*(?:hs|h|u)\b/.test(cpu)) return "Radeon 760M";
  if (/\b[78]44[05]\s*(?:u|h)\b/.test(cpu)) return "Radeon 740M";

  // AMD Ryzen 6000 / 7035 series
  if (/\b(?:6[89]\d{2}|773[56])\s*(?:hs|hx|h|u)\b/.test(cpu)) {
    return "Radeon 680M";
  }
  if (/\b(?:66\d{2}|7535)\s*(?:hs|h|u)\b/.test(cpu)) return "Radeon 660M";

  // AMD Ryzen 7020 series
  if (/\b7[235]20\s*[uc]\b/.test(cpu)) return "Radeon 610M";

  // AMD Ryzen 4000 / 5000 / 7030 / 3000 Vega series
  if (/\b(?:7730|5825|5800|5700|4800|4700|3700)\s*[uhs]{1,2}\b/.test(cpu)) {
    return "Radeon Vega 8";
  }
  if (/\b(?:7530|5625|5600|5500|4600|4500|3500|3550)\s*[uhs]{1,2}\b/.test(cpu)) {
    return "Radeon Vega 7";
  }
  if (/\b(?:7330|5425|5300|4300)\s*[uh]\b/.test(cpu)) return "Radeon Vega 6";
  if (/\b(?:3250|3200|3050)\s*[ue]\b/.test(cpu)) return "Radeon Vega 3";

  // Intel Core Ultra Series 2 (Lunar Lake V / Arrow Lake H)
  if (/ultra\s+[79]\s+2\d{2}v\b/.test(cpu)) return "Intel Arc 140V";
  if (/ultra\s+5\s+2\d{2}v\b/.test(cpu)) return "Intel Arc 130V";
  if (/ultra\s+[79]\s+2\d{2}h\b/.test(cpu)) return "Intel Arc 140T";
  if (/ultra\s+5\s+2\d{2}h\b/.test(cpu)) return "Intel Arc 130T";

  // Intel Core Ultra Series 1 (Meteor Lake)
  if (/ultra\s+[579]\s+1\d{2}[hu]\b/.test(cpu)) return "Intel Arc iGPU";

  // Intel 48EU UHD SKUs (must precede general 12th/13th/14th Iris Xe)
  if (/\b(?:12450h|12450hx|13420h|13450hx|1215u|1315u|1115g4|1220p)\b/.test(cpu)) {
    return "Intel UHD Graphics";
  }

  // Intel Core 11th-14th Gen / Core 1xxU
  if (
    /\b(?:core\s+i[579][-\s]?(?:11|12|13|14)\d{2,3}[a-z0-9]*|core\s+[57]\s+1[25]0u)\b/.test(
      cpu
    )
  ) {
    return "Intel Iris Xe";
  }

  // Older Intel Core / Celeron / Pentium / N-series
  if (/\b(?:core\s+i[3579]|celeron|pentium|n100|n200|n95|n4\d{3}|n5\d{3})\b/.test(cpu)) {
    return "Intel UHD Graphics";
  }

  return null;
}

export function matchMobileGpuEntry(
  rawText: string,
  cpuNormalized?: string
): GpuBenchmarkEntry | null {
  const normalized = normalizeGpuQuery(rawText);

  if (normalized) {
    let bestDgpu: {
      entry: GpuBenchmarkEntry;
      tokenCount: number;
      len: number;
    } | null = null;
    let bestIgpu: {
      entry: GpuBenchmarkEntry;
      tokenCount: number;
      len: number;
    } | null = null;

    for (const item of INDEXED_ALIASES) {
      const idx = findTokenMatchIndex(normalized, item.normalizedAlias);
      if (idx === -1) {
        continue;
      }

      if (item.entry.gpu_class === "dGPU") {
        if (
          !bestDgpu ||
          item.tokenCount > bestDgpu.tokenCount ||
          (item.tokenCount === bestDgpu.tokenCount &&
            item.normalizedAlias.length > bestDgpu.len)
        ) {
          bestDgpu = {
            entry: item.entry,
            tokenCount: item.tokenCount,
            len: item.normalizedAlias.length
          };
        }
      } else if (
        !bestIgpu ||
        item.tokenCount > bestIgpu.tokenCount ||
        (item.tokenCount === bestIgpu.tokenCount &&
          item.normalizedAlias.length > bestIgpu.len)
      ) {
        bestIgpu = {
          entry: item.entry,
          tokenCount: item.tokenCount,
          len: item.normalizedAlias.length
        };
      }
    }

    if (bestDgpu) {
      return bestDgpu.entry;
    }
    if (bestIgpu) {
      return bestIgpu.entry;
    }
  }

  const inferredKey = inferIgpuFromCpu(cpuNormalized);
  if (inferredKey) {
    return ENTRY_BY_KEY.get(inferredKey) ?? null;
  }

  return null;
}

export function matchMobileGpuAlias(
  rawText: string,
  cpuNormalized?: string
): string {
  const matched = matchMobileGpuEntry(rawText, cpuNormalized);
  if (matched) {
    return matched.gpu_key;
  }
  return "Integrated / Unknown";
}
