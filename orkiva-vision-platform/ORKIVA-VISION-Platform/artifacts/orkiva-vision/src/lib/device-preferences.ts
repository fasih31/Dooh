/**
 * Choices that belong to this device and not to an account: nothing here tells who was signed in.
 * Signing out clears the browser's storage, and these are put back after it.
 */
const KEPT = ["orkiva-language", "orkiva-theme", "orkiva-motion", "orkiva-cookie-note"] as const;

/** Reads the choices now and returns the function that puts them back. */
export function keepDevicePreferences(): () => void {
  const kept: Array<[string, string]> = [];
  try {
    for (const key of KEPT) {
      const value = window.localStorage.getItem(key);
      if (value !== null) kept.push([key, value]);
    }
  } catch { /* private mode: nothing was stored */ }
  return () => {
    try { for (const [key, value] of kept) window.localStorage.setItem(key, value); } catch { /* private mode */ }
  };
}
