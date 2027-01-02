import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Pencil, Search } from 'lucide-react';
import { aed, currencyOf, getBrandRules, listListings, saveBrandRules, saveListing, type BrandRulesView, type ListingRow, type TopicId } from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, quiet, useLoad } from '@/components/app-ui';
import { PageHelp } from '@/components/page-help';
import { ScreenScene } from '@/components/motion';
import { BulkUpload } from '@/pages/market-extras';
import { useWorkspace } from '@/lib/workspace-context';
import { apiUrl } from '@/lib/api-url';
import { placeLine, placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';
import { AddScreen } from '@/components/listings/add-screen';
import { errorText } from '@/components/listings/parts';
import { ScreenEditor, type EditorTab, type SuggestedPrice } from '@/components/listings/screen-editor';
import { screenStatus } from '@/components/listings/status';

/** Your screens: one row per screen, with its price and the one thing to know. Everything else opens beside the list. */

const tones = { good: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', wait: 'bg-amber-500/10 text-amber-600 dark:text-amber-400', bad: 'bg-destructive/10 text-destructive', plain: 'bg-muted text-muted-foreground' };

function StatusPill({ row, onOpen }: { row: ListingRow; onOpen: (tab: EditorTab) => void }) {
  const status = screenStatus(row);
  const look = <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-medium ${tones[status.tone]}`}>{status.text}</span>;
  // What needs something from the owner opens where it is put right.
  return status.tab
    ? <button type="button" className="group inline-flex min-h-[44px] items-center rounded-full text-start sm:min-h-[32px]" onClick={() => onOpen(status.tab!)} data-testid={`listing-status-${row.screenId}`}><span className="rounded-full underline-offset-2 group-hover:underline">{look}</span></button>
    : <span className="inline-flex min-h-[44px] items-center sm:min-h-[32px]" data-testid={`listing-status-${row.screenId}`}>{look}</span>;
}

/** The price, changed right in the row. Only the price is sent, so nothing else about the screen moves. */
function QuickPrice({ row, onSaved, onOpen }: { row: ListingRow; onSaved: () => Promise<unknown> | void; onOpen: () => void }) {
  const uid = useId();
  const listing = row.listing;
  const money = currencyOf(row.country ?? listing?.country ?? 'AE');
  const byViews = listing?.audience?.cpmAed != null;
  const now = byViews ? listing!.audience!.cpmAed! : listing?.dailyAed ?? 0;
  const opener = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState(false);
  const back = useRef(false);
  useEffect(() => { if (!editing && back.current) { back.current = false; opener.current?.focus(); } }, [editing]);
  useEffect(() => { if (!done) return undefined; const timer = window.setTimeout(() => setDone(false), 4000); return () => window.clearTimeout(timer); }, [done]);
  const name = placeName(row.name, row.nameAr);
  if (!listing) return <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-primary hover:underline sm:min-h-[32px]" onClick={onOpen} aria-label={tf('Set a price for {name}', { name })} data-testid={`listing-set-price-${row.screenId}`}>{t('Set a price')}</button>;
  const stop = () => { back.current = true; setEditing(false); setProblem(''); };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(price.replace(/,/g, ''));
    if (!(amount > 0)) { setProblem(t('Type a price above 0.')); return; }
    if (amount === now) { stop(); return; }
    setBusy(true); setProblem('');
    try { await saveListing(row.screenId, byViews ? { cpmAed: amount } : { dailyAed: amount }); await onSaved(); setDone(true); stop(); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  if (!editing) return <span className="inline-flex flex-wrap items-center gap-x-2">
    <button ref={opener} type="button" className="group inline-flex min-h-[44px] items-center gap-1.5 rounded-md text-[14px] tabular-nums sm:min-h-[32px]" onClick={() => { setPrice(String(now)); setDone(false); setEditing(true); }} data-testid={`listing-price-${row.screenId}`}>
      <span className="sr-only">{tf('Change the price of {name}:', { name })} </span>
      <span>{byViews ? tf('{price} per 1000 views', { price: aed(now, money) }) : tf('{price} a day', { price: aed(now, money) })}</span>
      <Pencil size={13} className="text-muted-foreground group-hover:text-foreground" aria-hidden />
    </button>
    {done && <span role="status" className="text-[13px] text-emerald-600 dark:text-emerald-400">{t('Saved.')}</span>}
  </span>;
  return <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void save(event)} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); stop(); } }}>
    <input autoFocus className={`${field} !w-28 tabular-nums`} inputMode="decimal" aria-label={tf(byViews ? 'Price per 1000 views ({currency})' : 'Price per day ({currency})', { currency: money })} aria-describedby={problem ? `${uid}-problem` : undefined} aria-invalid={Boolean(problem) || undefined}
      value={price} onFocus={(event) => event.target.select()} onChange={(event) => setPrice(event.target.value)} data-testid={`listing-price-input-${row.screenId}`} />
    <button className={quiet} disabled={busy} data-testid={`listing-price-save-${row.screenId}`}>{busy ? t('Saving…') : t('Save')}</button>
    <button type="button" className="inline-flex min-h-[44px] items-center px-1 text-[14px] text-muted-foreground hover:text-foreground sm:min-h-[38px]" disabled={busy} onClick={stop}>{t('Cancel')}</button>
    {problem && <p id={`${uid}-problem`} role="alert" className="basis-full text-[13px] text-destructive">{problem}</p>}
  </form>;
}

function ScreenRow({ row, team, onSaved, onOpen }: { row: ListingRow; team: boolean; onSaved: () => Promise<unknown> | void; onOpen: (tab?: EditorTab) => void }) {
  const name = placeName(row.name, row.nameAr);
  const details = row.listing?.details;
  return <li className="flex min-h-[72px] flex-wrap items-center gap-x-3 px-4 py-2 sm:flex-nowrap" data-testid={`listing-${row.screenId}`}>
    <span className="h-12 w-16 shrink-0 overflow-hidden rounded-md bg-muted" aria-hidden>
      {row.photos?.[0] ? <img src={apiUrl(row.photos[0])} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
        : <ScreenScene id={row.screenId} venue={row.venue} resolution={details?.resolution} orientation={details?.orientation ?? undefined} playing={false} />}
    </span>
    <div className="min-w-0 flex-1 basis-0">
      <h2 className="line-clamp-2 break-words text-[14px] font-semibold leading-5 sm:line-clamp-1">{name}</h2>
      <p className="line-clamp-1 text-[13px] text-muted-foreground">{placeLine([row.area, row.areaAr], [row.venue, row.venueAr], ...(team ? [row.owner] : []))}</p>
    </div>
    <div className="order-last flex basis-full flex-wrap items-center justify-between gap-x-3 sm:order-none sm:basis-auto sm:flex-nowrap sm:justify-end">
      <QuickPrice row={row} onSaved={onSaved} onOpen={() => onOpen('price')} />
      <StatusPill row={row} onOpen={onOpen} />
    </div>
    <button type="button" className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-2 text-[14px] font-medium text-primary hover:bg-muted sm:min-h-[38px]" aria-label={tf('Edit {name}', { name })} onClick={() => onOpen()} data-testid={`listing-toggle-${row.screenId}`}>{t('Edit')}</button>
  </li>;
}

/** /listings?edit=<screen> opens that screen, and ?screen=<screen>&day-price=… does so with a suggested price filled in. */
function fromAddress(): { id: string; suggested: SuggestedPrice | null } | null {
  const params = new URLSearchParams(window.location.search);
  const edit = params.get('edit');
  if (edit) return { id: edit, suggested: null };
  const id = params.get('screen');
  const price = Number(params.get('views-price') ?? params.get('day-price'));
  return id && Number.isFinite(price) && price > 0 ? { id, suggested: { by: params.has('day-price') ? 'day' : 'views', price: String(price) } } : null;
}

/** A long list gets a search field. */
const SEARCH_FROM = 9;
type Open = { kind: 'screen'; id: string; tab?: EditorTab; suggested?: SuggestedPrice | null } | { kind: 'add'; round: number } | { kind: 'bulk' } | null;

export function ListingsPage() {
  const data = useLoad(() => listListings().then((r) => r.screens));
  const { session } = useWorkspace();
  const canAdd = session?.portal === 'publisher' || session?.portal === 'compliance';
  const owner = session?.portal === 'publisher';
  // The ORKIVA team opens this page as "Listings" from its menu and sees every owner's screens.
  const team = session?.portal === 'admin';
  const [open, setOpen] = useState<Open>(() => { const asked = fromAddress(); return asked ? { kind: 'screen', ...asked } : null; });
  const [search, setSearch] = useState('');
  // The address is used once, so a refresh later doesn't open the screen again.
  useEffect(() => { if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname); }, []);
  const rows = data.data ?? [];
  const wanted = search.trim().toLowerCase();
  const shown = wanted ? rows.filter((row) => [row.name, row.nameAr, row.area, row.areaAr, row.venue, team ? row.owner : ''].some((text) => text?.toLowerCase().includes(wanted))) : rows;
  const editing = open?.kind === 'screen' ? rows.find((row) => row.screenId === open.id) : undefined;
  const close = () => setOpen(null);

  return <Page testId="listings" title={team ? t('Listings') : t('Your screens')} intro={team ? t("Every owner's screens, their prices and permits.") : undefined}
    actions={<>
      <PageHelp topic="screens" />
      {owner && data.data && <button type="button" className={quiet} onClick={() => setOpen({ kind: 'bulk' })} data-testid="bulk-open">{t('Add many from a file')}</button>}
      {canAdd && rows.length > 0 && <button type="button" className={primary} onClick={() => setOpen({ kind: 'add', round: 0 })} data-testid="add-screen-open">{t('Add a screen')}</button>}
    </>}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : rows.length === 0
      ? <div className={`${card} space-y-4 text-[14px]`}><p>{canAdd ? t('You have no screens yet.') : t('No screens yet.')}</p>{canAdd && <button type="button" className={primary} onClick={() => setOpen({ kind: 'add', round: 0 })} data-testid="add-screen-open">{t('Add a screen')}</button>}</div>
      : <div className="space-y-3">
        {rows.length >= SEARCH_FROM && <div className="relative sm:max-w-[320px]">
          <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" className={`${field} ps-9`} value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t('Search your screens')} placeholder={t('Name or area')} data-testid="listings-search" />
        </div>}
        {shown.length === 0 ? <p role="status" className="text-[14px] text-muted-foreground">{t('No screens match.')}</p>
          : <ul className="divide-y divide-border rounded-xl border border-card-border bg-card">{shown.map((row) => <ScreenRow key={row.screenId} row={row} team={team} onSaved={data.refresh} onOpen={(tab) => setOpen({ kind: 'screen', id: row.screenId, tab })} />)}</ul>}
      </div>}
    {owner && rows.length > 0 && <BrandSafety />}
    {editing && open?.kind === 'screen' && <ScreenEditor key={editing.screenId} row={editing} others={rows} tab={open.tab} suggested={open.suggested} onSaved={() => void data.refresh()} onClose={close} />}
    {open?.kind === 'add' && <AddScreen key={`add-${open.round}`} onAdded={() => void data.refresh()} onOpen={(id) => setOpen({ kind: 'screen', id })} onAgain={() => setOpen({ kind: 'add', round: open.round + 1 })} onClose={close} />}
    {open?.kind === 'bulk' && <BulkUpload onAdded={() => void data.refresh()} onClose={close} />}
  </Page>;
}

/** What the owner won't show on their screens. Brands see it before they send, and can't send past it. */
function BrandSafety() {
  const uid = useId();
  const loaded = useLoad(() => getBrandRules());
  const [topics, setTopics] = useState<TopicId[]>([]);
  const [words, setWords] = useState('');
  const [protectKids, setProtectKids] = useState(true);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const take = (view: BrandRulesView) => { setTopics(view.rules.topics); setWords(view.rules.words.join('\n')); setProtectKids(view.rules.protectKids); };
  useEffect(() => { if (loaded.data) take(loaded.data); }, [loaded.data]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setProblem(''); setSaved('');
    try {
      const view = await saveBrandRules({ topics, words: words.split(/[\n,]+/).map((w) => w.trim()).filter(Boolean), protectKids });
      take(view); setSaved(t('Saved. Brands see these before they send.'));
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const count = topics.length + (words.trim() ? words.split(/[\n,]+/).filter((w) => w.trim()).length : 0);
  return <details className={card} data-testid="brand-safety">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[17px] font-semibold tracking-[-.02em]">{t("What your screens won't show")}</span>
      <span className="text-[14px] text-muted-foreground">{count ? tf('Rules: {n}', { n: count }) : t('No rules yet')}{protectKids ? t(' · kids areas protected') : ''}</span>
    </summary>
    <form className="mt-4 space-y-4" onSubmit={(event) => void save(event)}>
      <p className="text-[14px] text-muted-foreground">{t('These apply to all your screens.')}</p>
      <fieldset>
        <legend className={label}>{t("Topics you don't show")}</legend>
        <div className="grid gap-1 sm:grid-cols-2">{loaded.data.topics.map((topic) => <label key={topic.id} className="flex min-h-[44px] items-center gap-2 text-[14px]">
          <input type="checkbox" checked={topics.includes(topic.id)} onChange={() => setTopics(topics.includes(topic.id) ? topics.filter((t) => t !== topic.id) : [...topics, topic.id])} data-testid={`topic-${topic.id}`} /> {topic.label}
        </label>)}</div>
      </fieldset>
      <div>
        <span id={`${uid}-brand-words`} className={label}>{t("Brands or words you don't accept")}</span>
        <textarea aria-labelledby={`${uid}-brand-words`} className={field} rows={3} value={words} onChange={(e) => setWords(e.target.value)} maxLength={2200} placeholder={t("One per line, e.g. a tenant's competitors")} data-testid="input-brand-words" />
        <p className="mt-1 text-[13px] text-muted-foreground">{t('Up to 50. Whole words only, so "Centre" doesn\'t stop "Centrepoint".')}</p>
      </div>
      <label className="flex min-h-[44px] items-start gap-2 text-[14px]"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={protectKids} onChange={(e) => setProtectKids(e.target.checked)} data-testid="check-protect-kids" />
        <span>{t("Keep products that can't be advertised to children off screens near schools and kids areas")}<span className="block text-[13px] text-muted-foreground">{tf('Uses the "Nearby" places on each screen. Covers {topics}.', { topics: loaded.data.topics.filter((topic) => topic.kids).map((topic) => (siteLang() === 'ar' ? t(topic.label) : topic.label.toLowerCase())).join(siteLang() === 'ar' ? '، ' : ', ') })}</span></span>
      </label>
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-brand-rules">{t('Save rules')}</button>
    </form>
  </details>;
}
