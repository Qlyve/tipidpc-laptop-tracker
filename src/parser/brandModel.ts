export interface BrandModelResult {
  brand: string;
  model: string;
}

interface SubBrandRule {
  brand: string;
  pattern: RegExp;
}

const EXPLICIT_BRANDS: Array<{ brand: string; pattern: RegExp }> = [
  { brand: "ASUS", pattern: /\basus\b/i },
  { brand: "Lenovo", pattern: /\blenovo\b/i },
  { brand: "Acer", pattern: /\bacer\b/i },
  { brand: "HP", pattern: /\bhp\b|\bhewlett[\s-]?packard\b/i },
  { brand: "Dell", pattern: /\bdell\b/i },
  { brand: "MSI", pattern: /\bmsi\b/i },
  { brand: "Apple", pattern: /\bapple\b/i },
  { brand: "Razer", pattern: /\brazer\b/i },
  { brand: "Gigabyte", pattern: /\bgigabyte\b/i },
  { brand: "Huawei", pattern: /\bhuawei\b/i },
  { brand: "Microsoft", pattern: /\bmicrosoft\b/i },
  { brand: "Samsung", pattern: /\bsamsung\b/i },
  { brand: "LG", pattern: /\blg\b(?=\s+gram\b)/i },
  { brand: "Framework", pattern: /\bframework\b/i },
  { brand: "Chuwi", pattern: /\bchuwi\b/i },
  { brand: "Toshiba", pattern: /\btoshiba\b|\bdynabook\b/i },
  { brand: "Machenike", pattern: /\bmachenike\b/i },
  { brand: "Thunderobot", pattern: /\bthunderobot\b/i }
];

// Order matters: more specific / unambiguous sub-brands precede generic identifiers like G15/G16
const SUB_BRAND_RULES: SubBrandRule[] = [
  {
    brand: "ASUS",
    pattern:
      /\b(?:rog(?:\s+(?:strix|zephyrus|flow))?|tuf(?:\s+(?:gaming|dash))?|zephyrus|vivobook|zenbook|proart|expertbook|strix\s+(?:g\d{2}|scar))\b/i
  },
  {
    brand: "Lenovo",
    pattern: /\b(?:legion|loq|thinkpad|ideapad|yoga|thinkbook)\b/i
  },
  {
    brand: "Acer",
    pattern: /\b(?:predator|nitro|helios|triton|swift|aspire|travelmate)\b/i
  },
  {
    brand: "HP",
    pattern:
      /\b(?:victus|omen|pavilion|elitebook|probook|envy|spectre|zbook|omnibook)\b/i
  },
  {
    brand: "Dell",
    pattern:
      /\b(?:alienware|xps|latitude|inspiron|precision|vostro|dell\s+g1[56])\b/i
  },
  {
    brand: "MSI",
    pattern:
      /\b(?:katana|cyborg|stealth|raider|vector|prestige|bravo|alpha|crosshair|pulse\s+\d+|sword\s+\d+|modern\s+\d+|thin\s+(?:15|a15|gf\d+)|gf6[356]|gl6[56]|gp6[68])\b/i
  },
  { brand: "Apple", pattern: /\bmacbook(?:\s+(?:pro|air))?\b/i },
  { brand: "Razer", pattern: /\bblade(?:\s+(?:14|15|16|17|18|stealth))\b/i },
  { brand: "Gigabyte", pattern: /\b(?:aorus|aero\s+\d+)\b/i },
  { brand: "Huawei", pattern: /\bmatebook\b/i },
  { brand: "Microsoft", pattern: /\bsurface(?:\s+(?:laptop|pro|book|go))?\b/i },
  { brand: "Samsung", pattern: /\bgalaxy\s+book\b/i },
  // Generic Dell G15/G16 only if not matched as ASUS/MSI/etc. above
  { brand: "Dell", pattern: /\bg1[56]\b/i }
];

const MODEL_STOP_PATTERNS: RegExp[] = [
  /\b(?:intel|amd|nvidia|geforce|radeon|ryzen|core|ultra|celeron|pentium)\b/i,
  /\b(?:i[3579][-\s]?\d{4,5}[a-z]{0,2}|i[3579]\s+\d{1,2}(?:th|st|nd|rd)\s*gen)\b/i,
  /\b(?:r[3579][-\s]?\d{4}[a-z]{0,2})\b/i,
  /\b(?:m[1-4](?:\s+(?:pro|max|ultra))?)\b/i,
  /\b(?:rtx|gtx|rx|mx)\s*\d{3,4}\b/i,
  /\b(?:arc\s+a?\d{3,4}[mvt]?|iris\s+xe|uhd\s+graphics|vega\s+\d+)\b/i,
  /\b\d+\s*(?:gb|tb)\b/i,
  /\b(?:ram|ddr[45]|lpddr\d*x?|ssd|nvme|hdd|vram|gddr\d*|unified)\b/i,
  /\b(?:fhd|qhd|uhd|wuxga|wqxga|oled|ips|4k|1080p|1440p|\d{2,3}hz)\b/i,
  /\b(?:bnew|bnib|brand\s*new|open\s*box|like\s*new|used|2nd\s*hand|second\s*hand|preloved|smooth|mint|rush|defect|issue|workstation|gaming\s+laptop|laptop)\b/i,
  /\b(?:php|p)\s*[\d,.]+/i,
  /₱/
];

const BRAND_PREFIX_STRIP =
  /^(?:asus|lenovo|acer|hp|dell|msi|apple|razer|gigabyte|huawei|microsoft|samsung|lg|framework|chuwi|toshiba|dynabook|machenike|thunderobot)\b[\s:-]*/i;

export function detectBrand(text: string): string {
  for (const rule of EXPLICIT_BRANDS) {
    if (rule.pattern.test(text)) {
      return rule.brand;
    }
  }
  for (const rule of SUB_BRAND_RULES) {
    if (rule.pattern.test(text)) {
      return rule.brand;
    }
  }
  return "Unknown";
}

function cleanModelCandidate(rawCandidate: string, brand: string): string {
  let working = rawCandidate
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Strip leading brand token
  working = working.replace(BRAND_PREFIX_STRIP, "").trim();
  if (brand !== "Unknown") {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    working = working.replace(new RegExp(`^${escaped}\\b[\\s:-]*`, "i"), "").trim();
  }

  // Cut at first spec / condition / price token
  let cutIndex = working.length;
  for (const stop of MODEL_STOP_PATTERNS) {
    const match = stop.exec(working);
    if (match && match.index < cutIndex) {
      cutIndex = match.index;
    }
  }

  working = working.slice(0, cutIndex);

  // Strip trailing separators, slashes, dashes, commas, or lone "w/"
  working = working
    .replace(/\b(?:w\/|with|for|only)\s*$/i, "")
    .replace(/[\s,;|/\\\-–—:+&]+$/g, "")
    .replace(/^[\s,;|/\\\-–—:+&]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Limit overly long noise strings while preserving legitimate multi-word models
  const tokens = working.split(" ").filter(Boolean);
  if (tokens.length > 5) {
    working = tokens.slice(0, 5).join(" ");
  }

  return working;
}

function extractModelFromText(text: string, brand: string): string {
  if (!text.trim()) {
    return "";
  }

  // Try starting from sub-brand anchor first if brand is known
  for (const rule of SUB_BRAND_RULES) {
    if (brand !== "Unknown" && rule.brand !== brand) {
      continue;
    }
    const match = rule.pattern.exec(text);
    if (match) {
      const slice = text.slice(match.index);
      const cleaned = cleanModelCandidate(slice, brand);
      if (cleaned) {
        return cleaned;
      }
    }
  }

  // Fallback: start from explicit brand anchor
  for (const rule of EXPLICIT_BRANDS) {
    if (brand !== "Unknown" && rule.brand !== brand) {
      continue;
    }
    const match = rule.pattern.exec(text);
    if (match) {
      const slice = text.slice(match.index + match[0].length);
      const cleaned = cleanModelCandidate(slice, brand);
      if (cleaned) {
        return cleaned;
      }
    }
  }

  return "";
}

export function extractBrandAndModel(
  title: string,
  description = ""
): BrandModelResult {
  const titleBrand = detectBrand(title);
  const descBrand = titleBrand === "Unknown" ? detectBrand(description) : titleBrand;
  const brand = titleBrand !== "Unknown" ? titleBrand : descBrand;

  let model = extractModelFromText(title, brand);

  if (!model && description) {
    const labeledModelMatch =
      /(?:^|\n)\s*(?:model|unit|laptop)\s*[:-]\s*([^\n]+)/i.exec(description);
    if (labeledModelMatch?.[1]) {
      const lineBrand =
        brand === "Unknown" ? detectBrand(labeledModelMatch[1]) : brand;
      model = extractModelFromText(labeledModelMatch[1], lineBrand);
      if (!model) {
        model = cleanModelCandidate(labeledModelMatch[1], lineBrand);
      }
    }
  }

  if (!model && description) {
    model = extractModelFromText(description, brand);
  }

  return {
    brand,
    model: model || "Unknown"
  };
}
