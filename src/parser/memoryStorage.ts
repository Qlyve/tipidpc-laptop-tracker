export interface MemoryStorageResult {
  ram_gb: number | null;
  storage_gb: number | null;
}

const VALID_RAM_SIZES = new Set([
  4, 8, 12, 16, 18, 20, 24, 32, 36, 40, 48, 64, 96, 128
]);

const BARE_RAM_SIZES = new Set([4, 8, 12, 16, 18, 20, 24, 32, 36, 40, 48, 64, 96]);

function stripUpgradeablePhrases(text: string): string {
  return text.replace(
    /\b(?:(?:expandable|upgradeable|upgradable|supports?)(?:\s+up)?\s+to|up\s+to|max(?:imum)?\s+(?:ram|memory|storage|capacity|of))\s+\d+\s*(?:gb|tb)\b/gi,
    " "
  );
}

function toStorageGb(value: number, unit: string): number | null {
  const lowerUnit = unit.toLowerCase();
  if (lowerUnit === "tb") {
    if (value >= 1 && value <= 8) {
      return value * 1000;
    }
    return null;
  }
  // GB
  if (
    value === 64 ||
    value === 120 ||
    value === 128 ||
    value === 240 ||
    value === 250 ||
    value === 256 ||
    value === 480 ||
    value === 500 ||
    value === 512 ||
    value === 1000 ||
    value === 1024 ||
    value === 2000 ||
    value === 2048 ||
    value === 4000
  ) {
    return value === 1024 ? 1000 : value === 2048 ? 2000 : value;
  }
  return null;
}

function extractPairFromText(text: string): MemoryStorageResult {
  // e.g., 16gb/512gb, 16/1tb, 16GB / 512GB SSD, 8/256
  const pairRegex =
    /\b(\d{1,3})\s*(?:gb)?\s*[/\\|]\s*(128|256|500|512|1000|1024|[124])\s*(gb|tb)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(text)) !== null) {
    const ramVal = Number(match[1]);
    const storageRaw = Number(match[2]);
    const unit =
      match[3]?.toLowerCase() ?? (storageRaw <= 8 ? "tb" : "gb");
    if (!VALID_RAM_SIZES.has(ramVal)) {
      continue;
    }
    const storageGb = toStorageGb(storageRaw, unit);
    if (storageGb !== null) {
      return { ram_gb: ramVal, storage_gb: storageGb };
    }
  }
  return { ram_gb: null, storage_gb: null };
}

function extractRamOnly(text: string): number | null {
  const cleaned = stripUpgradeablePhrases(text);

  // Dual stick RAM notation: 8GB + 8GB RAM / 16GB + 16GB DDR5
  const dualRam =
    /\b(\d{1,2})\s*gb\s*\+\s*(\d{1,2})\s*gb\s*(?:ram|ddr[345]x?|lpddr\d*x?|sodimm)\b/i.exec(
      cleaned
    );
  if (dualRam?.[1] && dualRam?.[2]) {
    const sum = Number(dualRam[1]) + Number(dualRam[2]);
    if (VALID_RAM_SIZES.has(sum)) {
      return sum;
    }
  }

  // Labeled RAM: "Ram : 16 GB DDR5", "Memory: 32GB"
  const labeledRam =
    /\b(?:ram|memory)\s*[:-]\s*(\d{1,3})\s*gb\b/i.exec(cleaned);
  if (labeledRam?.[1]) {
    const val = Number(labeledRam[1]);
    if (VALID_RAM_SIZES.has(val)) {
      return val;
    }
  }

  // Explicit RAM keyword after number: "16GB RAM", "32GB DDR5", "16GB Unified", "8GB LPDDR5"
  const explicitRam =
    /\b(\d{1,3})\s*gb\s*(?:ddr[345]x?|lpddr\d*x?|ram\b|memory\b|unified(?:\s+memory)?\b|sodimm\b)/i.exec(
      cleaned
    );
  if (explicitRam?.[1]) {
    const val = Number(explicitRam[1]);
    if (VALID_RAM_SIZES.has(val)) {
      return val;
    }
  }

  // Bare RAM size (e.g., "RTX 4070 8GB VRAM 32GB", "MacBook Air M2 16GB 512GB")
  const barePattern = /\b(\d{1,3})\s*gb\b/gi;
  let match: RegExpExecArray | null;
  while ((match = barePattern.exec(cleaned)) !== null) {
    const val = Number(match[1]);
    if (!BARE_RAM_SIZES.has(val)) {
      continue;
    }
    const after = cleaned.slice(match.index + match[0].length, match.index + match[0].length + 24);
    if (/^\s*(?:ssd|nvme|hdd|emmc|rom|storage|vram|gddr)/i.test(after)) {
      continue;
    }
    const before = cleaned.slice(Math.max(0, match.index - 16), match.index);
    if (/(?:storage|ssd|nvme|hdd|vram)\s*[:-]?\s*$/i.test(before)) {
      continue;
    }
    return val;
  }

  return null;
}

function extractStorageOnly(text: string): number | null {
  const cleaned = stripUpgradeablePhrases(text);

  // 1. Dual drive on same phrase: "512GB + 1TB", "512GB SSD + 1TB HDD", "256GB NVMe & 1TB HDD"
  const dualDrivePattern =
    /\b(128|256|500|512|1000|1024|[124])\s*(gb|tb)?(?:\s*(?:m\.2|pcie|nvme|ssd|hdd|sata|gen\s*\d))*\s*(?:\+|&|\band\b)\s*(128|256|500|512|1000|1024|[124])\s*(gb|tb)\b(?:\s*(?:m\.2|pcie|nvme|ssd|hdd|sata))?/gi;
  let dualMatch: RegExpExecArray | null;
  while ((dualMatch = dualDrivePattern.exec(cleaned)) !== null) {
    const firstRaw = Number(dualMatch[1]);
    const firstUnit = dualMatch[2] ?? (firstRaw <= 8 ? "tb" : "gb");
    const secondRaw = Number(dualMatch[3]);
    const secondUnit = dualMatch[4]!;

    const firstGb = toStorageGb(firstRaw, firstUnit);
    const secondGb = toStorageGb(secondRaw, secondUnit);
    if (firstGb !== null && secondGb !== null) {
      // Guard against "16GB RAM & 512 SSD" (firstRaw wouldn't match >=128 unless 128GB RAM, and 16 isn't in 128|256|500|512|1000|1024|[124])
      return firstGb + secondGb;
    }
  }

  // 2. Labeled Storage line: "Storage : 512 GB SSD PCIE Gen 4" or "SSD: 1TB"
  const labeledStorage =
    /\b(?:storage|ssd|nvme|hdd)\s*[:-]\s*(128|256|500|512|1000|1024|[124])\s*(gb|tb)\b/i.exec(
      cleaned
    );
  if (labeledStorage?.[1] && labeledStorage[2]) {
    const val = toStorageGb(Number(labeledStorage[1]), labeledStorage[2]);
    if (val !== null) {
      return val;
    }
  }

  // 3. Number + (GB/TB)? + storage keyword (handles "512 SSD", "512GB NVMe", "1TB SSD", "2TB HDD")
  const keywordStorage =
    /\b(128|256|500|512|1000|1024|[124])\s*(gb|tb)?\s*(?:m\.2|pcie|nvme|ssd|hdd|emmc)\b/i.exec(
      cleaned
    );
  if (keywordStorage?.[1]) {
    const raw = Number(keywordStorage[1]);
    const unit = keywordStorage[2] ?? (raw <= 8 ? "tb" : "gb");
    if (keywordStorage[2] || raw >= 128) {
      const val = toStorageGb(raw, unit);
      if (val !== null) {
        return val;
      }
    }
  }

  // 4. Bare large capacity token: 128GB / 256GB / 512GB / 1TB / 2TB / 4TB
  const bareStorage =
    /\b(128|256|500|512|1000|1024|[124])\s*(gb|tb)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = bareStorage.exec(cleaned)) !== null) {
    const raw = Number(match[1]);
    const unit = match[2]!;
    // Skip 128GB if explicitly labeled as RAM/Unified
    const after = cleaned.slice(
      match.index + match[0].length,
      match.index + match[0].length + 20
    );
    if (raw === 128 && unit.toLowerCase() === "gb" && /^\s*(?:ram|ddr|lpddr|unified)/i.test(after)) {
      continue;
    }
    const val = toStorageGb(raw, unit);
    if (val !== null) {
      return val;
    }
  }

  return null;
}

export function extractMemoryAndStorage(
  maskedTitle: string,
  maskedDescription = ""
): MemoryStorageResult {
  const titlePair = extractPairFromText(maskedTitle);
  const titleRam = titlePair.ram_gb ?? extractRamOnly(maskedTitle);
  const titleStorage = titlePair.storage_gb ?? extractStorageOnly(maskedTitle);

  let ram_gb = titleRam;
  let storage_gb = titleStorage;

  if ((ram_gb === null || storage_gb === null) && maskedDescription) {
    const descPair = extractPairFromText(maskedDescription);
    if (ram_gb === null) {
      ram_gb = descPair.ram_gb ?? extractRamOnly(maskedDescription);
    }
    if (storage_gb === null) {
      storage_gb = descPair.storage_gb ?? extractStorageOnly(maskedDescription);
    }
  }

  return { ram_gb, storage_gb };
}
