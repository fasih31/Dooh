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
      // So is a set still named after the real place the screen was called before.
      const before = Object.keys(OLD_SCREENS).find((old) => OLD_SCREENS[old][0] === row.name);
      const earlierSet = photos.length > 0 && (photos.every((p) => p.name === `${row.name} 1` || p.name === `${row.name} 2`) || (!!before && photos.every((p) => p.name.startsWith(`${before} `))));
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
  // [screen, brand, from (days ago), to (days ago)]. Pearl Harbour Mall Walk is booked most days, Silver Tower Lobby hardly at all.
  const history = [
    ['Pearl Harbour Mall Walk', 'Oasis Juice Bar', 89, 75], ['Pearl Harbour Mall Walk', 'Falcon Fitness Club', 75, 61], ['Pearl Harbour Mall Walk', 'Oasis Juice Bar', 61, 47],
    ['Pearl Harbour Mall Walk', 'Pearl Opticians', 47, 33], ['Pearl Harbour Mall Walk', 'Falcon Fitness Club', 33, 19], ['Pearl Harbour Mall Walk', 'Oasis Juice Bar', 19, 4],
    ['Sample Metro Concourse', 'Dune Motors', 80, 66], ['Sample Metro Concourse', 'Oasis Juice Bar', 58, 44], ['Sample Metro Concourse', 'Dune Motors', 40, 26], ['Sample Metro Concourse', 'Cedar Books', 20, 10],
    ['Sand Rose Mall Atrium', 'Najd Dates Co', 88, 74], ['Sand Rose Mall Atrium', 'Saffron Kitchen', 72, 58], ['Sand Rose Mall Atrium', 'Najd Dates Co', 56, 42], ['Sand Rose Mall Atrium', 'Najd Dates Co', 30, 16],
    ['Silver Tower Lobby', 'Cedar Books', 70, 65],
    ['Golden Dune Mall Avenue', 'Pearl Opticians', 60, 53], ['Golden Dune Mall Avenue', 'Falcon Fitness Club', 35, 28],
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
  'Date Palm Road': ['طريق النخيل', 'الملقا، الرياض', 'طريق النخيل'],
  'Sand Rose Mall Atrium': ['ردهة مول وردة الرمال', 'العقيق، الرياض', 'مول وردة الرمال، شارع الواحة'],
  'Little Falcons Play Zone': ['منطقة ألعاب الصقور الصغار', 'الروضة، جدة', 'مول المرجان، شارع المرجان'],
  'Starlight Games Hall': ['قاعة ألعاب ضوء النجوم', 'حطين، الرياض', 'مركز ضوء النجوم، شارع النجوم'],
  'Silver Tower Lobby': ['ردهة البرج الفضي', 'العليا، الرياض', 'البرج الفضي، شارع الفضة'],
  'Pearl Harbour Mall Walk': ['ممشى مول مرفأ اللؤلؤ', 'مرسى دبي', 'مول مرفأ اللؤلؤ، شارع اللؤلؤ'],
  'Golden Dune Mall Avenue': ['ممشى مول الكثيب الذهبي', 'وسط مدينة دبي', 'مول الكثيب الذهبي، شارع الكثيب'],
  'Oasis Island Mall Atrium': ['ردهة مول جزيرة الواحة', 'جزيرة ياس، أبوظبي', 'مول جزيرة الواحة، شارع الجزيرة'],
  'Seabreeze Road Screen': ['شاشة طريق نسيم البحر', 'كورنيش أبوظبي', 'طريق نسيم البحر'],
  'Sample Airport Arrivals Hall': ['صالة وصول في مطار نموذجي', 'القرهود، دبي', 'المطار النموذجي، طريق الطيران'],
  'Blue Lantern Mall Food Court': ['ساحة مطاعم مول الفانوس الأزرق', 'النهدة، الشارقة', 'مول الفانوس الأزرق، شارع الفانوس'],
  'Sample Metro Concourse': ['ردهة محطة مترو نموذجية', 'ديرة، دبي', 'محطة المترو النموذجية، شارع المحطة'],
  'Coral Waterfront Screen': ['شاشة واجهة المرجان البحرية', 'كورنيش جدة', 'واجهة المرجان البحرية'],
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
// Every sample screen, company and office is clearly made up. Databases seeded before January 2027 have sample
// screens named after real places and sample reviewer offices named after real authorities: this renames them on
// the next start. It touches only screens of the sample owner (Gulf Screens) and the two sample offices, found by
// their .example addresses. Bookings, bills and decisions already made keep the names they were made with.
const OLD_SCREENS = {
  'Al Noor School Road': ['Date Palm Road', 'Riyadh Al Malqa', '', 'Date Palm Road'],
  'Riyadh Park Atrium': ['Sand Rose Mall Atrium', 'Riyadh Al Aqiq', 'Sand Rose Mall', 'Oasis Street'],
  'Fun City Play Zone': ['Little Falcons Play Zone', 'Jeddah Al Rawdah', 'Coral Mall', 'Coral Street'],
  'Boulevard Gaming Arena': ['Starlight Games Hall', 'Riyadh Hittin', 'Starlight Centre', 'Starlight Street'],
  'KAFD Tower Lobby': ['Silver Tower Lobby', 'Riyadh Al Olaya', 'Silver Tower', 'Silver Street'],
  'Marina Walk': ['Pearl Harbour Mall Walk', 'Dubai Marina', 'Pearl Harbour Mall', 'Pearl Street'],
  'Downtown Fashion Avenue': ['Golden Dune Mall Avenue', 'Downtown Dubai', 'Golden Dune Mall', 'Dune Street'],
  'Yas Mall Grand Atrium': ['Oasis Island Mall Atrium', 'Abu Dhabi Yas Island', 'Oasis Island Mall', 'Island Street'],
  'Corniche Road Tower': ['Seabreeze Road Screen', 'Abu Dhabi Corniche', '', 'Seabreeze Road'],
  'DXB Terminal 3 Arrivals': ['Sample Airport Arrivals Hall', 'Dubai Al Garhoud', 'Sample Airport', 'Aviation Road'],
  'Sahara Centre Food Court': ['Blue Lantern Mall Food Court', 'Sharjah Al Nahda', 'Blue Lantern Mall', 'Lantern Street'],
  'Union Metro Concourse': ['Sample Metro Concourse', 'Dubai Deira', 'Sample Metro Station', 'Station Street'],
  'Red Sea Waterfront LED': ['Coral Waterfront Screen', 'Jeddah Corniche', '', 'Coral Waterfront'],
};
const OLD_OFFICES = [
  ['officer@dubaimunicipality.example', 'officer@authority-uae.example', 'Sample authority (UAE)'],
  ['reviewer@gcam.example', 'reviewer@authority-ksa.example', 'Sample authority (KSA)'],
];
async function renameOldSamples() {
  await db.query('begin');
  try {
    const owner = "(select m.organization_id from memberships m join identities i on i.id = m.identity_id where i.email = 'ops@gulfscreens.example')";
    let screens = 0, addresses = 0;
    for (const [old, [name, area, building, street]] of Object.entries(OLD_SCREENS)) {
      const [nameAr, areaAr, venueAr] = ARABIC[name];
      const { rows } = await db.query(
        `update governance_screens set name = $2, area = $3, name_ar = $4, area_ar = $5, venue_ar = $6 where name = $1 and owner_organization_id in ${owner} returning id`,
        [old, name, area, nameAr, areaAr, venueAr]);
      screens += rows.length;
      // The address shown under the name. Checked on every start: a first version of this step renamed the screen
      // and left the real building and street in the listing's details.
      const { rowCount } = await db.query(
        `update orkiva_records set data = jsonb_set(data - 'building' - 'street', '{details}', coalesce(data->'details', '{}'::jsonb) || jsonb_build_object('building', $2::text, 'street', $3::text))
          where kind = 'listing' and id in (select id from governance_screens where name = $1 and owner_organization_id in ${owner})
            and (data->'details'->>'building' is distinct from $2::text or data->'details'->>'street' is distinct from $3::text or data ? 'building')`,
        [name, building, street]);
      addresses += rowCount ?? 0;
    }
    let offices = 0;
    for (const [oldEmail, email, name] of OLD_OFFICES) {
      const { rows } = await db.query('select i.id, m.organization_id as org from identities i join memberships m on m.identity_id = i.id where i.email = $1', [oldEmail]);
      for (const { id, org } of rows) {
        await db.query('update organizations set name = $2 where id = $1', [org, name]);
        await db.query("update orkiva_records set data = jsonb_set(data, array['offices', $1::text, 'name'], to_jsonb($2::text)) where kind = 'setting' and id = 'regulator-countries' and data->'offices' ? $1::text", [org, name]);
        await db.query('update identities set email = $2 where id = $1 and not exists (select 1 from identities where email = $2)', [id, email]);
        offices++;
      }
    }
    await db.query('commit');
    if (screens || offices || addresses) console.log('seed: renamed', screens, 'sample screens and', offices, 'sample offices to made-up names; addresses corrected:', addresses);
  } catch (error) { await db.query('rollback'); console.log('seed: old sample names kept:', error.message); }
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
if (done.rowCount) { console.log('seed: already seeded'); await renameOldSamples(); await fillArabic(); await history(); await addMedia(); await workflows(); await db.end(); process.exit(0); }

await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('admin@example.com', 'accept-invite'), password: PW, acceptTerms: true });
const admin = await staff('admin@example.com');
await call(admin, 'POST', '/api/auth/invitations', { email: 'officer@authority-uae.example', name: 'Mariam Al Suwaidi', kind: 'regulator', organizationName: 'Sample authority (UAE)' });
await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('officer@authority-uae.example', 'accept-invite'), password: PW, acceptTerms: true });
const uae = await staff('officer@authority-uae.example');
await call(admin, 'POST', '/api/auth/invitations', { kind: 'regulator', email: 'reviewer@authority-ksa.example', name: 'Khalid Al Harbi', organizationName: 'Sample authority (KSA)', countries: ['SA'] });
await call(null, 'POST', '/api/auth/invitations/accept', { token: await link('reviewer@authority-ksa.example', 'accept-invite'), password: PW, acceptTerms: true });
const ksa = await staff('reviewer@authority-ksa.example');
const owner = await signup('ops@gulfscreens.example', 'publisher', 'Gulf Screens', 'Omar Haddad');
const screens = [
  ['Date Palm Road', 'Riyadh Al Malqa', 'Roadside', { country: 'SA', latitude: 24.80, longitude: 46.62, dailyAed: 900, dailyViews: 18000, street: 'Date Palm Road', building: '', widthM: 8, heightM: 4, resolution: '1920x960', openFrom: '06:00', openTo: '23:00', nearby: ['road'] }],
  ['Sand Rose Mall Atrium', 'Riyadh Al Aqiq', 'Mall', { country: 'SA', latitude: 24.756, longitude: 46.630, dailyAed: 1200, dailyViews: 35000, building: 'Sand Rose Mall', street: 'Oasis Street', widthM: 5, heightM: 3, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall', 'cinema'] }],
  ['Little Falcons Play Zone', 'Jeddah Al Rawdah', 'Kids play area', { country: 'SA', latitude: 21.62, longitude: 39.15, dailyAed: 700, dailyViews: 12000, building: 'Coral Mall', street: 'Coral Street', widthM: 3, heightM: 2, resolution: '1920x1080', openFrom: '10:00', openTo: '23:00', nearby: ['kids', 'mall'] }],
  ['Starlight Games Hall', 'Riyadh Hittin', 'Gaming arena', { country: 'SA', latitude: 24.77, longitude: 46.60, dailyAed: 800, dailyViews: 15000, building: 'Starlight Centre', street: 'Starlight Street', widthM: 4, heightM: 2.5, resolution: '1920x1080', openFrom: '14:00', openTo: '23:59', nearby: ['cinema'] }],
  ['Silver Tower Lobby', 'Riyadh Al Olaya', 'Office tower', { country: 'SA', latitude: 24.695, longitude: 46.682, dailyAed: 1500, dailyViews: 9000, building: 'Silver Tower', street: 'Silver Street', widthM: 3, heightM: 5, resolution: '1080x1920', openFrom: '07:00', openTo: '20:00', nearby: ['office'] }],
  ['Pearl Harbour Mall Walk', 'Dubai Marina', 'Mall', { country: 'AE', dailyAed: 400, dailyViews: 22000, building: 'Pearl Harbour Mall', street: 'Pearl Street', widthM: 6, heightM: 3, resolution: '1920x1080', openFrom: '08:00', openTo: '23:00' }],
  ['Golden Dune Mall Avenue', 'Downtown Dubai', 'Mall', { country: 'AE', dailyAed: 2500, dailyViews: 60000, building: 'Golden Dune Mall', street: 'Dune Street', widthM: 10, heightM: 4, resolution: '3840x1536', openFrom: '10:00', openTo: '23:59' }],
  ['Oasis Island Mall Atrium', 'Abu Dhabi Yas Island', 'Mall', { country: 'AE', latitude: 24.489, longitude: 54.608, dailyAed: 1100, dailyViews: 30000, building: 'Oasis Island Mall', street: 'Island Street', widthM: 7, heightM: 4, resolution: '1920x1080', openFrom: '10:00', openTo: '23:59', nearby: ['mall', 'kids', 'cinema'] }],
  ['Seabreeze Road Screen', 'Abu Dhabi Corniche', 'Roadside', { country: 'AE', latitude: 24.476, longitude: 54.336, dailyAed: 1300, dailyViews: 45000, street: 'Seabreeze Road', widthM: 12, heightM: 5, resolution: '2880x1200', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
  ['Sample Airport Arrivals Hall', 'Dubai Al Garhoud', 'Airport', { country: 'AE', latitude: 25.248, longitude: 55.364, dailyAed: 2200, dailyViews: 55000, building: 'Sample Airport', street: 'Aviation Road', widthM: 8, heightM: 3, resolution: '3840x1440', openFrom: '00:00', openTo: '23:59', nearby: ['airport'] }],
  ['Blue Lantern Mall Food Court', 'Sharjah Al Nahda', 'Mall', { country: 'AE', latitude: 25.298, longitude: 55.374, dailyAed: 500, dailyViews: 16000, building: 'Blue Lantern Mall', street: 'Lantern Street', widthM: 4, heightM: 2.5, resolution: '1920x1080', openFrom: '10:00', openTo: '23:00', nearby: ['mall', 'kids'] }],
  ['Sample Metro Concourse', 'Dubai Deira', 'Metro', { country: 'AE', latitude: 25.266, longitude: 55.314, dailyAed: 650, dailyViews: 40000, building: 'Sample Metro Station', street: 'Station Street', widthM: 3, heightM: 2, resolution: '1080x1920', openFrom: '05:00', openTo: '23:59', nearby: ['metro'] }],
  ['Coral Waterfront Screen', 'Jeddah Corniche', 'Roadside', { country: 'SA', latitude: 21.54, longitude: 39.15, dailyAed: 950, dailyViews: 26000, street: 'Coral Waterfront', widthM: 10, heightM: 4, resolution: '2560x1024', openFrom: '06:00', openTo: '23:59', nearby: ['road'] }],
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
  await call(token, 'PUT', '/api/market/company-check', { country: 'AE', legalName, number, authority: 'Sample licensing office', expiresOn: '2027-12-31', file: { name: 'trade-licence.pdf', mimeType: 'application/pdf', dataBase64: licence } });
}
for (const row of (await call(admin, 'GET', '/api/market/company-checks')).j?.checks ?? []) {
  if (row.status === 'waiting') await call(admin, 'POST', `/api/market/company-checks/${row.organizationId}/decision`, { decision: 'verify', note: 'Test site placeholder' });
}
// A plain violet picture at the screen's own size: a smaller one is refused as too blurred.
const { crc32, deflateSync } = await import('node:zlib');
function picture(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([98, 71, 245]))]);
  const rows = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
const day = 86400000;
const sub = await call(old, 'POST', '/api/market/submissions', { title: 'Iced coffee summer', copy: 'Cool off with Desert Cafe. استمتع بقهوة باردة من ديزرت كافيه', dataUrl: picture(1920, 1080), screens: [ids['Pearl Harbour Mall Walk']], validFrom: new Date(Date.now() + day).toISOString(), validTo: new Date(Date.now() + 8 * day).toISOString() });
await call(uae, 'POST', `/api/market/submissions/${sub.j.id}/decision`, { decision: 'approve', note: 'Meets the rules' });
const sub2 = await call(old, 'POST', '/api/market/submissions', { title: 'Weekend brunch promotion', copy: 'Brunch at Desert Cafe, every Friday and Saturday. فطور متأخر في ديزرت كافيه كل جمعة وسبت', dataUrl: picture(3840, 1536), screens: [ids['Golden Dune Mall Avenue']], validFrom: new Date(Date.now() + 10 * day).toISOString(), validTo: new Date(Date.now() + 13 * day).toISOString() });
console.log('brunch', sub2.s, sub2.j?.id);
console.log('seeded', Object.keys(ids).length);
await fillArabic();
await history();
await addMedia();
await workflows();
await db.end();
