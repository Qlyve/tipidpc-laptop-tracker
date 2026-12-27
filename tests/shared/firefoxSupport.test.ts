import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FIREFOX_GECKO_ID,
  transformManifestForFirefox,
  type ExtensionManifestLike
} from "../../src/shared/firefoxManifest";
import {
  CORE_HOST_ORIGINS,
  ensureHostPermissions
} from "../../src/shared/permissions";

describe("transformManifestForFirefox", () => {
  it("produces a valid Firefox MV3 manifest without mutating the Chrome manifest", () => {
    const manifestPath = resolve(process.cwd(), "public/manifest.json");
    const chromeManifest = JSON.parse(
      readFileSync(manifestPath, "utf8")
    ) as ExtensionManifestLike;
    const originalSnapshot = structuredClone(chromeManifest);

    const firefoxManifest = transformManifestForFirefox(chromeManifest);

    expect(chromeManifest).toEqual(originalSnapshot);
    expect(firefoxManifest.permissions).not.toContain("offscreen");
    expect(firefoxManifest.permissions).toContain("storage");
    expect(firefoxManifest.background).toEqual({
      scripts: ["serviceWorker.js"]
    });
    expect(firefoxManifest.background?.service_worker).toBeUndefined();
    expect(firefoxManifest.options_page).toBeUndefined();
    expect(firefoxManifest.options_ui).toEqual({
      page: "options.html",
      open_in_tab: true
    });
    expect(firefoxManifest.browser_specific_settings?.gecko?.id).toBe(
      FIREFOX_GECKO_ID
    );
  });
});

describe("ensureHostPermissions", () => {
  const originalChrome = globalThis.chrome;

  afterEach(() => {
    (globalThis as unknown as { chrome?: typeof chrome }).chrome = originalChrome;
  });

  it("returns true when chrome.permissions is unavailable", async () => {
    (globalThis as unknown as { chrome?: typeof chrome }).chrome = undefined;
    await expect(ensureHostPermissions(CORE_HOST_ORIGINS)).resolves.toBe(true);
  });

  it("returns true when chrome.permissions.request resolves true", async () => {
    const requestMock = vi.fn().mockResolvedValue(true);
    (globalThis as unknown as { chrome: unknown }).chrome = {
      permissions: { request: requestMock }
    };

    await expect(ensureHostPermissions(CORE_HOST_ORIGINS)).resolves.toBe(true);
    expect(requestMock).toHaveBeenCalledWith({
      origins: [...CORE_HOST_ORIGINS]
    });
  });

  it("returns false when chrome.permissions.request resolves false", async () => {
    const requestMock = vi.fn().mockResolvedValue(false);
    (globalThis as unknown as { chrome: unknown }).chrome = {
      permissions: { request: requestMock }
    };

    await expect(ensureHostPermissions(CORE_HOST_ORIGINS)).resolves.toBe(false);
  });
});
