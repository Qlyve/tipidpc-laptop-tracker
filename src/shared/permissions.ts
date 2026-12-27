export const SHEETS_HOST_ORIGINS = [
  "https://script.google.com/*",
  "https://script.googleusercontent.com/*"
] as const;

export const CORE_HOST_ORIGINS = [
  "https://tipidpc.com/*",
  "https://www.tipidpc.com/*",
  "https://script.google.com/*",
  "https://script.googleusercontent.com/*"
] as const;

/**
 * Requests host permissions directly inside a user click handler before any await.
 * On Chrome (where manifest host_permissions are auto-granted) and on Firefox once
 * granted, this resolves silently to true without prompting.
 */
export async function ensureHostPermissions(
  origins: readonly string[]
): Promise<boolean> {
  if (
    typeof chrome === "undefined" ||
    typeof chrome.permissions?.request !== "function"
  ) {
    return true;
  }

  const granted = await chrome.permissions.request({
    origins: [...origins]
  });
  return Boolean(granted);
}
