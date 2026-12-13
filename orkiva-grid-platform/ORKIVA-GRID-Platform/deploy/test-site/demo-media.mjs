// Test site only: draws a photo pair and a short video for each demo screen, so the
// marketplace has pictures to show. These are drawn illustrations of each kind of place,
// not photos of real screens. Made at build time with ffmpeg, so no media sits in git.
//   node demo-media.mjs <output folder>
import { mkdirSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'demo-media');
const W = 1280, H = 720, FPS = 15, SECONDS = 6;
const FONT = "DejaVu Sans, Inter, sans-serif";

// Made-up brands for the ads on the screens.
const ADS = [
  { bg: ['#0f766e', '#14b8a6'], title: 'Iced coffee season', line: 'Desert Cafe · every branch', mark: 'cup', ink: '#ffffff', accent: '#fde68a' },
  { bg: ['#4c1d95', '#db2777'], title: 'Pixel Quest 2', line: 'Out now on mobile', mark: 'pad', ink: '#ffffff', accent: '#67e8f9' },
  { bg: ['#b45309', '#f59e0b'], title: 'Winter sale', line: 'Up to 50% off · this week', mark: 'tag', ink: '#1c1917', accent: '#ffffff' },
  { bg: ['#1e3a8a', '#3b82f6'], title: 'Oasis 5G', line: 'Faster in every city', mark: 'wave', ink: '#ffffff', accent: '#a5f3fc' },
  { bg: ['#14532d', '#22c55e'], title: 'Fresh juice bar', line: 'Ground floor · open late', mark: 'leaf', ink: '#ffffff', accent: '#fef08a' },
  { bg: ['#7f1d1d', '#ef4444'], title: 'Weekend brunch', line: 'Fridays and Saturdays', mark: 'sun', ink: '#ffffff', accent: '#fed7aa' },
  { bg: ['#111827', '#6366f1'], title: 'Noor perfumes', line: 'New collection', mark: 'drop', ink: '#ffffff', accent: '#c7d2fe' },
];

// Each demo screen: the kind of place and the ads its pictures show.
export const DEMO = [
  ['Al Noor School Road', 'road', 'day', [1, 3, 4]],
  ['Riyadh Park Atrium', 'mall', 'warm', [2, 0, 6]],
  ['Fun City Play Zone', 'play', 'warm', [1, 4, 2]],
  ['Boulevard Gaming Arena', 'arena', 'night', [1, 3, 6]],
  ['KAFD Tower Lobby', 'lobby', 'cool', [3, 6, 0]],
  ['Marina Walk', 'water', 'dusk', [0, 5, 2]],
  ['Downtown Fashion Avenue', 'mall', 'cool', [6, 2, 5]],
  ['Yas Mall Grand Atrium', 'mall', 'warm', [2, 1, 4]],
  ['Corniche Road Tower', 'road', 'dusk', [3, 2, 5]],
  ['DXB Terminal 3 Arrivals', 'airport', 'day', [3, 6, 0]],
  ['Sahara Centre Food Court', 'food', 'warm', [5, 4, 0]],
  ['Union Metro Concourse', 'metro', 'cool', [3, 1, 2]],
  ['Red Sea Waterfront LED', 'water', 'day', [4, 0, 3]],
];
export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const LIGHT = {
  day: { sky: ['#7dd3fc', '#e0f2fe'], floor: '#cbd5e1', dark: 0 },
  dusk: { sky: ['#312e81', '#fb923c'], floor: '#44403c', dark: 0.35 },
  night: { sky: ['#020617', '#1e1b4b'], floor: '#1f2937', dark: 0.6 },
  warm: { sky: ['#78350f', '#fde68a'], floor: '#d6c7b0', dark: 0.1 },
  cool: { sky: ['#0f172a', '#94a3b8'], floor: '#cbd5e1', dark: 0.2 },
};

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const hash = (text) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

function mark(kind, x, y, s, a) {
  switch (kind) {
    case 'cup': return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-30 -30 h60 l-8 70 h-44 z" fill="${a.accent}"/><rect x="-34" y="-42" width="68" height="14" rx="5" fill="#fff"/><path d="M-4 -60 q6 -10 0 -18" stroke="#fff" stroke-width="5" fill="none"/></g>`;
    case 'pad': return `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-50" y="-26" width="100" height="52" rx="26" fill="${a.accent}"/><rect x="-32" y="-4" width="20" height="8" fill="#1e1b4b"/><rect x="-26" y="-10" width="8" height="20" fill="#1e1b4b"/><circle cx="22" cy="-6" r="6" fill="#1e1b4b"/><circle cx="34" cy="6" r="6" fill="#1e1b4b"/></g>`;
    case 'tag': return `<g transform="translate(${x} ${y}) scale(${s}) rotate(-12)"><path d="M-50 -30 h70 l30 30 l-30 30 h-70 z" fill="${a.accent}"/><circle cx="16" cy="0" r="7" fill="${a.bg[0]}"/><text x="-18" y="10" font-family="${FONT}" font-size="30" font-weight="700" text-anchor="middle" fill="${a.bg[0]}">%</text></g>`;
    case 'wave': return `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${a.accent}" stroke-width="8" stroke-linecap="round"><path d="M-40 10 a56 56 0 0 1 80 0"/><path d="M-24 26 a32 32 0 0 1 48 0"/><circle cx="0" cy="40" r="6" fill="${a.accent}"/></g>`;
    case 'leaf': return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 40 C-50 10 -40 -40 0 -50 C40 -40 50 10 0 40 z" fill="${a.accent}"/><path d="M0 40 V-40" stroke="${a.bg[0]}" stroke-width="5"/></g>`;
    case 'sun': return `<g transform="translate(${x} ${y}) scale(${s})"><circle r="30" fill="${a.accent}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((d) => `<rect x="-4" y="-56" width="8" height="18" rx="4" fill="${a.accent}" transform="rotate(${d})"/>`).join('')}</g>`;
    default: return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -50 C30 -10 34 10 34 22 a34 34 0 0 1 -68 0 C-34 10 -30 -10 0 -50 z" fill="${a.accent}"/></g>`;
  }
}

/** One ad, drawn to fill a w by h box at 0,0. Portrait boxes stack the mark above the words. */
function adArt(a, w, h, id) {
  const portrait = h > w * 1.1;
  const fs = Math.max(12, Math.min(w * (portrait ? 0.13 : 0.064), h * 0.2));
  const words = portrait
    ? `<text x="${w / 2}" y="${h * 0.66}" font-family="${FONT}" font-size="${fs}" font-weight="700" text-anchor="middle" fill="${a.ink}">${a.title}</text><text x="${w / 2}" y="${h * 0.66 + fs * 1.2}" font-family="${FONT}" font-size="${fs * 0.48}" text-anchor="middle" fill="${a.ink}" opacity=".85">${a.line}</text>`
    : `<text x="${w * 0.06}" y="${h * 0.52}" font-family="${FONT}" font-size="${fs}" font-weight="700" fill="${a.ink}">${a.title}</text><text x="${w * 0.06}" y="${h * 0.52 + fs * 0.95}" font-family="${FONT}" font-size="${fs * 0.46}" fill="${a.ink}" opacity=".85">${a.line}</text>`;
  const m = portrait ? mark(a.mark, w / 2, h * 0.32, Math.min(w, h) / 220, a) : mark(a.mark, w * 0.84, h * 0.5, h / 210, a);
  return `<defs><linearGradient id="ad${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.bg[0]}"/><stop offset="1" stop-color="${a.bg[1]}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#ad${id})"/><circle cx="${w * 0.85}" cy="${h * 0.1}" r="${Math.max(w, h) * 0.35}" fill="#fff" opacity=".07"/>${m}${words}`;
}

/** A screen at x,y showing ad A fading into ad B (mix 0..1), with its frame and glow. */
function screen(x, y, w, h, A, B, mix, id, pole = false) {
  const glow = `<rect x="${x - w * 0.12}" y="${y - h * 0.15}" width="${w * 1.24}" height="${h * 1.3}" rx="${h * 0.2}" fill="${A.bg[1]}" opacity=".18"/>`;
  return `${pole ? `<rect x="${x + w / 2 - 10}" y="${y + h}" width="20" height="${H}" fill="#334155"/>` : ''}${glow}<rect x="${x - 8}" y="${y - 8}" width="${w + 16}" height="${h + 16}" rx="6" fill="#0b0f19"/><svg x="${x}" y="${y}" width="${w}" height="${h}"><g>${adArt(A, w, h, id + 'a')}</g><g opacity="${mix.toFixed(3)}">${adArt(B, w, h, id + 'b')}</g><rect width="${w}" height="${h * 0.45}" fill="#fff" opacity=".06"/></svg>`;
}

function person(x, base, s, color, t, i) {
  const swing = Math.sin(t * 7 + i) * 6 * s;
  return `<g transform="translate(${x.toFixed(1)} ${base}) scale(${s})" fill="${color}"><circle cx="0" cy="-118" r="13"/><rect x="-15" y="-102" width="30" height="58" rx="12"/><rect x="${-12 + swing / s}" y="-50" width="10" height="50" rx="5"/><rect x="${2 - swing / s}" y="-50" width="10" height="50" rx="5"/></g>`;
}

function crowd(seed, t, base, n, scale, color) {
  const r = rng(seed);
  let out = '';
  for (let i = 0; i < n; i++) {
    const speed = (r() * 50 + 25) * (r() > 0.5 ? 1 : -1);
    const s = scale * (0.8 + r() * 0.45);
    const x = ((r() * (W + 200) + speed * t) % (W + 200) + (W + 200)) % (W + 200) - 100;
    out += person(x, base + r() * 30 * scale, s, color, t, i);
  }
  return out;
}

function backdrop(kind, light, seed) {
  const L = LIGHT[light];
  const r = rng(seed);
  const sky = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.sky[0]}"/><stop offset="1" stop-color="${L.sky[1]}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  const towers = (top, color) => Array.from({ length: 14 }, (_, i) => { const w = 60 + r() * 70, h = 120 + r() * (top); const x = i * 95 - 20; return `<rect x="${x}" y="${470 - h}" width="${w}" height="${h}" fill="${color}"/>${Array.from({ length: 6 }, (_, k) => `<rect x="${x + 10 + (k % 3) * (w / 3.4)}" y="${470 - h + 20 + Math.floor(k / 3) * 40}" width="8" height="14" fill="#fde68a" opacity="${L.dark ? 0.7 : 0.15}"/>`).join('')}`; }).join('');
  switch (kind) {
    case 'road': return `${sky}${towers(260, L.dark ? '#1e293b' : '#64748b')}<rect y="470" width="${W}" height="250" fill="#334155"/><polygon points="0,720 1280,720 760,470 520,470" fill="#1f2937"/>${[0, 1, 2, 3, 4].map((k) => `<polygon points="${636 - k * 6},${490 + k * 50} ${644 + k * 6},${490 + k * 50} ${646 + k * 7},${520 + k * 50} ${634 - k * 7},${520 + k * 50}" fill="#e5e7eb"/>`).join('')}`;
    case 'water': return `${sky}<circle cx="980" cy="380" r="70" fill="#fde68a" opacity=".85"/>${towers(200, L.dark ? '#1e293b' : '#94a3b8').replace(/y="(\d+)/g, (m, v) => `y="${Number(v) - 40}`)}<rect y="430" width="${W}" height="140" fill="${L.dark ? '#1e3a8a' : '#0ea5e9'}"/>${[0, 1, 2, 3].map((k) => `<rect x="${k * 330 + 40}" y="${450 + k * 25}" width="160" height="4" rx="2" fill="#fff" opacity=".35"/>`).join('')}<rect y="560" width="${W}" height="160" fill="${L.dark ? '#57534e' : '#d6d3d1'}"/>${[90, 1180].map((x) => `<g transform="translate(${x} 560)"><rect x="-6" y="-170" width="12" height="170" fill="#78350f"/>${[0, 60, 120, 180, 240, 300].map((d) => `<ellipse cx="0" cy="-170" rx="60" ry="14" fill="#15803d" transform="rotate(${d} 0 -170) translate(40 0)"/>`).join('')}</g>`).join('')}`;
    case 'airport': return `<rect width="${W}" height="${H}" fill="#e2e8f0"/><rect y="40" width="${W}" height="330" fill="#bae6fd"/>${[0, 1, 2, 3, 4, 5, 6].map((k) => `<rect x="${k * 200}" y="40" width="10" height="330" fill="#94a3b8"/>`).join('')}<g transform="translate(260 250)" fill="#f8fafc"><rect x="-140" y="-14" width="280" height="28" rx="14"/><polygon points="-20,-10 40,-10 -10,-80 -40,-80"/><polygon points="-20,10 40,10 -10,70 -40,70"/><polygon points="110,-12 140,-12 150,-50 130,-50"/></g><rect y="370" width="${W}" height="350" fill="#cbd5e1"/><rect y="370" width="${W}" height="10" fill="#94a3b8"/>`;
    case 'metro': return `<rect width="${W}" height="${H}" fill="#1e293b"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${k * 230 + 30}" y="40" width="160" height="10" rx="5" fill="#f8fafc" opacity=".9"/>`).join('')}<rect y="300" width="${W}" height="160" fill="#334155"/><rect x="-20" y="320" width="760" height="130" rx="30" fill="#e2e8f0"/><rect x="-20" y="360" width="760" height="10" fill="#dc2626"/>${[0, 1, 2, 3, 4].map((k) => `<rect x="${k * 150 + 20}" y="335" width="100" height="20" rx="6" fill="#0f172a"/>`).join('')}<rect y="460" width="${W}" height="260" fill="#94a3b8"/><rect y="460" width="${W}" height="12" fill="#facc15"/>`;
    case 'lobby': return `<rect width="${W}" height="${H}" fill="#0f172a"/>${Array.from({ length: 9 }, (_, k) => `<rect x="${k * 150}" y="0" width="140" height="520" fill="#1e3a5f" opacity="${0.5 + (k % 3) * 0.15}"/>`).join('')}<rect y="520" width="${W}" height="200" fill="#e7e5e4"/><rect y="520" width="${W}" height="6" fill="#a8a29e"/><rect x="80" y="440" width="260" height="90" rx="8" fill="#57534e"/>`;
    case 'arena': return `<rect width="${W}" height="${H}" fill="#0b0618"/>${[0, 1, 2, 3, 4].map((k) => `<polygon points="${k * 300 + 60},0 ${k * 300 + 100},0 ${k * 300 + 260},520 ${k * 300 + 120},520" fill="${['#a855f7', '#22d3ee', '#f472b6'][k % 3]}" opacity=".12"/>`).join('')}<rect y="520" width="${W}" height="200" fill="#1e1b4b"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${k * 220 + 30}" y="470" width="160" height="60" rx="8" fill="#312e81"/><rect x="${k * 220 + 60}" y="430" width="100" height="44" rx="4" fill="#22d3ee" opacity=".7"/>`).join('')}`;
    case 'play': return `<rect width="${W}" height="${H}" fill="#fef3c7"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<circle cx="${k * 170 + 60}" cy="${60 + (k % 2) * 40}" r="30" fill="${['#f472b6', '#60a5fa', '#34d399', '#fbbf24'][k % 4]}"/>`).join('')}<rect y="500" width="${W}" height="220" fill="#93c5fd"/>${[0, 1, 2].map((k) => `<path d="M${k * 450 + 60} 500 q60 -140 160 -140 h40 v140" fill="${['#f87171', '#a78bfa', '#4ade80'][k]}"/>`).join('')}`;
    case 'food': return `<rect width="${W}" height="${H}" fill="#fff7ed"/>${[0, 1, 2, 3, 4].map((k) => `<rect x="${k * 260 + 20}" y="300" width="220" height="190" fill="${['#fb923c', '#f87171', '#facc15', '#4ade80', '#60a5fa'][k]}" opacity=".85"/><rect x="${k * 260 + 40}" y="320" width="180" height="40" rx="6" fill="#fff" opacity=".85"/>`).join('')}<rect y="490" width="${W}" height="230" fill="#e7e5e4"/>${[0, 1, 2, 3].map((k) => `<ellipse cx="${k * 330 + 160}" cy="620" rx="90" ry="22" fill="#a8a29e"/><rect x="${k * 330 + 154}" y="620" width="12" height="60" fill="#78716c"/>`).join('')}`;
    default: return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.sky[0]}"/><stop offset="1" stop-color="${L.sky[1]}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sky)"/>${[0, 1].map((side) => Array.from({ length: 4 }, (_, k) => { const x = side ? W - 300 + k * 50 : 40 + k * 50; return `<rect x="${x}" y="${200 + k * 30}" width="40" height="${300 - k * 30}" fill="#fff7ed" opacity=".25"/>`; }).join('')).join('')}${[0, 1, 2].map((k) => `<rect x="0" y="${130 + k * 120}" width="${W}" height="10" fill="#fff" opacity=".35"/>`).join('')}<rect y="500" width="${W}" height="220" fill="${L.floor}"/><rect y="500" width="${W}" height="220" fill="url(#sky)" opacity=".18"/>`;
  }
}

/** Where the screen sits in each kind of place, and how big. Portrait for lobby and metro. */
const PLACE = {
  road: [690, 120, 500, 220, true], water: [360, 150, 560, 230, false], airport: [720, 90, 460, 200, false],
  metro: [930, 110, 200, 330, false], lobby: [880, 70, 240, 420, false], arena: [330, 70, 620, 280, false],
  play: [420, 110, 440, 250, false], food: [340, 50, 600, 220, false], mall: [360, 110, 560, 300, false],
};

function frame(name, kind, light, ads, t, still = null) {
  const seed = hash(name);
  const [x, y, w, h, pole] = PLACE[kind];
  const A = ADS[ads[still ?? 0]], B = ADS[ads[still === null ? 1 : still]];
  const mix = still !== null ? 0 : Math.min(1, Math.max(0, (t - 2.6) / 0.6));
  const outdoor = kind === 'road' || kind === 'water';
  const shade = LIGHT[light].dark;
  const ground = outdoor ? (kind === 'water' ? 690 : 700) : 690;
  const people = kind === 'road' ? '' : crowd(seed, t, ground - 20, kind === 'lobby' ? 4 : 9, kind === 'metro' || kind === 'airport' ? 1.25 : 1.1, shade > 0.3 ? '#020617' : '#1f2937');
  const cars = kind === 'road' ? Array.from({ length: 4 }, (_, i) => { const p = ((t * 0.18 + i / 4) % 1); const s = 0.3 + p * 1.6; const cx = 640 + (i % 2 ? 1 : -1) * (40 + p * 300); return `<g transform="translate(${cx} ${480 + p * 230}) scale(${s})"><rect x="-60" y="-34" width="120" height="40" rx="12" fill="${['#e11d48', '#f8fafc', '#0ea5e9', '#facc15'][i]}"/><rect x="-40" y="-56" width="80" height="26" rx="8" fill="#0f172a" opacity=".8"/><rect x="-54" y="-20" width="16" height="8" rx="3" fill="#fde68a"/><rect x="38" y="-20" width="16" height="8" rx="3" fill="#fde68a"/></g>`; }).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${backdrop(kind, light, seed)}${screen(x, y, w, h, A, B, mix, 's', pole)}${cars}${people}${shade ? `<rect width="${W}" height="${H}" fill="#020617" opacity="${shade * 0.25}"/>` : ''}<rect width="${W}" height="${H}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="40"/></svg>`;
}

function svgToFile(svgPath, outPath, extra = []) {
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', svgPath, ...extra, outPath]); return; } catch { /* no SVG reader in this ffmpeg */ }
  const png = svgPath.replace(/\.svg$/, '.png');
  execFileSync('rsvg-convert', ['-w', String(W), '-h', String(H), '-o', png, svgPath]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, ...extra, outPath]);
}

export function makeAll(out = OUT) {
  mkdirSync(out, { recursive: true });
  const work = path.join(out, '.work');
  for (const [name, kind, light, ads] of DEMO) {
    const id = slug(name);
    rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
    // Two photos: the screen with its first and its third ad, people in other places.
    for (const [n, adIndex, t] of [[1, 0, 1.3], [2, 2, 4.1]]) {
      const svg = path.join(work, `p${n}.svg`);
      writeFileSync(svg, frame(name, kind, light, ads, t, adIndex));
      svgToFile(svg, path.join(out, `${id}-${n}.jpg`), ['-q:v', '4']);
    }
    // The video: people walk past while the first ad changes to the second.
    const total = FPS * SECONDS;
    for (let f = 0; f < total; f++) writeFileSync(path.join(work, `f${String(f).padStart(3, '0')}.svg`), frame(name, kind, light, ads, f / FPS));
    const video = path.join(out, `${id}.mp4`);
    const encode = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', String(FPS), video];
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(work, 'f%03d.svg'), ...encode]);
    } catch {
      for (let f = 0; f < total; f++) { const base = path.join(work, `f${String(f).padStart(3, '0')}`); execFileSync('rsvg-convert', ['-w', String(W), '-h', String(H), '-o', `${base}.png`, `${base}.svg`]); }
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(work, 'f%03d.png'), ...encode]);
    }
    console.log('demo-media', id, Math.round(statSync(video).size / 1024) + ' KB');
  }
  rmSync(work, { recursive: true, force: true });
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) makeAll();
