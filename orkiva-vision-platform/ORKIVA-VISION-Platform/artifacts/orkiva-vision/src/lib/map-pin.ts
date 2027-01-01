/**
 * Where a screen stands, read from what people really have: a Google Maps link or "25.0805, 55.1403".
 * A short link (maps.app.goo.gl) hides the place behind a redirect the browser can't follow, so it says so.
 */
export type PinRead = { ok: true; latitude: number; longitude: number } | { ok: false; why: 'empty' | 'short' | 'unreadable' };

const NUMBER = '(-?\\d{1,3}(?:\\.\\d+)?)';
const PATTERNS = [
  // The place itself comes before the middle of the map, which may be somewhere else.
  new RegExp(`!3d${NUMBER}!4d${NUMBER}`),
  new RegExp(`[?&](?:q|query|ll|destination|center)=(?:loc:)?${NUMBER}(?:,|%2C)\\s*\\+?${NUMBER}`, 'i'),
  new RegExp(`@${NUMBER},${NUMBER}`),
  new RegExp(`/(?:search|place|dir)/${NUMBER},\\+?${NUMBER}`),
  new RegExp(`^\\(?\\s*${NUMBER}\\s*°?\\s*[NS]?\\s*[,،;\\s]\\s*${NUMBER}\\s*°?\\s*[EW]?\\s*\\)?$`, 'i'),
];

export function readPin(text: string): PinRead {
  const value = text.trim();
  if (!value) return { ok: false, why: 'empty' };
  for (const pattern of PATTERNS) {
    const match = pattern.exec(value);
    if (!match) continue;
    const latitude = Number(match[1]); const longitude = Number(match[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { ok: true, latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6 };
  }
  return { ok: false, why: /(maps\.app\.)?goo\.gl\//i.test(value) ? 'short' : 'unreadable' };
}
