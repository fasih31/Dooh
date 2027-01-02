import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const candidate = process.env.PUBLIC_SITE_URL ?? "http://localhost:5173";
let site;
try {
  site = new URL(candidate);
} catch {
  throw new Error("PUBLIC_SITE_URL must be an absolute http(s) URL");
}
if (!["http:", "https:"].includes(site.protocol))
  throw new Error("PUBLIC_SITE_URL must use http or https");

const base = site.href.replace(/\/$/, "");

// The API may live on its own origin (VITE_API_ORIGIN). The page's security policy has to let the
// browser reach it, and show the ad files it serves, so it is added to the policy when set.
let apiOrigin = "";
const apiCandidate = (process.env.VITE_API_ORIGIN ?? "").trim();
if (apiCandidate) {
  const parsed = new URL(apiCandidate);
  if (!["http:", "https:"].includes(parsed.protocol))
    throw new Error("VITE_API_ORIGIN must use http or https");
  apiOrigin = parsed.origin;
}
const apiSource = apiOrigin ? ` ${apiOrigin}` : "";
const output = resolve(process.cwd(), "dist", "public");
// AI crawlers are kept out of the whole site. The same list guards the API.
const aiCrawlers = JSON.parse(await readFile(resolve(process.cwd(), "..", "api-server", "src", "security", "ai-crawlers.json"), "utf8")).agents;
const seoConfigPath = resolve(process.cwd(), "src", "lib", "public-seo.json");
const seoPagesBoth = JSON.parse(await readFile(seoConfigPath, "utf8"));
// A website built for one country (VITE_SITE_COUNTRY=AE or SA) names only that country in its titles.
// The same table is used by the pages themselves (src/lib/seo-country.ts).
const siteCountry = String(process.env.VITE_SITE_COUNTRY ?? "").trim().toUpperCase();
const countryRows = JSON.parse(await readFile(resolve(process.cwd(), "src", "lib", "seo-country.json"), "utf8")).rows;
const forSiteCountry = (text) => {
  const col = siteCountry === "AE" ? 1 : siteCountry === "SA" ? 2 : 0;
  if (!col || typeof text !== "string") return text;
  return countryRows.reduce((out, row) => out.split(row[0]).join(row[col]), text);
};
const seoPages = Object.fromEntries(
  Object.entries(seoPagesBoth).map(([key, page]) => [key, { ...page, metaTitle: forSiteCountry(page.metaTitle), metaDescription: forSiteCountry(page.metaDescription), h1: forSiteCountry(page.h1), summary: forSiteCountry(page.summary) }]),
);
// Every public page also has an Arabic version under /ar, with its own titles (public-seo.ar.json).
const seoPagesAr = JSON.parse(await readFile(resolve(process.cwd(), "src", "lib", "public-seo.ar.json"), "utf8"));
const pageEntries = [
  ...Object.entries(seoPages).map(([key, page]) => ({ ...page, lang: "en", enPath: page.path, key })),
  ...Object.entries(seoPagesAr).map(([key, page]) => ({ ...page, lang: "ar", enPath: seoPages[key].path, key })),
];
// The help content (guides and common questions) is written once per language, in guides.json and guides.ar.json.
const helpContentByLang = {
  en: JSON.parse(await readFile(resolve(process.cwd(), "src", "lib", "guides.json"), "utf8")),
  ar: JSON.parse(await readFile(resolve(process.cwd(), "src", "lib", "guides.ar.json"), "utf8")),
};
const arPath = (path) => (path === "/" ? "/ar" : `/ar${path}`);
const lastModified = new Date().toISOString().slice(0, 10);
const privateRoutes = [
  "/api/",
  "/app/",
  "/auth/",
  "/sign-in",
  "/create-account",
  "/ar/sign-in",
  "/ar/create-account",
  "/mobile",
  "/planner",
  "/campaigns",
  "/screenos",
  "/studio",
  "/reports",
  "/finance",
  "/operations",
  "/workspace",
  "/activity",
  "/settings",
  "/onboarding",
  // The simple marketplace's signed-in pages.
  ...marketplaceRoutes(),
];

function marketplaceRoutes() {
  return [
    "/send-ad", "/approvals-queue", "/emergency", "/area-reports", "/results", "/pricing-ai", "/screen-health", "/help", "/support-inbox", "/market-map", "/listings", "/billing", "/earnings", "/admin-overview", "/screen-player", "/print-jobs", "/go/",
    // The admin's own pages and customer management (components/admin-sections.ts).
    "/admin/customers", "/admin/customers/list", "/admin/money", "/admin/commission", "/admin/pricing", "/admin/company-checks", "/admin/ai-guardrails", "/admin/settings", "/admin/people", "/admin/partners",
    "/customers", "/customers/list",
  ];
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapePattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function upsertMeta(html, attribute, name, content) {
  const tag = `<meta ${attribute}="${escapeHtml(name)}" content="${escapeHtml(content)}" />`;
  const matcher = new RegExp(
    `<meta\\s+${escapePattern(attribute)}=["']${escapePattern(name)}["']\\s+content=["'][^"']*["']\\s*/?>`,
    "i",
  );
  return matcher.test(html)
    ? html.replace(matcher, tag)
    : html.replace("</head>", `    ${tag}\n  </head>`);
}

// Plain HTML for each public page, put inside #root. Search engines and people without
// JavaScript see the heading, the summary and the links; the app replaces it when it starts.
const mainLinks = [
  ["Book screens", "/solutions/advertisers"], ["For agencies", "/solutions/agencies"],
  ["List your screens", "/solutions/publishers"], ["Browse screens", "/marketplace"],
  ["Pricing", "/pricing"], ["Government: UAE", "/government/uae"], ["Government: Saudi Arabia", "/government/saudi"],
  ["Guides", "/guides"], ["Support", "/support"], ["Contact", "/contact"],
];
const mainLinksAr = [
  ["احجز الشاشات", "/solutions/advertisers"], ["للوكالات", "/solutions/agencies"],
  ["أدرج شاشاتك", "/solutions/publishers"], ["تصفح الشاشات", "/marketplace"],
  ["الأسعار", "/pricing"], ["الجهات الحكومية: الإمارات", "/government/uae"], ["الجهات الحكومية: السعودية", "/government/saudi"],
  ["الأدلة", "/guides"], ["الدعم", "/support"], ["تواصل معنا", "/contact"],
];

function renderBody(page) {
  const ar = page.lang === "ar";
  const helpContent = helpContentByLang[page.lang];
  const link = (path) => (ar ? arPath(path) : path);
  const parts = [`<h1>${escapeHtml(page.h1 ?? page.metaTitle)}</h1>`, `<p>${escapeHtml(page.summary ?? page.metaDescription)}</p>`];
  const guide = helpContent.guides.find((item) => item.path === page.enPath);
  if (guide) {
    for (const section of guide.sections) {
      parts.push(`<h2 id="${escapeHtml(section.id)}">${escapeHtml(section.title)}</h2>`);
      if (section.intro) parts.push(`<p>${escapeHtml(section.intro)}</p>`);
      parts.push(`<ol>${section.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`);
      for (const faq of section.faqs ?? []) parts.push(`<h3>${escapeHtml(faq.q)}</h3><p>${escapeHtml(faq.a)}</p>`);
    }
  } else if (page.enPath === "/guides") {
    parts.push(`<ul>${helpContent.guides.map((item) => `<li><a href="${escapeHtml(link(item.path))}">${escapeHtml(item.title)}</a>: ${escapeHtml(item.summary)}</li>`).join("")}</ul>`);
  } else if (page.enPath === "/support") {
    parts.push(ar ? "<h2>أسئلة شائعة</h2>" : "<h2>Common questions</h2>");
    for (const faq of helpContent.faq) parts.push(`<h3>${escapeHtml(faq.q)}</h3><p>${escapeHtml(faq.a)}</p>`);
  }
  const nav = (ar ? mainLinksAr : mainLinks).filter(([, href]) => href !== page.enPath).map(([label, href]) => `<a href="${link(href)}">${escapeHtml(label)}</a>`).join(" · ");
  const other = ar ? `<a href="${page.enPath}" hreflang="en" lang="en">English</a>` : `<a href="${arPath(page.enPath)}" hreflang="ar" lang="ar">العربية</a>`;
  const group = `<p><a href="https://orkiva.io/">${ar ? "جزء من مجموعة ORKIVA" : "Part of ORKIVA Group"}</a></p>`;
  return `<main id="prerendered">${parts.join("")}<nav aria-label="${ar ? "الموقع" : "Site"}">${nav} · ${other}</nav>${group}</main>`;
}

function renderRouteHtml(template, page) {
  const ar = page.lang === "ar";
  const helpContent = helpContentByLang[page.lang];
  const canonical = `${base}${page.path}`;
  const image = `${base}/images/orkiva-grid-city-network-v1.jpg`;
  let html = template.replace(
    /<title>[^<]*<\/title>/i,
    `<title>${escapeHtml(page.metaTitle)}</title>`,
  );
  html = html.replace(/<html[^>]*>/i, ar ? '<html lang="ar" dir="rtl">' : '<html lang="en" dir="ltr">');
  if (ar) {
    html = html.replace(
      "<noscript>Turn on JavaScript to sign in, book screens and manage your account on ORKIVA VISION.</noscript>",
      "<noscript>فعّل JavaScript لتسجيل الدخول وحجز الشاشات وإدارة حسابك على ORKIVA VISION.</noscript>",
    );
  }
  html = upsertMeta(html, "property", "og:locale", ar ? "ar_AE" : "en_AE");
  // Each page names its English and Arabic versions, so search engines show the right one.
  const alternates = [["en", page.enPath], ["ar", arPath(page.enPath)], ["x-default", page.enPath]]
    .map(([lang, path]) => `<link rel="alternate" hreflang="${lang}" href="${escapeHtml(`${base}${path}`)}" />`)
    .join("\n    ");
  html = html.replace("</head>", `    ${alternates}\n  </head>`);
  html = upsertMeta(html, "name", "description", page.metaDescription);
  html = upsertMeta(
    html,
    "name",
    "robots",
    "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
  );
  html = upsertMeta(html, "property", "og:site_name", "ORKIVA VISION");
  html = upsertMeta(html, "property", "og:title", page.metaTitle);
  html = upsertMeta(html, "property", "og:description", page.metaDescription);
  html = upsertMeta(html, "property", "og:type", "website");
  html = upsertMeta(html, "property", "og:url", canonical);
  html = upsertMeta(html, "property", "og:image", image);
  html = upsertMeta(
    html,
    "property",
    "og:image:alt",
    "Connected digital out-of-home screens in a modern waterfront district",
  );
  html = upsertMeta(html, "name", "twitter:card", "summary_large_image");
  html = upsertMeta(html, "name", "twitter:title", page.metaTitle);
  html = upsertMeta(html, "name", "twitter:description", page.metaDescription);
  html = upsertMeta(html, "name", "twitter:image", image);
  const canonicalTag = `<link rel="canonical" href="${escapeHtml(canonical)}" />`;
  html = /<link\s+rel=["']canonical["'][^>]*>/i.test(html)
    ? html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, canonicalTag)
    : html.replace("</head>", `    ${canonicalTag}\n  </head>`);
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${base}/#organization`,
        name: "ORKIVA VISION",
        url: base,
        logo: `${base}/pwa-512.png`,
        parentOrganization: { "@type": "Organization", name: "ORKIVA Group", url: "https://orkiva.io/" },
      },
      {
        "@type": "WebSite",
        "@id": `${base}/#website`,
        name: "ORKIVA VISION",
        url: base,
        publisher: { "@id": `${base}/#organization` },
        inLanguage: ["en", "ar"],
      },
      {
        "@type": "WebPage",
        "@id": `${canonical}#webpage`,
        url: canonical,
        name: page.metaTitle,
        description: page.metaDescription,
        inLanguage: page.lang,
        isPartOf: { "@id": `${base}/#website` },
        about: { "@id": `${base}/#organization` },
      },
      ...(page.enPath === "/support"
        ? [{
            "@type": "FAQPage",
            mainEntity: helpContent.faq.map((faq) => ({
              "@type": "Question",
              name: faq.q,
              acceptedAnswer: { "@type": "Answer", text: faq.a },
            })),
          }]
        : []),
      ...(page.enPath.startsWith("/guides/")
        ? [{
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: ar ? "الرئيسية" : "Home", item: `${base}${ar ? "/ar" : "/"}` },
              { "@type": "ListItem", position: 2, name: ar ? "الأدلة" : "Guides", item: `${base}${ar ? "/ar" : ""}/guides` },
              { "@type": "ListItem", position: 3, name: page.h1 ?? page.metaTitle, item: canonical },
            ],
          }]
        : []),
    ],
  };
  html = html.replace('<div id="root"></div>', `<div id="root">${renderBody(page)}</div>`);
  return html.replace(
    "</head>",
    `    <style>#prerendered{max-width:760px;margin:0 auto;padding:48px 20px;font:16px/1.6 system-ui,sans-serif;color:#1a1a1a}#prerendered a{color:#6b5cf0}</style>\n    <script id="orkiva-public-schema" type="application/ld+json" data-path="${escapeHtml(page.path)}">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>\n  </head>`,
  );
}

/*
 * What a page needs, named in its first HTML, so the browser asks for all of it at once instead of finding each part
 * inside the one before. The list follows publicParts() in src/App.tsx; a file that is no longer there is left out
 * with a warning, and the page still loads it a little later by itself.
 */
const manifestFile = resolve(output, ".vite", "manifest.json");
const manifest = JSON.parse(await readFile(manifestFile, "utf8").catch(() => "{}"));
const homePhoto = "/images/orkiva-grid-city-network-v1";

function partsOf(path, lang) {
  const words = lang === "ar" ? ["src/lib/site-ar.json"] : [];
  const site = ["src/App.tsx", "src/pages/premium-public.tsx"];
  const closing = "src/pages/site-closing.tsx";
  const help = ["src/pages/site-help.tsx", "src/lib/help-answer.ts", lang === "ar" ? "src/lib/guides.ar.json" : "src/lib/guides.json"];
  if (path === "/sign-in" || path === "/create-account") return ["src/App.tsx", "src/pages/auth.tsx", ...words];
  if (path === "/") return [...site, "src/pages/site-home.tsx", closing, ...words];
  if (path === "/pricing") return [...site, "src/pages/site-pricing.tsx", closing, ...words];
  if (path === "/marketplace") return [...site, "src/pages/public-marketplace.tsx", ...words];
  if (path === "/demo") return [...site, "src/pages/public-demo.tsx", ...words];
  if (path === "/support" || path.startsWith("/guides")) return [...site, ...help, ...words];
  return [...site, "src/pages/site-pages.tsx", closing, ...words];
}

function withPreloads(html, parts, photo = "") {
  const scripts = new Set();
  const styles = new Set();
  const take = (key) => {
    const chunk = manifest[key];
    if (!chunk || scripts.has(chunk.file)) return;
    scripts.add(chunk.file);
    for (const file of chunk.css ?? []) styles.add(file);
    for (const next of chunk.imports ?? []) take(next);
  };
  for (const key of parts) {
    if (!manifest[key]) missingParts.add(key);
    take(key);
  }
  const at = (process.env.BASE_PATH ?? "/").replace(/\/?$/, "/");
  const links = [
    ...(photo ? [`<link rel="preload" as="image" type="image/avif" imagesrcset="${photo}-960.avif 960w, ${photo}.avif 1774w" imagesizes="(max-width: 900px) 50vw, 100vw" fetchpriority="high" />`] : []),
    ...[...styles].filter((file) => !html.includes(file)).map((file) => `<link rel="preload" as="style" crossorigin href="${at}${file}" />`),
    ...[...scripts].filter((file) => !html.includes(file)).map((file) => `<link rel="modulepreload" crossorigin href="${at}${file}" />`),
  ];
  return links.length ? html.replace("</head>", `    ${links.join("\n    ")}\n  </head>`) : html;
}
const missingParts = new Set();

await mkdir(output, { recursive: true });
const sitemapAlternates = (page) =>
  `<xhtml:link rel="alternate" hreflang="en" href="${base}${page.enPath}"/><xhtml:link rel="alternate" hreflang="ar" href="${base}${arPath(page.enPath)}"/>`;
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pageEntries.map((page) => `  <url><loc>${base}${page.path}</loc><lastmod>${lastModified}</lastmod><priority>${page.priority}</priority>${sitemapAlternates(page)}</url>`).join("\n")}\n</urlset>\n`;
const robots = `# AI crawlers may not read or copy this site.\n${aiCrawlers.map((agent) => `User-agent: ${agent}`).join("\n")}\nDisallow: /\n\n# Search engines may index the public pages.\nUser-agent: *\nAllow: /\n${privateRoutes.map((route) => `Disallow: ${route}`).join("\n")}\n\nSitemap: ${base}/sitemap.xml\n`;
const crawlerPattern = aiCrawlers.map((agent) => agent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\ ")).join("|");
const securityExpiry = new Date(Date.now() + 180 * 24 * 60 * 60 * 1_000).toISOString();
const securityTxt = `Contact: ${base}/contact\nPolicy: ${base}/security\nCanonical: ${base}/.well-known/security.txt\nExpires: ${securityExpiry}\nPreferred-Languages: en, ar\n`;
const htaccess = `Options -Indexes
DirectoryIndex index.html
RewriteEngine On
# AI crawlers are turned away, not just asked to stay out.
RewriteCond %{HTTP_USER_AGENT} (${crawlerPattern}) [NC]
RewriteRule ^ - [F,L]
# Only normal page loads: no TRACE, PUT, DELETE or other methods on the website.
RewriteCond %{REQUEST_METHOD} !^(GET|HEAD|OPTIONS)$
RewriteRule ^ - [F,L]
# Hidden files stay hidden, except security.txt.
RewriteRule (^|/)\\.(?!well-known/) - [F,L]
# Source maps are never published.
RewriteRule \\.map$ - [F,L]
# Short links printed on posters and shown on screens: the API counts the scan and forwards to the brand's site.
${apiOrigin ? `RewriteRule ^go/([2-9a-km-zA-HJ-NP-Z]{7})$ ${apiOrigin}/go/$1 [R=302,L]\n` : ""}# One address per page: /government has moved to /government/uae.
RewriteRule ^government/?$ /government/uae [R=301,L]
RewriteRule ^ar/government/?$ /ar/government/uae [R=301,L]
RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]
RewriteRule ^ page.html [L]

<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "DENY"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(self), payment=(), usb=()"
  Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"
  Header always set Content-Security-Policy "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:${apiSource}; media-src 'self' blob:${apiSource}; connect-src 'self'${apiSource}; frame-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; upgrade-insecure-requests"
  Header always set Cross-Origin-Opener-Policy "same-origin"
  Header always set Cross-Origin-Resource-Policy "same-site"
  Header always set X-Permitted-Cross-Domain-Policies "none"
  Header always set X-Robots-Tag "noai, noimageai"
  <FilesMatch "^(sw\\.js|index\\.html|page\\.html)$">
    Header always set Cache-Control "no-cache, must-revalidate"
  </FilesMatch>
</IfModule>

<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType application/javascript "access plus 1 year"
  ExpiresByType text/css "access plus 1 year"
  ExpiresByType image/png "access plus 1 month"
  ExpiresByType image/jpeg "access plus 1 month"
  ExpiresByType image/webp "access plus 1 month"
  ExpiresByType image/avif "access plus 1 month"
</IfModule>
`;
const template = await readFile(resolve(output, "index.html"), "utf8");
const htmlWrites = pageEntries.map(async (page) => {
  const targetDirectory =
    page.path === "/" ? output : resolve(output, page.path.slice(1));
  await mkdir(targetDirectory, { recursive: true });
  await writeFile(
    resolve(targetDirectory, "index.html"),
    withPreloads(renderRouteHtml(template, page), partsOf(page.enPath, page.lang), page.enPath === "/" ? homePhoto : ""),
    "utf8",
  );
});

// The mobile PWA entry is intentionally private/noindex, but it still needs a
// physical route document for static hosts that do not provide SPA fallback
// rewrites. The app itself performs the anonymous landing/authenticated guard.
const mobileDirectory = resolve(output, "mobile");
const mobileHtml = template
  .replace(/<title>[^<]*<\/title>/i, "<title>ORKIVA VISION Mobile</title>")
  .replace(
    /<meta\s+name=["']robots["'][^>]*>/i,
    '<meta name="robots" content="noindex, nofollow, noarchive" />',
  );

// Hostinger's static edge does not guarantee an SPA fallback for deep links.
// Emit noindex entry documents for every protected route so refresh/deep-link
// navigation never produces a 404 in production. The client router still owns
// the actual screen and server auth remains the security boundary.
const protectedRouteEntries = [
  "/sign-in", "/create-account", "/ar/sign-in", "/ar/create-account", "/onboarding", "/planner", "/campaigns",
  "/screenos", "/studio", "/reports", "/finance", "/operations", "/workspace", "/team",
  "/activity", "/settings", "/app/advertiser", "/app/agency", "/app/publisher",
  "/app/creative", "/app/approvals", "/app/finance", "/app/operations",
  "/app/compliance", "/app/ai-control", "/app/admin", "/auth/sso",
  "/auth/verify-email", "/auth/forgot-password", "/auth/reset-password", "/auth/accept-invite",
  ...marketplaceRoutes(),
];
const privateHtml = template
  .replace(/<title>[^<]*<\/title>/i, "<title>ORKIVA VISION Workspace</title>")
  .replace(/<meta\s+name=["']robots["'][^>]*>/i, '<meta name="robots" content="noindex, nofollow, noarchive" />');
const privateWrites = protectedRouteEntries.map(async (route) => {
  const directory = resolve(output, route.slice(1));
  await mkdir(directory, { recursive: true });
  const arabic = route.startsWith("/ar/");
  const parts = /\/(sign-in|create-account)$/.test(route) ? partsOf(arabic ? route.slice(3) : route, arabic ? "ar" : "en") : ["src/App.tsx"];
  await writeFile(resolve(directory, "index.html"), route === "/screen-player" ? privateHtml : withPreloads(privateHtml, parts), "utf8");
});

// The server answers an address that has no file of its own with this page: the app without the home page's text and photo.
const anyPageHtml = withPreloads(template, ["src/App.tsx"]);

await Promise.all([
  writeFile(resolve(output, "page.html"), anyPageHtml, "utf8"),
  writeFile(resolve(output, "sitemap.xml"), sitemap, "utf8"),
  writeFile(resolve(output, "robots.txt"), robots, "utf8"),
  writeFile(resolve(output, ".htaccess"), htaccess, "utf8"),
  mkdir(mobileDirectory, { recursive: true }).then(() =>
    writeFile(resolve(mobileDirectory, "index.html"), mobileHtml, "utf8"),
  ),
  mkdir(resolve(output, ".well-known"), { recursive: true }).then(() =>
    writeFile(
      resolve(output, ".well-known", "security.txt"),
      securityTxt,
      "utf8",
    ),
  ),
  ...privateWrites,
  ...htmlWrites,
]);
await rm(resolve(output, ".vite"), { recursive: true, force: true });
if (missingParts.size) console.warn(`No early download for ${[...missingParts].join(", ")}: update partsOf() in this script`);
console.log(
  `SEO artifacts and ${pageEntries.length} route-specific entry documents generated for ${base}`,
);
