import { describe, expect, it } from "vitest";
import { parseLaptopSpecs } from "../../src/parser/laptopParser";
import type { ListingCondition } from "../../src/shared/types";

interface CorpusCase {
  id: number;
  title: string;
  description?: string;
  price_php?: number | null;
  condition_raw?: string;
  expected: {
    brand: string;
    cpu: string;
    gpu_parsed: string;
    ram_gb: number | null;
    storage_gb: number | null;
    condition: ListingCondition;
  };
}

const FILIPINO_TIPIDPC_CORPUS: CorpusCase[] = [
  {
    id: 1,
    title: "ASUS ROG Strix G15 R7-6800H RTX3060 6GB 16gb/512gb ssd 99% smooth rush",
    price_php: 46500,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 7 6800H",
      gpu_parsed: "RTX 3060 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 2,
    title: "Lenovo LOQ i5 12450hx rtx 4050 bnew sealed 42k",
    price_php: 42000,
    expected: {
      brand: "Lenovo",
      cpu: "Core i5-12450HX",
      gpu_parsed: "RTX 4050 Laptop",
      ram_gb: null,
      storage_gb: null,
      condition: "Brand New"
    }
  },
  {
    id: 3,
    title: "Acer Nitro 5 AN515-58 i5-12500H RTX 3050 4GB 16GB/512GB 2nd hand",
    price_php: 33500,
    expected: {
      brand: "Acer",
      cpu: "Core i5-12500H",
      gpu_parsed: "RTX 3050 4GB Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 4,
    title: "Lenovo Legion 5 Pro R7-7745HX RTX 4060 8GB 32GB DDR5 1TB SSD mint",
    price_php: 68000,
    expected: {
      brand: "Lenovo",
      cpu: "Ryzen 7 7745HX",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 5,
    title: "ASUS TUF Gaming A15 R7-7735HS RTX 4050 6GB 16GB/512GB w/ orig charger & free bag",
    price_php: 45999,
    condition_raw: "Used",
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 7 7735HS",
      gpu_parsed: "RTX 4050 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 6,
    title: "HP Victus 15 i5-13420H RTX 3050 6GB 16GB RAM 512GB NVMe",
    price_php: 37500,
    condition_raw: "Used",
    expected: {
      brand: "HP",
      cpu: "Core i5-13420H",
      gpu_parsed: "RTX 3050 6GB Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 7,
    title: "MSI Katana 15 i7-13620H RTX 4070 8GB 16GB DDR5 1TB SSD open box",
    price_php: 69000,
    expected: {
      brand: "MSI",
      cpu: "Core i7-13620H",
      gpu_parsed: "RTX 4070 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Open Box"
    }
  },
  {
    id: 8,
    title: "Apple MacBook Air M2 13-inch 8GB Unified 256GB SSD lady owned smooth",
    price_php: 43000,
    expected: {
      brand: "Apple",
      cpu: "Apple M2",
      gpu_parsed: "Apple M2 GPU",
      ram_gb: 8,
      storage_gb: 256,
      condition: "Used"
    }
  },
  {
    id: 9,
    title: "MacBook Pro 14 M3 Pro 18GB 512GB Space Black BNIB",
    price_php: 98000,
    expected: {
      brand: "Apple",
      cpu: "Apple M3 Pro",
      gpu_parsed: "Apple M3 Pro 18-core",
      ram_gb: 18,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 10,
    title: "Dell Precision 5570 Workstation (4K Display,Nvidia RTX A2000,16GB RAM & 512 SSD)",
    description: "Processor : Intel Core i7 12800H\nCondition : Used",
    price_php: 49999,
    condition_raw: "Used",
    expected: {
      brand: "Dell",
      cpu: "Core i7-12800H",
      gpu_parsed: "RTX A2000 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 11,
    title: "ASUS Zephyrus G14 R9-7940HS RTX 4060 8GB 16GB 1TB SSD like new",
    price_php: 72000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 9 7940HS",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Open Box"
    }
  },
  {
    id: 12,
    title: "Lenovo ThinkPad T14 Gen 2 i5-1135G7 16gb/512gb no issue presentable",
    price_php: 21500,
    expected: {
      brand: "Lenovo",
      cpu: "Core i5-1135G7",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 13,
    title: "Dell XPS 15 9520 i7-12700H RTX 3050 Ti 4GB 32GB/1TB preloved",
    price_php: 58000,
    expected: {
      brand: "Dell",
      cpu: "Core i7-12700H",
      gpu_parsed: "RTX 3050 Ti Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 14,
    title: "Acer Predator Helios Neo 16 i7-13700HX RTX 4060 8GB 16GB DDR5 1TB bnew",
    price_php: 67500,
    expected: {
      brand: "Acer",
      cpu: "Core i7-13700HX",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Brand New"
    }
  },
  {
    id: 15,
    title: "HP Omen 16 R7-7840HS RTX 4060 8GB 16GB/1TB",
    description: "Demo unit only, very fresh, with box and charger.",
    price_php: 61000,
    expected: {
      brand: "HP",
      cpu: "Ryzen 7 7840HS",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Open Box"
    }
  },
  {
    id: 16,
    title: "ASUS Vivobook 16X R7-7840HS 16GB/512GB",
    description: "Used for 4 months, smooth, no hidden issues.",
    price_php: 36000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 7 7840HS",
      gpu_parsed: "Radeon 780M",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 17,
    title: "ASUS Zenbook 14 OLED Core Ultra 7 155H 16GB 1TB SSD brand new sealed",
    price_php: 56500,
    expected: {
      brand: "ASUS",
      cpu: "Core Ultra 7 155H",
      gpu_parsed: "Intel Arc iGPU",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Brand New"
    }
  },
  {
    id: 18,
    title: "Lenovo IdeaPad Gaming 3 R5-5600H GTX 1650 4GB 8GB/512GB",
    description: "Issue: may dead pixel sa gilid, otherwise working fine.",
    price_php: 22000,
    expected: {
      brand: "Lenovo",
      cpu: "Ryzen 5 5600H",
      gpu_parsed: "GTX 1650 Mobile",
      ram_gb: 8,
      storage_gb: 512,
      condition: "Defective"
    }
  },
  {
    id: 19,
    title: "MSI Cyborg 15 i5-12450H RTX 2050 4GB 8GB DDR5 512GB SSD",
    condition_raw: "New",
    price_php: 34995,
    expected: {
      brand: "MSI",
      cpu: "Core i5-12450H",
      gpu_parsed: "RTX 2050 Laptop",
      ram_gb: 8,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 20,
    title: "Razer Blade 15 i7-10750H RTX 2070 Max-Q 16GB/512GB used",
    price_php: 39000,
    expected: {
      brand: "Razer",
      cpu: "Core i7-10750H",
      gpu_parsed: "RTX 2070 Max-Q",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 21,
    title: "Gigabyte Aorus 15 i7-13700H RTX 4070 8GB 16GB 1TB SSD lightly used",
    price_php: 66000,
    expected: {
      brand: "Gigabyte",
      cpu: "Core i7-13700H",
      gpu_parsed: "RTX 4070 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 22,
    title: "Apple MacBook Air M1 8GB 256GB Space Gray second hand",
    price_php: 31000,
    expected: {
      brand: "Apple",
      cpu: "Apple M1",
      gpu_parsed: "Apple M1 GPU",
      ram_gb: 8,
      storage_gb: 256,
      condition: "Used"
    }
  },
  {
    id: 23,
    title: "MacBook Pro 16 M1 Max 32GB 1TB SSD smooth no issue",
    price_php: 85000,
    expected: {
      brand: "Apple",
      cpu: "Apple M1 Max",
      gpu_parsed: "Apple M1 Max",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 24,
    title: "MacBook Pro 16 M4 Max 48GB 1TB Space Black brandnew",
    price_php: 185000,
    expected: {
      brand: "Apple",
      cpu: "Apple M4 Max",
      gpu_parsed: "Apple M4 Max 40-core",
      ram_gb: 48,
      storage_gb: 1000,
      condition: "Brand New"
    }
  },
  {
    id: 25,
    title: "Huawei MateBook D15 R5-5500U 8GB/512GB smooth",
    price_php: 18500,
    expected: {
      brand: "Huawei",
      cpu: "Ryzen 5 5500U",
      gpu_parsed: "Radeon Vega 7",
      ram_gb: 8,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 26,
    title: "Microsoft Surface Laptop 5 i5-1235U 8GB 256GB open box",
    price_php: 38000,
    expected: {
      brand: "Microsoft",
      cpu: "Core i5-1235U",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 8,
      storage_gb: 256,
      condition: "Open Box"
    }
  },
  {
    id: 27,
    title: "Samsung Galaxy Book3 Pro i7-1360P 16GB/512GB store display",
    price_php: 46000,
    expected: {
      brand: "Samsung",
      cpu: "Core i7-1360P",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Open Box"
    }
  },
  {
    id: 28,
    title: "Dell Alienware m16 R1 i9-13900HX RTX 4080 12GB 32GB/1TB used",
    price_php: 112000,
    expected: {
      brand: "Dell",
      cpu: "Core i9-13900HX",
      gpu_parsed: "RTX 4080 Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 29,
    title: "ASUS ROG Zephyrus G16 Ryzen AI 9 HX 370 RTX 4070 8GB 32GB/2TB bnew",
    price_php: 129000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen AI 9 HX 370",
      gpu_parsed: "RTX 4070 Laptop",
      ram_gb: 32,
      storage_gb: 2000,
      condition: "Brand New"
    }
  },
  {
    id: 30,
    title: "ASUS Zenbook S 16 Ryzen AI 9 HX 370 32GB 1TB SSD like new",
    price_php: 84000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen AI 9 HX 370",
      gpu_parsed: "Radeon 890M",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Open Box"
    }
  },
  {
    id: 31,
    title: "Dell G15 5520 i5-12500H RTX 3050 4GB 16GB/512GB used",
    price_php: 34000,
    expected: {
      brand: "Dell",
      cpu: "Core i5-12500H",
      gpu_parsed: "RTX 3050 4GB Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 32,
    title: "HP EliteBook 840 G8 i5-1145G7 16GB 256GB SSD",
    condition_raw: "Used",
    price_php: 19500,
    expected: {
      brand: "HP",
      cpu: "Core i5-1145G7",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 256,
      condition: "Used"
    }
  },
  {
    id: 33,
    title: "HP ZBook Firefly 14 G8 i7-1165G7 Quadro T500 4GB 16GB/512GB smooth",
    price_php: 28000,
    expected: {
      brand: "HP",
      cpu: "Core i7-1165G7",
      gpu_parsed: "T500 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 34,
    title: "Lenovo ThinkPad P15v Gen 3 i7-12700H RTX A2000 32GB 1TB SSD",
    condition_raw: "Used",
    price_php: 47000,
    expected: {
      brand: "Lenovo",
      cpu: "Core i7-12700H",
      gpu_parsed: "RTX A2000 Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 35,
    title: "Acer Aspire 5 i5-1235U MX550 2GB 8GB/512GB",
    description: "No batt / battery dead, works when plugged in.",
    price_php: 16000,
    expected: {
      brand: "Acer",
      cpu: "Core i5-1235U",
      gpu_parsed: "GeForce MX550",
      ram_gb: 8,
      storage_gb: 512,
      condition: "Defective"
    }
  },
  {
    id: 36,
    title: "Lenovo Legion Slim 7 R7-6800H RX 6800S 8GB 16GB/1TB smooth",
    price_php: 57000,
    expected: {
      brand: "Lenovo",
      cpu: "Ryzen 7 6800H",
      gpu_parsed: "RX 6800S",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 37,
    title: "ASUS TUF A16 Advantage Edition R7-7735HS RX 7600S 8GB 16GB/512GB bnew",
    price_php: 51000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 7 7735HS",
      gpu_parsed: "RX 7600S",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 38,
    title: "MSI Stealth 16 Studio i7-13700H RTX 4060 8GB 32GB/1TB",
    condition_raw: "Used",
    price_php: 74000,
    expected: {
      brand: "MSI",
      cpu: "Core i7-13700H",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Used"
    }
  },
  {
    id: 39,
    title: "Acer Swift Go 14 Core Ultra 5 125H 16GB/512GB bnew sealed",
    price_php: 41000,
    expected: {
      brand: "Acer",
      cpu: "Core Ultra 5 125H",
      gpu_parsed: "Intel Arc iGPU",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 40,
    title: "Lenovo Yoga 7i i7-1360P 16GB 1TB SSD like new",
    price_php: 48000,
    expected: {
      brand: "Lenovo",
      cpu: "Core i7-1360P",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Open Box"
    }
  },
  {
    id: 41,
    title: "HP Pavilion 15 R5-5625U 16GB/512GB",
    description: "Hinge problem on left side, screen works.",
    price_php: 15000,
    expected: {
      brand: "HP",
      cpu: "Ryzen 5 5625U",
      gpu_parsed: "Radeon Vega 7",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Defective"
    }
  },
  {
    id: 42,
    title: "Dell Latitude 5430 i5-1245U 16GB 256GB SSD 2nd hand",
    price_php: 22500,
    expected: {
      brand: "Dell",
      cpu: "Core i5-1245U",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 256,
      condition: "Used"
    }
  },
  {
    id: 43,
    title: "MSI Bravo 15 R5-7535HS RTX 2050 4GB 16GB/512GB",
    condition_raw: "New",
    price_php: 33995,
    expected: {
      brand: "MSI",
      cpu: "Ryzen 5 7535HS",
      gpu_parsed: "RTX 2050 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 44,
    title: "Lenovo Legion 7i i9-14900HX RTX 4080 12GB 32GB/1TB bnew",
    price_php: 138000,
    expected: {
      brand: "Lenovo",
      cpu: "Core i9-14900HX",
      gpu_parsed: "RTX 4080 Laptop",
      ram_gb: 32,
      storage_gb: 1000,
      condition: "Brand New"
    }
  },
  {
    id: 45,
    title: "ASUS ROG Strix Scar 16 i9-13980HX RTX 4090 16GB 32GB 2TB SSD used",
    price_php: 149000,
    expected: {
      brand: "ASUS",
      cpu: "Core i9-13980HX",
      gpu_parsed: "RTX 4090 Laptop",
      ram_gb: 32,
      storage_gb: 2000,
      condition: "Used"
    }
  },
  {
    id: 46,
    title: "Acer Nitro 5 R7-5800H RTX 3060 6GB 16GB 512GB + 1TB SSD smooth",
    price_php: 41000,
    expected: {
      brand: "Acer",
      cpu: "Ryzen 7 5800H",
      gpu_parsed: "RTX 3060 Laptop",
      ram_gb: 16,
      storage_gb: 1512,
      condition: "Used"
    }
  },
  {
    id: 47,
    title: "ASUS TUF Dash F15 i7-12650H RTX 3070 8GB 16GB/512GB preloved",
    price_php: 48500,
    expected: {
      brand: "ASUS",
      cpu: "Core i7-12650H",
      gpu_parsed: "RTX 3070 Laptop",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 48,
    title: "HP ProBook 450 G9 i5-1235U 8GB/512GB presentable",
    price_php: 23000,
    expected: {
      brand: "HP",
      cpu: "Core i5-1235U",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 8,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 49,
    title: "Dell Inspiron 15 3520 i3-1215U 8GB 256GB SSD brand new",
    price_php: 22990,
    expected: {
      brand: "Dell",
      cpu: "Core i3-1215U",
      gpu_parsed: "Intel UHD Graphics",
      ram_gb: 8,
      storage_gb: 256,
      condition: "Brand New"
    }
  },
  {
    id: 50,
    title: "Lenovo IdeaPad Slim 3 Intel N100 8GB 256GB SSD bnew",
    price_php: 15995,
    expected: {
      brand: "Lenovo",
      cpu: "Intel N100",
      gpu_parsed: "Intel UHD Graphics",
      ram_gb: 8,
      storage_gb: 256,
      condition: "Brand New"
    }
  },
  {
    id: 51,
    title: "MSI Raider GE78 HX i9-13950HX RTX 4080 12GB 32GB/2TB open box",
    price_php: 118000,
    expected: {
      brand: "MSI",
      cpu: "Core i9-13950HX",
      gpu_parsed: "RTX 4080 Laptop",
      ram_gb: 32,
      storage_gb: 2000,
      condition: "Open Box"
    }
  },
  {
    id: 52,
    title: "MacBook Air 15 M3 16GB Unified 512GB Midnight sealed",
    price_php: 74000,
    expected: {
      brand: "Apple",
      cpu: "Apple M3",
      gpu_parsed: "Apple M3 GPU",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Brand New"
    }
  },
  {
    id: 53,
    title: "Acer Nitro 5 i5-10300H GTX 1650 Ti 4GB 16GB/512GB used",
    price_php: 25500,
    expected: {
      brand: "Acer",
      cpu: "Core i5-10300H",
      gpu_parsed: "GTX 1650 Ti Mobile",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 54,
    title: "ASUS ROG Zephyrus G14 R7-5800HS GTX 1650 4GB 16GB/512GB",
    description: "Screen flicker issue when on 144Hz, 60Hz ok.",
    price_php: 27000,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 7 5800HS",
      gpu_parsed: "GTX 1650 Mobile",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Defective"
    }
  },
  {
    id: 55,
    title: "Lenovo ThinkPad X1 Carbon Gen 11 i7-1365U 16GB 512GB SSD",
    description: "Condition: Used, 98% smooth, no issue.",
    price_php: 52000,
    expected: {
      brand: "Lenovo",
      cpu: "Core i7-1365U",
      gpu_parsed: "Intel Iris Xe",
      ram_gb: 16,
      storage_gb: 512,
      condition: "Used"
    }
  },
  {
    id: 56,
    title: "ASUS TUF A15 Gaming Laptop",
    description:
      "Processor: AMD Ryzen 9 8945HS\nGraphics: NVIDIA GeForce RTX 4060 8GB GDDR6\nRAM: 16GB DDR5\nStorage: 1TB NVMe SSD\nCondition: Brand New Sealed",
    price_php: 64999,
    expected: {
      brand: "ASUS",
      cpu: "Ryzen 9 8945HS",
      gpu_parsed: "RTX 4060 Laptop",
      ram_gb: 16,
      storage_gb: 1000,
      condition: "Brand New"
    }
  }
];

describe("parser: 50+ Filipino TipidPC laptop listing corpus", () => {
  it("contains at least 50 realistic listings and achieves >= 95% accuracy on every field", () => {
    expect(FILIPINO_TIPIDPC_CORPUS.length).toBeGreaterThanOrEqual(50);

    const fields = [
      "brand",
      "cpu",
      "gpu_parsed",
      "ram_gb",
      "storage_gb",
      "condition"
    ] as const;

    const correctCounts: Record<(typeof fields)[number], number> = {
      brand: 0,
      cpu: 0,
      gpu_parsed: 0,
      ram_gb: 0,
      storage_gb: 0,
      condition: 0
    };

    const mismatches: string[] = [];

    for (const tc of FILIPINO_TIPIDPC_CORPUS) {
      const actual = parseLaptopSpecs({
        title: tc.title,
        description: tc.description,
        price_php: tc.price_php,
        condition_raw: tc.condition_raw
      });

      expect(actual.is_laptop_likely, `#${tc.id} ${tc.title}`).toBe(true);

      for (const field of fields) {
        if (actual[field] === tc.expected[field]) {
          correctCounts[field]++;
        } else {
          mismatches.push(
            `#${tc.id} [${field}] expected=${String(tc.expected[field])} actual=${String(actual[field])} (${tc.title})`
          );
        }
      }
    }

    const total = FILIPINO_TIPIDPC_CORPUS.length;
    for (const field of fields) {
      const accuracy = correctCounts[field] / total;
      expect(
        accuracy,
        `Accuracy for ${field} was ${(accuracy * 100).toFixed(1)}% (${correctCounts[field]}/${total}). Mismatches:\n${mismatches.join("\n")}`
      ).toBeGreaterThanOrEqual(0.95);
    }
  });
});
