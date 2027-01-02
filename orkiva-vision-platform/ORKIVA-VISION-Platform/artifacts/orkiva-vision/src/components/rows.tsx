import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { useDialog } from '@/lib/use-dialog';
import type { Kind } from '@/lib/kinds';
import { t } from '@/lib/site-lang';

/**
 * How every list and choice looks: a picture first, then the name in strong text, then one short grey line. A whole
 * row opens its thing. Choices fold into one row that says what is chosen, and open in a sheet.
 */

/** The coloured square with a kind's picture. Always beside the kind's or the thing's name, so it says nothing by itself. */
export function Tile({ kind, size = 44 }: { kind: Kind; size?: 36 | 44 }) {
  const Icon = kind.icon;
  return <span aria-hidden className={`grid shrink-0 place-items-center text-white ${size === 44 ? 'h-11 w-11 rounded-xl' : 'h-9 w-9 rounded-[10px]'}`} style={{ backgroundColor: kind.color }}><Icon size={size === 44 ? 22 : 18} strokeWidth={1.9} /></span>;
}

/** A number in a quiet square, for things that go in order. */
export function NumberTile({ n }: { n: number }) {
  return <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-[16px] font-semibold tabular-nums text-accent">{n}</span>;
}

/** A small photo or ad picture at the start of a row; the kind's own picture when there is none or it can't load. */
export function Thumb({ src, kind }: { src?: string | null; kind: Kind }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return src && !broken ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-12 w-16 shrink-0 rounded-lg bg-muted object-cover" /> : <Tile kind={kind} />;
}

/** One card of rows with a thin line between them. */
export function Rows({ children, testId, label }: { children: ReactNode; testId?: string; label?: string }) {
  return <ul aria-label={label} data-testid={testId} className="divide-y divide-border overflow-hidden rounded-xl border border-card-border bg-card">{children}</ul>;
}

const rowBox = 'flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-start';
const rowOpens = 'transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

/**
 * One row. With `href` or `onClick` the whole row opens the thing and shows an arrow. `end` is the one figure or state
 * that matters here. `below` holds what can't be inside a link: a button for this row alone.
 */
export function Row({ lead, title, line, end, href, onClick, below, testId, current, id, opens }: {
  lead?: ReactNode; title: ReactNode; line?: ReactNode; end?: ReactNode; href?: string; onClick?: () => void; below?: ReactNode; testId?: string; current?: boolean; id?: string;
  /** It opens something over the page: said to screen readers. */
  opens?: 'dialog';
}) {
  const inside = <>
    {lead}
    <span className={`min-w-0 flex-1 ${end ? 'max-[359px]:basis-[120px]' : ''}`}>
      <span className="block text-[16px] font-semibold leading-[1.35] tracking-[-.01em] [overflow-wrap:anywhere]">{title}</span>
      {line && <span className="mt-0.5 block text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{line}</span>}
    </span>
    {/* On the smallest phones the figure goes under the name, so neither is squeezed. */}
    {end && <span className="flex max-w-[46%] shrink-0 flex-col items-end gap-1 text-end text-[14px] max-[359px]:order-last max-[359px]:max-w-full max-[359px]:basis-full max-[359px]:items-start max-[359px]:text-start">{end}</span>}
    {(href || onClick) && <ChevronRight size={18} aria-hidden className="shrink-0 text-muted-foreground rtl:-scale-x-100" />}
  </>;
  const look = `${rowBox} ${end ? 'max-[359px]:flex-wrap max-[359px]:gap-y-1' : ''} ${current ? 'bg-muted' : ''}`;
  return <li id={id} className="scroll-mt-24" data-testid={href || onClick ? undefined : testId}>
    {href ? <Link href={href} className={`${look} ${rowOpens}`} aria-current={current ? 'true' : undefined} data-testid={testId}>{inside}</Link>
      : onClick ? <button type="button" onClick={onClick} className={`${look} ${rowOpens}`} aria-haspopup={opens} aria-current={current ? 'true' : undefined} data-testid={testId}>{inside}</button>
        : <div className={look}>{inside}</div>}
    {below && <div className="px-4 pb-4">{below}</div>}
  </li>;
}

/** The one main button on a screen: tall, and the full width of a phone. */
export const mainButton = 'inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-[16px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:!bg-muted disabled:!text-muted-foreground disabled:hover:opacity-100 sm:w-auto sm:min-w-[200px]';

/**
 * Keeps the page's main button in the thumb's reach on a phone while the page scrolls. On a computer it stays where it is.
 * While it can't be pressed yet it stays in its place too, so nothing covers the fields that still need filling in.
 */
export function MainAction({ children }: { children: ReactNode }) {
  return <div data-main-action className="max-sm:[&:not(:has(>:disabled))]:sticky max-sm:bottom-[calc(76px+env(safe-area-inset-bottom))] max-sm:z-20 max-sm:rounded-xl max-sm:[&:not(:has(>:disabled))]:shadow-[0_6px_24px_rgb(0_0_0/.18)]">{children}</div>;
}

/** Looks through everything in a list. `found` says how many it found, once something is typed. */
export function SearchBox({ label, value, onChange, found, testId }: { label: string; value: string; onChange: (value: string) => void; found?: string; testId?: string }) {
  const id = useId();
  return <div role="search">
    <div className="relative">
      <Search size={19} aria-hidden className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <input id={id} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" value={value} placeholder={label} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && value) { event.preventDefault(); onChange(''); } }} data-testid={testId}
        className="h-12 w-full min-w-0 rounded-xl border border-input bg-card pe-12 ps-12 text-[16px] outline-none placeholder:text-muted-foreground focus:border-ring focus-visible:ring-2 focus-visible:ring-ring" />
      {value && <button type="button" onClick={() => { onChange(''); document.getElementById(id)?.focus(); }} className="absolute end-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:text-foreground" aria-label={t('Clear search')}><X size={18} aria-hidden /></button>}
    </div>
    <p role="status" className={found && value ? 'mt-2 text-[14px] text-muted-foreground' : 'sr-only'}>{value ? found : ''}</p>
  </div>;
}

/** What is chosen now, in one row, with the word Change. It opens the sheet with all the choices. */
export function ChosenRow({ kind, title, line, onChange, testId, change }: { kind?: Kind; title: ReactNode; line?: ReactNode; onChange: () => void; testId?: string; change?: string }) {
  return <button type="button" onClick={onChange} aria-haspopup="dialog" data-testid={testId} className="flex min-h-[68px] w-full items-center gap-3 rounded-xl border border-input bg-card px-4 py-3 text-start transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    {kind && <Tile kind={kind} />}
    <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold leading-[1.35] [overflow-wrap:anywhere]">{title}</span>{line && <span className="mt-0.5 block text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{line}</span>}</span>
    <span className="inline-flex shrink-0 items-center gap-1 text-[15px] font-semibold text-accent">{change ?? t('Change')}<ChevronDown size={18} aria-hidden /></span>
  </button>;
}

/** Where a sheet is drawn: over the page, or over the panel that is open, which covers everything else. */
const sheetHost = (): Element => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;

/** All the choices at once: from the bottom of a phone, in the middle of a computer. Esc, the cross and a press outside close it. */
export function Sheet({ title, onClose, children, footer, testId }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; testId?: string }) {
  const uid = useId();
  const [host] = useState(sheetHost);
  const panel = useDialog<HTMLDivElement>(true, onClose);
  return createPortal(<div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={`${uid}-title`} data-testid={testId}
      className="flex max-h-[88dvh] w-full flex-col rounded-t-2xl bg-popover text-popover-foreground shadow-xl outline-none motion-safe:animate-in motion-safe:slide-in-from-bottom-6 motion-safe:fade-in motion-safe:duration-150 sm:max-w-[560px] sm:rounded-2xl">
      <div className="flex shrink-0 items-center justify-between gap-4 px-4 pb-1 pt-4 sm:px-6 sm:pt-5">
        <h2 id={`${uid}-title`} className="min-w-0 break-words text-[20px] font-semibold leading-7 tracking-[-.02em]">{title}</h2>
        <button type="button" onClick={onClose} className="-me-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close')}><X size={20} aria-hidden /></button>
      </div>
      <div className={`relative min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pt-3 sm:px-6 ${footer ? 'pb-4' : 'pb-[max(20px,env(safe-area-inset-bottom))]'}`}>{children}</div>
      {footer && <div className="shrink-0 border-t border-border px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 sm:px-6">{footer}</div>}
    </div>
  </div>, host);
}

/** A group of choices in a sheet, each with its picture and name. One can be chosen, or several with `many`. */
export function ChoiceGrid<T extends string>({ name, options, chosen, onPick, many, testId, style }: {
  name: string; options: ReadonlyArray<{ id: T; text: string; kind?: Kind; line?: string }>; chosen: T | readonly T[] | null; onPick: (id: T) => void; many?: boolean; testId?: string; style?: CSSProperties;
}) {
  const on = (id: T) => (Array.isArray(chosen) ? (chosen as readonly T[]).includes(id) : chosen === id);
  return <fieldset className="min-w-0" data-testid={testId} style={style}>
    <legend className="mb-2 text-[14px] font-medium text-muted-foreground">{name}</legend>
    <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
      {options.map((option) => <button key={option.id} type="button" aria-pressed={on(option.id)} onClick={() => onPick(option.id)} data-many={many || undefined} data-testid={testId ? `${testId}-${option.id}` : undefined}
        className={`flex min-h-[60px] min-w-0 items-center gap-3 rounded-xl border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on(option.id) ? 'border-accent bg-accent/10 ring-1 ring-accent' : 'border-border hover:bg-muted/60'}`}>
        {option.kind && <Tile kind={option.kind} size={36} />}
        <span className="min-w-0"><span className="block text-[15px] font-semibold leading-5 [overflow-wrap:anywhere]">{option.text}</span>{option.line && <span className="block text-[13px] leading-5 text-muted-foreground">{option.line}</span>}</span>
      </button>)}
    </div>
  </fieldset>;
}

/** Nothing to show yet: a picture, one line that says so, and the one next step. */
export function Empty({ kind, title, line, children, testId }: { kind: Kind; title: string; line?: string; children?: ReactNode; testId?: string }) {
  return <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-6 py-10 text-center" data-testid={testId}>
    <Tile kind={kind} />
    <p className="mt-4 text-[17px] font-semibold leading-6">{title}</p>
    {line && <p className="mt-1 max-w-sm text-[15px] leading-6 text-muted-foreground">{line}</p>}
    {children && <div className="mt-5 flex w-full flex-wrap justify-center gap-2">{children}</div>}
  </div>;
}
