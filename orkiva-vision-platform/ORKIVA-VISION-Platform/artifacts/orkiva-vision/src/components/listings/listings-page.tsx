import { useEffect, useId, useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { aed, currencyOf, getBrandRules, listListings, saveBrandRules, type BrandRulesView, type ListingRow, type TopicId } from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { PageHelp } from '@/components/page-help';
import { Empty, MainAction, mainButton, Row, Rows, SearchBox, Thumb } from '@/components/rows';
import { placeKind, THINGS } from '@/lib/kinds';
import { listSep } from '@/lib/counted';
import { BulkUpload } from '@/pages/market-extras';
import { useWorkspace } from '@/lib/workspace-context';
import { apiUrl } from '@/lib/api-url';
import { placeLine, placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';
import { AddScreen } from '@/components/listings/add-screen';
import { errorText } from '@/components/listings/parts';
import { ScreenEditor, type EditorTab, type SuggestedPrice } from '@/components/listings/screen-editor';
import { needsOwner, screenStatus, slotsFree } from '@/components/listings/status';

/** Your screens: what needs the owner first, then the rest, one row each. A row opens everything about its screen. */

const tones = { good: 'text-emerald-700 dark:text-emerald-400', wait: 'text-amber-700 dark:text-amber-400', bad: 'text-destructive', plain: 'text-muted-foreground' };

function ScreenRow({ row, team, photos, onOpen }: { row: ListingRow; team: boolean; /** Some screens in the list have a photo, so every picture takes the same width. */ photos: boolean; onOpen: (tab?: EditorTab) => void }) {
  const status = screenStatus(row);
  const listing = row.listing;
  const money = currencyOf(row.country ?? listing?.country ?? 'AE');
  const byViews = listing?.audience?.cpmAed != null;
  const price = !listing ? '' : byViews ? tf('{price} per 1000 views', { price: aed(listing.audience!.cpmAed!, money) }) : tf('{price} a day', { price: aed(listing.dailyAed, money) });
  const free = slotsFree(row);
  const picture = <Thumb src={row.photos?.[0] ? apiUrl(row.photos[0]) : null} kind={placeKind(row.venue, listing?.details?.building, row.name)} />;
  return <Row testId={`listing-${row.screenId}`} opens="dialog" onClick={() => onOpen(status.tab)}
    lead={photos ? <span className="grid w-16 shrink-0 place-items-center">{picture}</span> : picture}
    title={placeName(row.name, row.nameAr)}
    line={<>
      <span className="line-clamp-2">{placeLine([row.area, row.areaAr], [row.venue, row.venueAr], ...(team ? [row.owner] : []))}</span>
      <span className={`mt-0.5 block font-medium ${tones[status.tone]}`} data-testid={`listing-status-${row.screenId}`}>{status.text}{free && <span className="font-normal text-muted-foreground">{listSep()}{free}</span>}</span>
      {price && <span className="mt-0.5 block tabular-nums text-foreground sm:hidden">{price}</span>}
    </>}
    end={price ? <span className="hidden text-[15px] tabular-nums sm:block" data-testid={`listing-price-${row.screenId}`}>{price}</span> : undefined} />;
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

/** A long list gets a search field, and shows its first part until someone asks for the rest. */
const SEARCH_FROM = 9;
const FIRST_SCREENS = 20;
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
  const [all, setAll] = useState(false);
  // The address is used once, so a refresh later doesn't open the screen again.
  useEffect(() => { if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname); }, []);
  const rows = data.data ?? [];
  const wanted = search.trim().toLowerCase();
  const found = wanted ? rows.filter((row) => [row.name, row.nameAr, row.area, row.areaAr, row.venue, row.venueAr, team ? row.owner : ''].some((text) => text?.toLowerCase().includes(wanted))) : rows;
  const needs = found.filter(needsOwner);
  const rest = found.filter((row) => !needsOwner(row));
  const photos = rows.some((row) => row.photos?.[0]);
  const editing = open?.kind === 'screen' ? rows.find((row) => row.screenId === open.id) : undefined;
  const close = () => setOpen(null);
  const add = () => setOpen({ kind: 'add', round: 0 });
  const list = (shown: ListingRow[]) => <Rows>{(all || wanted ? shown : shown.slice(0, FIRST_SCREENS)).map((row) => <ScreenRow key={row.screenId} row={row} team={team} photos={photos} onOpen={(tab) => setOpen({ kind: 'screen', id: row.screenId, tab })} />)}</Rows>;
  const long = Math.max(needs.length, rest.length) > FIRST_SCREENS;

  return <Page testId="listings" title={team ? t('Listings') : t('Your screens')} intro={team ? t("Every owner's screens, their prices and permits.") : undefined}
    actions={<>
      <PageHelp topic="screens" />
      {owner && data.data && <button type="button" className={quiet} onClick={() => setOpen({ kind: 'bulk' })} data-testid="bulk-open">{t('Add many from a file')}</button>}
      {canAdd && rows.length > 0 && <button type="button" className={`${primary} max-sm:hidden`} onClick={add} data-testid="add-screen-open">{t('Add a screen')}</button>}
    </>}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : rows.length === 0
      ? <Empty kind={THINGS.screen} title={canAdd ? t('You have no screens yet.') : t('No screens yet.')} line={canAdd ? t('Add the first one: where it stands, its price and its permit.') : undefined}>{canAdd && <button type="button" className={mainButton} onClick={add} data-testid="add-screen-open">{t('Add a screen')}</button>}</Empty>
      : <>
        {rows.length >= SEARCH_FROM && <SearchBox label={t('Find a screen')} value={search} onChange={setSearch} found={tf('Screens found: {n}', { n: found.length })} testId="listings-search" />}
        {found.length === 0 && <p className="text-[15px] text-muted-foreground">{t('No screen matches. Try its name, its area or a shorter word.')}</p>}
        {needs.length > 0 && <Section title={team ? t('Needs attention') : t('Needs you')} testId="screens-need-you">{list(needs)}</Section>}
        {rest.length > 0 && (needs.length > 0 ? <Section title={t('Other screens')} testId="screens-ready">{list(rest)}</Section> : list(rest))}
        {long && !wanted && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-screens">{all ? t('Show fewer') : tf('Show all {n}', { n: rows.length })}</button>}
      </>}
    {owner && rows.length > 0 && <BrandSafety />}
    {canAdd && rows.length > 0 && <MainAction><button type="button" className={`${mainButton} sm:hidden`} onClick={add} data-testid="add-screen-open-phone">{t('Add a screen')}</button></MainAction>}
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
  return <details className={`group ${card}`} data-testid="brand-safety">
    <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="text-[16px] font-semibold">{t("What your screens won't show")}</span>
        <span className="text-[15px] text-muted-foreground">{count ? tf('Rules: {n}', { n: count }) : t('No rules yet')}{protectKids ? t(' · kids areas protected') : ''}</span>
      </span>
      <ChevronDown size={18} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
    </summary>
    <form className="mt-4 space-y-4" onSubmit={(event) => void save(event)}>
      <p className="text-[15px] text-muted-foreground">{t('These apply to all your screens.')}</p>
      <fieldset>
        <legend className={label}>{t("Topics you don't show")}</legend>
        <div className="grid gap-1 sm:grid-cols-2">{loaded.data.topics.map((topic) => <label key={topic.id} className="flex min-h-[44px] items-center gap-2 text-[15px]">
          <input type="checkbox" checked={topics.includes(topic.id)} onChange={() => setTopics(topics.includes(topic.id) ? topics.filter((t) => t !== topic.id) : [...topics, topic.id])} data-testid={`topic-${topic.id}`} /> {topic.label}
        </label>)}</div>
      </fieldset>
      <div>
        <span id={`${uid}-brand-words`} className={label}>{t("Brands or words you don't accept")}</span>
        <textarea aria-labelledby={`${uid}-brand-words`} className={field} rows={3} value={words} onChange={(e) => setWords(e.target.value)} maxLength={2200} placeholder={t("One per line, e.g. a tenant's competitors")} data-testid="input-brand-words" />
        <p className="mt-1 text-[13px] text-muted-foreground">{t('Up to 50. Whole words only, so "Centre" doesn\'t stop "Centrepoint".')}</p>
      </div>
      <label className="flex min-h-[44px] items-start gap-2 text-[15px]"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={protectKids} onChange={(e) => setProtectKids(e.target.checked)} data-testid="check-protect-kids" />
        <span>{t("Keep products that can't be advertised to children off screens near schools and kids areas")}<span className="block text-[13px] text-muted-foreground">{tf('Uses the "Nearby" places on each screen. Covers {topics}.', { topics: loaded.data.topics.filter((topic) => topic.kids).map((topic) => (siteLang() === 'ar' ? t(topic.label) : topic.label.toLowerCase())).join(siteLang() === 'ar' ? '، ' : ', ') })}</span></span>
      </label>
      <Problem text={problem} />
      {saved && <p className="text-[15px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-brand-rules">{t('Save rules')}</button>
    </form>
  </details>;
}
