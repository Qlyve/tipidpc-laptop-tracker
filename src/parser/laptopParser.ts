import { computeListingHash } from "../shared/hash";
import type {
  LaptopSpecs,
  ListingDetail,
  ListingStub,
  ParsedListing
} from "../shared/types";
import { checkAccessory } from "./accessoryFilter";
import { extractBrandAndModel } from "./brandModel";
import { parseCondition } from "./conditionParser";
import { extractCpu } from "./cpuParser";
import { extractGpu } from "./gpuParser";
import { extractMemoryAndStorage } from "./memoryStorage";

export interface ParseLaptopInput {
  title: string;
  description?: string;
  price_php?: number | null;
  condition_raw?: string;
}

const PLACEHOLDER_PRICES = new Set([123456, 1234567, 999999, 9999999]);

export function sanitizeListingPrice(price: number | null | undefined): number | null {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return null;
  }
  const rounded = Math.round(price);
  if (rounded <= 1000 || PLACEHOLDER_PRICES.has(rounded)) {
    return null;
  }
  return rounded;
}

function extractPriceFromTitle(title: string): number | null {
  // Explicit PHP / Peso / P prefix: ₱45,000 | P45000 | PHP 45,000
  const prefixMatch =
    /(?:₱|\bphp|\bp)\s*([\d,]{4,9}(?:\.\d{1,2})?)\b/i.exec(title);
  if (prefixMatch?.[1]) {
    const parsed = Number(prefixMatch[1].replace(/,/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }

  // Shorthand k notation: 42k, 42.5k, 105k
  const kMatch = /\b(\d{2,3}(?:\.\d{1,2})?)\s*k\b/i.exec(title);
  if (kMatch?.[1]) {
    const parsed = Number(kMatch[1]) * 1000;
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }

  return null;
}

function extractPriceFromDescription(description: string): number | null {
  if (!description.trim()) {
    return null;
  }
  const lines = description.split(/\r?\n/);
  for (const line of lines) {
    if (/\b(?:original\s*price|srp|mall\s*price|shipping|delivery)\b/i.test(line)) {
      continue;
    }
    const lineMatch =
      /^\s*(?:selling\s*)?price\s*[:-]\s*(?:₱|php|p)?\s*([\d,]{4,9}(?:\.\d{1,2})?)/i.exec(
        line
      );
    if (lineMatch?.[1]) {
      const parsed = Number(lineMatch[1].replace(/,/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.round(parsed);
      }
    }
    const kLineMatch =
      /^\s*(?:selling\s*)?price\s*[:-]\s*(\d{2,3}(?:\.\d{1,2})?)\s*k\b/i.exec(
        line
      );
    if (kLineMatch?.[1]) {
      const parsed = Number(kLineMatch[1]) * 1000;
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.round(parsed);
      }
    }
  }
  return null;
}

export function parseLaptopSpecs(input: ParseLaptopInput): LaptopSpecs {
  const title = input.title ?? "";
  const description = input.description ?? "";

  const structuredPrice =
    input.price_php !== null &&
    input.price_php !== undefined &&
    Number.isFinite(input.price_php) &&
    input.price_php > 0
      ? Math.round(input.price_php)
      : null;

  const fallbackPrice =
    extractPriceFromTitle(title) ?? extractPriceFromDescription(description);

  // If structured price is a placeholder (e.g. ₱1), prefer a valid fallback price if present
  const rawPrice =
    structuredPrice !== null && sanitizeListingPrice(structuredPrice) !== null
      ? structuredPrice
      : fallbackPrice ?? structuredPrice;

  const price_php = sanitizeListingPrice(rawPrice);

  const { brand, model } = extractBrandAndModel(title, description);
  const cpu = extractCpu(title, description);
  const gpuResult = extractGpu(
    title,
    description,
    cpu !== "Unknown" ? cpu : undefined
  );
  const { ram_gb, storage_gb } = extractMemoryAndStorage(
    gpuResult.maskedTitle,
    gpuResult.maskedDescription
  );
  const condition = parseCondition(title, description, input.condition_raw);

  const accessoryCheck = checkAccessory({
    title,
    description,
    price_php: rawPrice,
    hasCpu: cpu !== "Unknown",
    hasRam: ram_gb !== null,
    hasRamOrStorage: ram_gb !== null || storage_gb !== null,
    hasLaptopModel: brand !== "Unknown" && model !== "Unknown"
  });

  return {
    price_php,
    brand,
    model,
    cpu,
    gpu_raw: gpuResult.gpu_raw,
    gpu_parsed: gpuResult.gpu_parsed,
    ram_gb,
    storage_gb,
    condition,
    is_laptop_likely: accessoryCheck.is_laptop_likely,
    ...(accessoryCheck.accessory_reason
      ? { accessory_reason: accessoryCheck.accessory_reason }
      : {})
  };
}

export async function parseListingToParsedListing(
  detailOrStub: ListingDetail | ListingStub,
  isDetail = "description" in detailOrStub
): Promise<ParsedListing> {
  const description =
    "description" in detailOrStub ? detailOrStub.description : "";
  const condition_raw =
    "condition_raw" in detailOrStub ? detailOrStub.condition_raw : undefined;

  const specs = parseLaptopSpecs({
    title: detailOrStub.title,
    description,
    price_php: detailOrStub.price_php,
    condition_raw
  });

  const meta_hash = await computeListingHash(
    detailOrStub.title,
    detailOrStub.price_php,
    isDetail
  );

  return {
    listing_id: detailOrStub.listing_id,
    seller: detailOrStub.seller,
    title: detailOrStub.title,
    price_php: specs.price_php,
    url: detailOrStub.url,
    brand: specs.brand,
    model: specs.model,
    cpu: specs.cpu,
    gpu_parsed: specs.gpu_parsed,
    ram_gb: specs.ram_gb,
    storage_gb: specs.storage_gb,
    condition: specs.condition,
    is_laptop_likely: specs.is_laptop_likely,
    meta_hash
  };
}
