#!/usr/bin/env node
/**
 * Fills a DEMO or REFERENCE install with sample screens, companies, ads and
 * bills across the UAE and Saudi Arabia, so the platform can be shown to a
 * regulator or a customer without real data.
 *
 * It goes through the public API, the same way people would, so every rule
 * still applies: permits are checked by each country's regulator, ads are
 * approved before they are billed, and bills are paid before ads play.
 *
 * Never run it against a live install. It refuses unless:
 *   - ORKIVA_DEMO_SEED=yes is set,
 *   - the API is on this machine (or ORKIVA_DEMO_SEED_REMOTE=yes for a demo server),
 *   - no mail server is set (no SMTP_HOST), so email stays in the database outbox; that is how it
 *     reads the one-time links new accounts need.
 *
 * Needs:
 *   ORKIVA_SEED_API        API address, default http://127.0.0.1:$PORT (5000)
 *   ORKIVA_SEED_ORIGIN     the website address the API allows, default PUBLIC_SITE_URL
 *   DATABASE_URL           the same database the API uses
 *   ORKIVA_ADMIN_EMAIL     the first ORKIVA admin (ORKIVA invites it on start)
 *   ORKIVA_DEMO_PASSWORD   password for every demo account, 12 characters or more
 *
 * Run: ORKIVA_DEMO_SEED=yes node scripts/seed-demo-marketplace.mjs
 * Every demo company uses an .example address, so no mail can reach a real person.
 */
import { createRequire } from "node:module";
import { randomUUID, randomInt } from "node:crypto";
import { deflateSync } from "node:zlib";

const require = createRequire(new URL("../lib/db/package.json", import.meta.url));
const { Client } = require("pg");

const env = process.env;
const API = (env.ORKIVA_SEED_API || `http://127.0.0.1:${env.PORT || 5000}`).replace(/\/$/, "");
const ORIGIN = env.ORKIVA_SEED_ORIGIN || env.PUBLIC_SITE_URL || "http://localhost:5173";
const PASSWORD = env.ORKIVA_DEMO_PASSWORD || "";
const ADMIN = (env.ORKIVA_ADMIN_EMAIL || "").trim().toLowerCase();

function stop(message) { console.error(`seed-demo: ${message}`); process.exit(1); }
if (env.ORKIVA_DEMO_SEED !== "yes") stop("set ORKIVA_DEMO_SEED=yes to confirm this is a demo or reference install");
const host = new URL(API).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(host) && env.ORKIVA_DEMO_SEED_REMOTE !== "yes") stop(`${host} is not this machine; set ORKIVA_DEMO_SEED_REMOTE=yes only for a demo server`);
if (env.SMTP_HOST) stop("SMTP_HOST is set, so mail goes to real people and this looks like a live install");
if (!env.DATABASE_URL) stop("DATABASE_URL is needed to read one-time links from the email outbox");
if (!ADMIN) stop("ORKIVA_ADMIN_EMAIL is needed");
if (PASSWORD.length < 12) stop("set ORKIVA_DEMO_PASSWORD to 12 characters or more");

const db = new Client({ connectionString: env.DATABASE_URL, ssl: env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined });
await db.connect();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(token, method, path, body, { quiet = false } = {}) {
  // The API allows 180 changes per address every 15 minutes, so wait out a full window if needed.
  for (let attempt = 0, waited = 0; waited < 20 * 60_000; attempt++) {
    const headers = { "content-type": "application/json", origin: ORIGIN, "idempotency-key": `seed-${randomUUID()}` };
    if (token) headers.authorization = `Bearer ${token}`;
    // A server with website-only access on (ORKIVA_EDGE_SECRET) needs the website's header.
    if (env.ORKIVA_EDGE_SECRET?.trim()) headers["x-orkiva-edge"] = env.ORKIVA_EDGE_SECRET.trim();
    const response = await fetch(API + path, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    let json = null;
    try { json = await response.json(); } catch { /* empty body */ }
    if (response.status === 429) {
      const pause = Math.min(16 * 60, Number(response.headers.get("retry-after")) || 5 * (attempt + 1)) * 1000;
      if (attempt === 0) console.log(`seed-demo: rate limited, waiting ${Math.round(pause / 1000)} seconds`);
      waited += pause; await sleep(pause); continue;
    }
    if (response.status >= 400 && !quiet) console.warn(`  ${method} ${path} -> ${response.status} ${json?.error ?? ""}`);
    return { status: response.status, json };
  }
  throw new Error(`${method} ${path} kept being rate limited`);
}

async function mailFor(email, pattern, since) {
  for (let i = 0; i < 40; i++) {
    const { rows } = await db.query(
      "select subject, body_text from email_outbox where lower(to_email) = $1 and created_at >= $2 order by created_at desc limit 10",
      [email, since],
    );
    for (const row of rows) {
      const found = pattern.exec(`${row.subject} ${String(row.body_text).replace(/\n/g, " ")}`);
      if (found) return found[1];
    }
    await sleep(400);
  }
  throw new Error(`no email reached ${email}`);
}
const linkToken = (email, kind, since) => mailFor(email, new RegExp(`/auth/${kind}#token=([A-Za-z0-9_-]+)`), since);
const dbNow = async () => (await db.query("select now() as at")).rows[0].at;

async function signIn(email) {
  const since = await dbNow();
  const first = await call(null, "POST", "/api/auth/login", { email, password: PASSWORD }, { quiet: true });
  if (first.status === 200 && first.json?.token) return first.json.token;
  if (!first.json?.challenge) return null;
  const code = await mailFor(email, /sign-in code: (\d{6})/i, since);
  return (await call(null, "POST", "/api/auth/login/code", { challenge: first.json.challenge, code })).json?.token ?? null;
}

async function acceptInvite(email) {
  const existing = await signIn(email);
  if (existing) return existing;
  const { rows } = await db.query("select body_text from email_outbox where lower(to_email) = $1 order by created_at desc limit 5", [email]);
  const token = rows.map((row) => /\/auth\/accept-invite#token=([A-Za-z0-9_-]+)/.exec(row.body_text)?.[1]).find(Boolean);
  if (!token) throw new Error(`no invitation found for ${email}`);
  await call(null, "POST", "/api/auth/invitations/accept", { token, password: PASSWORD, acceptTerms: true });
  return signIn(email);
}

async function signUp({ email, kind, company, name }) {
  const existing = await signIn(email);
  if (existing) return existing;
  const since = await dbNow();
  await call(null, "POST", "/api/auth/signup", { name, email, company, accountType: kind, password: PASSWORD, acceptTerms: true });
  const token = await linkToken(email, "verify-email", since);
  return (await call(null, "POST", "/api/auth/signup/confirm", { token, password: PASSWORD })).json?.token;
}

async function regulator(admin, { email, name, office, countries }) {
  const existing = await signIn(email);
  if (existing) return existing;
  const since = await dbNow();
  await call(admin, "POST", "/api/auth/invitations", { kind: "regulator", email, name, organizationName: office, countries });
  const token = await linkToken(email, "accept-invite", since);
  await call(null, "POST", "/api/auth/invitations/accept", { token, password: PASSWORD, acceptTerms: true });
  return signIn(email);
}

// A small coloured picture for each demo ad, made here so nothing is downloaded.
function poster(r, g, b) {
  // Full HD, so the ad check does not refuse it as too small for 1920×1080 and 3840×1920 screens.
  const width = 1920, height = 1080;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3, shade = 0.6 + 0.4 * (x / width);
      raw[i] = Math.round(r * shade); raw[i + 1] = Math.round(g * shade); raw[i + 2] = Math.round(b * (1.2 - shade / 2));
    }
  }
  const crc = (buf) => { let c = ~0; for (const byte of buf) { c ^= byte; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

// ------------------------------------------------------------------ demo data

const OWNERS = [
  { key: "gulf", email: "ops@gulf-screens.example", kind: "publisher", company: "Gulf Screens (demo)", name: "Omar Haddad" },
  { key: "emirates", email: "media@emirates-towers-media.example", kind: "publisher", company: "Emirates Towers Media (demo)", name: "Aisha Rahman" },
  { key: "najd", email: "ops@najd-displays.example", kind: "publisher", company: "Najd Displays (demo)", name: "Faisal Al Qahtani" },
  { key: "redsea", email: "screens@redsea-malls.example", kind: "publisher", company: "Red Sea Malls (demo)", name: "Noura Al Zahrani" },
];
const BRANDS = [
  { key: "cafe", email: "media@desert-cafe.example", kind: "advertiser", company: "Desert Cafe (demo)", name: "Lina Saeed" },
  { key: "games", email: "growth@falcon-games.example", kind: "advertiser", company: "Falcon Games (demo)", name: "Yousef Karim" },
  { key: "bank", email: "brand@oasis-savings.example", kind: "advertiser", company: "Oasis Savings (demo)", name: "Sara Al Mansoori" },
  { key: "agency", email: "plans@dune-media-agency.example", kind: "agency", company: "Dune Media Agency (demo)", name: "Ravi Menon" },
  { key: "fitness", email: "hello@palm-fitness.example", kind: "advertiser", company: "Palm Fitness (demo)", name: "Hind Al Otaibi" },
];
const REGULATORS = [
  { key: "AE", email: "officer@uae-ad-regulator.example", name: "Mariam Al Suwaidi", office: "UAE Advertising Office (demo)", countries: ["AE"] },
  { key: "SA", email: "reviewer@ksa-media-regulator.example", name: "Khalid Al Harbi", office: "Saudi Media Office (demo)", countries: ["SA"] },
];

// [name, area, venue, owner, country, lat, lng, price per day, people a day, building, street, width, height, resolution, open, close, nearby]
const S = (name, area, venue, owner, country, lat, lng, daily, views, building, street, w, h, res, from, to, nearby = []) =>
  ({ name, area, venue, owner, country, latitude: lat, longitude: lng, dailyAed: daily, dailyViews: views, building, street, widthM: w, heightM: h, resolution: res, openFrom: from, openTo: to, nearby });
// Arabic for each demo screen: [name, area, address or venue]. Arabic pages show these.
const ARABIC = {
  "Downtown Fashion Avenue": ["جادة الأزياء وسط المدينة", "وسط مدينة دبي", "دبي مول، شارع المركز المالي"],
  "Marina Walk": ["ممشى المرسى", "مرسى دبي", "مرسى مول، شارع الشيخ زايد"],
  "Sheikh Zayed Road Tower Wrap": ["واجهة برج شارع الشيخ زايد", "مركز دبي التجاري العالمي", "برج الإمارات للمكاتب، شارع الشيخ زايد"],
  "DIFC Gate Lobby": ["ردهة البوابة في مركز دبي المالي", "مركز دبي المالي العالمي", "جيت أفنيو، شارع المستقبل"],
  "JBR Beach Promenade": ["ممشى شاطئ جي بي آر", "جميرا بيتش ريزيدنس", "ذا ووك، ممشى جي بي آر"],
  "Mall of the Emirates Ski Hall": ["صالة التزلج في مول الإمارات", "البرشاء", "مول الإمارات، شارع الشيخ زايد"],
  "City Centre Deira Kids Zone": ["منطقة الأطفال في سيتي سنتر ديرة", "ديرة", "سيتي سنتر ديرة، شارع القرهود"],
  "Dubai Metro Union Concourse": ["ردهة محطة الاتحاد في مترو دبي", "ديرة", "محطة الاتحاد، شارع الرقة"],
  "Academic City Campus Walk": ["ممشى الحرم الجامعي في المدينة الأكاديمية", "مدينة دبي الأكاديمية", "الحرم الجامعي، شارع العين"],
  "Al Wasl School Route": ["طريق مدارس الوصل", "جميرا", "شارع الوصل قرب المدارس"],
  "Business Bay Canal Screen": ["شاشة قناة الخليج التجاري", "الخليج التجاري", "باي سكوير، شارع مراسي"],
  "Arena Gaming Hall": ["صالة أرينا للألعاب", "القوز", "صالة الألعاب، شارع الخيل"],
  "Palm Fitness Club Hall": ["قاعة نادي النخلة الرياضي", "نخلة جميرا", "نادي النخلة، هلال النخلة"],
  "Yas Mall Central Atrium": ["الردهة الوسطى في ياس مول", "جزيرة ياس", "ياس مول، شارع ياس الترفيهي"],
  "Corniche Road Screen": ["شاشة شارع الكورنيش", "الخالدية", "شارع الكورنيش"],
  "Saadiyat Museum Walk": ["ممشى متاحف السعديات", "جزيرة السعديات", "المنطقة الثقافية، طريق السعديات الثقافي"],
  "Abu Dhabi Airport Arrivals": ["صالة الوصول في مطار أبوظبي", "مطار أبوظبي", "المبنى أ، طريق المطار"],
  "Khalifa City School Route": ["طريق مدارس مدينة خليفة", "مدينة خليفة", "شارع الراحة قرب المدارس"],
  "Al Wahda Food Court": ["ساحة المطاعم في الوحدة", "الوحدة", "الوحدة مول، شارع هزاع بن زايد"],
  "Sharjah City Centre Entrance": ["مدخل سيتي سنتر الشارقة", "النهدة، الشارقة", "سيتي سنتر الشارقة، شارع الوحدة"],
  "University City Gate": ["بوابة المدينة الجامعية", "المدينة الجامعية، الشارقة", "المدينة الجامعية، طريق المدينة الجامعية"],
  "Al Majaz Waterfront": ["واجهة المجاز المائية", "المجاز", "واجهة المجاز المائية، كورنيش البحيرة"],
  "E311 Northern Gateway": ["البوابة الشمالية على E311", "عجمان", "شارع الشيخ محمد بن زايد E311"],
  "Ras Al Khaimah Mall Atrium": ["ردهة رأس الخيمة مول", "رأس الخيمة", "راك مول، شارع المنتصر"],
  "Fujairah Corniche Screen": ["شاشة كورنيش الفجيرة", "الفجيرة", "شارع كورنيش الفجيرة"],
  "Riyadh Park Atrium": ["ردهة الرياض بارك", "العقيق، الرياض", "الرياض بارك مول، الطريق الدائري الشمالي"],
  "Al Noor School Road": ["طريق مدارس النور", "الملقا، الرياض", "طريق الملك فهد قرب المدارس"],
  "KAFD Tower Lobby": ["ردهة برج المركز المالي", "مركز الملك عبدالله المالي، الرياض", "برج 2، طريق الملك فهد"],
  "Boulevard Gaming Arena": ["صالة ألعاب البوليفارد", "حطين، الرياض", "بوليفارد الرياض، طريق الأمير تركي"],
  "King Fahd Road Landmark": ["معلم طريق الملك فهد", "العليا، الرياض", "طريق الملك فهد"],
  "Riyadh Metro Olaya Station": ["محطة العليا في مترو الرياض", "العليا، الرياض", "محطة العليا، شارع العليا"],
  "King Saud University Plaza": ["ساحة جامعة الملك سعود", "الدرعية، الرياض", "الحرم الرئيسي، طريق الملك عبدالله"],
  "Riyadh Airport Terminal 5": ["المبنى 5 في مطار الرياض", "مطار الرياض", "المبنى 5، طريق المطار"],
  "Al Nakheel Family Fun Zone": ["منطقة ألعاب العائلة في النخيل", "النخيل، الرياض", "النخيل مول، طريق الإمام سعود"],
  "Fun City Play Zone": ["منطقة ألعاب فن سيتي", "الروضة، جدة", "رد سي مول، طريق الملك عبدالعزيز"],
  "Jeddah Corniche Screen": ["شاشة كورنيش جدة", "الشاطئ، جدة", "طريق كورنيش جدة"],
  "Red Sea Mall Main Court": ["الساحة الرئيسية في رد سي مول", "النعيم، جدة", "رد سي مول، طريق الملك عبدالعزيز"],
  "Tahlia Street Screen": ["شاشة شارع التحلية", "الأندلس، جدة", "شارع الأمير محمد بن عبدالعزيز"],
  "Dammam Waterfront Screen": ["شاشة واجهة الدمام البحرية", "كورنيش الدمام", "واجهة الدمام البحرية، طريق كورنيش الدمام"],
  "Al Rashid Mall Khobar": ["الراشد مول الخبر", "الخبر", "الراشد مول، شارع الملك سعود"],
};
const SCREENS = [
  // Dubai
  S("Downtown Fashion Avenue", "Downtown Dubai", "Mall", "gulf", "AE", 25.198, 55.279, 2500, 60000, "The Dubai Mall", "Financial Centre Road", 10, 4, "3840x1536", "10:00", "23:59", ["mall", "hotel"]),
  S("Marina Walk", "Dubai Marina", "Mall", "gulf", "AE", 25.077, 55.140, 900, 22000, "Marina Mall", "Sheikh Zayed Road", 6, 3, "1920x1080", "08:00", "23:00", ["mall", "beach"]),
  S("Sheikh Zayed Road Tower Wrap", "Trade Centre", "Roadside", "emirates", "AE", 25.217, 55.282, 4200, 140000, "Emirates Office Tower", "Sheikh Zayed Road", 24, 12, "3840x1920", "00:00", "23:59", ["road", "office"]),
  S("DIFC Gate Lobby", "DIFC", "Office tower", "emirates", "AE", 25.212, 55.281, 1400, 12000, "Gate Avenue", "Al Mustaqbal Street", 4, 2.5, "1920x1080", "07:00", "21:00", ["office", "dining"]),
  S("JBR Beach Promenade", "JBR", "Beach walk", "gulf", "AE", 25.078, 55.133, 1100, 30000, "The Walk", "JBR Promenade", 5, 3, "1920x1080", "08:00", "23:59", ["beach", "dining"]),
  S("Mall of the Emirates Ski Hall", "Al Barsha", "Mall", "gulf", "AE", 25.118, 55.200, 1800, 45000, "Mall of the Emirates", "Sheikh Zayed Road", 8, 4.5, "2560x1440", "10:00", "23:59", ["mall", "kids"]),
  S("City Centre Deira Kids Zone", "Deira", "Kids play area", "gulf", "AE", 25.252, 55.331, 600, 14000, "City Centre Deira", "Al Garhoud Road", 3, 2, "1920x1080", "10:00", "22:00", ["kids", "mall"]),
  S("Dubai Metro Union Concourse", "Deira", "Metro station", "emirates", "AE", 25.266, 55.314, 1300, 52000, "Union Station", "Al Rigga Road", 6, 2, "3840x1280", "05:00", "23:59", ["metro"]),
  S("Academic City Campus Walk", "Dubai Academic City", "University", "emirates", "AE", 25.130, 55.420, 450, 9000, "Academic City Campus", "Al Ain Road", 4, 2.5, "1920x1080", "07:00", "22:00", ["university"]),
  S("Al Wasl School Route", "Jumeirah", "Roadside", "gulf", "AE", 25.188, 55.244, 700, 26000, "", "Al Wasl Road near schools", 8, 4, "1920x960", "06:00", "22:00", ["school", "road"]),
  S("Business Bay Canal Screen", "Business Bay", "Roadside", "emirates", "AE", 25.186, 55.266, 1600, 38000, "Bay Square", "Marasi Drive", 10, 5, "3840x1920", "00:00", "23:59", ["office", "road"]),
  S("Arena Gaming Hall", "Al Quoz", "Gaming arena", "gulf", "AE", 25.140, 55.230, 550, 8000, "Gaming Arena", "Al Khail Road", 4, 2.5, "1920x1080", "12:00", "23:59", ["cinema"]),
  S("Palm Fitness Club Hall", "Palm Jumeirah", "Gym", "emirates", "AE", 25.112, 55.139, 400, 5000, "Palm Club House", "Palm Crescent", 3, 2, "1920x1080", "06:00", "23:00", ["gym"]),
  // Abu Dhabi
  S("Yas Mall Central Atrium", "Yas Island", "Mall", "emirates", "AE", 24.488, 54.608, 1500, 40000, "Yas Mall", "Yas Leisure Drive", 8, 4, "2560x1440", "10:00", "23:59", ["mall", "kids"]),
  S("Corniche Road Screen", "Al Khalidiyah", "Roadside", "emirates", "AE", 24.474, 54.335, 1700, 65000, "", "Corniche Road", 12, 6, "3840x1920", "00:00", "23:59", ["road", "beach"]),
  S("Saadiyat Museum Walk", "Saadiyat Island", "Culture district", "emirates", "AE", 24.534, 54.398, 900, 11000, "Cultural District", "Saadiyat Cultural Road", 5, 3, "1920x1080", "09:00", "22:00", ["hotel"]),
  S("Abu Dhabi Airport Arrivals", "Abu Dhabi Airport", "Airport", "emirates", "AE", 24.443, 54.651, 2800, 50000, "Terminal A", "Airport Road", 8, 3, "3840x1440", "00:00", "23:59", ["airport"]),
  S("Khalifa City School Route", "Khalifa City", "Roadside", "gulf", "AE", 24.420, 54.578, 500, 18000, "", "Al Raha Road near schools", 6, 3, "1920x960", "06:00", "21:00", ["school", "homes", "road"]),
  S("Al Wahda Food Court", "Al Wahda", "Mall", "gulf", "AE", 24.470, 54.373, 650, 21000, "Al Wahda Mall", "Hazza Bin Zayed Street", 4, 2.5, "1920x1080", "10:00", "23:00", ["mall", "dining"]),
  // Sharjah and the north
  S("Sharjah City Centre Entrance", "Al Nahda Sharjah", "Mall", "gulf", "AE", 25.326, 55.392, 550, 19000, "City Centre Sharjah", "Al Wahda Road", 5, 3, "1920x1080", "10:00", "23:00", ["mall"]),
  S("University City Gate", "University City Sharjah", "University", "emirates", "AE", 25.290, 55.480, 380, 12000, "University City", "University City Road", 4, 2.5, "1920x1080", "07:00", "21:00", ["university"]),
  S("Al Majaz Waterfront", "Al Majaz", "Park", "gulf", "AE", 25.326, 55.383, 450, 15000, "Al Majaz Waterfront", "Buhaira Corniche", 5, 3, "1920x1080", "08:00", "23:59", ["beach", "dining", "kids"]),
  S("E311 Northern Gateway", "Ajman", "Roadside", "emirates", "AE", 25.405, 55.500, 1200, 80000, "", "E311 Sheikh Mohammed Bin Zayed Road", 14, 7, "3840x1920", "00:00", "23:59", ["road"]),
  S("Ras Al Khaimah Mall Atrium", "Ras Al Khaimah", "Mall", "gulf", "AE", 25.792, 55.981, 350, 9000, "RAK Mall", "Al Muntasir Road", 4, 2.5, "1920x1080", "10:00", "22:00", ["mall"]),
  S("Fujairah Corniche Screen", "Fujairah", "Roadside", "emirates", "AE", 25.128, 56.343, 300, 10000, "", "Corniche Road Fujairah", 6, 3, "1920x960", "06:00", "23:59", ["road", "beach"]),
  // Riyadh
  S("Riyadh Park Atrium", "Riyadh Al Aqiq", "Mall", "najd", "SA", 24.756, 46.630, 1200, 35000, "Riyadh Park Mall", "Northern Ring Road", 5, 3, "1920x1080", "10:00", "23:59", ["mall"]),
  S("Al Noor School Road", "Riyadh Al Malqa", "Roadside", "najd", "SA", 24.800, 46.620, 900, 18000, "", "King Fahd Road near schools", 8, 4, "1920x960", "06:00", "23:00", ["school", "road"]),
  S("KAFD Tower Lobby", "Riyadh KAFD", "Office tower", "najd", "SA", 24.760, 46.640, 1500, 9000, "KAFD Tower 2", "King Fahd Road", 3, 5, "1080x1920", "07:00", "20:00", ["office"]),
  S("Boulevard Gaming Arena", "Riyadh Hittin", "Gaming arena", "najd", "SA", 24.770, 46.600, 800, 15000, "Riyadh Boulevard", "Prince Turki Road", 4, 2.5, "1920x1080", "14:00", "23:59", ["cinema", "kids"]),
  S("King Fahd Road Landmark", "Riyadh Olaya", "Roadside", "najd", "SA", 24.711, 46.674, 3800, 150000, "", "King Fahd Road", 20, 10, "3840x1920", "00:00", "23:59", ["road", "office"]),
  S("Riyadh Metro Olaya Station", "Riyadh Olaya", "Metro station", "najd", "SA", 24.693, 46.685, 1100, 40000, "Olaya Station", "Olaya Street", 6, 2, "3840x1280", "05:00", "23:59", ["metro"]),
  S("King Saud University Plaza", "Riyadh Al Dir'iyah", "University", "najd", "SA", 24.716, 46.619, 600, 20000, "Main Campus", "King Abdullah Road", 5, 3, "1920x1080", "07:00", "22:00", ["university"]),
  S("Riyadh Airport Terminal 5", "Riyadh Airport", "Airport", "najd", "SA", 24.958, 46.699, 2600, 45000, "Terminal 5", "Airport Road", 8, 3, "3840x1440", "00:00", "23:59", ["airport"]),
  S("Al Nakheel Family Fun Zone", "Riyadh Al Nakheel", "Kids play area", "najd", "SA", 24.769, 46.712, 500, 11000, "Al Nakheel Mall", "Imam Saud Road", 3, 2, "1920x1080", "10:00", "23:00", ["kids", "mall"]),
  // Jeddah
  S("Fun City Play Zone", "Jeddah Al Rawdah", "Kids play area", "redsea", "SA", 21.620, 39.150, 700, 12000, "Red Sea Mall", "King Abdulaziz Road", 3, 2, "1920x1080", "10:00", "23:00", ["kids", "mall"]),
  S("Jeddah Corniche Screen", "Jeddah Al Shati", "Roadside", "redsea", "SA", 21.590, 39.110, 1400, 55000, "", "Corniche Road Jeddah", 12, 6, "3840x1920", "00:00", "23:59", ["road", "beach"]),
  S("Red Sea Mall Main Court", "Jeddah Al Naeem", "Mall", "redsea", "SA", 21.627, 39.111, 1100, 32000, "Red Sea Mall", "King Abdulaziz Road", 6, 3, "1920x1080", "10:00", "23:59", ["mall", "dining"]),
  S("Tahlia Street Screen", "Jeddah Al Andalus", "Roadside", "redsea", "SA", 21.548, 39.155, 1000, 42000, "", "Prince Mohammed Bin Abdulaziz Street", 8, 4, "1920x960", "00:00", "23:59", ["road", "dining"]),
  // Eastern Province
  S("Dammam Waterfront Screen", "Dammam Corniche", "Park", "redsea", "SA", 26.445, 50.110, 600, 16000, "Dammam Waterfront", "Corniche Road Dammam", 6, 3, "1920x1080", "08:00", "23:59", ["beach", "kids"]),
  S("Al Rashid Mall Khobar", "Al Khobar", "Mall", "redsea", "SA", 26.281, 50.199, 800, 24000, "Al Rashid Mall", "King Saud Street", 5, 3, "1920x1080", "10:00", "23:00", ["mall"]),
];

// [brand, title, copy, colour, screen names, starts in days, runs for days, what happens]
const ADS = [
  ["cafe", "Iced coffee season", "Cool off at Desert Cafe. Two for one before noon.", [214, 140, 60], ["Marina Walk", "JBR Beach Promenade", "DIFC Gate Lobby"], 1, 14, "paid"],
  ["games", "Falcon Legends launch", "The new team game. Play free this weekend.", [120, 80, 230], ["Arena Gaming Hall", "City Centre Deira Kids Zone", "Mall of the Emirates Ski Hall"], 2, 10, "paid"],
  ["games", "Falcon Legends Riyadh", "Play free at Boulevard this weekend.", [120, 80, 230], ["Boulevard Gaming Arena", "Al Nakheel Family Fun Zone"], 2, 10, "paid"],
  ["bank", "Save for Ramadan", "Open a savings pot in two minutes.", [30, 120, 110], ["Sheikh Zayed Road Tower Wrap", "Business Bay Canal Screen"], 3, 21, "paid"],
  ["agency", "Summer in Jeddah", "Family days at the Red Sea Mall.", [230, 90, 120], ["Red Sea Mall Main Court", "Jeddah Corniche Screen", "Fun City Play Zone"], 4, 14, "paid"],
  ["fitness", "New year, new routine", "First month free at Palm Fitness.", [40, 170, 90], ["Palm Fitness Club Hall", "Yas Mall Central Atrium"], 5, 30, "due"],
  ["cafe", "Riyadh breakfast", "Fresh breakfast near your office.", [214, 140, 60], ["KAFD Tower Lobby", "Riyadh Metro Olaya Station"], 6, 14, "due"],
  ["agency", "Back to school", "Everything for the new term.", [60, 110, 220], ["Al Wasl School Route", "Khalifa City School Route"], 7, 14, "waiting"],
  ["bank", "Riyadh savings week", "Save a little every day.", [30, 120, 110], ["King Fahd Road Landmark"], 8, 7, "waiting"],
];

// ------------------------------------------------------------------ run

console.log(`seed-demo: API ${API}`);
const admin = await acceptInvite(ADMIN);
if (!admin) stop(`could not sign in as ${ADMIN}`);

const regulators = {};
for (const office of REGULATORS) regulators[office.key] = await regulator(admin, office);
console.log("seed-demo: regulators ready");

const owners = {};
for (const owner of OWNERS) owners[owner.key] = await signUp(owner);
const brands = {};
for (const brand of BRANDS) brands[brand.key] = await signUp(brand);
console.log("seed-demo: companies ready");

const listed = new Map((await call(admin, "GET", "/api/market/listings")).json?.screens?.map((row) => [row.name, row.screenId]) ?? []);
const ids = {};
for (const screen of SCREENS) {
  if (listed.has(screen.name)) {
    ids[screen.name] = listed.get(screen.name);
    // A screen from an earlier run gets its Arabic names too; the owner's own Arabic, if any, stays.
    const arabic = ARABIC[screen.name];
    if (arabic) await db.query("update governance_screens set name_ar = coalesce(name_ar, $2), area_ar = coalesce(area_ar, $3), venue_ar = coalesce(venue_ar, $4) where id = $1", [ids[screen.name], ...arabic]).catch(() => undefined);
    continue;
  }
  const owner = owners[screen.owner];
  const made = await call(owner, "POST", "/api/governance/screens", {
    name: screen.name, area: screen.area, venue: screen.venue, country: screen.country,
    ...(ARABIC[screen.name] ? { nameAr: ARABIC[screen.name][0], areaAr: ARABIC[screen.name][1], venueAr: ARABIC[screen.name][2] } : {}),
    permitRef: `${screen.country}-DEMO-${randomInt(10000, 99999)}`, permitExpiresOn: `${new Date().getUTCFullYear() + 1}-12-31`,
  });
  const id = made.json?.screen?.id;
  if (!id) continue;
  ids[screen.name] = id;
  const { name, area, venue, owner: _owner, ...listing } = screen;
  await call(owner, "PUT", `/api/market/listings/${id}`, { slots: 4, spotSeconds: 15, ...listing });
  await call(regulators[screen.country], "POST", `/api/governance/screens/${id}/permit-review`, { decision: "accept" });
}
console.log(`seed-demo: ${Object.keys(ids).length} screens listed and permit-checked`);

const DAY = 86_400_000;
let made = 0;
const sentBefore = new Set();
for (const brand of Object.values(brands)) for (const row of (await call(brand, "GET", "/api/market/submissions")).json?.submissions ?? []) sentBefore.add(row.data?.title ?? row.title);
for (const [brandKey, title, copy, colour, names, startIn, runFor, outcome] of ADS) {
  const screens = names.map((name) => ids[name]).filter(Boolean);
  if (!screens.length || sentBefore.has(title)) continue;
  const country = SCREENS.find((s) => s.name === names[0]).country;
  const sent = await call(brands[brandKey], "POST", "/api/market/submissions", {
    title, copy, dataUrl: poster(...colour), screens,
    validFrom: new Date(Date.now() + startIn * DAY).toISOString(), validTo: new Date(Date.now() + (startIn + runFor) * DAY).toISOString(),
  });
  const id = sent.json?.id;
  if (!id) continue;
  made += 1;
  if (outcome === "waiting") continue;
  const decided = await call(regulators[country], "POST", `/api/market/submissions/${id}/decision`, { decision: "approve", note: "Meets the advertising rules" });
  const invoiceId = decided.json?.data?.invoiceId;
  if (outcome === "paid" && invoiceId) await call(admin, "POST", `/api/market/invoices/${invoiceId}/mark-paid`, { reference: `DEMO-${randomInt(100000, 999999)}` });
}
console.log(`seed-demo: ${made} ads sent (paid, due and waiting for approval)`);
await db.end();
console.log("seed-demo: done. Sign in with any demo address and ORKIVA_DEMO_PASSWORD.");
