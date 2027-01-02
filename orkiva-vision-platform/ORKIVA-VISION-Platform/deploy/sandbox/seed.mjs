// Self-serve demo only: fills the demo's in-memory API with sample screens, permits and ads, through the
// API itself, each time the demo starts (its data lives in memory and resets on every restart). Everything
// here is made up: screens, companies and ads are sample data, and no money moves.
// Runs beside the API from start.sh; a failure only leaves a message in the log.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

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

// The sample ads: made-up pictures at the screens' own sizes, beside this file (ads/ here, demo-ads/ in the container).
const adPicture = (name) => {
  const folder = ['./demo-ads/', './ads/'].map((path) => new URL(path, import.meta.url)).find((url) => existsSync(url));
  return 'data:image/jpeg;base64,' + readFileSync(new URL(name, folder)).toString('base64');
};

const SCREENS = [
  ['Pearl Harbour Mall Walk', 'Dubai Marina', 'Mall', ['ممشى مول مرفأ اللؤلؤ', 'مرسى دبي', 'مول مرفأ اللؤلؤ، شارع اللؤلؤ'], { country: 'AE', latitude: 25.077, longitude: 55.139, dailyAed: 400, dailyViews: 22000, building: 'Pearl Harbour Mall', street: 'Pearl Street', widthM: 6, heightM: 3, resolution: '1920x1080', openFrom: '08:00', openTo: '23:00', nearby: ['mall'] }],
  ['Golden Dune Mall Avenue', 'Downtown Dubai', 'Mall', ['ممشى مول الكثيب الذهبي', 'وسط مدينة دبي', 'مول الكثيب الذهبي، شارع الكثيب'], { country: 'AE', latitude: 25.198, longitude: 55.279, dailyAed: 2500, dailyViews: 60000, building: 'Golden Dune Mall', street: 'Dune Street', widthM: 10, heightM: 4, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall'] }],
  ['Sample Metro Concourse', 'Dubai Deira', 'Metro', ['ردهة محطة مترو نموذجية', 'ديرة، دبي', 'محطة المترو النموذجية، شارع المحطة'], { country: 'AE', latitude: 25.266, longitude: 55.314, dailyAed: 650, dailyViews: 40000, building: 'Sample Metro Station', street: 'Station Street', widthM: 3, heightM: 2, resolution: '1080x1920', openFrom: '05:00', openTo: '23:59', nearby: ['metro'] }],
  ['Seabreeze Road Screen', 'Abu Dhabi Corniche', 'Roadside', ['شاشة طريق نسيم البحر', 'كورنيش أبوظبي', 'طريق نسيم البحر'], { country: 'AE', latitude: 24.476, longitude: 54.336, dailyAed: 1300, dailyViews: 45000, street: 'Seabreeze Road', widthM: 12, heightM: 5, resolution: '1920x1080', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
  ['Sand Rose Mall Atrium', 'Riyadh Al Aqiq', 'Mall', ['ردهة مول وردة الرمال', 'العقيق، الرياض', 'مول وردة الرمال، شارع الواحة'], { country: 'SA', latitude: 24.756, longitude: 46.630, dailyAed: 1200, dailyViews: 35000, building: 'Sand Rose Mall', street: 'Oasis Street', widthM: 5, heightM: 3, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall'] }],
  ['Silver Tower Lobby', 'Riyadh Al Olaya', 'Office tower', ['ردهة البرج الفضي', 'العليا، الرياض', 'البرج الفضي، شارع الفضة'], { country: 'SA', latitude: 24.76, longitude: 46.64, dailyAed: 1500, dailyViews: 9000, building: 'Silver Tower', street: 'Silver Street', widthM: 3, heightM: 5, resolution: '1080x1920', openFrom: '07:00', openTo: '20:00', nearby: ['office'] }],
  ['Coral Waterfront Screen', 'Jeddah Corniche', 'Roadside', ['شاشة واجهة المرجان البحرية', 'كورنيش جدة', 'واجهة المرجان البحرية'], { country: 'SA', latitude: 21.54, longitude: 39.15, dailyAed: 950, dailyViews: 26000, street: 'Coral Waterfront', widthM: 10, heightM: 4, resolution: '1920x1080', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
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
    ids[name] = { id, deviceKey: made.json.deviceKey };
    await call(owner, 'PUT', `/api/market/listings/${id}`, { slots: 4, spotSeconds: 15, ...listing });
    // One Saudi permit stays waiting, so the Saudi reviewer has a permit to check.
    if (name === 'Coral Waterfront Screen') continue;
    await call(listing.country === 'SA' ? saudi : uae, 'POST', `/api/governance/screens/${id}/permit-review`, { decision: 'accept' });
  }

  // Brands send a trade licence before their first ad, and the ORKIVA team checks it. A placeholder file stands in.
  const licence = Buffer.from('%PDF-1.4\n% ORKIVA demo placeholder trade licence. Not a real document.\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n').toString('base64');
  for (const [token, legalName, number] of [[brand, 'Northstar Retail LLC', 'NSR410233'], [smb, 'Harbor Coffee Trading', 'HBC550912'], [owner, 'Marina Media Network LLC', 'MMN330871']])
    await call(token, 'PUT', '/api/market/company-check', { country: 'AE', legalName, number, authority: 'Department of Economy and Tourism', expiresOn: '2027-12-31', file: { name: 'trade-licence.pdf', mimeType: 'application/pdf', dataBase64: licence } });
  for (const row of (await call(admin, 'GET', '/api/market/company-checks')).json?.checks ?? [])
    if (row.status === 'waiting') await call(admin, 'POST', `/api/market/company-checks/${row.organizationId}/decision`, { decision: 'verify', note: 'Demo sample' });

  const day = 86400000;
  const send = async (token, title, copy, screen, from, to, file) => {
    const target = ids[screen];
    if (!target) return null;
    const made = await call(token, 'POST', '/api/market/submissions', { title, copy, dataUrl: adPicture(file), screens: [target.id], validFrom: new Date(Date.now() + from * day).toISOString(), validTo: new Date(Date.now() + to * day).toISOString() });
    return made.json?.id ?? null;
  };
  // One ad that is approved, paid for and playing now, so the screen player has something to show at once.
  const playing = await send(brand, 'Gulf coast weekends', 'Gulf coast weekends. From Friday to Sunday. عطلات على شاطئ الخليج. من الجمعة إلى الأحد', 'Pearl Harbour Mall Walk', 2 / 1440, 21, 'gulf-weekends.jpg');
  if (playing) {
    await call(uae, 'POST', `/api/market/submissions/${playing}/decision`, { decision: 'approve', note: 'Meets the rules' });
    const bill = ((await call(brand, 'GET', '/api/market/invoices')).json?.invoices ?? []).find((row) => JSON.stringify(row).includes(playing));
    if (bill) await call(brand, 'POST', `/api/market/invoices/${bill.id}/pay`);
  }
  // And one that is approved and waits for the brand to pay its bill.
  const approved = await send(brand, 'Winter sale', 'Winter sale. Up to 40% off. تخفيضات الشتاء. خصم يصل إلى 40%', 'Pearl Harbour Mall Walk', 1, 8, 'winter-sale.jpg');
  if (approved) await call(uae, 'POST', `/api/market/submissions/${approved}/decision`, { decision: 'approve', note: 'Meets the rules' });
  await send(brand, 'New year collection', 'New year collection. In store now. مجموعة العام الجديد. في المتجر الآن', 'Golden Dune Mall Avenue', 5, 12, 'new-collection.jpg');
  await send(smb, 'Morning coffee', 'Morning coffee. Fresh, near the station. قهوة الصباح. طازجة وقرب المحطة', 'Sample Metro Concourse', 3, 10, 'morning-coffee.jpg');
  await send(smb, 'Harbor Coffee in Riyadh', 'Now open in Riyadh. Come in for a coffee. افتتحنا في الرياض. تفضلوا لتناول القهوة', 'Sand Rose Mall Atrium', 4, 11, 'riyadh-opening.jpg');
  // A few sample requests, so the team's support inbox shows how help works.
  await call(owner, 'POST', '/api/market/tickets', { subject: 'Coral Waterfront Screen has not connected yet', message: 'We put the screen up yesterday. How do we connect it, and will it show ads before its permit is checked?', category: 'screens' });
  await call(brand, 'POST', '/api/market/tickets', { subject: 'Can we move the Winter sale by one week?', message: 'Our stock arrives late. The bill is not paid yet. Is it better to cancel and book again?', category: 'booking' });
  await call(smb, 'POST', '/api/market/tickets', { subject: 'Company name on our bill', message: 'Where do we add our registered company name so it shows on the next bill?', category: 'payment' });
  console.log('demo seed: screens', Object.keys(ids).length);
  await playSampleScreens(Object.entries(ids).filter(([name]) => name !== 'Silver Tower Lobby' && name !== 'Coral Waterfront Screen').map(([, screen]) => screen));
}

/**
 * Stands in for the players on the sample screens: each one checks in every 30 seconds, as a real player does,
 * and reports the ad it has to play once a minute, so Screen health and Results aren't empty. One screen is left
 * out to show what an offline one looks like. A screen stops here as soon as a visitor takes a new player key
 * for it, because the old key then no longer works.
 */
async function playSampleScreens(screens) {
  const device = (screen, path, body) => fetch(API + path, {
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers: { authorization: `Device ${screen.deviceKey}`, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (ORKIVA demo seed)', ...(process.env.ORKIVA_EDGE_SECRET?.trim() ? { 'x-orkiva-edge': process.env.ORKIVA_EDGE_SECRET.trim() } : {}) },
  });
  let active = screens;
  for (let round = 0; active.length; round++) {
    const still = [];
    for (const screen of active) {
      try {
        const answer = await device(screen, '/api/player/manifest');
        if (answer.status === 401) continue;
        still.push(screen);
        if (!answer.ok) continue;
        const now = Date.now();
        const item = (await answer.json()).items.find((ad) => {
          const claims = JSON.parse(Buffer.from(ad.token.split('.')[1], 'base64url').toString());
          return !claims.dailyHours && Date.parse(claims.validFrom) < now - 20_000 && Date.parse(claims.validTo) > now;
        });
        await device(screen, '/api/player/heartbeat', { playingTid: item?.tid ?? null, playerVersion: 'sample', canVerify: true });
        if (item && round % 2 === 0) await device(screen, '/api/player/plays', { plays: [{ tid: item.tid, creativeSha256: item.sha256, startedAt: new Date(now - 15_500).toISOString(), durationMs: 15_000 }] });
      } catch { still.push(screen); }
    }
    active = still;
    await sleep(30_000);
  }
}

seed().catch((error) => console.log('demo seed: failed:', error.message));
