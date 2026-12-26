import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseItemDetailPage } from "../../src/extractor/itemDetailParser";
import { extractFromDocument } from "../../src/extractor/contentScript";

function readFixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), "tests", "fixtures", name),
    "utf8"
  );
}

describe("extractor/itemDetailParser", () => {
  it("extracts full listing details from real item detail fixture", () => {
    const html = readFixture("tipidpc-item-detail.html");
    const detail = parseItemDetailPage(
      html,
      "https://tipidpc.com/items/45181093"
    );

    expect(detail.listing_id).toBe("45181093");
    expect(detail.seller).toBe("sample_seller_1");
    expect(detail.title).toBe(
      "Dell Precision 5570 Workstation (4K Display,Nvidia RTX A2000,16GB RAM & 512 SSD)"
    );
    expect(detail.price_php).toBe(49999);
    expect(detail.url).toBe("https://tipidpc.com/items/45181093");
    expect(detail.condition_raw).toBe("Used");
    expect(detail.location).toBe("Quezon City, Metro Manila");
    expect(detail.posted_or_updated_text).toBe("11/28/2026");
    expect(detail.description).toContain(
      "Processor : Intel Core i7 12800H 12 Cores 20 Threads"
    );
    expect(detail.description).toContain("\n\nModel : Dell Precision 5570");
  });

  it("handles edge-case fixture with placeholder ₱1.00 price and New condition", () => {
    const html = readFixture("tipidpc-item-detail-edge.html");
    const detail = parseItemDetailPage(
      html,
      "https://tipidpc.com/items/45181660"
    );

    expect(detail.listing_id).toBe("45181660");
    expect(detail.seller).toBe("sample_seller_1");
    expect(detail.title).toBe(
      "Dell XPS 13 Original 65W USB-C Laptop Charger Adapter (Brand New Sealed)"
    );
    expect(detail.price_php).toBeNull();
    expect(detail.condition_raw).toBe("New");
    expect(detail.location).toBe("Metro Manila");
    expect(detail.description).toContain("Placeholder price posted");
  });

  it("handles missing price and legacy viewitem.php URLs on www host", () => {
    const html = `
      <html><body><main>
        <h2 class="page-title">Lenovo ThinkPad X1 Carbon Gen 11</h2>
        <div class="card-info">
          <p><span>Condition:</span> Brand New</p>
          <p><span>Location:</span> Makati City</p>
          <p><span>Posted:</span> 12/24/2026</p>
        </div>
        <div class="card-info">
          <div class="bbcode-content">i7-1365U<br>16GB LPDDR5<br>512GB NVMe</div>
        </div>
        <div class="card-info">
          <h3>Seller Info</h3>
          <a href="/useritems.php?username=thinkpad_pro">thinkpad_pro</a>
        </div>
      </main></body></html>
    `;

    const detail = parseItemDetailPage(
      html,
      "https://www.tipidpc.com/viewitem.php?iid=49888777"
    );

    expect(detail).toEqual({
      listing_id: "49888777",
      seller: "thinkpad_pro",
      title: "Lenovo ThinkPad X1 Carbon Gen 11",
      price_php: null,
      url: "https://tipidpc.com/items/49888777",
      description: "i7-1365U\n16GB LPDDR5\n512GB NVMe",
      condition_raw: "Brand New",
      location: "Makati City",
      posted_or_updated_text: "12/24/2026"
    });
  });

  it("extractFromDocument extracts item_detail payload for active tab", () => {
    const html = readFixture("tipidpc-item-detail.html");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const payload = extractFromDocument(
      doc,
      "https://tipidpc.com/items/45181093"
    );

    expect(payload.pageType).toBe("item_detail");
    expect(payload.stubs).toEqual([]);
    expect(payload.details).toHaveLength(1);
    expect(payload.details[0]?.listing_id).toBe("45181093");
  });
});
