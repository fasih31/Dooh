// The Ad maker's drawing: a background colour or the person's own picture, and up to three lines of words,
// each as large as fits, on a canvas at the screen's own size. Everything happens in this browser.

export const AD_SIZES = [
  { id: 'landscape', name: 'Landscape', width: 1920, height: 1080 },
  { id: 'portrait', name: 'Portrait', width: 1080, height: 1920 },
  { id: 'square', name: 'Square', width: 1080, height: 1080 },
] as const;
export type AdSizeId = (typeof AD_SIZES)[number]['id'];

export const AD_COLOURS = ['#0B3B5A', '#0B3D2E', '#7A1F2B', '#4B2E83', '#1F2937', '#F4B942', '#F7F3EC'];

export type AdDesign = {
  width: number; height: number;
  background: string;
  picture: HTMLImageElement | null;
  arabic: string; english: string;
  /** A short second line, such as the offer or the place. */
  small: string;
};

const FAMILY = 'system-ui, "Segoe UI", Roboto, "Noto Sans Arabic", "Geeza Pro", Arial, sans-serif';
const ARABIC = /[\u0600-\u06FF]/;

/** White or near-black, whichever stands out more on the colour (the WCAG contrast rule). */
export function wordColour(background: string): '#FFFFFF' | '#111111' {
  const part = (from: number) => { const v = Number.parseInt(background.slice(from, from + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const light = 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.0555 ? '#FFFFFF' : '#111111';
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export function drawAd(canvas: HTMLCanvasElement, design: AdDesign): void {
  const { width: w, height: h } = design;
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw pictures');
  ctx.fillStyle = design.background; ctx.fillRect(0, 0, w, h);
  const blocks = [
    { text: design.arabic.trim(), weight: 800, share: 0.17 },
    { text: design.english.trim(), weight: 800, share: 0.17 },
    { text: design.small.trim(), weight: 500, share: 0.075 },
  ].filter((block) => block.text);
  if (design.picture) {
    const img = design.picture;
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (w - img.naturalWidth * scale) / 2, (h - img.naturalHeight * scale) / 2, img.naturalWidth * scale, img.naturalHeight * scale);
    // Words over a picture need it darker, or they can't be read from the street.
    if (blocks.length) { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(0, 0, w, h); }
  }
  if (!blocks.length) return;
  ctx.fillStyle = design.picture ? '#FFFFFF' : wordColour(design.background);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // The words keep to the middle 86% of the screen, because some screens trim their edges.
  const room = { width: w * 0.86, height: h * 0.84 };
  const unit = Math.min(w, h);
  let shrink = 1;
  let laid: Array<{ lines: string[]; px: number; weight: number; rtl: boolean }> = [];
  for (; shrink > 0.1; shrink *= 0.94) {
    laid = blocks.map((block) => {
      const px = Math.round(unit * block.share * shrink);
      ctx.font = `${block.weight} ${px}px ${FAMILY}`;
      return { lines: wrap(ctx, block.text, room.width), px, weight: block.weight, rtl: ARABIC.test(block.text) };
    });
    const tall = laid.reduce((sum, block) => sum + block.lines.length * block.px * 1.3, 0) + (laid.length - 1) * unit * 0.05 * shrink;
    const wide = Math.max(...laid.flatMap((block) => { ctx.font = `${block.weight} ${block.px}px ${FAMILY}`; return block.lines.map((line) => ctx.measureText(line).width); }));
    if (tall <= room.height && wide <= room.width) break;
  }
  const gap = unit * 0.05 * shrink;
  let y = (h - laid.reduce((sum, block) => sum + block.lines.length * block.px * 1.3, 0) - (laid.length - 1) * gap) / 2;
  for (const block of laid) {
    ctx.font = `${block.weight} ${block.px}px ${FAMILY}`;
    ctx.direction = block.rtl ? 'rtl' : 'ltr';
    for (const line of block.lines) { ctx.fillText(line, w / 2, y + block.px * 0.65); y += block.px * 1.3; }
    y += gap;
  }
}

/** The drawn ad as a file: a sharp PNG, or a JPEG when the picture behind it would make the PNG too big to send (8 MB). */
export function adFile(canvas: HTMLCanvasElement): { dataUrl: string; name: string } {
  const png = canvas.toDataURL('image/png');
  if (png.length * 0.75 <= 4 * 1024 * 1024) return { dataUrl: png, name: 'my-ad.png' };
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.9), name: 'my-ad.jpg' };
}
