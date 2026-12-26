function normalizeIntelSuffix(suffix: string): string {
  return suffix.toUpperCase();
}

function extractSpecificCpu(text: string): string {
  if (!text.trim()) {
    return "";
  }

  // 1. Intel Core Ultra (Series 1 & 2, e.g., Ultra 7 155H, Ultra 9 285H, Ultra 7 258V)
  const ultraMatch =
    /\b(?:intel\s+)?(?:core\s+)?ultra\s+([579])[-\s]+(\d{3}[huvp]{1,2})\b/i.exec(
      text
    );
  if (ultraMatch?.[1] && ultraMatch[2]) {
    return `Core Ultra ${ultraMatch[1]} ${ultraMatch[2].toUpperCase()}`;
  }

  // 2. Intel Core 3/5/7 (non-Ultra 100U/200H series, e.g., Core 5 120U, Core 7 150U)
  const coreSeriesMatch =
    /\b(?:intel\s+)?core\s+([357])[-\s]+([12]\d{2}[uhp])\b/i.exec(text);
  if (coreSeriesMatch?.[1] && coreSeriesMatch[2]) {
    return `Core ${coreSeriesMatch[1]} ${coreSeriesMatch[2].toUpperCase()}`;
  }

  // 3. AMD Ryzen AI 300 series (e.g., Ryzen AI 9 HX 370, Ryzen AI 7 350)
  const ryzenAiMatch =
    /\b(?:amd\s+)?(?:ryzen|r)\s*ai\s+([579])\s*(?:(hx|pro)\s+)?(\d{3})\b/i.exec(
      text
    );
  if (ryzenAiMatch?.[1] && ryzenAiMatch[3]) {
    const mid = ryzenAiMatch[2] ? `${ryzenAiMatch[2].toUpperCase()} ` : "";
    return `Ryzen AI ${ryzenAiMatch[1]} ${mid}${ryzenAiMatch[3]}`;
  }

  // 4. AMD Ryzen 3/5/7/9 with 4-digit SKU (e.g., R7-7840HS, Ryzen 7 6800H, Ryzen 5 PRO 6650U)
  const ryzenSkuMatch =
    /\b(?:amd\s+)?(?:ryzen\s*([3579])|r([3579]))(?:\s+pro)?[-\s]+(\d{4}[a-z]{0,2})\b/i.exec(
      text
    );
  if (ryzenSkuMatch) {
    const tier = ryzenSkuMatch[1] ?? ryzenSkuMatch[2];
    const sku = ryzenSkuMatch[3];
    if (tier && sku) {
      return `Ryzen ${tier} ${sku.toUpperCase()}`;
    }
  }

  // 5. Intel Core i3/i5/i7/i9 with 4- or 5-digit SKU (including G1/G4/G7 and HX/HK/HS/U/P/H)
  const coreIMatch =
    /\b(?:(?:intel\s+)?core\s+)?i([3579])[-\s]?(\d{4,5}(?:g[147]|[hkufpx]{1,2})?)\b/i.exec(
      text
    );
  if (coreIMatch?.[1] && coreIMatch[2]) {
    return `Core i${coreIMatch[1]}-${normalizeIntelSuffix(coreIMatch[2])}`;
  }

  // 6. Apple Silicon (M1 / M2 / M3 / M4 [Pro|Max|Ultra]) - ignore M.2 SSD references
  const sanitizedForApple = text.replace(/\bm\.2\b/gi, " ");
  const appleMatch =
    /\b(?:apple\s+)?(m[1-4])(?:\s+(pro|max|ultra))?\b(?!\s*(?:nvme|ssd|slot|screw|key))/i.exec(
      sanitizedForApple
    );
  if (appleMatch?.[1]) {
    const chip = appleMatch[1].toUpperCase();
    const variant = appleMatch[2]
      ? ` ${appleMatch[2].charAt(0).toUpperCase()}${appleMatch[2].slice(1).toLowerCase()}`
      : "";
    return `Apple ${chip}${variant}`;
  }

  // 7. Intel N-series / Celeron / Pentium
  const nSeriesMatch =
    /\b(?:intel\s+)?(?:(?:processor|celeron|pentium(?:\s+(?:silver|gold))?)\s+)?(n\d{3,4})\b/i.exec(
      text
    );
  if (nSeriesMatch?.[1]) {
    const sku = nSeriesMatch[1].toUpperCase();
    if (/\bceleron\b/i.test(nSeriesMatch[0])) {
      return `Celeron ${sku}`;
    }
    if (/\bpentium\b/i.test(nSeriesMatch[0])) {
      return `Pentium ${sku}`;
    }
    return `Intel ${sku}`;
  }

  const celeronPentiumMatch =
    /\b(celeron|pentium)(?:\s+(?:silver|gold))?[-\s]+([a-z]?\d{4}[a-z]?)\b/i.exec(
      text
    );
  if (celeronPentiumMatch?.[1] && celeronPentiumMatch[2]) {
    const family =
      celeronPentiumMatch[1].charAt(0).toUpperCase() +
      celeronPentiumMatch[1].slice(1).toLowerCase();
    return `${family} ${celeronPentiumMatch[2].toUpperCase()}`;
  }

  return "";
}

function extractFallbackCpu(text: string): string {
  if (!text.trim()) {
    return "";
  }

  // Generation-only fallback (e.g., "Core i7 13th Gen", "i5 12th gen")
  const genFallbackMatch =
    /\b(?:(?:intel\s+)?core\s+)?i([3579])[-\s]+(\d{1,2}(?:th|st|nd|rd)\s*gen)\b/i.exec(
      text
    );
  if (genFallbackMatch?.[1] && genFallbackMatch[2]) {
    const genNorm = genFallbackMatch[2]
      .replace(/\s+/g, " ")
      .replace(/gen/i, "Gen");
    return `Core i${genFallbackMatch[1]} ${genNorm}`;
  }

  const ryzenTierOnly = /\b(?:amd\s+)?ryzen\s+([3579])\b/i.exec(text);
  if (ryzenTierOnly?.[1]) {
    return `Ryzen ${ryzenTierOnly[1]}`;
  }

  const ultraTierOnly = /\b(?:intel\s+)?(?:core\s+)?ultra\s+([579])\b/i.exec(
    text
  );
  if (ultraTierOnly?.[1]) {
    return `Core Ultra ${ultraTierOnly[1]}`;
  }

  return "";
}

export function extractCpuFromText(text: string): string {
  return extractSpecificCpu(text) || extractFallbackCpu(text);
}

export function extractCpu(title: string, description = ""): string {
  return (
    extractSpecificCpu(title) ||
    extractSpecificCpu(description) ||
    extractFallbackCpu(title) ||
    extractFallbackCpu(description) ||
    "Unknown"
  );
}
