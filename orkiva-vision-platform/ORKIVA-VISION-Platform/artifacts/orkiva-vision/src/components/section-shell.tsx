import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'wouter';
import { Check, ChevronDown, X } from 'lucide-react';
import { areaFor, itemActive, type SectionArea, type SectionItem } from '@/components/admin-sections';
import { siteLang, t } from '@/lib/site-lang';
import type { Space } from '@/lib/market-client';
import type { PortalId } from '@/lib/workspace-context';

/**
 * Draws the menu of an area (the ORKIVA team's admin, a screen owner's
 * customers) beside any page listed in components/admin-sections.ts. Pages
 * that are not listed are drawn as they always were.
 *
 * Very wide screens get a menu down the side, grouped by section. Everything
 * narrower, where a second menu would squeeze the page, gets one button naming the page you are on; it opens a sheet with
 * every page, grouped, the open page marked. An area with only a few pages
 * (a screen owner's customers) keeps one short row of links instead.
 * Logical start/end spacing keeps it right in Arabic.
 */
export function SectionFrame({ space, portal, children }: { space: Space; portal: PortalId | null | undefined; children: ReactNode }) {
  const [location] = useLocation();
  const area = areaFor(space, portal, location);
  if (!area) return <>{children}</>;
  return <div className="mx-auto flex max-w-[1320px] flex-col gap-6 2xl:flex-row 2xl:items-start 2xl:gap-10" data-testid={`section-shell-${area.id}`}>
    <SectionMenu area={area} location={location} />
    <div className="min-w-0 flex-1">{children}</div>
  </div>;
}

/** More pages than fit in one row on a phone: they open from a button instead. */
const ROW_LIMIT = 4;
const linkId = (item: SectionItem) => `section-link-${item.href.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`;

function SectionMenu({ area, location }: { area: SectionArea; location: string }) {
  const ar = siteLang() === 'ar';
  const name = ar ? area.labelAr : area.label;
  const items = area.sections.flatMap((section) => section.items);
  return <>
    {/* Phones and narrow windows. */}
    {items.length > ROW_LIMIT ? <SectionSheet area={area} location={location} /> : <SectionRow name={name} items={items} location={location} />}
    {/* Wide screens: the sections down the side. */}
    {/* Taller than a short window: it scrolls on its own, so the last group stays in reach while the page scrolls. */}
    <nav aria-label={name} className="sticky top-20 hidden max-h-[calc(100dvh-6rem)] w-[220px] shrink-0 space-y-4 overflow-y-auto overscroll-contain pb-2 [scrollbar-width:thin] 2xl:block" data-testid="section-menu">
      <div className="px-3 text-[12px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{name}</div>
      {area.sections.map((section) => <div key={section.id} className="space-y-0.5" data-testid={`section-${section.id}`}>
        {!section.top && <div className="px-3 pb-0.5 text-[13px] font-semibold text-foreground/80">{ar ? section.labelAr : section.label}</div>}
        {section.items.map((item) => {
          const active = itemActive(location, item);
          return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} data-testid={linkId(item)}
            className={`flex min-h-[36px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-[14px] transition ${active ? 'bg-muted font-semibold text-foreground' : 'text-foreground/70 hover:bg-muted/60 hover:text-foreground'}`}>
            <item.icon size={15} strokeWidth={1.7} className="shrink-0 opacity-80" aria-hidden />
            <span className="min-w-0 truncate">{ar ? item.labelAr : item.label}</span>
          </Link>;
        })}
      </div>)}
    </nav>
  </>;
}

/** A few pages: one row of links that scrolls sideways if it has to, keeping the open page in view. */
function SectionRow({ name, items, location }: { name: string; items: SectionItem[]; location: string }) {
  const ar = siteLang() === 'ar';
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = row.current;
    if (!current || !box || box.scrollWidth <= box.clientWidth) return;
    const inView = current.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    if (inView.left >= frame.left && inView.right <= frame.right) return;
    box.scrollLeft += inView.left + inView.width / 2 - (frame.left + frame.width / 2);
  }, [location]);
  return <nav ref={row} aria-label={name} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] 2xl:hidden" data-testid="section-menu-row">
    {items.map((item) => {
      const active = itemActive(location, item);
      return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
        className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[14px] font-medium transition ${active ? 'border-foreground/20 bg-foreground text-background' : 'border-border bg-card text-foreground/75 hover:bg-muted'}`}>
        <item.icon size={14} strokeWidth={1.7} aria-hidden /> {ar ? item.labelAr : item.label}
      </Link>;
    })}
  </nav>;
}

/**
 * Many pages: one button that names the page you are on and its group, and opens a sheet
 * listing every page under its group. Closes with the close button, Escape, a tap outside,
 * or by picking a page; focus goes back to the button.
 */
function SectionSheet({ area, location }: { area: SectionArea; location: string }) {
  const ar = siteLang() === 'ar';
  const name = ar ? area.labelAr : area.label;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const group = area.sections.find((section) => section.items.some((item) => itemActive(location, item)));
  const current = group?.items.find((item) => itemActive(location, item));
  // A page picked in the sheet closes it.
  useEffect(() => { setOpen(false); }, [location]);
  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      // Keep the keyboard inside the sheet while it is open.
      const stops = [...panel.current.querySelectorAll<HTMLElement>('a[href], button')];
      if (!stops.length) return;
      const first = stops[0]!; const last = stops[stops.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = before;
      opener.current?.focus({ preventScroll: true });
    };
  }, [open]);
  const Icon = current?.icon;
  return <div className="2xl:hidden" data-testid="section-menu-compact">
    <button ref={opener} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}
      className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-2 text-start shadow-sm transition hover:bg-muted/60"
      data-testid="button-section-menu">
      {/* The page's icon only where there is room for it beside a long name. */}
      {Icon && <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-foreground min-[400px]:grid"><Icon size={16} strokeWidth={1.7} aria-hidden /></span>}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13px] leading-5 text-muted-foreground">{group && !group.top ? `${name} · ${ar ? group.labelAr : group.label}` : name}</span>
        <span className="block break-words text-[16px] font-semibold leading-6 text-foreground">{current ? (ar ? current.labelAr : current.label) : name}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[14px] font-semibold text-primary">{t('All pages')} <ChevronDown size={16} aria-hidden /></span>
    </button>
    {open && createPortal(
      <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/35 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }} data-testid="section-sheet-backdrop">
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} dir={ar ? 'rtl' : 'ltr'}
          className="ox-fade flex max-h-[85dvh] w-full flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-xl outline-none sm:max-w-[560px] sm:rounded-2xl"
          data-testid="section-sheet">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
            <h2 id={titleId} className="text-[17px] font-semibold tracking-[-.02em]">{name}</h2>
            <button type="button" onClick={() => setOpen(false)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close menu')} data-testid="button-section-sheet-close"><X size={18} aria-hidden /></button>
          </div>
          <nav aria-label={name} className="overflow-y-auto overscroll-contain px-3 pb-[calc(16px+env(safe-area-inset-bottom))] pt-2">
            {area.sections.map((section) => <div key={section.id} className={section.top ? 'pb-1' : 'pt-3'} data-testid={`section-sheet-${section.id}`}>
              {!section.top && <div className="px-2 pb-1 text-[13px] font-semibold uppercase tracking-[.06em] text-muted-foreground">{ar ? section.labelAr : section.label}</div>}
              <ul className="grid gap-0.5 sm:grid-cols-2 sm:gap-1">
                {section.items.map((item) => {
                  const active = itemActive(location, item);
                  return <li key={item.href}>
                    <Link href={item.href} aria-current={active ? 'page' : undefined} onClick={() => setOpen(false)} data-testid={`sheet-${linkId(item)}`}
                      className={`flex min-h-[48px] items-center gap-3 rounded-lg px-2.5 py-2 text-[15px] transition ${active ? 'bg-muted font-semibold text-foreground' : 'text-foreground/85 hover:bg-muted/60'}`}>
                      <item.icon size={17} strokeWidth={1.7} className="shrink-0 opacity-80" aria-hidden />
                      <span className="min-w-0 flex-1">{ar ? item.labelAr : item.label}</span>
                      {active && <Check size={16} className="shrink-0 text-primary" aria-label={t('You are here')} />}
                    </Link>
                  </li>;
                })}
              </ul>
            </div>)}
          </nav>
        </div>
      </div>,
      document.body,
    )}
  </div>;
}
