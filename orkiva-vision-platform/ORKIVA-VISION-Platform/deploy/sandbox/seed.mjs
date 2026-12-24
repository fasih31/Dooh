// Self-serve demo only: fills the demo's in-memory API with sample screens, permits and ads, through the
// API itself, each time the demo starts (its data lives in memory and resets on every restart). Everything
// here is made up: screens, companies and ads are sample data, and no money moves.
// Runs beside the API from start.sh; a failure only leaves a message in the log.
import { randomUUID } from 'node:crypto';
import zlib from 'node:zlib';

const API = `http://127.0.0.1:${process.env.API_PORT || 5000}`;
const PASSWORD = process.env.ORKIVA_DEMO_PASSWORD;
const SITE = (process.env.ORKIVA_ALLOWED_ORIGINS || '').split(',')[0].trim();
if (!PASSWORD) { console.log('demo seed: ORKIVA_DEMO_PASSWORD not set, skipping'); process.exit(0); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(token, method, path, body) {
  // The API answers web browsers only; this runs beside it and says what it is.
  const headers = { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (ORKIVA demo seed)', accept: 'application/json', 'accept-language': 'en', 'idempotency-key': 'k-' + randomUUID() };
  if (SITE) headers.origin = SITE;
  if (token) headers.authorization = `Bearer ${token}`;
  // Only when website-only access is switched on for this container (ORKIVA_EDGE_SECRET); off by default.
  if (process.env.ORKIVA_EDGE_SECRET?.trim()) headers['x-orkiva-edge'] = process.env.ORKIVA_EDGE_SECRET.trim();
  const response = await fetch(API + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  let json = null; try { json = await response.json(); } catch {}
  if (response.status >= 400) console.log('demo seed:', method, path, response.status, JSON.stringify(json).slice(0, 160));
  return { status: response.status, json };
}
const signIn = async (email) => (await call(null, 'POST', '/api/auth/login', { email, password: PASSWORD })).json?.token;

// A plain colour picture at the screen's own size, so the ad check accepts it.
function crc32(buf) { let crc = ~0; for (const b of buf) { let c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function picture(width, height, [r, g, b]) {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) { const f = x / width; row[1 + x * 3] = Math.min(255, r + f * 60); row[2 + x * 3] = g; row[3 + x * 3] = Math.max(0, b - f * 40); }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const SCREENS = [
  ['Marina Walk', 'Dubai Marina', 'Mall', ['ممشى المرسى', 'مرسى دبي', 'مرسى مول، شارع الشيخ زايد'], { country: 'AE', latitude: 25.077, longitude: 55.139, dailyAed: 400, dailyViews: 22000, building: 'Marina Mall', street: 'Sheikh Zayed Road', widthM: 6, heightM: 3, resolution: '1920x1080', openFrom: '08:00', openTo: '23:00', nearby: ['mall'] }],
  ['Downtown Fashion Avenue', 'Downtown Dubai', 'Mall', ['جادة الأزياء وسط المدينة', 'وسط مدينة دبي', 'دبي مول، شارع المركز المالي'], { country: 'AE', latitude: 25.198, longitude: 55.279, dailyAed: 2500, dailyViews: 60000, building: 'The Dubai Mall', street: 'Financial Centre Road', widthM: 10, heightM: 4, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall'] }],
  ['Union Metro Concourse', 'Dubai Deira', 'Metro', ['ردهة محطة مترو الاتحاد', 'ديرة، دبي', 'محطة مترو الاتحاد، شارع الرقة'], { country: 'AE', latitude: 25.266, longitude: 55.314, dailyAed: 650, dailyViews: 40000, building: 'Union Metro Station', street: 'Al Rigga Road', widthM: 3, heightM: 2, resolution: '1080x1920', openFrom: '05:00', openTo: '23:59', nearby: ['metro'] }],
  ['Corniche Road Tower', 'Abu Dhabi Corniche', 'Roadside', ['برج شارع الكورنيش', 'كورنيش أبوظبي', 'شارع الكورنيش'], { country: 'AE', latitude: 24.476, longitude: 54.336, dailyAed: 1300, dailyViews: 45000, street: 'Corniche Road', widthM: 12, heightM: 5, resolution: '1920x1080', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
  ['Riyadh Park Atrium', 'Riyadh Al Aqiq', 'Mall', ['ردهة الرياض بارك', 'العقيق، الرياض', 'الرياض بارك مول، الطريق الدائري الشمالي'], { country: 'SA', latitude: 24.756, longitude: 46.630, dailyAed: 1200, dailyViews: 35000, building: 'Riyadh Park Mall', street: 'Northern Ring Road', widthM: 5, heightM: 3, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall'] }],
  ['KAFD Tower Lobby', 'Riyadh KAFD', 'Office tower', ['ردهة برج المركز المالي', 'مركز الملك عبدالله المالي، الرياض', 'برج 2، طريق الملك فهد'], { country: 'SA', latitude: 24.76, longitude: 46.64, dailyAed: 1500, dailyViews: 9000, building: 'KAFD Tower 2', street: 'King Fahd Road', widthM: 3, heightM: 5, resolution: '1080x1920', openFrom: '07:00', openTo: '20:00', nearby: ['office'] }],
  ['Red Sea Waterfront LED', 'Jeddah Corniche', 'Roadside', ['شاشة واجهة البحر الأحمر', 'كورنيش جدة', 'شارع الكورنيش'], { country: 'SA', latitude: 21.54, longitude: 39.15, dailyAed: 950, dailyViews: 26000, street: 'Corniche Road', widthM: 10, heightM: 4, resolution: '1920x1080', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
];

async function seed() {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(`${API}/api/healthz`).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await sleep(2000);
  }
  const owner = await signIn('owner@marinamedia.demo');
  const admin = await signIn('super-admin@orkiva.demo');
  const uae = await signIn('regulator@authority.demo');
  const saudi = await signIn('reviewer-sa@authority.demo');
  const brand = await signIn('brand@northstar.demo');
  const smb = await signIn('smb@harborcoffee.demo');
  if (!owner || !admin || !uae || !saudi || !brand || !smb) { console.log('demo seed: a demo account could not sign in, skipping'); return; }
  if (((await call(owner, 'GET', '/api/market/listings')).json?.screens ?? []).length) { console.log('demo seed: already filled'); return; }

  const ids = {};
  for (const [name, area, venue, [nameAr, areaAr, venueAr], listing] of SCREENS) {
    const made = await call(owner, 'POST', '/api/governance/screens', { name, area, venue, nameAr, areaAr, venueAr, country: listing.country, permitRef: `P-${1000 + Object.keys(ids).length * 137}`, permitExpiresOn: '2027-12-31' });
    const id = made.json?.screen?.id;
    if (!id) continue;
    ids[name] = { id, resolution: listing.resolution };
    await call(owner, 'PUT', `/api/market/listings/${id}`, { slots: 4, spotSeconds: 15, ...listing });
    // One Saudi permit stays waiting, so the Saudi reviewer has a permit to check.
    if (name === 'Red Sea Waterfront LED') continue;
    await call(listing.country === 'SA' ? saudi : uae, 'POST', `/api/governance/screens/${id}/permit-review`, { decision: 'accept' });
  }

  // Brands send a trade licence before their first ad, and the ORKIVA team checks it. A placeholder file stands in.
  const licence = Buffer.from('%PDF-1.4\n% ORKIVA demo placeholder trade licence. Not a real document.\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n').toString('base64');
  for (const [token, legalName, number] of [[brand, 'Northstar Retail LLC', 'NSR410233'], [smb, 'Harbor Coffee Trading', 'HBC550912']])
    await call(token, 'PUT', '/api/market/company-check', { country: 'AE', legalName, number, authority: 'Department of Economy and Tourism', expiresOn: '2027-12-31', file: { name: 'trade-licence.pdf', mimeType: 'application/pdf', dataBase64: licence } });
  for (const row of (await call(admin, 'GET', '/api/market/company-checks')).json?.checks ?? [])
    if (row.status === 'waiting') await call(admin, 'POST', `/api/market/company-checks/${row.organizationId}/decision`, { decision: 'verify', note: 'Demo sample' });

  const day = 86400000;
  const send = async (token, title, copy, screen, from, to, colour) => {
    const target = ids[screen];
    if (!target) return null;
    const [width, height] = target.resolution.split('x').map(Number);
    const made = await call(token, 'POST', '/api/market/submissions', { title, copy, dataUrl: picture(width, height, colour), screens: [target.id], validFrom: new Date(Date.now() + from * day).toISOString(), validTo: new Date(Date.now() + to * day).toISOString() });
    return made.json?.id ?? null;
  };
  const approved = await send(brand, 'Winter sale', 'Winter sale at Northstar. Up to 40% off', 'Marina Walk', 1, 8, [30, 120, 160]);
  if (approved) await call(uae, 'POST', `/api/market/submissions/${approved}/decision`, { decision: 'approve', note: 'Meets the rules' });
  await send(brand, 'New year collection', 'The new collection is in store now', 'Downtown Fashion Avenue', 5, 12, [160, 90, 30]);
  await send(smb, 'Morning coffee', 'Fresh coffee near the station, every morning', 'Union Metro Concourse', 3, 10, [90, 60, 40]);
  await send(smb, 'Harbor Coffee in Riyadh', 'Now open in Riyadh Park', 'Riyadh Park Atrium', 4, 11, [40, 140, 90]);
  console.log('demo seed: screens', Object.keys(ids).length);
}

seed().catch((error) => console.log('demo seed: failed:', error.message));
