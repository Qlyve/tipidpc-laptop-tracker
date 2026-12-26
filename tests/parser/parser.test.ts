import { describe, expect, it } from "vitest";
import { computeListingHash } from "../../src/shared/hash";
import type { ListingDetail, ListingStub } from "../../src/shared/types";
import {
  parseLaptopSpecs,
  parseListingToParsedListing
} from "../../src/parser/laptopParser";

describe("parser: VRAM-vs-RAM collision prevention", () => {
  it("never misreads VRAM as system RAM", () => {
    const cases = [
      {
        title: "ASUS ROG Strix G16 i7-13650HX RTX 4060 8GB 16GB RAM 1TB SSD",
        expectedGpu: "RTX 4060 Laptop",
        expectedRam: 16,
        expectedStorage: 1000
      },
      {
        title: "Lenovo LOQ 15 i5-12450HX RTX 3050 6GB 8GB DDR5 512GB NVMe",
        expectedGpu: "RTX 3050 6GB Laptop",
        expectedRam: 8,
        expectedStorage: 512
      },
      {
        title: "Acer Nitro 5 R5-5600H GTX 1650 4GB 16gb/512gb ssd",
        expectedGpu: "GTX 1650 Mobile",
        expectedRam: 16,
        expectedStorage: 512
      },
      {
        title: "MSI Vector GP68 i9-13950HX RTX 4070 8GB VRAM 32GB 1TB",
        expectedGpu: "RTX 4070 Laptop",
        expectedRam: 32,
        expectedStorage: 1000
      },
      {
        title: "HP Victus 15 i5-13420H RTX 4050 16GB/512GB",
        expectedGpu: "RTX 4050 Laptop",
        expectedRam: 16,
        expectedStorage: 512
      },
      {
        title: "Dell Precision 5570 i7-12800H Nvidia RTX A2000 8GB GDDR6 16GB DDR5 512 SSD",
        expectedGpu: "RTX A2000 Laptop",
        expectedRam: 16,
        expectedStorage: 512
      },
      {
        title: "Lenovo Legion Pro 7i i9-13900HX RTX 4090 16GB 32GB RAM 2TB SSD",
        expectedGpu: "RTX 4090 Laptop",
        expectedRam: 32,
        expectedStorage: 2000
      }
    ];

    for (const tc of cases) {
      const specs = parseLaptopSpecs({ title: tc.title });
      expect(specs.gpu_parsed, tc.title).toBe(tc.expectedGpu);
      expect(specs.ram_gb, tc.title).toBe(tc.expectedRam);
      expect(specs.storage_gb, tc.title).toBe(tc.expectedStorage);
    }
  });

  it("does not read VRAM from description when RAM is also in description", () => {
    const specs = parseLaptopSpecs({
      title: "Acer Nitro V 15 Gaming Laptop",
      description:
        "Processor: Intel Core i5-13420H\nGraphics: NVIDIA GeForce RTX 4050 6GB GDDR6\nMemory: 16GB DDR5 5200MHz\nStorage: 512GB NVMe SSD"
    });
    expect(specs.gpu_parsed).toBe("RTX 4050 Laptop");
    expect(specs.ram_gb).toBe(16);
    expect(specs.storage_gb).toBe(512);
  });
});

describe("parser: accessoryFilter", () => {
  it("flags standalone non-laptop accessories as is_laptop_likely: false", () => {
    const accessories = [
      "Original Lenovo 170W Slim Tip Charger Adapter for Legion 5",
      "ASUS ROG 240W AC Brick Power Adapter",
      "Targus 15.6 inch Laptop Bag Backpack",
      "Tomtoc 14-inch Laptop Sleeve Case",
      "Logitech G304 Lightspeed Wireless Mouse",
      "Keychron K2 Mechanical Keyboard",
      "IETS GT500 Laptop Cooling Pad",
      "Aluminum Foldable Laptop Stand",
      "Crucial 16GB DDR5 4800MHz SODIMM Laptop RAM Stick",
      "Samsung 990 Pro 1TB NVMe M.2 SSD",
      "Battery Replacement for Dell XPS 15 9570",
      "15.6 FHD 144Hz LCD Replacement Panel for Acer Nitro 5",
      "Dell WD19TB Thunderbolt Docking Station",
      "Thermal Grizzly Kryonaut Thermal Paste 1g",
      "Lenovo Precision Pen 2 Stylus",
      "Logitech C920 Pro HD Webcam"
    ];

    for (const title of accessories) {
      const specs = parseLaptopSpecs({ title, price_php: 1800 });
      expect(specs.is_laptop_likely, title).toBe(false);
      expect(specs.accessory_reason, title).toBeTruthy();
    }
  });

  it("keeps real laptops that mention included chargers, bags, mice, or sleeves", () => {
    const realLaptops = [
      "Lenovo ThinkPad T14 Gen 2 i5-1135G7 16GB/512GB w/ orig charger & free bag",
      "ASUS TUF Gaming A15 R7-7735HS RTX 4050 16GB/512GB with free mouse and cooling pad",
      "Apple MacBook Air M2 8GB 256GB + free sleeve and usb-c hub",
      "Acer Nitro 5 i5-12500H RTX 3060 16GB 512GB (includes original charger and backpack)",
      "Dell Precision 5570 Workstation i7-12800H RTX A2000 16GB RAM 512 SSD"
    ];

    for (const title of realLaptops) {
      const specs = parseLaptopSpecs({
        title,
        description: "Inclusions: Unit and original charger only, free laptop bag.",
        price_php: 38000
      });
      expect(specs.is_laptop_likely, title).toBe(true);
    }
  });
});

describe("parser: brand, CPU, storage, condition, price edge cases", () => {
  it("handles sub-brand inference and strips spec tokens from model", () => {
    const rog = parseLaptopSpecs({
      title: "ROG Strix G15 R7-6800H RTX 3060 16GB/512GB"
    });
    expect(rog.brand).toBe("ASUS");
    expect(rog.model).toBe("ROG Strix G15");

    const tuf = parseLaptopSpecs({
      title: "ASUS TUF Gaming A15 FA507 i7-12700H RTX 4060"
    });
    expect(tuf.brand).toBe("ASUS");
    expect(tuf.model).toBe("TUF Gaming A15 FA507");

    const loq = parseLaptopSpecs({
      title: "Lenovo LOQ 15 i5-12450HX RTX 4050 6GB 16GB/512GB"
    });
    expect(loq.brand).toBe("Lenovo");
    expect(loq.model).toBe("LOQ 15");
  });

  it("handles dual storage drives and prevents double counting across lines", () => {
    const dual = parseLaptopSpecs({
      title: "Lenovo Legion 5 Pro R7-5800H RTX 3070 16GB 512GB + 1TB SSD"
    });
    expect(dual.storage_gb).toBe(1512);

    const noDoubleCount = parseLaptopSpecs({
      title: "Dell Precision 5570 Workstation (RTX A2000, 16GB RAM & 512 SSD)",
      description:
        "Model: Dell Precision 5570 (16GB DDR5, 512 SSD)\nRam : 16 GB DDR5\nStorage : 512 GB SSD PCIE Gen 4"
    });
    expect(noDoubleCount.ram_gb).toBe(16);
    expect(noDoubleCount.storage_gb).toBe(512);
  });

  it("respects condition priority and avoids false Defective on 'no issue'", () => {
    expect(
      parseLaptopSpecs({
        title: "ThinkPad X1 Carbon i7-1165G7 16GB/512GB 98% smooth no issue"
      }).condition
    ).toBe("Used");

    expect(
      parseLaptopSpecs({
        title: "ASUS VivoBook 15 i5-1235U 8GB/512GB",
        description: "99% smooth, issue-free, zero dead pixel"
      }).condition
    ).toBe("Used");

    expect(
      parseLaptopSpecs({
        title: "HP Pavilion 15 i5-1135G7",
        description: "Smooth pa pero may sira battery / hinge problem"
      }).condition
    ).toBe("Defective");

    expect(
      parseLaptopSpecs({
        title: "Lenovo LOQ 15 i5-12450HX RTX 4050 bnew sealed 42k"
      }).condition
    ).toBe("Brand New");

    expect(
      parseLaptopSpecs({
        title: "MacBook Air M2 8GB 256GB open box demo unit"
      }).condition
    ).toBe("Open Box");

    expect(
      parseLaptopSpecs({
        title: "Acer Swift 3 i5-1240P 16GB/512GB",
        condition_raw: "Used"
      }).condition
    ).toBe("Used");
  });

  it("parses title price fallbacks and rejects placeholder prices", () => {
    const kPrice = parseLaptopSpecs({
      title: "Lenovo LOQ i5-12450HX RTX 4050 bnew sealed 42.5k",
      price_php: null
    });
    expect(kPrice.price_php).toBe(42500);

    const placeholder = parseLaptopSpecs({
      title: "Dell Latitude 7420 i7-1185G7 16GB/512GB",
      price_php: 1
    });
    expect(placeholder.price_php).toBeNull();

    const placeholder123456 = parseLaptopSpecs({
      title: "ASUS Zenbook 14 OLED",
      price_php: 123456
    });
    expect(placeholder123456.price_php).toBeNull();
  });

  it("computes deterministic meta_hash in parseListingToParsedListing", async () => {
    const detail: ListingDetail = {
      listing_id: "45181093",
      seller: "sample_seller_1",
      title: "Dell Precision 5570 Workstation (Nvidia RTX A2000, 16GB RAM & 512 SSD)",
      price_php: 49999,
      url: "https://tipidpc.com/items/45181093",
      description: "Processor: Intel Core i7 12800H\nCondition: Used",
      condition_raw: "Used"
    };

    const parsed = await parseListingToParsedListing(detail, true);
    const expectedHash = await computeListingHash(detail.title, detail.price_php, true);

    expect(parsed.listing_id).toBe("45181093");
    expect(parsed.brand).toBe("Dell");
    expect(parsed.cpu).toBe("Core i7-12800H");
    expect(parsed.gpu_parsed).toBe("RTX A2000 Laptop");
    expect(parsed.ram_gb).toBe(16);
    expect(parsed.storage_gb).toBe(512);
    expect(parsed.is_laptop_likely).toBe(true);
    expect(parsed.meta_hash).toBe(expectedHash);

    const stub: ListingStub = {
      listing_id: "45181093",
      seller: "sample_seller_1",
      title: detail.title,
      price_php: detail.price_php,
      url: detail.url
    };
    const parsedStub = await parseListingToParsedListing(stub, false);
    expect(parsedStub.meta_hash).not.toBe(expectedHash);
  });
});
