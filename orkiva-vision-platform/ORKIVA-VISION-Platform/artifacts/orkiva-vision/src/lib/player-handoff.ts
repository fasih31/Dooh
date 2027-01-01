/**
 * A screen's player key is shown once. These hand it straight to the player page when this device is the
 * screen (or someone wants to see it play), and give the player's address for a screen somewhere else.
 * The key goes through this tab's own storage, never through the address, and the player removes it at once.
 */
const HANDOFF = 'orkiva.player.handoff';

export function handPlayerKey(deviceKey: string): void {
  try { window.sessionStorage.setItem(HANDOFF, deviceKey); } catch { /* the player asks for the key instead */ }
}

/** The key handed over from the page before, once. */
export function takePlayerKey(): string {
  try {
    const key = window.sessionStorage.getItem(HANDOFF) ?? '';
    window.sessionStorage.removeItem(HANDOFF);
    return key;
  } catch { return ''; }
}
