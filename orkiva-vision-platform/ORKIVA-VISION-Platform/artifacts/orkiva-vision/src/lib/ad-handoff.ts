/**
 * "Use in a booking": the Ad maker hands the finished picture and its words to the booking page.
 * Kept in memory only (an ad can be larger than the browser's storage takes), and taken once.
 */
export type HandedAd = { name: string; dataUrl: string; title: string; copy: string };
let waiting: HandedAd | null = null;

export function handAd(ad: HandedAd): void { waiting = ad; }
export const waitingAd = (): HandedAd | null => waiting;
export function clearHandedAd(): void { waiting = null; }
