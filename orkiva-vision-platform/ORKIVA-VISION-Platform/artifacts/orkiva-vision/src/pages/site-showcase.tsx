import { lh, t, tf } from "@/lib/site-lang";
import { useEffect, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  BadgeCheck,
  BarChart3,
  Check,
  CircleDollarSign,
  Clock3,
  Eye,
  FileCheck2,
  MapPin,
  PauseCircle,
  Radio,
  ShieldCheck,
  Siren,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { ScreenScene, prefersReducedMotion } from "@/components/motion";
import "@/site-home.css";
import { SITE_COUNTRY } from "@/lib/site-country";
import { useMotionPaused } from "@/lib/motion-pref";
import { onTabKeys } from "@/lib/tab-keys";

/**
 * Drawn previews of the product for the public website: a map of the
 * screen network, the four steps of a booking, and the regulator's
 * control room. They are pictures made of real interface parts, filled
 * with example data, and screen readers get one short label instead.
 */

/* ---------- the network map ---------- */

// A simple outline of the Arabian Peninsula, as [longitude, latitude].
const COAST: Array<[number, number]> = [
  [34.95, 29.35], [35.2, 28.1], [36.5, 26.0], [37.5, 24.6], [38.05, 24.1], [39.1, 21.5], [40.0, 20.2], [41.0, 18.5],
  [42.55, 16.9], [42.8, 15.0], [43.0, 13.8], [43.45, 12.7], [45.0, 12.8], [46.5, 13.4], [48.5, 14.0], [49.1, 14.5],
  [51.0, 15.1], [52.2, 15.6], [53.5, 16.5], [54.0, 16.9], [55.3, 17.3], [56.5, 18.0], [57.7, 18.9], [58.0, 19.8],
  [58.5, 20.5], [59.3, 21.4], [59.8, 22.4], [59.0, 23.0], [58.6, 23.6], [57.6, 23.8], [56.9, 24.3], [56.6, 24.5],
  [56.37, 24.9], [56.33, 25.12], [56.27, 25.6], [56.4, 26.35], [56.1, 26.05], [55.95, 25.8], [55.6, 25.55],
  [55.4, 25.35], [55.27, 25.25], [55.0, 25.0], [54.65, 24.8], [54.4, 24.5], [53.8, 24.15], [52.6, 24.2],
  [51.6, 24.3], [51.25, 24.6], [51.6, 25.25], [51.55, 25.9], [51.2, 26.1], [50.85, 25.6], [50.8, 24.8],
  [50.2, 25.6], [50.15, 26.3], [49.6, 27.1], [48.6, 28.0], [48.2, 28.8], [48.0, 29.4], [47.95, 29.9],
  [47.7, 30.1], [46.5, 29.1], [44.7, 29.2], [42.0, 31.1], [39.2, 32.15], [37.0, 31.5], [38.0, 30.0],
  [36.5, 29.4], [34.95, 29.35],
];

const S = 20;
const px = (lng: number) => (lng - 34) * S;
const py = (lat: number) => (33 - lat) * S;
const OUTLINE = COAST.map(([lng, lat], i) => `${i ? "L" : "M"}${px(lng).toFixed(1)} ${py(lat).toFixed(1)}`).join(" ") + "Z";

// [name, longitude, latitude, country, label offset x, label offset y] (offsets in map units at full zoom)
const LABELS: Array<[string, number, number, "AE" | "SA" | "QA", number, number]> = [
  ["Dubai", 55.27, 25.2, "AE", 8, -6],
  ["Abu Dhabi", 54.4, 24.45, "AE", -10, 16],
  ["Riyadh", 46.68, 24.72, "SA", 8, -6],
  ["Jeddah", 39.17, 21.54, "SA", 8, -6],
  ["Dammam", 50.1, 26.42, "SA", -50, -6],
];

const VIEWS = {
  all: "60 40 420 300",
  AE: "352 132 104 64",
  SA: "50 40 330 290",
} as const;

export type MapPin = { lat: number; lng: number; state?: "live" | "waiting" | "paused" };

export function NetworkMap({ pins, view = "all", className = "", label }: {
  pins: MapPin[];
  view?: keyof typeof VIEWS;
  className?: string;
  label?: string;
}) {
  const zoom = view === "AE" ? 0.4 : view === "SA" ? 1 : 1;
  return (
    <svg viewBox={VIEWS[view]} className={`hm-map ${className}`} role="img" aria-label={t(label ?? "Map of the screens")} preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id={`hm-dots-${view}`} width={8 * zoom} height={8 * zoom} patternUnits="userSpaceOnUse">
          <circle cx={4 * zoom} cy={4 * zoom} r={0.9 * zoom} className="hm-map-dot" />
        </pattern>
        <radialGradient id={`hm-glow-${view}`}>
          <stop offset="0" stopColor="#22d3ee" stopOpacity=".5" />
          <stop offset="1" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="600" height="440" className="hm-map-sea" />
      <path d={OUTLINE} className="hm-map-land" vectorEffect="non-scaling-stroke" />
      <path d={OUTLINE} fill={`url(#hm-dots-${view})`} />
      {pins.map((pin, i) => (
        <g key={i} transform={`translate(${px(pin.lng).toFixed(1)} ${py(pin.lat).toFixed(1)})`} className={`hm-pin is-${pin.state ?? "live"}`} style={{ "--d": `${(i * 0.53) % 3}s` } as CSSProperties}>
          <circle r={7 * zoom} fill={`url(#hm-glow-${view})`} className="hm-pin-glow" />
          <circle r={5 * zoom} className="hm-pin-ring" />
          <circle r={2.2 * zoom} className="hm-pin-core" />
        </g>
      ))}
      {LABELS.filter(([, , , c]) => view === "all" || c === view).map(([name, lng, lat, , dx, dy]) => (
        <text key={name} x={px(lng) + dx * zoom} y={py(lat) + dy * zoom} className="hm-map-label" style={{ fontSize: `${11 * zoom}px` }}>
          {t(name)}
        </text>
      ))}
    </svg>
  );
}

/* ---------- a browser window for previews ---------- */

export function Frame({ title, children, className = "", dark = false }: { title: string; children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={`hm-frame ${dark ? "is-dark" : ""} ${className}`}>
      <div className="hm-frame-bar" aria-hidden>
        <i /><i /><i />
        {/* An address bar: already in the reader's language, and web addresses stay as they are. */}
        <span translate="no">{t(title)}</span>
      </div>
      <div className="hm-frame-body">{children}</div>
    </div>
  );
}

function Bar({ value, tone = "violet" }: { value: number; tone?: string }) {
  return (
    <span className={`hm-bar is-${tone}`}>
      <span style={{ width: `${Math.max(4, Math.min(100, value))}%` }} />
    </span>
  );
}

/* ---------- the four steps of a booking ---------- */

// The UAE site shows a UAE example; the Saudi and two-country sites show the Riyadh one.
const UAE_EXAMPLE = SITE_COUNTRY === "AE";
const PLAN_ROWS: Array<[string, string, number, string]> = UAE_EXAMPLE ? [
  ["Oasis Island Mall Atrium", "Mall · Abu Dhabi", 95, "Families at weekends"],
  ["Golden Dune Mall Avenue", "Mall · Dubai", 92, "Shoppers in the evening"],
  ["Pearl Harbour Mall Walk", "Mall · Dubai", 87, "Visitors after work"],
] : [
  ["Sand Rose Mall Atrium", "Mall · Riyadh", 96, "Families at weekends"],
  ["Date Palm Road", "Roadside · Riyadh", 91, "Drivers on the way home"],
  ["Silver Tower Lobby", "Office tower · Riyadh", 88, "Office workers at lunch"],
];
const PLAN_ASK = UAE_EXAMPLE ? "A winter sale for families in Dubai and Abu Dhabi malls. Budget AED 15,000." : "A new family restaurant in Riyadh. Budget SAR 20,000.";
const PLAN_TOTAL = UAE_EXAMPLE ? "AED 14,200" : "SAR 18,400";
// The invoice example uses the country's currency and VAT (5% in the UAE, 15% in Saudi Arabia).
const SA_MONEY = SITE_COUNTRY === "SA";
const PAY_LINES: Array<[string, string]> = SA_MONEY
  ? [["Screen time, 3 screens, 7 days", "SAR 14,000"], ["Platform fee (5%)", "SAR 700"], ["VAT (15%)", "SAR 2,205"]]
  : [["Screen time, 3 screens, 7 days", "AED 14,000"], ["Platform fee (5%)", "AED 700"], ["VAT (5%)", "AED 735"]];
const PAY_TOTAL = SA_MONEY ? "SAR 16,905" : "AED 15,435";

function PlanPanel() {
  return (
    <div className="hm-panel hm-plan-panel">
      <div className="hm-bubble is-me">{t(PLAN_ASK)}</div>
      <div className="hm-bubble is-ai">
        <b><Sparkles size={14} /> {t("3 screens fit, from the platform's own data")}</b>
        <ul className="hm-rows">
          {PLAN_ROWS.map(([name, place, match, why], i) => (
            <li key={name}>
              <span className="hm-thumb"><ScreenScene id={`plan-${i}`} venue={place} playing={false} /></span>
              <span className="hm-row-main"><b>{t(name)}</b><small>{t(place)}</small><em>{t(why)}</em></span>
              <span className="hm-row-side"><b>{match}%</b><Bar value={match} tone="green" /></span>
            </li>
          ))}
        </ul>
        <div className="hm-total"><span>{t("7 days · 3 screens")}</span><b>{t(PLAN_TOTAL)}</b></div>
      </div>
    </div>
  );
}

const CHECKS: Array<[LucideIcon, string, string, "done" | "now" | "next"]> = [
  [FileCheck2, "Ad sent", "Winter sale · 15 s video", "done"],
  [ShieldCheck, "Content check", "Built-in rules: no problems found", "done"],
  [BadgeCheck, "Authority review", "Approved by the reviewing authority", "now"],
  [Radio, "Ready to play", "Starts Monday 4 pm", "next"],
];

function ApprovePanel() {
  return (
    <div className="hm-panel hm-approve-panel">
      <div className="hm-approve-ad">
        <ScreenScene id="approve-ad" venue="Mall" resolution="1920x1080" />
        <span className="hm-stamp"><BadgeCheck size={16} /> {t("Approved")}</span>
      </div>
      <ol className="hm-timeline">
        {CHECKS.map(([Icon, title, line, state]) => (
          <li key={title} className={`is-${state}`}>
            <span className="hm-tl-icon"><Icon size={15} /></span>
            <span><b>{t(title)}</b><small>{t(line)}</small></span>
            {state !== "next" && <Check size={15} className="hm-tl-ok" />}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PayPanel() {
  const lines = PAY_LINES;
  return (
    <div className="hm-panel hm-pay-panel">
      <div className="hm-invoice">
        <div className="hm-invoice-head"><b>{t("Invoice")}</b><span className="hm-paid">{t("Paid")}</span></div>
        {lines.map(([k, v]) => <div key={k} className="hm-line"><span>{t(k)}</span><b>{t(v)}</b></div>)}
        <div className="hm-line is-total"><span>{t("Total")}</span><b>{t(PAY_TOTAL)}</b></div>
        <small>{t("Paid after approval, before the first play.")}</small>
      </div>
      <div className="hm-schedule">
        <b><Clock3 size={14} /> {t("When it plays")}</b>
        <div className="hm-hours"><span style={{ left: "62%", width: "30%" }} /></div>
        <small>{t("4 pm to 11 pm each day · takes turns with the other ads on each screen")}</small>
      </div>
    </div>
  );
}

const DAYS = [42, 58, 51, 66, 72, 88, 80];

function ResultsPanel() {
  return (
    <div className="hm-panel hm-results-panel">
      <div className="hm-kpis">
        <div><small>{t("Plays")}</small><b>12,480</b></div>
        <div><small>{t("Hours on screen")}</small><b>104</b></div>
        <div><small>{t("Screens")}</small><b>3</b></div>
      </div>
      <div className="hm-chart" role="presentation">
        {DAYS.map((v, i) => <span key={i} style={{ height: `${v}%`, "--d": `${i * 70}ms` } as CSSProperties} />)}
      </div>
      <div className="hm-proof"><ShieldCheck size={14} /> {t("Every play reported by the screen with its own key, kept in a tamper-evident record")}</div>
    </div>
  );
}

const STEPS: Array<[string, LucideIcon, () => ReactElement, string]> = [
  ["Plan it", Sparkles, PlanPanel, "/plan"],
  ["Get approved", BadgeCheck, ApprovePanel, "/ads/winter-sale"],
  ["Pay and play", CircleDollarSign, PayPanel, "/invoices"],
  ["See results", BarChart3, ResultsPanel, "/results"],
];

export function ProductShowcase() {
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const [paused] = useMotionPaused();
  useEffect(() => {
    if (held || prefersReducedMotion()) return;
    const timer = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), 6000);
    return () => window.clearInterval(timer);
  }, [held, paused]);
  const [, , Panel, path] = STEPS[step]!;
  // The pretend address bar shows the site this page is on, kept left to right in Arabic too.
  // On a phone it shows the page part only, so the bar stays on one line.
  const host = typeof window === "undefined" || window.innerWidth < 640 ? "" : window.location.host;
  const url = `\u2066${host}${path}\u2069`;
  return (
    <div className="hm-showcase" data-testid="home-showcase">
      <div className="hm-tabs" role="tablist" aria-label={t("How a booking works")} onKeyDown={onTabKeys}>
        {STEPS.map(([name, Icon], i) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`showcase-tab-${i}`}
            aria-selected={i === step}
            aria-controls="showcase-panel"
            tabIndex={i === step ? 0 : -1}
            className={i === step ? "is-active" : ""}
            onClick={() => { setStep(i); setHeld(true); }}
          >
            <span className="hm-tab-n">{i + 1}</span>
            <Icon size={16} /> {t(name)}
            {i === step && !held && !paused && <span className="hm-tab-timer" aria-hidden />}
          </button>
        ))}
      </div>
      <Frame title={`${url} · ${t("Example")}`} className="hm-showcase-frame">
        <div key={step} id="showcase-panel" className="hm-swap" role="tabpanel" aria-labelledby={`showcase-tab-${step}`}>
          <Panel />
        </div>
      </Frame>
    </div>
  );
}

/* ---------- the regulator's control room ---------- */

const QUEUE: Array<[string, string, string]> = [
  ["Ramadan offers", "Desert Café", "6 screens"],
  ["New menu launch", "Falcon Kitchen", "4 screens"],
  ["Savings week", "Oasis Savings", "12 screens"],
];

export function ControlRoom({ country = "AE", pins, compact = false }: { country?: "AE" | "SA"; pins?: MapPin[]; compact?: boolean }) {
  const fallback = useMemo<MapPin[]>(
    () =>
      country === "SA"
        ? [[24.75, 46.65], [24.8, 46.62], [24.69, 46.69], [21.55, 39.17], [21.6, 39.12], [26.4, 50.1], [26.28, 50.2], [24.96, 46.7]].map(([lat, lng], i) => ({ lat: lat!, lng: lng!, state: i === 2 ? "waiting" : i === 6 ? "paused" : "live" }))
        : [[25.2, 55.28], [25.08, 55.14], [25.27, 55.31], [25.13, 55.42], [24.47, 54.37], [24.49, 54.61], [25.33, 55.39], [25.12, 56.33], [24.43, 54.65], [25.4, 55.48]].map(([lat, lng], i) => ({ lat: lat!, lng: lng!, state: i === 3 ? "waiting" : i === 7 ? "paused" : "live" })),
    [country],
  );
  const shown = pins?.length ? pins : fallback;
  // The "Waiting" number counts the same ads the "Waiting for approval" list shows, so the two always agree.
  const queue = QUEUE.slice(0, compact ? 2 : 3);
  return (
    <Frame title={`${t("Example")} · ${t("Reviewing authority")} · ${t(country === "SA" ? "Saudi Arabia" : "UAE")}`} dark className={`hm-control ${compact ? "is-compact" : ""}`}>
      <div className="hm-cr-stats">
        <div><small><Radio size={12} /> {t("Screens live")}</small><b>{shown.filter((p) => p.state !== "paused").length}</b></div>
        <div><small><Eye size={12} /> {t("Ads today")}</small><b>214</b></div>
        <div><small><Clock3 size={12} /> {t("Waiting")}</small><b>{queue.length}</b></div>
      </div>
      <div className="hm-cr-grid">
        <div className="hm-cr-map">
          <NetworkMap pins={shown} view={country} label={t("Map of the screens")} />
          <span className="hm-cr-legend"><i className="is-live" /> {t("Playing")} <i className="is-waiting" /> {t("Waiting")} <i className="is-paused" /> {t("Paused")}</span>
        </div>
        <div className="hm-cr-queue">
          <b>{t("Waiting for approval")}</b>
          <ul>
            {queue.map(([ad, brand, screens]) => (
              <li key={ad}>
                <span className="hm-q-thumb"><ScreenScene id={`q-${ad}`} venue="Mall" playing={false} /></span>
                <span><b>{t(ad)}</b><small>{t(brand)} · {t(screens)}</small></span>
                <span className="hm-q-actions"><i className="is-yes"><Check size={12} /></i><i className="is-no">×</i></span>
              </li>
            ))}
          </ul>
          <div className="hm-cr-buttons">
            <span className="hm-cr-pull"><PauseCircle size={14} /> {t("Pull an ad")}</span>
            <span className="hm-cr-alert"><Siren size={14} /> {t("Emergency message")}</span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

/* ---------- small floating cards for the home hero ---------- */

export function HeroCards() {
  return (
    <div className="hm-float-stack" aria-hidden>
      <div className="hm-float hm-float-plan">
        <div className="hm-float-head"><Sparkles size={14} /> {t("Your plan")} <span>{t("Example")}</span></div>
        <ul className="hm-rows is-small">
          {PLAN_ROWS.map(([name, place, match], i) => (
            <li key={name}>
              <span className="hm-thumb"><ScreenScene id={`hero-${i}`} venue={place} /></span>
              <span className="hm-row-main"><b>{t(name)}</b><small><MapPin size={11} /> {t(place)}</small></span>
              <span className="hm-row-side"><b>{match}%</b><Bar value={match} tone="green" /></span>
            </li>
          ))}
        </ul>
      </div>
      <div className="hm-float hm-float-toast"><span className="hm-ok"><BadgeCheck size={16} /></span><span><b>{t("Approved")}</b><small>{t("by the reviewing authority")}</small></span></div>
    </div>
  );
}
