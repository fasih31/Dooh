import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { areaFor, itemActive, type SectionArea } from '@/components/admin-sections';
import { siteLang } from '@/lib/site-lang';
import type { Space } from '@/lib/market-client';
import type { PortalId } from '@/lib/workspace-context';

/**
 * Draws the menu of an area (the ORKIVA team's admin, a screen owner's
 * customers) beside any page listed in components/admin-sections.ts. Pages
 * that are not listed are drawn as they always were.
 *
 * Wide screens get a menu down the side, grouped by section; phones get one
 * row of links that scrolls sideways. Logical start/end spacing keeps it
 * right in Arabic.
 */
export function SectionFrame({ space, portal, children }: { space: Space; portal: PortalId | null | undefined; children: ReactNode }) {
  const [location] = useLocation();
  const area = areaFor(space, portal, location);
  if (!area) return <>{children}</>;
  return <div className="mx-auto flex max-w-[1320px] flex-col gap-6 lg:flex-row lg:items-start lg:gap-10" data-testid={`section-shell-${area.id}`}>
    <SectionMenu area={area} location={location} />
    <div className="min-w-0 flex-1">{children}</div>
  </div>;
}

function SectionMenu({ area, location }: { area: SectionArea; location: string }) {
  const ar = siteLang() === 'ar';
  const name = ar ? area.labelAr : area.label;
  const items = area.sections.flatMap((section) => section.items);
  const row = useRef<HTMLElement>(null);
  // The row scrolls sideways on phones: keep the open page's link in view, so the row shows where you are.
  useEffect(() => {
    const current = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = row.current;
    if (!current || !box || box.scrollWidth <= box.clientWidth) return;
    const inView = current.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    if (inView.left >= frame.left && inView.right <= frame.right) return;
    box.scrollLeft += inView.left + inView.width / 2 - (frame.left + frame.width / 2);
  }, [location]);
  return <>
    {/* Phones and narrow windows: one row that scrolls sideways. */}
    <nav ref={row} aria-label={name} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] lg:hidden" data-testid="section-menu-row">
      {items.map((item) => {
        const active = itemActive(location, item);
        return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[14px] font-medium transition ${active ? 'border-foreground/20 bg-foreground text-background' : 'border-border bg-card text-foreground/75 hover:bg-muted'}`}>
          <item.icon size={14} strokeWidth={1.7} aria-hidden /> {ar ? item.labelAr : item.label}
        </Link>;
      })}
    </nav>
    {/* Wide screens: the sections down the side. */}
    <nav aria-label={name} className="sticky top-20 hidden w-[220px] shrink-0 space-y-5 lg:block" data-testid="section-menu">
      <div className="px-3 text-[12px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{name}</div>
      {area.sections.map((section) => <div key={section.id} className="space-y-1" data-testid={`section-${section.id}`}>
        <div className="px-3 text-[13px] font-semibold text-foreground/80">{ar ? section.labelAr : section.label}</div>
        {section.items.map((item) => {
          const active = itemActive(location, item);
          return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined}
            data-testid={`section-link-${item.href.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] transition ${active ? 'bg-muted font-semibold text-foreground' : 'text-foreground/70 hover:bg-muted/60 hover:text-foreground'}`}>
            <item.icon size={15} strokeWidth={1.7} className="shrink-0 opacity-80" aria-hidden />
            <span className="min-w-0 truncate">{ar ? item.labelAr : item.label}</span>
          </Link>;
        })}
      </div>)}
    </nav>
  </>;
}
