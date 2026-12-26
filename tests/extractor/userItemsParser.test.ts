import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseUserItemsPage } from "../../src/extractor/userItemsParser";
import { extractFromDocument } from "../../src/extractor/contentScript";

function readFixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), "tests", "fixtures", name),
    "utf8"
  );
}

describe("extractor/userItemsParser", () => {
  it("parses page 1 Items for Sale stubs and pagination nextPageUrl from real fixture", () => {
    const html = readFixture("tipidpc-user-items-page1.html");
    const result = parseUserItemsPage(
      html,
      "https://tipidpc.com/users/sample_seller_1/items"
    );

    expect(result.hasEmptyState).toBe(false);
    expect(result.nextPageUrl).toBe(
      "https://tipidpc.com/users/sample_seller_1/items?page=2"
    );
    expect(result.stubs).toHaveLength(6);

    expect(result.stubs[0]).toEqual({
      listing_id: "45181670",
      seller: "sample_seller_1",
      title:
        "Lenovo Yoga 7 2 in 1 Aura Edition (Intel Core 7, 16 GB Ram & 1 Terabyte SSD)",
      price_php: 54999,
      url: "https://tipidpc.com/items/45181670",
      posted_or_updated_text: "12/23/26"
    });

    expect(result.stubs[4]).toEqual({
      listing_id: "45181093",
      seller: "sample_seller_1",
      title:
        "Dell Precision 5570 Workstation (4K Display,Nvidia RTX A2000,16GB RAM & 512 SSD)",
      price_php: 49999,
      url: "https://tipidpc.com/items/45181093",
      posted_or_updated_text: "11/28/26"
    });

    expect(result.stubs[5]?.price_php).toBe(850);
  });

  it("parses page 2 Items for Sale, excludes Want to Buy listings, and returns null nextPageUrl", () => {
    const html = readFixture("tipidpc-user-items-page2.html");
    const result = parseUserItemsPage(
      html,
      "https://tipidpc.com/users/sample_seller_1/items?page=2"
    );

    expect(result.hasEmptyState).toBe(false);
    expect(result.nextPageUrl).toBeNull();
    expect(result.stubs).toHaveLength(2);
    expect(result.stubs.map((s) => s.listing_id)).toEqual([
      "45176632",
      "45176610"
    ]);
    // Ensure Want to Buy item (44981689) is excluded
    expect(result.stubs.some((s) => s.listing_id === "44981689")).toBe(false);
  });

  it("detects explicit empty state inside Items for Sale without false-triggering from Want to Buy", () => {
    const emptyHtml = `
      <html><body><main>
        <section>
          <h2 class="page-title mb-3">Items for Sale (0)</h2>
          <p class="text-tpc-text-muted">No items found.</p>
        </section>
        <section>
          <h2 class="page-title mb-3">Want to Buy (0)</h2>
          <p class="text-tpc-text-muted">No items found.</p>
        </section>
      </main></body></html>
    `;

    const result = parseUserItemsPage(
      emptyHtml,
      "https://tipidpc.com/users/empty_seller/items"
    );
    expect(result.stubs).toEqual([]);
    expect(result.hasEmptyState).toBe(true);
    expect(result.nextPageUrl).toBeNull();
  });

  it("returns hasEmptyState=false on incomplete/interstitial HTML with 0 stubs", () => {
    const interstitialHtml = `<html><body><div>Please wait...</div></body></html>`;
    const result = parseUserItemsPage(
      interstitialHtml,
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(result.stubs).toEqual([]);
    expect(result.hasEmptyState).toBe(false);
  });

  it("handles missing or placeholder prices and legacy .php routes across apex and www hosts", () => {
    const legacyHtml = `
      <html><body><main>
        <section>
          <h2>Items for Sale (4)</h2>
          <div class="card">
            <a href="/viewitem.php?iid=50001">ThinkPad T14 Gen 3</a>
            <span class="text-tpc-success">P45,000</span>
            <a href="/useritems.php?username=legacy_seller">legacy_seller</a>
            <span>12/20/26</span>
          </div>
          <div class="card">
            <a href="https://www.tipidpc.com/viewitem.php?iid=50002">Dell Latitude 7430</a>
            <span class="text-tpc-success">₱123,456</span>
          </div>
          <div class="card">
            <a href="/items/50003">HP EliteBook 845 G9</a>
            <span class="text-tpc-success">₱0</span>
          </div>
          <div class="card">
            <a href="/items/50004">ASUS Zenbook 14 OLED</a>
          </div>
          <nav aria-label="Pagination">
            <a href="/useritems.php?username=legacy_seller&amp;page=2" rel="next">Next</a>
          </nav>
        </section>
      </main></body></html>
    `;

    const result = parseUserItemsPage(
      legacyHtml,
      "https://www.tipidpc.com/useritems.php?username=legacy_seller"
    );

    expect(result.stubs).toHaveLength(4);
    expect(result.stubs[0]).toEqual({
      listing_id: "50001",
      seller: "legacy_seller",
      title: "ThinkPad T14 Gen 3",
      price_php: 45000,
      url: "https://tipidpc.com/items/50001",
      posted_or_updated_text: "12/20/26"
    });
    expect(result.stubs[1]?.price_php).toBeNull();
    expect(result.stubs[1]?.seller).toBe("legacy_seller");
    expect(result.stubs[2]?.price_php).toBeNull();
    expect(result.stubs[3]?.price_php).toBeNull();
    expect(result.nextPageUrl).toBe(
      "https://www.tipidpc.com/useritems.php?username=legacy_seller&page=2"
    );
  });

  it("extractFromDocument produces ActiveTabExtractionPayload for user_items and unsupported pages", () => {
    const html = readFixture("tipidpc-user-items-page1.html");
    const doc = new DOMParser().parseFromString(html, "text/html");

    const payload = extractFromDocument(
      doc,
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(payload.pageType).toBe("user_items");
    expect(payload.stubs).toHaveLength(6);
    expect(payload.details).toEqual([]);

    const unsupported = extractFromDocument(doc, "https://example.com/other");
    expect(unsupported).toEqual({
      pageType: "unsupported",
      url: "https://example.com/other",
      stubs: [],
      details: []
    });
  });

  it("excludes Want to Buy cards on WTB-only pages and rejects unsafe pagination links", () => {
    const wtbOnlyHtml = `
      <html><body><main>
        <section>
          <h2 class="page-title mb-3">Want to Buy (1)</h2>
          <div class="card"><a href="/items/9001">ASUS ROG Strix G16</a></div>
        </section>
      </main></body></html>
    `;
    const wtbRes = parseUserItemsPage(
      wtbOnlyHtml,
      "https://tipidpc.com/users/sample_seller_1/items"
    );
    expect(wtbRes.stubs).toEqual([]);

    for (const badHref of [
      "#",
      "javascript:void(0)",
      "https://evil.example/users/sample_seller_1/items?page=2",
      "/users/sample_seller_1/items#top"
    ]) {
      const html = `
        <html><body><main><section>
          <h2>Items for Sale (1)</h2>
          <div class="card"><a href="/items/1001">ThinkPad T14</a></div>
          <nav aria-label="Pagination"><a href="${badHref}" rel="next">Next</a></nav>
        </section></main></body></html>
      `;
      const res = parseUserItemsPage(
        html,
        "https://tipidpc.com/users/sample_seller_1/items"
      );
      expect(res.nextPageUrl).toBeNull();
    }
  });
});
