# SEO audit, December 2026

Scope: the public website at https://digital.orkiva.io. Signed-in pages are kept out of search on purpose.

## What was wrong and what changed

| Area | Before | Now |
|---|---|---|
| Titles and descriptions | Internal words ("AI-First Physical Advertising", "ScreenOS", "governed AI") that nobody searches for | Plain search words: digital billboards, DOOH, Dubai, Abu Dhabi, Riyadh, Jeddah, AED, SAR. All titles 70 characters or fewer, descriptions 165 or fewer |
| Page content for search engines | Every page was an empty shell until JavaScript ran | Each public page's HTML now holds its heading, summary and links; guide pages hold every step; the Support page holds every question and answer |
| Help content | None public (`/help` is signed-in only) | New public `/support` and `/guides`, plus one page per role |
| Structured data | Organization, WebSite and SoftwareApplication only | Plus FAQPage on `/support` and BreadcrumbList on each guide |
| Sitemap | No dates | `lastmod` on every page; 24 pages listed |
| Duplicate address | `/government` showed the same page as `/government/uae` | `/government` redirects permanently (301) to `/government/uae` |
| Default page tags | Old jargon in `index.html` | Same plain title and description as the home page |
| AI crawlers | Allowed | Blocked in `robots.txt`, turned away in `.htaccess` and the API, `noai` header. Search engines are still welcome |

## Still to do by the owner

1. Register the site in Google Search Console and Bing Webmaster Tools and submit `https://digital.orkiva.io/sitemap.xml`.
2. Add an Arabic version of the public pages when the content is ready, with `hreflang` links.
3. Get listed in local business directories in the UAE and Saudi Arabia with the same name and address.
4. The main map bundle is large (about 1 MB). Loading it only on map pages would speed up the first visit on phones.
