// Test site only: fills an empty test database with demo screens, owners, brands and reviewers,
// through the API itself. Runs once inside the API container; emails are read from the outbox
// because the test site sends no real email. Every account uses TEST_PASSWORD.
import pg from 'pg';
import { createHash, randomUUID } from 'node:crypto';
const B = `http://127.0.0.1:${process.env.PORT || 5000}`, PW = process.env.TEST_PASSWORD, SITE = process.env.PUBLIC_SITE_URL;
if (!PW) { console.log('seed: TEST_PASSWORD not set, skipping'); process.exit(0); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const done = await db.query("select 1 from identities where email='ops@gulfscreens.example' limit 1").catch(() => ({ rowCount: 0 }));
let ip = 1;
// Each call comes from its own made-up address, placed where the API reads it: as many hops from the end of
// X-Forwarded-For as ORKIVA_TRUST_PROXY trusts (3 on the test site), so per-address limits don't trip.
const HOPS = Math.min(5, Math.max(1, Number.parseInt(process.env.ORKIVA_TRUST_PROXY || '3', 10) || 3));
const forwardedFor = () => [`10.7.0.${ip++ % 250}`, ...Array.from({ length: HOPS - 1 }, (_, i) => `10.0.0.${i + 1}`)].join(', ');
// With website-only access on (ORKIVA_EDGE_SECRET), calls made beside the API carry the website's header too.
const EDGE = (process.env.ORKIVA_EDGE_SECRET || '').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(token, method, path, body) {
  // The live API answers web browsers only; this seed runs beside the API on its own server and says what it is.
  const headers = { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (ORKIVA test-site seed)', accept: 'application/json', 'accept-language': 'en', origin: SITE, 'x-forwarded-for': forwardedFor(), 'idempotency-key': 'k-' + randomUUID() };
  if (token) headers.authorization = `Bearer ${token}`;
  if (EDGE) headers['x-orkiva-edge'] = EDGE;
  // A slow step (the human check) can outlast the API's idle connection, so a closed socket is tried again.
  let r;
  for (let attempt = 1; ; attempt++) {
    try { r = await fetch(B + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }); break; }
    catch (error) { if (attempt >= 3) throw error; await sleep(1000); }
  }
  let j = null; try { j = await r.json(); } catch {} if (r.status >= 400) console.log('seed !!', method, path, r.status, JSON.stringify(j).slice(0, 200)); return { s: r.status, j };
}
async function mail(email, re) { for (let i = 0; i < 60; i++) { const { rows } = await db.query("select subject || ' ' || replace(body_text, chr(10), ' ') as t from email_outbox where to_email=$1 order by created_at desc limit 8", [email]); for (const row of rows) { const m = re.exec(row.t); if (m) return m[1] ?? m[0]; } await sleep(500); } throw new Error('no mail ' + email); }
const link = (email, kind) => mail(email, new RegExp(`/auth/${kind}#token=([A-Za-z0-9_-]+)`));
async function staff(email) { const f = await call(null, 'POST', '/api/auth/login', { email, password: PW }); if (f.s === 200) return f.j.token; const code = await mail(email, /sign-in code: (\d{6})/); return (await call(null, 'POST', '/api/auth/login/code', { challenge: f.j.challenge, code })).j?.token; }
async function human(purpose) {
  const c = (await call(null, 'GET', `/api/public/human-check?purpose=${purpose}`)).j;
  for (let n = 0; ; n++) {
    const d = createHash('sha256').update(`${c.salt}:${n}`).digest();
    let bits = 0; for (const byte of d) { if (byte === 0) { bits += 8; continue; } bits += Math.clz32(byte) - 24; break; }
    if (bits >= c.bits) return { token: c.token, nonce: String(n) };
  }
}
async function signup(email, accountType, company, name) { await call(null, 'POST', '/api/auth/signup', { name, email, company, accountType, password: PW, acceptTerms: true, humanCheck: await human('signup') }); return (await call(null, 'POST', '/api/auth/signup/confirm', { token: await link(email, 'verify-email'), password: PW })).j?.token; }

// Pictures and a short video for each screen, drawn at build time by demo-media.mjs. Runs on every
// start and fills screens that have no photos yet, or still show an earlier demo set, so it also reaches a database seeded earlier.
async function addMedia() {
  const { existsSync, readFileSync } = await import('node:fs');
  const dir = '/app/demo-media';
  if (!existsSync(dir)) { console.log('seed: no demo media in this image'); return; }
  const owner = await staff('ops@gulfscreens.example');
  if (!owner) { console.log('seed: owner sign-in failed, no media'); return; }
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const file = (name, mime) => `data:${mime};base64,` + readFileSync(`${dir}/${name}`).toString('base64');
  const rows = (await call(owner, 'GET', '/api/market/listings')).j?.screens ?? [];
  let added = 0;
  for (const row of rows) {
    const id = slug(row.name || '');
    if (!existsSync(`${dir}/${id}-1.jpg`)) continue;
    if ((row.photos?.length ?? 0) > 0) {
      // Replace only an earlier demo set (named "<screen> 1", "<screen> 2"); never an owner's own photos.
      const media = (await call(owner, 'GET', `/api/market/listings/${row.screenId}/media`)).j?.media;
      const photos = media?.photos ?? [];
      const earlierSet = photos.length > 0 && photos.every((p) => p.name === `${row.name} 1` || p.name === `${row.name} 2`);
      if (!earlierSet) continue;
      for (const item of [...photos, ...(media?.video ? [media.video] : [])]) await call(owner, 'DELETE', `/api/market/listings/${row.screenId}/media/${item.id}`);
    }
    for (const n of [1, 2]) await call(owner, 'POST', `/api/market/listings/${row.screenId}/media`, { kind: 'photo', name: `${row.name} photo ${n}`, dataUrl: file(`${id}-${n}.jpg`, 'image/jpeg') });
    if (existsSync(`${dir}/${id}.mp4`)) await call(owner, 'POST', `/api/market/listings/${row.screenId}/media`, { kind: 'video', name: `${row.name} walk-by video`, dataUrl: file(`${id}.mp4`, 'video/mp4') });
    added++;
  }
  console.log('seed: media added to', added, 'screens');
}
// A few months of past bookings by made-up brands, so "What the AI learned" has something to read on the
// test site. Written straight into the records table, because the API only books future dates. These are
// bookings only: no invoices, no money and no proof-of-play entries, so no earnings or plays are made up.
// Runs on every start and keeps the dates in the last 90 days; it only ever touches its own bk-hist rows.
async function addLearningHistory() {
  const day = 86400000;
  const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  // [screen, brand, from (days ago), to (days ago)]. Marina Walk is booked most days, KAFD hardly at all.
  const history = [
    ['Marina Walk', 'Oasis Juice Bar', 89, 75], ['Marina Walk', 'Falcon Fitness Club', 75, 61], ['Marina Walk', 'Oasis Juice Bar', 61, 47],
    ['Marina Walk', 'Pearl Opticians', 47, 33], ['Marina Walk', 'Falcon Fitness Club', 33, 19], ['Marina Walk', 'Oasis Juice Bar', 19, 4],
    ['Union Metro Concourse', 'Dune Motors', 80, 66], ['Union Metro Concourse', 'Oasis Juice Bar', 58, 44], ['Union Metro Concourse', 'Dune Motors', 40, 26], ['Union Metro Concourse', 'Cedar Books', 20, 10],
    ['Riyadh Park Atrium', 'Najd Dates Co', 88, 74], ['Riyadh Park Atrium', 'Saffron Kitchen', 72, 58], ['Riyadh Park Atrium', 'Najd Dates Co', 56, 42], ['Riyadh Park Atrium', 'Najd Dates Co', 30, 16],
    ['KAFD Tower Lobby', 'Cedar Books', 70, 65],
    ['Downtown Fashion Avenue', 'Pearl Opticians', 60, 53], ['Downtown Fashion Avenue', 'Falcon Fitness Club', 35, 28],
  ];
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const { rows } = await db.query(
    `select s.id, s.name, s.area, s.country, s.owner_organization_id, s.owner_organization_name, l.data->>'dailyAed' as daily
       from governance_screens s left join orkiva_records l on l.kind='listing' and l.id=s.id
      where s.name = any($1::text[])`, [[...new Set(history.map(([name]) => name))]]);
  const byName = new Map(rows.map((row) => [row.name, row]));
  let written = 0;
  for (const [index, [name, brand, fromAgo, toAgo]] of history.entries()) {
    const screen = byName.get(name);
    if (!screen) continue;
    const daily = Number(screen.daily) || 500;
    const days = fromAgo - toAgo;
    const from = new Date(today - fromAgo * day).toISOString();
    const to = new Date(today - toAgo * day).toISOString();
    const currency = screen.country === 'SA' ? 'SAR' : screen.country === 'QA' ? 'QAR' : 'AED';
    const line = { screenId: screen.id, screenName: screen.name, area: screen.area, ownerOrganizationId: screen.owner_organization_id, ownerName: screen.owner_organization_name, dailyAed: daily, days, amountAed: daily * days };
    const data = { submissionId: null, title: `${brand} at ${screen.name}`, brandName: brand, from, to, days, dayShare: 1, lines: [line], subtotalAed: daily * days, country: screen.country, currency, testSiteHistory: true };
    const id = `bk-hist-${String(index + 1).padStart(2, '0')}`;
    const result = await db.query(
      `insert into orkiva_records(kind,id,organization_id,status,data,created_at,updated_at) values('booking',$1,$2,'confirmed',$3::jsonb,$4,$4)
       on conflict (kind,id) do update set data=excluded.data, created_at=excluded.created_at, updated_at=excluded.updated_at
       where orkiva_records.organization_id like 'org-hist-%'`,
      [id, `org-hist-${slug(brand)}`, JSON.stringify(data), from]);
    written += result.rowCount;
  }
  console.log('seed: past bookings for the AI to learn from:', written);
}
// Arabic for each demo screen: [name, area, address or venue]. Filled on every start, only where empty,
// so an owner's own Arabic is never overwritten and older test sites get it too.
const ARABIC = {
  'Al Noor School Road': ['طريق مدارس النور', 'الملقا، الرياض', 'طريق الملك فهد قرب المدارس'],
  'Riyadh Park Atrium': ['ردهة الرياض بارك', 'العقيق، الرياض', 'الرياض بارك مول، الطريق الدائري الشمالي'],
  'Fun City Play Zone': ['منطقة ألعاب فن سيتي', 'الروضة، جدة', 'رد سي مول، طريق الملك عبدالعزيز'],
  'Boulevard Gaming Arena': ['صالة ألعاب البوليفارد', 'حطين، الرياض', 'بوليفارد الرياض، طريق الأمير تركي'],
  'KAFD Tower Lobby': ['ردهة برج المركز المالي', 'مركز الملك عبدالله المالي، الرياض', 'برج 2، طريق الملك فهد'],
  'Marina Walk': ['ممشى المرسى', 'مرسى دبي', 'مرسى مول، شارع الشيخ زايد'],
  'Downtown Fashion Avenue': ['جادة الأزياء وسط المدينة', 'وسط مدينة دبي', 'دبي مول، شارع المركز المالي'],
  'Yas Mall Grand Atrium': ['الردهة الكبرى في ياس مول', 'جزيرة ياس، أبوظبي', 'ياس مول، شارع ياس الترفيهي'],
  'Corniche Road Tower': ['برج شارع الكورنيش', 'كورنيش أبوظبي', 'شارع الكورنيش'],
  'DXB Terminal 3 Arrivals': ['صالة الوصول في المبنى 3 بمطار دبي', 'مطار دبي', 'المبنى 3 في مطار دبي الدولي، طريق المطار'],
  'Sahara Centre Food Court': ['ساحة المطاعم في صحارى سنتر', 'النهدة، الشارقة', 'صحارى سنتر، شارع النهدة'],
  'Union Metro Concourse': ['ردهة محطة مترو الاتحاد', 'ديرة، دبي', 'محطة مترو الاتحاد، شارع الرقة'],
  'Red Sea Waterfront LED': ['شاشة واجهة البحر الأحمر', 'كورنيش جدة', 'شارع الكورنيش'],
};
async function fillArabic() {
  try {
    let filled = 0;
    for (const [name, [nameAr, areaAr, venueAr]] of Object.entries(ARABIC)) {
      const r = await db.query(
        'update governance_screens set name_ar = coalesce(name_ar, $2), area_ar = coalesce(area_ar, $3), venue_ar = coalesce(venue_ar, $4) where name = $1 and (name_ar is null or area_ar is null or venue_ar is null)',
        [name, nameAr, areaAr, venueAr]);
      filled += r.rowCount ?? 0;
    }
    if (filled) console.log('seed: Arabic names filled for', filled, 'demo screens');
  } catch (error) { console.log('seed: Arabic names skipped:', error.message); }
}
// Workflows: one or two ready-made ones for each demo company, and a couple of past runs so the run log
// is not empty. Runs on every start; a template a company already has is never added twice, and the runs
// use their own wfr-demo ids. Sign-off workflows are added switched off, so other test flows never wait.
async function addWorkflows() {
  const plan = [
    ['media@desertcafe.example', [['brand-refused-alert', true], ['brand-manager-over-20k', false]]],
    ['ops@gulfscreens.example', [['owner-paid-alert', true], ['owner-trusted-auto', true]]],
    ['admin@example.com', [['team-company-check', true], ['team-second-approver', false]]],
  ];
  const made = {};
  for (const [email, templates] of plan) {
    const token = await staff(email);
    if (!token) { console.log('seed: workflows skipped, no sign-in for', email); continue; }
    const have = (await call(token, 'GET', '/api/market/workflows')).j?.workflows ?? [];
    for (const [template, on] of templates) {
      let row = have.find((w) => w.template === template);
      if (!row) {
        row = (await call(token, 'POST', '/api/market/workflows', { template })).j?.workflow;
        if (row?.id && on) await call(token, 'POST', `/api/market/workflows/${row.id}/enable`);
      }
      if (row?.id) made[template] = row;
    }
  }
  const find = async (kind, title) => (await db.query("select id from orkiva_records where kind=$1 and data->>'title'=$2 order by created_at limit 1", [kind, title])).rows[0]?.id;
  const runs = [];
  const paid = made['owner-paid-alert'], trusted = made['owner-trusted-auto'];
  const coffee = await find('booking', 'Iced coffee summer'), brunch = await find('submission', 'Weekend brunch promotion');
  if (paid && coffee) runs.push(['wfr-demo-1', paid, 2, { trigger: 'booking_paid', item: { kind: 'bill', id: coffee, title: 'Iced coffee summer', brand: 'Desert Cafe' }, conditions: [], actions: [{ kind: 'notify', outcome: 'done', to: ['Omar Haddad'], emails: 1 }], outcome: 'done' }]);
  if (trusted && brunch) runs.push(['wfr-demo-2', trusted, 1, { trigger: 'ad_for_my_screens', item: { kind: 'ad', id: brunch, title: 'Weekend brunch promotion', brand: 'Desert Cafe' }, conditions: [{ kind: 'brand_trusted', matched: false }, { kind: 'ai_clear', matched: true }], actions: [], outcome: 'skipped' }]);
  let written = 0;
  for (const [id, wf, daysAgo, run] of runs) {
    const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
    const data = { workflowId: wf.id, workflowName: wf.name, at, ...run };
    const r = await db.query(
      `insert into orkiva_records(kind,id,organization_id,status,data,created_at,updated_at) values('workflow_run',$1,$2,$3,$4::jsonb,$5,$5) on conflict (kind,id) do nothing`,
      [id, wf.organizationId, run.outcome, JSON.stringify(data), at]);
    written += r.rowCount ?? 0;
  }
  console.log('seed: workflows ready for', Object.keys(made).length, 'templates; demo runs added:', written);
}
const workflows = () => addWorkflows().catch((error) => console.log('seed: workflows skipped:', error.message));
const history = () => addLearningHistory().catch((error) => console.log('seed: past bookings skipped:', error.message));
if (done.rowCount) { console.log('seed: already seeded'); await fillArabic(); await history(); await addMedia(); await workflows(); await db.end(); process.exit(0); }

await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('admin@example.com', 'accept-invite'), password: PW, acceptTerms: true });
const admin = await staff('admin@example.com');
await call(admin, 'POST', '/api/auth/invitations', { email: 'officer@dubaimunicipality.example', name: 'Mariam Al Suwaidi', kind: 'regulator', organizationName: 'Dubai Municipality' });
await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('officer@dubaimunicipality.example', 'accept-invite'), password: PW, acceptTerms: true });
const uae = await staff('officer@dubaimunicipality.example');
await call(admin, 'POST', '/api/auth/invitations', { kind: 'regulator', email: 'reviewer@gcam.example', name: 'Khalid Al Harbi', organizationName: 'GCAM', countries: ['SA'] });
await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('reviewer@gcam.example', 'accept-invite'), password: PW, acceptTerms: true });
const ksa = await staff('reviewer@gcam.example');
const owner = await signup('ops@gulfscreens.example', 'publisher', 'Gulf Screens', 'Omar Haddad');
const screens = [
  ['Al Noor School Road', 'Riyadh Al Malqa', 'Roadside', { country: 'SA', latitude: 24.80, longitude: 46.62, dailyAed: 900, dailyViews: 18000, street: 'King Fahd Road', building: '', widthM: 8, heightM: 4, resolution: '1920x960', openFrom: '06:00', openTo: '23:00', nearby: ['road'] }],
  ['Riyadh Park Atrium', 'Riyadh Al Aqiq', 'Mall', { country: 'SA', latitude: 24.756, longitude: 46.630, dailyAed: 1200, dailyViews: 35000, building: 'Riyadh Park Mall', street: 'Northern Ring Road', widthM: 5, heightM: 3, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall', 'cinema'] }],
  ['Fun City Play Zone', 'Jeddah Al Rawdah', 'Kids play area', { country: 'SA', latitude: 21.62, longitude: 39.15, dailyAed: 700, dailyViews: 12000, building: 'Red Sea Mall', street: 'King Abdulaziz Road', widthM: 3, heightM: 2, resolution: '1920x1080', openFrom: '10:00', openTo: '23:00', nearby: ['kids', 'mall'] }],
  ['Boulevard Gaming Arena', 'Riyadh Hittin', 'Gaming arena', { country: 'SA', latitude: 24.77, longitude: 46.60, dailyAed: 800, dailyViews: 15000, building: 'Riyadh Boulevard', street: 'Prince Turki Road', widthM: 4, heightM: 2.5, resolution: '1920x1080', openFrom: '14:00', openTo: '23:59', nearby: ['cinema'] }],
  ['KAFD Tower Lobby', 'Riyadh KAFD', 'Office tower', { country: 'SA', latitude: 24.76, longitude: 46.64, dailyAed: 1500, dailyViews: 9000, building: 'KAFD Tower 2', street: 'King Fahd Road', widthM: 3, heightM: 5, resolution: '1080x1920', openFrom: '07:00', openTo: '20:00', nearby: ['office'] }],
  ['Marina Walk', 'Dubai Marina', 'Mall', { country: 'AE', dailyAed: 400, dailyViews: 22000, building: 'Marina Mall', street: 'Sheikh Zayed Road', widthM: 6, heightM: 3, resolution: '1920x1080', openFrom: '08:00', openTo: '23:00' }],
  ['Downtown Fashion Avenue', 'Downtown Dubai', 'Mall', { country: 'AE', dailyAed: 2500, dailyViews: 60000, building: 'The Dubai Mall', street: 'Financial Centre Road', widthM: 10, heightM: 4, resolution: '3840x1536', openFrom: '10:00', openTo: '23:59' }],
  ['Yas Mall Grand Atrium', 'Abu Dhabi Yas Island', 'Mall', { country: 'AE', latitude: 24.489, longitude: 54.608, dailyAed: 1100, dailyViews: 30000, building: 'Yas Mall', street: 'Yas Leisure Drive', widthM: 7, heightM: 4, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall', 'kids', 'cinema'] }],
  ['Corniche Road Tower', 'Abu Dhabi Corniche', 'Roadside', { country: 'AE', latitude: 24.476, longitude: 54.336, dailyAed: 1300, dailyViews: 45000, street: 'Corniche Road', widthM: 12, heightM: 5, resolution: '2880x1200', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
  ['DXB Terminal 3 Arrivals', 'Dubai Airport', 'Airport', { country: 'AE', latitude: 25.248, longitude: 55.364, dailyAed: 2200, dailyViews: 55000, building: 'Dubai International Terminal 3', street: 'Airport Road', widthM: 8, heightM: 3, resolution: '3840x1440', openFrom: '00:00', openTo: '23:59', nearby: ['airport'] }],
  ['Sahara Centre Food Court', 'Sharjah Al Nahda', 'Mall', { country: 'AE', latitude: 25.298, longitude: 55.374, dailyAed: 500, dailyViews: 16000, building: 'Sahara Centre', street: 'Al Nahda Road', widthM: 4, heightM: 2.5, resolution: '1920x1080', openFrom: '10:00', openTo: '23:00', nearby: ['mall', 'kids'] }],
  ['Union Metro Concourse', 'Dubai Deira', 'Metro', { country: 'AE', latitude: 25.266, longitude: 55.314, dailyAed: 650, dailyViews: 40000, building: 'Union Metro Station', street: 'Al Rigga Road', widthM: 3, heightM: 2, resolution: '1080x1920', openFrom: '05:00', openTo: '23:59', nearby: ['metro'] }],
  ['Red Sea Waterfront LED', 'Jeddah Corniche', 'Roadside', { country: 'SA', latitude: 21.54, longitude: 39.15, dailyAed: 950, dailyViews: 26000, street: 'Corniche Road', widthM: 10, heightM: 4, resolution: '2560x1024', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
];
const ids = {};
for (const [name, area, venue, l] of screens) {
  const [nameAr, areaAr, venueAr] = ARABIC[name] ?? [];
  const r = await call(owner, 'POST', '/api/governance/screens', { name, area, venue, nameAr, areaAr, venueAr, country: l.country, permitRef: 'P-' + Math.floor(Math.random() * 9000 + 1000), permitExpiresOn: '2027-12-31' });
  const id = r.j.screen.id; ids[name] = id;
  await call(owner, 'PUT', `/api/market/listings/${id}`, { slots: 4, spotSeconds: 15, ...l });
  await call(l.country === 'SA' ? ksa : uae, 'POST', `/api/governance/screens/${id}/permit-review`, { decision: 'accept' });
}
// one older booking so the owner has earnings: a Dubai brand ad, approved and paid
const old = await signup('media@desertcafe.example', 'advertiser', 'Desert Cafe', 'Lina Saeed');
const sara = await signup('sara@pixelquest.example', 'advertiser', 'Pixel Quest Games', 'Sara Malik');
// Brands send a trade licence before their first ad, and the ORKIVA team checks it. A placeholder file stands in.
const licence = Buffer.from('%PDF-1.4\n% ORKIVA test site placeholder trade licence. Not a real document.\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n').toString('base64');
for (const [token, legalName, number] of [[old, 'Desert Cafe LLC', 'DCL204511'], [sara, 'Pixel Quest Games FZ LLC', 'PQG880214']]) {
  await call(token, 'PUT', '/api/market/company-check', { country: 'AE', legalName, number, authority: 'Dubai Department of Economy and Tourism', expiresOn: '2027-12-31', file: { name: 'trade-licence.pdf', mimeType: 'application/pdf', dataBase64: licence } });
}
for (const row of (await call(admin, 'GET', '/api/market/company-checks')).j?.checks ?? []) {
  if (row.status === 'waiting') await call(admin, 'POST', `/api/market/company-checks/${row.organizationId}/decision`, { decision: 'verify', note: 'Test site placeholder' });
}
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const day = 86400000;
const sub = await call(old, 'POST', '/api/market/submissions', { title: 'Iced coffee summer', copy: 'Cool off with Desert Cafe', dataUrl: png, screens: [ids['Marina Walk']], validFrom: new Date(Date.now() + day).toISOString(), validTo: new Date(Date.now() + 8 * day).toISOString() });
await call(uae, 'POST', `/api/market/submissions/${sub.j.id}/decision`, { decision: 'approve', note: 'Meets the rules' });
const sub2 = await call(old, 'POST', '/api/market/submissions', { title: 'Weekend brunch promotion', copy: 'Brunch at Desert Cafe, every Friday and Saturday', dataUrl: png, screens: [ids['Downtown Fashion Avenue']], validFrom: new Date(Date.now() + 10 * day).toISOString(), validTo: new Date(Date.now() + 13 * day).toISOString() });
console.log('brunch', sub2.s, sub2.j?.id);
console.log('seeded', Object.keys(ids).length);
await fillArabic();
await history();
await addMedia();
await workflows();
await db.end();
