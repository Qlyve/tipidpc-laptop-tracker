import {
  matchMobileGpuAlias,
  matchMobileGpuEntry
} from "../benchmarks/aliasMatcher";

export interface GpuSpan {
  start: number;
  end: number;
  text: string;
}

export interface GpuExtractionResult {
  gpu_raw: string;
  gpu_parsed: string;
  spansTitle: GpuSpan[];
  spansDescription: GpuSpan[];
  maskedTitle: string;
  maskedDescription: string;
}

const VRAM_TAIL =
  "(?:[\\s(]*(?:2|3|4|6|8|10|12|16|24)\\s*gb(?!\\s*(?:ram\\b|ddr[345]\\b|lpddr|unified|\\/\\s*(?:128|256|512|1\\s*tb|2\\s*tb|4\\s*tb)))(?:\\s*(?:gddr\\d+x?|ddr6x?|vram|dedicated|video\\s*memory))?\\)?)?";

const GPU_PATTERNS: RegExp[] = [
  // NVIDIA RTX Ada Workstation Mobile
  new RegExp(
    `\\b(?:nvidia\\s+)?(?:quadro\\s+)?rtx\\s+\\d{3,4}\\s+ada(?:\\s+generation)?(?:\\s+(?:laptop|mobile)(?:\\s*gpu)?)?${VRAM_TAIL}`,
    "gi"
  ),
  // NVIDIA RTX Ampere Workstation Mobile (A500-A5500)
  new RegExp(
    `\\b(?:nvidia\\s+)?(?:quadro\\s+)?rtx\\s+a\\d{3,4}(?:\\s+(?:laptop|mobile)(?:\\s*gpu)?)?${VRAM_TAIL}`,
    "gi"
  ),
  // NVIDIA GeForce RTX / GTX
  new RegExp(
    `\\b(?:nvidia\\s+)?(?:geforce\\s+)?(?:rtx|gtx)\\s*\\d{3,4}(?:\\s*(?:ti|super))?(?:\\s*max[\\s-]?q)?(?:\\s*(?:laptop|mobile)(?:\\s*gpu)?)?(?:\\s*max[\\s-]?q)?${VRAM_TAIL}`,
    "gi"
  ),
  // NVIDIA GeForce MX series
  new RegExp(
    `\\b(?:nvidia\\s+)?(?:geforce\\s+)?mx\\s*\\d{3}(?:\\s*\\d{1,2}\\s*gb(?:\\s*(?:gddr\\d+|vram))?)?`,
    "gi"
  ),
  // NVIDIA Quadro RTX / T / P Mobile
  new RegExp(
    `\\b(?:nvidia\\s+)?quadro\\s+(?:rtx\\s+\\d{4}|[tp]\\d{3,4})(?:\\s*(?:mobile|laptop|max[\\s-]?q))?${VRAM_TAIL}`,
    "gi"
  ),
  // NVIDIA T-series / P-series when explicitly paired with NVIDIA/RTX or mobile/VRAM suffix
  new RegExp(
    `\\b(?:(?:nvidia|rtx)\\s+[tp](?:2000|1200|1000|600|550|500)\\b${VRAM_TAIL}|[tp](?:2000|1200|1000|600|550|500)\\s+(?:laptop|mobile|max[\\s-]?q|\\d{1,2}\\s*gb(?:\\s*(?:gddr\\d+|vram))?))`,
    "gi"
  ),
  // AMD Radeon RX Mobile / S series
  new RegExp(
    `\\b(?:amd\\s+)?(?:radeon\\s+)?rx\\s*\\d{4}[ms](?:\\s*xt)?${VRAM_TAIL}`,
    "gi"
  ),
  // AMD Radeon Pro Mobile
  new RegExp(
    `\\b(?:amd\\s+)?radeon\\s+pro\\s+\\d{4}[ms]${VRAM_TAIL}`,
    "gi"
  ),
  // Intel Arc Mobile dGPU (A350M-A770M)
  new RegExp(
    `\\b(?:intel\\s+)?arc\\s+a\\d{3}m(?:\\s*(?:laptop|mobile))?${VRAM_TAIL}`,
    "gi"
  ),
  // AMD Radeon iGPUs
  /\b(?:amd\s+)?(?:radeon(?:\s+rx)?\s+)?(?:(?:890|880|860|780|760|740|680|660|610)m|vega\s*[3678])\b/gi,
  // Intel Arc iGPUs
  /\b(?:intel\s+)?arc(?:\s+graphics)?\s+(?:1[34]0[vt]|[478]-core(?:s)?(?:\s+igpu)?|igpu)\b/gi,
  // Intel Iris Xe / UHD
  /\b(?:intel\s+)?iris\s+xe(?:\s+(?:graphics|g[47]|80eu|96eu))*\b/gi,
  /\b(?:intel\s+)?(?:uhd|hd)\s+graphics(?:\s+\d{3,4})?\b/gi,
  // Explicit Apple Silicon GPU text
  /\b(?:apple\s+)?m[1-4](?:\s+(?:pro|max|ultra))?\s+(?:\d{1,2}-core\s+)?gpu\b/gi
];

const STANDALONE_VRAM_PATTERNS: RegExp[] = [
  /\b(?:2|3|4|6|8|10|12|16|24)\s*gb\s+(?:vram|gddr\d+x?|ddr6x?|video\s*memory)\b/gi,
  /\b(?:vram|video\s*memory)\s*[:-]?\s*(?:2|3|4|6|8|10|12|16|24)\s*gb\b/gi
];

function mergeSpans(spans: GpuSpan[]): GpuSpan[] {
  if (spans.length === 0) {
    return [];
  }
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: GpuSpan[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1]!;
    const curr = sorted[i]!;
    if (curr.start <= prev.end) {
      if (curr.end > prev.end) {
        prev.end = curr.end;
      }
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function maskGpuSpans(text: string, spans: GpuSpan[]): string {
  if (!text || spans.length === 0) {
    return text;
  }
  const chars = text.split("");
  for (const span of spans) {
    for (let i = Math.max(0, span.start); i < Math.min(chars.length, span.end); i++) {
      chars[i] = " ";
    }
  }
  return chars.join("");
}

function findGpuMatches(text: string): {
  gpuSpans: GpuSpan[];
  allMaskSpans: GpuSpan[];
} {
  if (!text.trim()) {
    return { gpuSpans: [], allMaskSpans: [] };
  }

  const gpuSpans: GpuSpan[] = [];
  for (const pattern of GPU_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match[0].trim()) {
        gpuSpans.push({
          start: match.index,
          end: match.index + match[0].length,
          text: match[0].trim()
        });
      }
    }
  }

  const mergedGpu = mergeSpans(gpuSpans).map((s) => ({
    ...s,
    text: text.slice(s.start, s.end).trim()
  }));

  const textAfterGpuMask = maskGpuSpans(text, mergedGpu);
  const vramSpans: GpuSpan[] = [];
  for (const pattern of STANDALONE_VRAM_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(textAfterGpuMask)) !== null) {
      if (match[0].trim()) {
        vramSpans.push({
          start: match.index,
          end: match.index + match[0].length,
          text: match[0].trim()
        });
      }
    }
  }

  const mergedAll = mergeSpans([...mergedGpu, ...vramSpans]).map((s) => ({
    ...s,
    text: text.slice(s.start, s.end).trim()
  }));

  return { gpuSpans: mergedGpu, allMaskSpans: mergedAll };
}

export function extractGpu(
  title: string,
  description = "",
  cpuNormalized?: string
): GpuExtractionResult {
  const titleMatches = findGpuMatches(title);
  const descMatches = findGpuMatches(description);

  const maskedTitle = maskGpuSpans(title, titleMatches.allMaskSpans);
  const maskedDescription = maskGpuSpans(
    description,
    descMatches.allMaskSpans
  );

  // Evaluate candidates: prefer dGPU across title then description, then iGPU, then CPU fallback
  const titleRaw = titleMatches.gpuSpans.map((s) => s.text).join(" ");
  const descRaw = descMatches.gpuSpans.map((s) => s.text).join(" ");

  const titleEntry = titleRaw ? matchMobileGpuEntry(titleRaw) : null;
  const descEntry = descRaw ? matchMobileGpuEntry(descRaw) : null;

  let chosenRaw = "";
  let chosenEntry = null;

  if (titleEntry?.gpu_class === "dGPU") {
    chosenEntry = titleEntry;
    chosenRaw = titleMatches.gpuSpans[0]?.text ?? titleRaw;
  } else if (descEntry?.gpu_class === "dGPU") {
    chosenEntry = descEntry;
    chosenRaw = descMatches.gpuSpans[0]?.text ?? descRaw;
  } else if (titleEntry) {
    chosenEntry = titleEntry;
    chosenRaw = titleMatches.gpuSpans[0]?.text ?? titleRaw;
  } else if (descEntry) {
    chosenEntry = descEntry;
    chosenRaw = descMatches.gpuSpans[0]?.text ?? descRaw;
  }

  const gpu_parsed = chosenEntry
    ? chosenEntry.gpu_key
    : matchMobileGpuAlias("", cpuNormalized);

  return {
    gpu_raw: chosenRaw,
    gpu_parsed,
    spansTitle: titleMatches.gpuSpans,
    spansDescription: descMatches.gpuSpans,
    maskedTitle,
    maskedDescription
  };
}
