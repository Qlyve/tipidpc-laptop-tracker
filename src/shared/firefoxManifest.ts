export interface ExtensionManifestLike {
  permissions?: string[];
  background?: {
    service_worker?: string;
    scripts?: string[];
    type?: string;
  };
  options_page?: string;
  options_ui?: {
    page: string;
    open_in_tab?: boolean;
  };
  browser_specific_settings?: {
    gecko?: {
      id: string;
      strict_min_version?: string;
    };
  };
  [key: string]: unknown;
}

export const FIREFOX_GECKO_ID = "tipidpc-laptop-tracker@qlyve.local";
export const FIREFOX_MIN_VERSION = "121.0";

/**
 * Transforms the Chrome MV3 manifest into a Firefox MV3 manifest without
 * mutating the input object.
 */
export function transformManifestForFirefox<T extends ExtensionManifestLike>(
  chromeManifest: T
): ExtensionManifestLike {
  const next: ExtensionManifestLike = structuredClone(chromeManifest);

  if (Array.isArray(next.permissions)) {
    next.permissions = next.permissions.filter((perm) => perm !== "offscreen");
  }

  const serviceWorker = next.background?.service_worker ?? "serviceWorker.js";
  next.background = {
    scripts: [serviceWorker]
  };

  const optionsPage = next.options_page ?? next.options_ui?.page ?? "options.html";
  delete next.options_page;
  next.options_ui = {
    page: optionsPage,
    open_in_tab: true
  };

  next.browser_specific_settings = {
    ...next.browser_specific_settings,
    gecko: {
      id: FIREFOX_GECKO_ID,
      strict_min_version: FIREFOX_MIN_VERSION
    }
  };

  return next;
}
