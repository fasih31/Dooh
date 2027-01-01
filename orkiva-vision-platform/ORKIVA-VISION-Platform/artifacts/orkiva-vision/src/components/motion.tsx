import { lh, t, tf } from "@/lib/site-lang";
import { placeLine, placeName } from "@/lib/place-names";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Pause, Play } from "lucide-react";
import { motionPaused, useMotionPaused } from "@/lib/motion-pref";
import "./motion.css";

/**
 * Light motion for the website and portal.
 * - Everything still reads and works with motion off (prefers-reduced-motion),
 *   and nothing is hidden before JavaScript runs, so search engines and slow
 *   phones see the full page.
 * - Only transform and opacity animate, so the page stays smooth on phones.
 */

/** True where the device asks for less motion, or the visitor paused it with the button on the page. */
export const prefersReducedMotion = () =>
  typeof window !== "undefined" && (motionPaused() || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Stops and starts everything that moves on the website (WCAG 2.2.2). Not shown where the device already asks for less motion. */
export function MotionToggle({ className = "" }: { className?: string }) {
  const [paused, toggle] = useMotionPaused();
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  const Icon = paused ? Play : Pause;
  return (
    <button type="button" className={`ox-motion-toggle ${className}`} onClick={toggle} data-testid="button-motion">
      <Icon size={14} aria-hidden /> {t(paused ? "Play motion" : "Pause motion")}
    </button>
  );
}

/* ---------- reveal on scroll ---------- */

const REVEAL = [
  ".sx-head",
  ".sx-steps > li",
  ".sx-split",
  ".sx-features > li",
  ".sx-gallery figure",
  ".sx-stats > div",
  ".sx-qa details",
  ".pm-card",
  ".ox-reveal",
  ".sx-closing",
  ".sx-pricing > *",
  ".hm-head",
  ".hm-card",
  ".hm-side",
  ".hm-how > li",
  ".gv-gets > li",
  ".gv-chain",
].join(",");

/**
 * Fades sections up as they scroll into view. Mounted once by the public frame.
 * Elements get the class only once JS runs, and anything already on screen
 * shows at once, so there is never a blank first screen.
 */
export function useScrollReveal(rootRef: RefObject<HTMLElement | null>, key?: unknown) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion() || typeof IntersectionObserver === "undefined") return;
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    const scan = () => {
      const groups = new Map<Element, number>();
      root.querySelectorAll(REVEAL).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const parent = el.parentElement ?? root;
        const index = groups.get(parent) ?? 0;
        groups.set(parent, index + 1);
        (el as HTMLElement).style.setProperty("--ox-i", String(Math.min(index, 6)));
        const box = el.getBoundingClientRect();
        if (box.top < window.innerHeight * 0.92 && box.bottom > 0) {
          el.classList.add("ox-pre", "is-in");
          return;
        }
        el.classList.add("ox-pre");
        io.observe(el);
      });
    };
    scan();
    const mo = new MutationObserver(() => scan());
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [rootRef, key]);
}

/* ---------- numbers that count up ---------- */

/**
 * A number that counts up once when it scrolls into view. It only ever shows
 * whole numbers between where it started and the real value, never below zero,
 * and it lands exactly on the real value. With reduced motion, or when the
 * value changes after it has counted, it shows the real value straight away.
 * Screen readers always get the real value.
 */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("en-GB"), ms = 1400, testId }: { value: number; format?: (n: number) => string; ms?: number; testId?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const done = useRef(false);
  const target = Math.max(0, Number.isFinite(value) ? value : 0);
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? target : 0));
  useEffect(() => {
    if (done.current || prefersReducedMotion() || typeof IntersectionObserver === "undefined" || typeof requestAnimationFrame === "undefined") {
      done.current = true;
      setShown(target);
      return;
    }
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    let start = -1;
    let started = false;
    const tick = (now: number) => {
      // The first frame sets the clock, so the time since start is never negative.
      if (start < 0) start = now;
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      const next = p >= 1 ? target : Math.min(target, Math.max(0, Math.floor(target * (1 - Math.pow(1 - p, 3)))));
      setShown(next);
      if (p < 1) frame = requestAnimationFrame(tick);
      else done.current = true;
    };
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      started = true;
      frame = requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    io.observe(node);
    // Stopped part way (the value changed or the page moved on): show the real value, don't count again.
    return () => { io.disconnect(); cancelAnimationFrame(frame); if (started) { done.current = true; setShown(target); } };
  }, [target, ms]);
  const text = t(format(shown));
  return (
    <span ref={ref} className="tabular-nums" data-testid={testId} data-value={target}>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{t(format(target))}</span>
    </span>
  );
}

/* ---------- a placeholder that types example asks ---------- */

export function useTypedPlaceholder(lines: string[], active: boolean, fallback: string) {
  const [text, setText] = useState(fallback);
  const [paused] = useMotionPaused();
  useEffect(() => {
    if (!active || prefersReducedMotion() || !lines.length) { setText(fallback); return; }
    let line = 0, chars = 0, deleting = false, timer = 0;
    const step = () => {
      const full = lines[line]!;
      if (!deleting) {
        chars += 1;
        setText(full.slice(0, chars));
        if (chars >= full.length) { deleting = true; timer = window.setTimeout(step, 1800); return; }
        timer = window.setTimeout(step, 42 + Math.random() * 40);
      } else {
        chars -= 2;
        setText(full.slice(0, Math.max(0, chars)));
        if (chars <= 0) { deleting = false; line = (line + 1) % lines.length; timer = window.setTimeout(step, 380); return; }
        timer = window.setTimeout(step, 18);
      }
    };
    timer = window.setTimeout(step, 900);
    return () => window.clearTimeout(timer);
  }, [lines, active, fallback, paused]);
  return text;
}

/* ---------- a drawn screen with an ad playing on it ---------- */

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let s = seed || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10_000) / 10_000; };
}

const SKIES = [
  ["#0b1026", "#1b1f4a", "#3b2a6b"],
  ["#071a24", "#0d3343", "#1d5560"],
  ["#160b22", "#2d1240", "#5a1f4e"],
  ["#0a0f1a", "#16233b", "#2c3f66"],
];
const ADS = [
  ["#7c3aed", "#ec4899", "#f59e0b"],
  ["#06b6d4", "#3b82f6", "#a855f7"],
  ["#10b981", "#06b6d4", "#facc15"],
  ["#f43f5e", "#f97316", "#fde047"],
  ["#6366f1", "#22d3ee", "#e879f9"],
];

type Kind = "indoor" | "road" | "city";
const kindOf = (venue: string): Kind => {
  const v = venue.toLowerCase();
  if (/(mall|kids|play|gaming|arena|airport|metro|station|cinema|hotel|lobby|indoor|gym|clinic)/.test(v)) return "indoor";
  if (/(road|highway|street|bridge|motorway|billboard|roadside|junction)/.test(v)) return "road";
  return "city";
};

/**
 * A small drawn scene of the screen in its place, with ads playing on it.
 * Each screen gets its own skyline and colours from its id, and the screen's
 * shape follows its real size, so the cards are easy to tell apart.
 */
export function ScreenScene({ id, venue, resolution, orientation, playing = true, className = "", label }: {
  id: string;
  venue: string;
  resolution?: string;
  orientation?: string;
  playing?: boolean;
  className?: string;
  label?: string;
}) {
  const seed = hash(id);
  const r = rng(seed);
  const sky = SKIES[seed % SKIES.length]!;
  const ad = ADS[(seed >>> 3) % ADS.length]!;
  const ad2 = ADS[(seed >>> 7) % ADS.length]!;
  const kind = kindOf(venue);
  const uid = `s${seed.toString(36)}`;

  // Screen shape from its pixels (or orientation), kept within the scene.
  const m = /(\d{3,5})\s*[x×]\s*(\d{3,5})/i.exec(resolution ?? "");
  let ratio = m ? Number(m[1]) / Number(m[2]) : orientation?.toLowerCase().startsWith("portrait") ? 9 / 16 : 16 / 9;
  ratio = Math.min(3, Math.max(0.45, ratio));
  const maxW = kind === "road" ? 150 : 176, maxH = kind === "road" ? 82 : 96;
  let sw = maxW, sh = sw / ratio;
  if (sh > maxH) { sh = maxH; sw = sh * ratio; }
  const sx = 160 - sw / 2 + (kind === "road" ? 28 : 0);
  const sy = kind === "road" ? 34 : kind === "indoor" ? 52 : 40 + (96 - sh) / 2;

  const buildings = Array.from({ length: 11 }, (_, i) => {
    const w = 22 + r() * 26;
    const h = 50 + r() * 110;
    return { x: i * 30 - 10 + r() * 6, w, h };
  });

  return (
    <svg viewBox="0 0 320 200" className={`ox-scene ${playing ? "is-playing" : ""} ${className}`} style={{ "--ox-shift": `-${seed % 12}s` } as CSSProperties} role="img" aria-label={t(label ?? `${venue} screen`)} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={sky[0]} />
          <stop offset=".62" stopColor={sky[1]} />
          <stop offset="1" stopColor={sky[2]} />
        </linearGradient>
        <linearGradient id={`${uid}-a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={ad[0]} /><stop offset=".55" stopColor={ad[1]} /><stop offset="1" stopColor={ad[2]} />
        </linearGradient>
        <linearGradient id={`${uid}-b`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={ad2[0]} /><stop offset=".6" stopColor={ad2[1]} /><stop offset="1" stopColor={ad2[2]} />
        </linearGradient>
        <linearGradient id={`${uid}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity=".0" /><stop offset="1" stopColor="#000" stopOpacity=".55" />
        </linearGradient>
        <linearGradient id={`${uid}-fadeg`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <mask id={`${uid}-fade`} maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill={`url(#${uid}-fadeg)`} /></mask>
        <clipPath id={`${uid}-clip`}><rect x={sx} y={sy} width={sw} height={sh} rx="3" /></clipPath>
        <filter id={`${uid}-glow`} x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="18" /></filter>
      </defs>

      <rect width="320" height="200" fill={`url(#${uid}-sky)`} />

      {kind === "city" && <g>
        {Array.from({ length: 14 }, (_, i) => <circle key={i} cx={(i * 47 + seed % 40) % 320} cy={8 + ((i * 29) % 46)} r={i % 3 ? 0.7 : 1.1} fill="#fff" opacity={0.25 + (i % 4) * 0.12} />)}
        {buildings.map((b, i) => <g key={i}>
          <rect x={b.x} y={170 - b.h} width={b.w} height={b.h + 30} fill="#060914" opacity={0.78 + (i % 3) * 0.07} />
          {Array.from({ length: Math.floor(b.h / 14) }, (_, j) => <rect key={j} x={b.x + 4 + (j % 2) * (b.w / 2 - 2)} y={176 - b.h + j * 12} width="3" height="4" fill="#ffd98a" opacity={(seed >> (i + j)) & 1 ? 0.5 : 0.08} />)}
        </g>)}
      </g>}

      {kind === "indoor" && <g>
        <rect x="0" y="0" width="320" height="26" fill="#05070f" opacity=".6" />
        {Array.from({ length: 9 }, (_, i) => <circle key={i} cx={18 + i * 36} cy="18" r="1.6" fill="#ffe7b0" opacity=".85" />)}
        {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${14 + i * 36} 20 L${2 + i * 36} 150 L${34 + i * 36} 150 L${22 + i * 36} 20Z`} fill="#ffe7b0" opacity=".03" />)}
        <rect x="14" y="26" width="18" height="150" fill="#05070f" opacity=".55" />
        <rect x="288" y="26" width="18" height="150" fill="#05070f" opacity=".55" />
        <rect x="0" y="150" width="320" height="50" fill="#03050b" opacity=".5" />
        <line x1="0" y1="150" x2="320" y2="150" stroke="#fff" strokeOpacity=".08" />
      </g>}

      {kind === "road" && <g>
        {buildings.slice(0, 7).map((b, i) => <rect key={i} x={b.x * 1.5} y={150 - b.h * 0.45} width={b.w} height={b.h} fill="#060914" opacity=".55" />)}
        <rect x={sx + sw / 2 - 3} y={sy + sh} width="6" height={150 - sy - sh} fill="#0a0d18" />
        <path d="M0 150 L320 150 L320 200 L0 200Z" fill="#05070d" />
        <line x1="0" y1="176" x2="320" y2="176" stroke="#fff" strokeOpacity=".25" strokeWidth="1.5" strokeDasharray="14 12" className="ox-road" />
        <line x1="-40" y1="164" x2="360" y2="164" stroke="#ff5a5a" strokeOpacity=".7" strokeWidth="1.6" strokeDasharray="10 70" className="ox-cars" />
        <line x1="-40" y1="188" x2="360" y2="188" stroke="#fff3c4" strokeOpacity=".75" strokeWidth="1.8" strokeDasharray="12 90" className="ox-cars is-back" />
      </g>}

      {kind !== "road" && <g className="ox-walk" fill="#03050b">
        {Array.from({ length: 6 }, (_, i) => {
          const x = (i * 61 + (seed % 37)) % 320;
          const h = 20 + ((seed >> i) & 7);
          return <g key={i} className={i % 2 ? "ox-walk-l" : "ox-walk-r"} style={{ animationDelay: `-${(i * 7 + (seed % 9)) % 24}s` } as CSSProperties}>
            <circle cx={x} cy={190 - h - 3.2} r="3.2" />
            <rect x={x - 4} y={190 - h} width="8" height={h} rx="3.5" />
          </g>;
        })}
      </g>}

      {/* glow the screen throws on its surroundings */}
      <rect x={sx - 6} y={sy - 6} width={sw + 12} height={sh + 12} fill={`url(#${uid}-a)`} filter={`url(#${uid}-glow)`} className="ox-glow" />

      {/* the screen and its playing ads */}
      <rect x={sx - 2.5} y={sy - 2.5} width={sw + 5} height={sh + 5} rx="4" fill="#03040a" />
      <g clipPath={`url(#${uid}-clip)`}>
        <g className="ox-ad ox-ad-1">
          <rect x={sx} y={sy} width={sw} height={sh} fill={`url(#${uid}-a)`} />
          <circle cx={sx + sw * 0.78} cy={sy + sh * 0.42} r={Math.min(sw, sh) * 0.32} fill="#fff" opacity=".22" className="ox-float" />
          <rect x={sx + sw * 0.08} y={sy + sh * 0.56} width={sw * 0.46} height={Math.max(3, sh * 0.1)} rx="2" fill="#fff" opacity=".92" />
          <rect x={sx + sw * 0.08} y={sy + sh * 0.72} width={sw * 0.3} height={Math.max(2, sh * 0.065)} rx="2" fill="#fff" opacity=".6" />
        </g>
        <g className="ox-ad ox-ad-2">
          <rect x={sx} y={sy} width={sw} height={sh} fill={`url(#${uid}-b)`} />
          <rect x={sx + sw * 0.55} y={sy + sh * 0.18} width={sw * 0.34} height={sh * 0.64} rx="4" fill="#fff" opacity=".18" className="ox-float" />
          <rect x={sx + sw * 0.08} y={sy + sh * 0.24} width={sw * 0.38} height={Math.max(3, sh * 0.13)} rx="2" fill="#fff" opacity=".95" />
          <rect x={sx + sw * 0.08} y={sy + sh * 0.46} width={sw * 0.26} height={Math.max(2, sh * 0.07)} rx="2" fill="#fff" opacity=".65" />
          <rect x={sx + sw * 0.08} y={sy + sh * 0.68} width={sw * 0.2} height={Math.max(4, sh * 0.13)} rx={Math.max(2, sh * 0.06)} fill="#0b1020" opacity=".7" />
        </g>
        <g className="ox-ad ox-ad-3">
          <rect x={sx} y={sy} width={sw} height={sh} fill="#0b0f1f" />
          <circle cx={sx + sw / 2} cy={sy + sh / 2} r={Math.min(sw, sh) * 0.62} fill={`url(#${uid}-a)`} opacity=".9" className="ox-spin" />
          <rect x={sx + sw * 0.25} y={sy + sh * 0.44} width={sw * 0.5} height={Math.max(3, sh * 0.12)} rx="2" fill="#fff" />
        </g>
        <g className="ox-sheen"><rect x={sx - sw * 0.7} y={sy - 10} width={sw * 0.35} height={sh + 20} fill="#fff" opacity=".13" transform={`skewX(-18)`} /></g>
      </g>

      {/* reflection on the floor */}
      {kind !== "road" && <rect x={sx} y={sy + sh + 6} width={sw} height={Math.min(sh * 0.7, 194 - sy - sh)} fill={`url(#${uid}-a)`} mask={`url(#${uid}-fade)`} className="ox-reflect" />}
      <rect width="320" height="200" fill={`url(#${uid}-floor)`} />
    </svg>
  );
}

/* ---------- a strip of screens that drifts by ---------- */

export type TickerSite = { id: string; name: string; venue: string; location: string; resolution?: string; orientation?: string; nameAr?: string | null; venueAr?: string | null; locationAr?: string | null };

export function ScreenTicker({ sites, style }: { sites: TickerSite[]; style?: CSSProperties }) {
  if (!sites.length) return null;
  const row = sites.length < 6 ? [...sites, ...sites, ...sites].slice(0, Math.max(6, sites.length)) : sites;
  return (
    <div className="ox-ticker" style={style} aria-label={t("Screens you can book now")}>
      <div className="ox-ticker-track">
        {[...row, ...row].map((site, i) => (
          <a key={`${site.id}-${i}`} className="ox-ticker-card" href={lh("/marketplace")} aria-hidden={i >= row.length} tabIndex={i >= row.length ? -1 : undefined}>
            <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} label={placeName(site.name, site.nameAr)} />
            <span className="ox-ticker-meta">
              <b>{placeName(site.name, site.nameAr)}</b>
              <span><i className="ox-live" aria-hidden /> {placeLine([site.location, site.locationAr], [site.venue, site.venueAr])}</span>
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}

/* ---------- a quiet moving background: soft light, a pixel grid, a few blinking pixels ---------- */

const PIXELS = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 37 + 11) % 100,
  y: (i * 53 + 7) % 100,
  d: `${(i * 0.37) % 4}s`,
  c: i % 3,
}));

/** A layer that sits behind a section's content. Decorative only, so screen readers skip it. */
export function AmbientBackground({ variant = "hero" }: { variant?: "hero" | "band" }) {
  return (
    <div className={`ox-ambient is-${variant}`} aria-hidden="true">
      <span className="ox-amb-blob is-a" />
      <span className="ox-amb-blob is-b" />
      <span className="ox-amb-blob is-c" />
      <span className="ox-amb-grid" />
      <span className="ox-amb-scan" />
      {PIXELS.map((p, i) => (
        <i key={i} className={`ox-amb-pixel is-${p.c}`} style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: p.d } as CSSProperties} />
      ))}
    </div>
  );
}
