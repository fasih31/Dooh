/**
 * A made-up ad in English and Arabic for trying the self-serve demo, drawn in the browser at the
 * screen's own size, so a visitor can book and send an ad without having a picture to hand.
 */
export const SAMPLE_AD = { name: 'sample-ad.png', title: 'Winter sale (sample)', copy: 'Winter sale. 30% off everything. تخفيضات الشتاء. خصم 30% على كل شيء' } as const;

export function drawSampleAd(size: { width: number; height: number } | null): string {
  const ratio = size ? size.width / size.height : 16 / 9;
  const width = Math.round(ratio >= 1 ? 1600 : 1600 * ratio);
  const height = Math.round(ratio >= 1 ? 1600 / ratio : 1600);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(200, width); canvas.height = Math.max(200, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw pictures');
  const w = canvas.width; const h = canvas.height;
  const sky = ctx.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, '#0b3b5a'); sky.addColorStop(1, '#1c8a8f');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.10)';
  ctx.beginPath(); ctx.arc(w * 0.86, h * 0.14, Math.min(w, h) * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff';
  const family = 'system-ui, "Segoe UI", Roboto, "Noto Sans Arabic", Arial, sans-serif';
  // Each line is as large as fits, so the ad reads from a distance on wide and tall screens alike.
  const line = (text: string, y: number, weight: number, most: number) => {
    let px = most;
    do { ctx.font = `${weight} ${px}px ${family}`; px -= 2; } while (ctx.measureText(text).width > w * 0.84 && px > 12);
    ctx.fillText(text, w / 2, y);
  };
  const unit = Math.min(w, h);
  ctx.direction = 'rtl'; line('تخفيضات الشتاء', h * 0.28, 800, unit * 0.17);
  ctx.direction = 'ltr'; line('Winter sale', h * 0.47, 800, unit * 0.17);
  ctx.fillStyle = '#ffd166'; line('30%', h * 0.68, 900, unit * 0.22);
  ctx.fillStyle = 'rgba(255,255,255,.85)'; line('Sample ad · إعلان تجريبي', h * 0.88, 500, unit * 0.055);
  return canvas.toDataURL('image/png');
}
