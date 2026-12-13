// Automatic resizing: one version of a picture ad for each screen shape it's booked on.
// Everything here runs in the brand's own browser with a canvas. No picture is sent anywhere
// until the brand presses Send, and then only to ORKIVA, where the regulator approves every version.
import { isPrinted, type BookableScreen, type ScreenDetails } from './market-client';

export type FitMode = 'fill' | 'crop' | 'off';
export type ShapeGroup = { key: string; width: number; height: number; screens: Array<{ id: string; name: string }> };
export type MadeVersion = { key: string; dataUrl: string; width: number; height: number; screens: string[]; fit: 'fill' | 'crop' };

/** The size an ad should be for a screen: its resolution, or a common size for its orientation. Mirrors the server. */
export function targetOf(details: ScreenDetails): { width: number; height: number } | null {
  const match = /^(\d{2,5})\s*[x×]\s*(\d{2,5})$/i.exec(details.resolution?.trim() ?? '');
  if (match) {
    const width = Number(match[1]); const height = Number(match[2]);
    if (width >= 16 && height >= 16) return { width, height };
  }
  return details.orientation === 'portrait' ? { width: 1080, height: 1920 } : details.orientation === 'landscape' ? { width: 1920, height: 1080 } : null;
}

const MAX_SIDE = 3840;
const sameShape = (a: number, b: number) => Math.abs(Math.log(a / b)) < 0.04;

/** Digital screens whose shape differs from the ad, grouped by shape. Printed boards and screens of the ad's own shape need no version. */
export function shapeGroups(screens: BookableScreen[], ad: { width: number; height: number }): ShapeGroup[] {
  const adShape = ad.width / ad.height;
  const groups: ShapeGroup[] = [];
  for (const screen of screens) {
    if (isPrinted(screen.details)) continue;
    const target = targetOf(screen.details);
    if (!target) continue;
    const shape = target.width / target.height;
    if (sameShape(shape, adShape)) continue;
    const group = groups.find((g) => sameShape(g.width / g.height, shape));
    if (group) {
      group.screens.push({ id: screen.id, name: screen.name });
      if (target.width * target.height > group.width * group.height) { group.width = target.width; group.height = target.height; }
    } else groups.push({ key: `${target.width}x${target.height}`, width: target.width, height: target.height, screens: [{ id: screen.id, name: screen.name }] });
  }
  for (const group of groups) {
    const scale = Math.min(1, MAX_SIDE / Math.max(group.width, group.height));
    group.width = Math.round(group.width * scale); group.height = Math.round(group.height * scale);
  }
  return groups;
}

export const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('The picture could not be read'));
  img.src = src;
});

/**
 * Draws the ad into the screen's shape.
 * Fill keeps the whole ad and fills the empty bands with a soft, blurred copy of it.
 * Crop fills the screen and trims the edges, keeping the centre.
 * The version is never made sharper than the original allows: if the ad would have to be enlarged,
 * the version is made smaller (same shape), so the ad check still says when it will look soft.
 */
export function drawVersion(img: HTMLImageElement, group: Pick<ShapeGroup, 'width' | 'height'>, fit: 'fill' | 'crop'): { dataUrl: string; width: number; height: number } {
  const w = img.naturalWidth; const h = img.naturalHeight;
  const need = fit === 'crop' ? Math.max(group.width / w, group.height / h) : Math.min(group.width / w, group.height / h);
  const shrink = need > 1 ? 1 / need : 1;
  const width = Math.max(64, Math.round(group.width * shrink));
  const height = Math.max(64, Math.round(group.height * shrink));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot resize pictures');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const cover = Math.max(width / w, height / h);
  if (fit === 'crop') {
    ctx.drawImage(img, (width - w * cover) / 2, (height - h * cover) / 2, w * cover, h * cover);
  } else {
    // A soft background: the ad shrunk to a few pixels and stretched back up, then dimmed a little.
    const tiny = document.createElement('canvas');
    tiny.width = 24; tiny.height = Math.max(1, Math.round(24 * height / width));
    const tctx = tiny.getContext('2d');
    if (tctx) {
      const tc = Math.max(tiny.width / w, tiny.height / h);
      tctx.drawImage(img, (tiny.width - w * tc) / 2, (tiny.height - h * tc) / 2, w * tc, h * tc);
      ctx.drawImage(tiny, 0, 0, width, height);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, width, height);
    }
    const contain = Math.min(width / w, height / h);
    ctx.drawImage(img, (width - w * contain) / 2, (height - h * contain) / 2, w * contain, h * contain);
  }
  let quality = 0.9;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  // Keep each version under the 8 MB upload limit.
  while (dataUrl.length * 0.75 > 7.5 * 1024 * 1024 && quality > 0.5) { quality -= 0.1; dataUrl = canvas.toDataURL('image/jpeg', quality); }
  return { dataUrl, width, height };
}

export const shapeWord = (g: Pick<ShapeGroup, 'width' | 'height'>) => {
  const r = g.width / g.height;
  return r > 2.4 ? 'Wide banner' : r > 1.05 ? 'Landscape' : r < 0.42 ? 'Tall banner' : r < 0.95 ? 'Portrait' : 'Square';
};
