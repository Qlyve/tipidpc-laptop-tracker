import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findBenchmarkEntryByKey,
  getSeedBenchmarks,
  inferIgpuFromCpu,
  matchMobileGpuAlias,
  SEED_GPU_BENCHMARKS
} from "../../src/benchmarks/aliasMatcher";
import {
  buildSeedBenchmarks,
  pushSeedBenchmarks,
  refreshBenchmarks
} from "../../src/benchmarks/benchmarkSync";
import { parseNotebookCheckHtml } from "../../src/benchmarks/providers/notebookcheck";
import { parsePassMarkHtml } from "../../src/benchmarks/providers/passmark";
import { decodeHtmlEntities } from "../../src/benchmarks/providers/types";

function loadFixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), "tests", "benchmarks", "fixtures", name),
    "utf8"
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("benchmarks: seed-laptop-gpus.json", () => {
  it("contains >= 120 valid mobile/laptop GPU entries with unique keys", () => {
    expect(SEED_GPU_BENCHMARKS.length).toBeGreaterThanOrEqual(120);

    const keys = new Set<string>();
    for (const entry of SEED_GPU_BENCHMARKS) {
      expect(entry.gpu_key.trim().length).toBeGreaterThan(0);
      expect(keys.has(entry.gpu_key), `Duplicate key: ${entry.gpu_key}`).toBe(
        false
      );
      keys.add(entry.gpu_key);

      expect(entry.display_name.trim().length).toBeGreaterThan(0);
      expect(entry.benchmark_score).toBeGreaterThan(0);
      expect(["dGPU", "iGPU"]).toContain(entry.gpu_class);
      expect(["S", "A", "B", "C", "D", "iGPU"]).toContain(entry.tier);
      expect(entry.source).toBe("seed");
      expect(Array.isArray(entry.aliases)).toBe(true);
      expect((entry.aliases ?? []).length).toBeGreaterThan(0);
    }

    // Spot-check key families required by spec
    for (const requiredKey of [
      "RTX 5090 Laptop",
      "RTX 5070 Ti Laptop",
      "RTX 4090 Laptop",
      "RTX 4060 Laptop",
      "RTX 3050 Ti Laptop",
      "RTX 3050 6GB Laptop",
      "RTX 3050 4GB Laptop",
      "RTX 2080 Super Mobile",
      "GTX 1650 Ti Mobile",
      "GeForce MX570",
      "RTX 5000 Ada Laptop",
      "RTX A2000 Laptop",
      "Quadro T2000 Mobile",
      "RX 7900M",
      "RX 6850M XT",
      "RX 5600M",
      "Radeon 890M",
      "Radeon 780M",
      "Arc A770M",
      "Intel Arc 140V",
      "Intel Iris Xe 96EU",
      "Apple M4 Max 40-core",
      "Apple M3 GPU"
    ]) {
      expect(findBenchmarkEntryByKey(requiredKey), requiredKey).toBeDefined();
    }
  });
});

describe("benchmarks: aliasMatcher", () => {
  it("resolves longest/most-specific GPU alias first", () => {
    expect(matchMobileGpuAlias("RTX 3050 Ti 4GB")).toBe("RTX 3050 Ti Laptop");
    expect(matchMobileGpuAlias("RTX 3050 6GB")).toBe("RTX 3050 6GB Laptop");
    expect(matchMobileGpuAlias("RTX 3050 4GB")).toBe("RTX 3050 4GB Laptop");
    expect(matchMobileGpuAlias("RTX 3050 Laptop")).toBe("RTX 3050 4GB Laptop");
    expect(matchMobileGpuAlias("RTX 2080 Super Max-Q")).toBe(
      "RTX 2080 Super Max-Q"
    );
    expect(matchMobileGpuAlias("RTX 2080 Super Mobile")).toBe(
      "RTX 2080 Super Mobile"
    );
    expect(matchMobileGpuAlias("GTX 1650ti")).toBe("GTX 1650 Ti Mobile");
    expect(matchMobileGpuAlias("RX 6850M XT")).toBe("RX 6850M XT");
    expect(matchMobileGpuAlias("RX 6700S")).toBe("RX 6700S");
    expect(matchMobileGpuAlias("RTX 3000 Ada")).toBe("RTX 3000 Ada Laptop");
    expect(matchMobileGpuAlias("RTX A2000 8GB")).toBe("RTX A2000 Laptop");
  });

  it("prefers dGPU over iGPU when both appear in a spec string", () => {
    expect(
      matchMobileGpuAlias(
        "Intel Iris Xe Graphics + NVIDIA GeForce RTX 4060 Laptop GPU 8GB"
      )
    ).toBe("RTX 4060 Laptop");
  });

  it("infers iGPU accurately from normalized CPU when no dGPU is present", () => {
    expect(inferIgpuFromCpu("Ryzen 7 7840HS")).toBe("Radeon 780M");
    expect(inferIgpuFromCpu("Ryzen 7 6800H")).toBe("Radeon 680M");
    expect(inferIgpuFromCpu("Ryzen 9 8945HS")).toBe("Radeon 780M");
    expect(inferIgpuFromCpu("Ryzen AI 9 HX 370")).toBe("Radeon 890M");
    expect(inferIgpuFromCpu("Core Ultra 7 155H")).toBe("Intel Arc iGPU");
    expect(inferIgpuFromCpu("Core Ultra 7 258V")).toBe("Intel Arc 140V");
    expect(inferIgpuFromCpu("Core i5-12450H")).toBe("Intel UHD Graphics");
    expect(inferIgpuFromCpu("Core i7-13700H")).toBe("Intel Iris Xe");
    expect(inferIgpuFromCpu("Apple M3")).toBe("Apple M3 GPU");

    expect(matchMobileGpuAlias("", "Ryzen 7 7840HS")).toBe("Radeon 780M");
    expect(matchMobileGpuAlias("", "Unknown")).toBe("Integrated / Unknown");
  });

  it("does not misclassify ThinkPad T500 or M.2 NVMe as GPUs", () => {
    expect(matchMobileGpuAlias("ThinkPad T500 M.2 NVMe SSD")).toBe(
      "Integrated / Unknown"
    );
  });
});

describe("benchmarks: pure-TS providers (no DOMParser)", () => {
  it("parses NotebookCheck mobile GPU fixture without global DOMParser", () => {
    vi.stubGlobal("DOMParser", undefined);
    const html = loadFixture("notebookcheck.html");
    const res = parseNotebookCheckHtml(html, "2026-12-26T00:00:00.000Z");

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("notebookcheck");
    expect(res.totalParsed).toBe(9);
    expect(res.matchedCount).toBe(9);

    const byKey = new Map(res.entries.map((e) => [e.gpu_key, e]));
    expect(byKey.get("RTX 4090 Laptop")?.benchmark_score).toBe(21150);
    expect(byKey.get("RTX 4060 Laptop")?.benchmark_score).toBe(10720);
    expect(byKey.get("RTX 3050 6GB Laptop")?.benchmark_score).toBe(6010);
    expect(byKey.get("RTX 3050 4GB Laptop")?.benchmark_score).toBe(5180);
    expect(byKey.get("RX 7600M XT")?.benchmark_score).toBe(9680);
    expect(byKey.get("Radeon 780M")?.benchmark_score).toBe(3080);
    expect(byKey.get("Intel Arc 140V")?.benchmark_score).toBe(3920);
    expect(byKey.get("Apple M3 Pro 18-core")?.benchmark_score).toBe(7950);
    expect(byKey.get("RTX 4060 Laptop")?.source).toBe("notebookcheck");
  });

  it("parses PassMark fixture without global DOMParser and rejects desktop GPUs", () => {
    vi.stubGlobal("DOMParser", undefined);
    const html = loadFixture("passmark.html");
    const res = parsePassMarkHtml(html, "2026-12-26T00:00:00.000Z");

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("passmark");
    expect(res.totalParsed).toBe(9);
    // 7 mobile GPUs matched; desktop "GeForce RTX 4060" (19650) and "Radeon RX 6700 XT" (19100) rejected
    expect(res.matchedCount).toBe(7);

    const byKey = new Map(res.entries.map((e) => [e.gpu_key, e]));
    expect(byKey.get("RTX 4060 Laptop")?.benchmark_score).toBe(17320);
    expect(byKey.get("RTX 4050 Laptop")?.benchmark_score).toBe(13890);
    expect(byKey.get("RTX 3050 Ti Laptop")?.benchmark_score).toBe(9840);
    expect(byKey.get("RX 6700S")?.benchmark_score).toBe(14200);
    expect(byKey.get("Radeon 780M")?.benchmark_score).toBe(6820);
    expect(byKey.get("Intel Iris Xe")?.benchmark_score).toBe(2740);
    expect(byKey.get("Apple M3 Pro 18-core")?.benchmark_score).toBe(15400);
  });

  it("fails gracefully on malformed, empty, or headerless HTML", () => {
    for (const badHtml of [
      "",
      "<html><body>No tables here</body></html>",
      "<table><tr><td>Broken</td></tr>",
      "<table><thead><tr><th>Foo</th><th>Bar</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>"
    ]) {
      const nbc = parseNotebookCheckHtml(badHtml);
      expect(nbc.ok).toBe(false);
      expect(nbc.entries).toEqual([]);
      expect(nbc.error).toBeTruthy();

      const pm = parsePassMarkHtml(badHtml);
      expect(pm.ok).toBe(false);
      expect(pm.entries).toEqual([]);
      expect(pm.error).toBeTruthy();
    }
  });

  it("handles out-of-range numeric HTML entities without throwing RangeError", () => {
    expect(decodeHtmlEntities("RTX 4060 &#999999999; &#x110000; &#65;")).toBe(
      "RTX 4060 &#999999999; &#x110000; A"
    );

    const html = `
      <table>
        <tr><th>Videocard Name</th><th>Passmark G3D Mark</th></tr>
        <tr><td>GeForce RTX 4060 Laptop GPU &#999999999;</td><td>17,320</td></tr>
        <tr><td>GeForce RTX 4050 Laptop GPU &#x110000;</td><td>13,890</td></tr>
      </table>
    `;
    const pm = parsePassMarkHtml(html);
    expect(pm.ok).toBe(true);
    expect(pm.entries.map((e) => e.gpu_key)).toEqual([
      "RTX 4060 Laptop",
      "RTX 4050 Laptop"
    ]);
  });
});

describe("benchmarks: benchmarkSync", () => {
  it("builds seed upsert items matching seed-laptop-gpus.json", () => {
    const items = buildSeedBenchmarks();
    expect(items.length).toBe(getSeedBenchmarks().length);
    expect(items.length).toBeGreaterThanOrEqual(120);
    expect(items[0]).not.toHaveProperty("aliases");
    expect(items[0]?.source).toBe("seed");
  });

  it("uploads seed benchmarks via pushSeedBenchmarks", async () => {
    const upsertFn = vi.fn(async (req) => ({
      ok: true,
      inserted: req.benchmarks.length,
      updated: 0,
      skippedLocked: 0
    }));

    const res = await pushSeedBenchmarks({
      webAppUrl: "https://script.google.com/macros/s/demo/exec",
      token: "secret-token-12345",
      upsertFn
    });

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("seed");
    expect(res.inserted).toBeGreaterThanOrEqual(120);
    expect(upsertFn).toHaveBeenCalledTimes(1);
  });

  it("refreshes from primary provider and falls back to secondary when primary fails", async () => {
    const passmarkHtml = loadFixture("passmark.html");
    const upsertFn = vi.fn(async () => ({
      ok: true,
      inserted: 2,
      updated: 5,
      skippedLocked: 1
    }));

    const res = await refreshBenchmarks({
      provider: "notebookcheck",
      webAppUrl: "https://script.google.com/macros/s/demo/exec",
      token: "secret-token-12345",
      fetchFn: async (url) => {
        if (url.includes("notebookcheck")) {
          return {
            ok: false,
            status: 503,
            text: async () => "Service Unavailable"
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => passmarkHtml
        };
      },
      upsertFn
    });

    expect(res.ok).toBe(true);
    expect(res.provider).toBe("passmark");
    expect(res.usedFallback).toBe(true);
    expect(res.matchedCount).toBe(7);
    expect(res.inserted).toBe(2);
    expect(res.updated).toBe(5);
    expect(res.skippedLocked).toBe(1);
  });

  it("fails gracefully without throwing when both providers fail", async () => {
    const upsertFn = vi.fn();

    const res = await refreshBenchmarks({
      provider: "notebookcheck",
      webAppUrl: "https://script.google.com/macros/s/demo/exec",
      token: "secret-token-12345",
      fetchFn: async () => {
        throw new Error("Network offline");
      },
      upsertFn
    });

    expect(res.ok).toBe(false);
    expect(res.usedFallback).toBe(true);
    expect(res.error).toContain("Network offline");
    expect(upsertFn).not.toHaveBeenCalled();
  });
});
