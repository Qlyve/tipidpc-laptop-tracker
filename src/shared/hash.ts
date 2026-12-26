export function normalizeListingTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function computeListingHash(
  title: string,
  pricePhp: number | null,
  hasDetail = false
): Promise<string> {
  const normalizedTitle = normalizeListingTitle(title);
  const pricePart = pricePhp !== null && Number.isFinite(pricePhp) ? String(pricePhp) : "";
  const detailPart = hasDetail ? "1" : "0";
  const payload = `${normalizedTitle}|${pricePart}|${detailPart}`;

  const encoded = new TextEncoder().encode(payload);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
