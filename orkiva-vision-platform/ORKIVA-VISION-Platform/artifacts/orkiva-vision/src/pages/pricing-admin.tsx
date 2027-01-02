import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, Plus, Tag, Trash2, Type } from 'lucide-react';
import { danger, field, h2Class, label, Loading, Problem, quiet, Section, Segmented, useLoad } from '@/components/app-ui';
import { Detail, Details } from '@/components/detail-lines';
import { Empty, MainAction, mainButton, NumberTile, Row, Rows, Sheet, Tile } from '@/components/rows';
import { THINGS, type Kind } from '@/lib/kinds';
import { when } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { fillRates, isInternalPath, type Bilingual, type PricingCard, type PricingFaq, type PricingPageContent, type PricingRates } from '@/lib/pricing-content';
import { DEAL_STATUSES, listDealRequests, loadPricingPage, savePricingPage, updateDealRequest, type DealRequestRow, type DealStatus, type PricingLimits } from '@/lib/pricing-client';

/**
 * Admin, for the ORKIVA team: the public pricing page (/pricing) and the
 * custom deal requests sent from it. The page can
 * show the commission rates with {brandPercent} and {ownerPercent}.
 * The page's parts are rows that say how each reads now; a part opens in a sheet, and nothing goes live before Save.
 */

const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));
type Draft = Omit<PricingPageContent, 'updatedBy'>;
const blank = (): Bilingual => ({ en: '', ar: '' });
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const toDraft = (page: PricingPageContent): Draft => copy({ hero: page.hero, cards: [...page.cards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), faq: page.faq });
const move = <T,>(rows: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row!);
  return next;
};

/** One text in English and Arabic, side by side. Arabic may stay empty: the site then shows the English. */
function BiField({ name, value, max, onChange, long, testId }: { name: string; value: Bilingual; max: number; onChange: (next: Bilingual) => void; long?: boolean; testId?: string }) {
  const Input = long ? 'textarea' : 'input';
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
    <label className="block"><span className={label}>{tf('{name} (English)', { name })}</span>
      <Input className={field} value={value.en} maxLength={max} rows={long ? 3 : undefined} onChange={(e) => onChange({ ...value, en: e.target.value })} data-testid={testId ? `${testId}-en` : undefined} />
    </label>
    <label className="block"><span className={label}>{tf('{name} (Arabic, optional)', { name })}</span>
      <Input className={field} dir="rtl" lang="ar" value={value.ar} maxLength={max} rows={long ? 3 : undefined} onChange={(e) => onChange({ ...value, ar: e.target.value })} data-testid={testId ? `${testId}-ar` : undefined} />
    </label>
  </div>;
}

function IconButton({ title, onClick, disabled, children, testId }: { title: string; onClick: () => void; disabled?: boolean; children: ReactNode; testId?: string }) {
  return <button type="button" className={`${quiet} px-2.5`} title={title} aria-label={title} onClick={onClick} disabled={disabled} data-testid={testId}>{children}</button>;
}

/** A small look at the page as it will read, in English or Arabic, with today's rates filled in. */
function Preview({ draft, rates }: { draft: Draft; rates: PricingRates }) {
  const [lang, setLang] = useState<'en' | 'ar'>('en');
  const say = (text: Bilingual) => fillRates(lang === 'ar' ? text.ar.trim() || text.en : text.en, rates);
  const shown = draft.cards.filter((row) => row.visible !== false);
  return <div className="space-y-4" data-testid="pricing-preview">
    <Segmented<'en' | 'ar'> name={t('Preview language')} value={lang} options={[['en', t('English')], ['ar', t('Arabic')]]} onChange={setLang} />
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="space-y-3">
      <div className="text-center"><div className="text-[20px] font-semibold">{say(draft.hero.title)} <em>{say(draft.hero.accent)}</em></div><div className="text-[15px] text-muted-foreground">{say(draft.hero.lead)}</div></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {shown.map((row) => <div key={row.id} className={`rounded-lg p-4 ${row.featured ? 'bg-primary/10' : 'bg-muted/50'}`}>
          <div className="text-[14px] font-medium text-muted-foreground">{say(row.audience)}</div>
          <div className="text-[18px] font-semibold">{say(row.price)}</div>
          <div className="text-[14px] text-muted-foreground">{say(row.note)}</div>
          <ul className="mt-2 list-disc ps-4 text-[14px]">{row.points.map((point, n) => <li key={n}>{say(point)}</li>)}</ul>
          {row.buttonText.en && <div className="mt-2 text-[14px] font-semibold text-primary">{say(row.buttonText)} <span className="font-normal text-muted-foreground">{row.buttonLink}</span></div>}
        </div>)}
      </div>
      {shown.length === 0 && <p className="text-[14px] text-muted-foreground">{t('No cards are shown.')}</p>}
    </div>
  </div>;
}

function CardEditor({ row, index, count, limits, onChange, onMove, onRemove }: {
  row: PricingCard; index: number; count: number; limits: PricingLimits;
  onChange: (next: PricingCard) => void; onMove: (to: number) => void; onRemove: () => void;
}) {
  const set = (part: Partial<PricingCard>) => onChange({ ...row, ...part });
  const badLink = row.buttonLink !== '' && !isInternalPath(row.buttonLink);
  const hidden = row.visible === false;
  return <div className="space-y-6" data-testid={`pricing-card-${index}`}>
    <div className="space-y-4">
      <BiField name={t('Who it is for')} value={row.audience} max={limits.audience} onChange={(audience) => set({ audience })} testId={`card-${index}-audience`} />
      <BiField name={t('Price')} value={row.price} max={limits.price} onChange={(price) => set({ price })} testId={`card-${index}-price`} />
      <BiField name={t('Note under the price')} value={row.note} max={limits.note} onChange={(note) => set({ note })} />
      <div className="space-y-2">
        <span className={label}>{tf('Points (up to {n})', { n: limits.points })}</span>
        {row.points.map((point, n) => <div key={n} className="flex items-start gap-2">
          <div className="flex-1"><BiField name={tf('Point {n}', { n: n + 1 })} value={point} max={limits.point} onChange={(next) => set({ points: row.points.map((p, i) => (i === n ? next : p)) })} /></div>
          <div className="pt-6"><IconButton title={t('Remove point')} onClick={() => set({ points: row.points.filter((_, i) => i !== n) })}><Trash2 size={16} aria-hidden /></IconButton></div>
        </div>)}
        {row.points.length < limits.points && <button type="button" className={quiet} onClick={() => set({ points: [...row.points, blank()] })}><Plus size={16} aria-hidden /> {t('Add point')}</button>}
      </div>
      <BiField name={t('Button text')} value={row.buttonText} max={limits.buttonText} onChange={(buttonText) => set({ buttonText })} />
      <div className="space-y-2">
        <label className="block"><span className={label}>{t('Button link (a page on this site, like /create-account)')}</span>
          <input className={field} dir="ltr" value={row.buttonLink} maxLength={limits.buttonLink} onChange={(e) => set({ buttonLink: e.target.value.trim() })} aria-invalid={badLink} data-testid={`card-${index}-link`} />
        </label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[16px]"><input type="checkbox" className="h-5 w-5" checked={row.featured} onChange={(e) => set({ featured: e.target.checked })} /> {t('Highlight this card')}</label>
      </div>
      {badLink && <p className="text-[15px] text-destructive">{t('The link must start with one "/" and point to a page on this site.')}</p>}
    </div>
    <div className="flex flex-wrap gap-2 border-t border-border pt-4">
      <button type="button" className={quiet} onClick={() => set({ visible: hidden })} data-testid={`button-card-visible-${index}`}>{hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />} {hidden ? t('Show on the page') : t('Hide from the page')}</button>
      <button type="button" className={quiet} onClick={() => onMove(index - 1)} disabled={index === 0}><ArrowUp size={16} aria-hidden /> {t('Move up')}</button>
      <button type="button" className={quiet} onClick={() => onMove(index + 1)} disabled={index === count - 1}><ArrowDown size={16} aria-hidden /> {t('Move down')}</button>
      <button type="button" className={danger} onClick={onRemove}><Trash2 size={16} aria-hidden /> {t('Remove card')}</button>
    </div>
  </div>;
}

const TITLE: Kind = { icon: Type, color: '#475569' };
const PLAN: Kind = { icon: Tag, color: '#6941d9' };
const LOOK: Kind = { icon: Eye, color: '#1d4ed8' };
type OpenPart = { part: 'title' | 'preview' } | { part: 'card'; id: string } | { part: 'faq'; index: number };

/** The team edits the public pricing page: cards, questions and the title, in English and Arabic. */
export function PricingPageEditor() {
  const loaded = useLoad(() => loadPricingPage());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<OpenPart | null>(null);
  const data = loaded.data;
  useEffect(() => { if (data && !draft) setDraft(toDraft(data.page)); }, [data, draft]);

  const change = (next: Draft) => { setDraft(next); setMessage(''); };
  const setCard = (index: number, next: PricingCard) => draft && change({ ...draft, cards: draft.cards.map((row, i) => (i === index ? next : row)) });
  const setFaq = (index: number, next: PricingFaq) => draft && change({ ...draft, faq: draft.faq.map((row, i) => (i === index ? next : row)) });

  const save = async () => {
    if (!draft) return;
    setBusy(true); setProblem(''); setMessage('');
    try {
      const answer = await savePricingPage({ ...draft, cards: draft.cards.map((row, order) => ({ ...row, order, visible: row.visible !== false })) });
      setDraft(toDraft(answer.page));
      await loaded.refresh();
      setMessage(t('Saved. The pricing page shows this within a minute.'));
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  const links = <div className="flex flex-wrap gap-x-4">{([['/pricing', t('View pricing page'), 'link-view-pricing'], ['/ar/pricing', t('Arabic page'), undefined]] as const).map(([href, name, id]) =>
    <a key={href} className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-accent" href={href} target="_blank" rel="noopener" data-testid={id}>{name} <ExternalLink size={14} aria-hidden /></a>)}</div>;
  const changed = Boolean(data && draft && JSON.stringify(draft) !== JSON.stringify(toDraft(data.page)));
  const close = () => setOpen(null);
  const cardAt = open?.part === 'card' && draft ? draft.cards.findIndex((row) => row.id === open.id) : -1;
  const faqAt = open?.part === 'faq' && draft?.faq[open.index] ? open.index : -1;
  const done = <button type="button" className={`${mainButton} sm:w-full`} onClick={close}>{t('Done')}</button>;
  return <Section title={t('Pricing page')} hint={t('Changing it never changes a rate or a bill.')} action={links} testId="pricing-page-editor">
    <Problem text={loaded.error} onRetry={loaded.refresh} />
    {!data || !draft ? (loaded.error ? null : <Loading />) : <>
      <div className="space-y-6">
        <Rows label={t('Pricing page')}>
          <Row opens="dialog" onClick={() => setOpen({ part: 'title' })} testId="pricing-row-title" lead={<Tile kind={TITLE} />} title={t('Title')} line={`${draft.hero.title.en} ${draft.hero.accent.en}`.trim() || t('Nothing written yet')} />
          <Row opens="dialog" onClick={() => setOpen({ part: 'preview' })} testId="pricing-row-preview" lead={<Tile kind={LOOK} />} title={t('Preview')} line={t('How it reads, in English and Arabic')} />
        </Rows>
        <div className="space-y-3">
          <h3 className={h2Class}>{t('Plan cards')}</h3>
          {draft.cards.length > 0 && <Rows label={t('Plan cards')}>{draft.cards.map((row, index) => <Row key={row.id} opens="dialog" onClick={() => setOpen({ part: 'card', id: row.id })} testId={`pricing-row-card-${index}`} lead={<Tile kind={PLAN} />} title={row.audience.en || tf('Card {n}', { n: index + 1 })} line={fillRates(row.price.en, data.rates) || t('Nothing written yet')}
            end={row.visible === false ? <span className="text-muted-foreground">{t('Hidden')}</span> : row.featured ? <span className="font-medium text-accent">{t('Highlighted')}</span> : undefined} />)}</Rows>}
          {draft.cards.length < data.limits.cards && <button type="button" className={quiet} data-testid="button-add-card" onClick={() => {
            const id = `card-${Date.now().toString(36)}`;
            change({ ...draft, cards: [...draft.cards, { id, audience: blank(), price: blank(), note: blank(), points: [], buttonText: blank(), buttonLink: '', featured: false, visible: true }] });
            setOpen({ part: 'card', id });
          }}><Plus size={16} aria-hidden /> {t('Add card')}</button>}
        </div>
        <div className="space-y-3">
          <h3 className={h2Class}>{t('Questions')}</h3>
          {draft.faq.length > 0 && <Rows label={t('Questions')}>{draft.faq.map((row, index) => <Row key={index} opens="dialog" onClick={() => setOpen({ part: 'faq', index })} testId={`pricing-row-faq-${index}`} lead={<NumberTile n={index + 1} />} title={row.question.en || tf('Question {n}', { n: index + 1 })} line={<span className="line-clamp-1">{fillRates(row.answer.en, data.rates) || t('Nothing written yet')}</span>} />)}</Rows>}
          {draft.faq.length < data.limits.faq && <button type="button" className={quiet} onClick={() => { change({ ...draft, faq: [...draft.faq, { question: blank(), answer: blank() }] }); setOpen({ part: 'faq', index: draft.faq.length }); }}><Plus size={16} aria-hidden /> {t('Add question')}</button>}
        </div>
      </div>
      <Problem text={problem} />
      {message && <p className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[15px] font-medium text-emerald-800 dark:text-emerald-300" role="status">{message}</p>}
      {data.canEdit === false ? <p className="text-[15px] text-muted-foreground" data-testid="pricing-read-only">{t('Only an ORKIVA administrator can save changes to this page.')}</p> : <>
        <div className="flex flex-wrap items-center gap-2">
          {changed && <button type="button" className={quiet} disabled={busy} onClick={() => { setDraft(toDraft(data.page)); setProblem(''); setMessage(''); }}>{t('Undo changes')}</button>}
          <button type="button" className={quiet} disabled={busy} onClick={() => change(toDraft(data.defaults))} data-testid="button-pricing-defaults">{t('Start again from the original page')}</button>
        </div>
        {changed && <MainAction><button type="button" className={mainButton} disabled={busy} onClick={() => void save()} data-testid="button-save-pricing-page">{busy ? t('Saving…') : t('Save pricing page')}</button></MainAction>}
      </>}
      {data.page.updatedBy && <p className="text-[14px] text-muted-foreground">{tf('Last changed by {name}, {when}', { name: data.page.updatedBy.name, when: when(data.page.updatedBy.at) })}</p>}
      {open?.part === 'title' && <Sheet title={t('Title')} onClose={close} footer={done}><div className="space-y-4">
        <BiField name={t('Title')} value={draft.hero.title} max={data.limits.heroTitle} onChange={(title) => change({ ...draft, hero: { ...draft.hero, title } })} testId="hero-title" />
        <BiField name={t('Highlighted words after the title')} value={draft.hero.accent} max={data.limits.heroAccent} onChange={(accent) => change({ ...draft, hero: { ...draft.hero, accent } })} />
        <BiField name={t('Line under the title')} value={draft.hero.lead} max={data.limits.heroLead} onChange={(lead) => change({ ...draft, hero: { ...draft.hero, lead } })} />
      </div></Sheet>}
      {open?.part === 'preview' && <Sheet title={t('Preview')} onClose={close}><Preview draft={draft} rates={data.rates} /></Sheet>}
      {cardAt >= 0 && <Sheet title={draft.cards[cardAt]!.audience.en || tf('Card {n}', { n: cardAt + 1 })} onClose={close} footer={done}>
        <p className="text-[14px] leading-5 text-muted-foreground">{t('In any text, write {brandPercent} or {ownerPercent} to show the standard rate. Today:')} <bdi dir="ltr">{'{brandPercent}'} = {data.rates.brandPercent}%, {'{ownerPercent}'} = {data.rates.ownerPercent}%</bdi></p>
        <CardEditor row={draft.cards[cardAt]!} index={cardAt} count={draft.cards.length} limits={data.limits} onChange={(next) => setCard(cardAt, next)}
          onMove={(to) => change({ ...draft, cards: move(draft.cards, cardAt, to) })} onRemove={() => { change({ ...draft, cards: draft.cards.filter((_, i) => i !== cardAt) }); close(); }} />
      </Sheet>}
      {faqAt >= 0 && <Sheet title={tf('Question {n}', { n: faqAt + 1 })} onClose={close} footer={done}>
        <div className="space-y-4">
          <BiField name={t('Question')} value={draft.faq[faqAt]!.question} max={data.limits.question} onChange={(question) => setFaq(faqAt, { ...draft.faq[faqAt]!, question })} />
          <BiField name={t('Answer')} value={draft.faq[faqAt]!.answer} max={data.limits.answer} long onChange={(answer) => setFaq(faqAt, { ...draft.faq[faqAt]!, answer })} />
        </div>
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <button type="button" className={quiet} onClick={() => { change({ ...draft, faq: move(draft.faq, faqAt, faqAt - 1) }); setOpen({ part: 'faq', index: faqAt - 1 }); }} disabled={faqAt === 0}><ArrowUp size={16} aria-hidden /> {t('Move up')}</button>
          <button type="button" className={quiet} onClick={() => { change({ ...draft, faq: move(draft.faq, faqAt, faqAt + 1) }); setOpen({ part: 'faq', index: faqAt + 1 }); }} disabled={faqAt === draft.faq.length - 1}><ArrowDown size={16} aria-hidden /> {t('Move down')}</button>
          <button type="button" className={danger} onClick={() => { change({ ...draft, faq: draft.faq.filter((_, i) => i !== faqAt) }); close(); }}><Trash2 size={16} aria-hidden /> {t('Remove question')}</button>
        </div>
      </Sheet>}
    </>}
  </Section>;
}

// ------------------------------------------------------------------ custom deal requests

const STATUS_WORDS: Record<DealStatus, string> = { new: 'New', contacted: 'Contacted', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
const ROLE_WORDS: Record<DealRequestRow['data']['role'], string> = { brand: 'Brand', agency: 'Agency', owner: 'Screen owner', government: 'Government', other: 'Other' };
const COUNTRY_WORDS: Record<DealRequestRow['data']['country'], string> = { AE: 'UAE', SA: 'Saudi Arabia', QA: 'Qatar' };

/** One request: what they wrote and how to reach them, then where it stands and the team's note. */
function DealRequestSheet({ row, onSaved, onSetRate, onClose }: { row: DealRequestRow; onSaved: () => Promise<unknown>; onSetRate: (row: DealRequestRow) => void; onClose: () => void }) {
  const [status, setStatus] = useState<DealStatus>(row.status);
  const [note, setNote] = useState(row.data.note ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { setStatus(row.status); setNote(row.data.note ?? ''); }, [row.status, row.data.note]);
  const changed = status !== row.status || note.trim() !== (row.data.note ?? '');
  const save = async () => {
    setBusy(true); setProblem('');
    try { await updateDealRequest(row.id, { status, note: note.trim() }); await onSaved(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const d = row.data;
  return <Sheet title={d.company} onClose={onClose} testId="deal-request-sheet" footer={<div className="space-y-2">
    <Problem text={problem} />
    <button type="button" className={`${mainButton} sm:w-full`} disabled={busy || !changed} onClick={() => void save()} data-testid={`button-save-deal-request-${row.id}`}>{busy ? t('Saving…') : t('Save')}</button>
  </div>}>
    {d.message && <p className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-[16px] leading-6 [overflow-wrap:anywhere]">{d.message}</p>}
    <Details>
      {d.volume && <Detail name={t('Spend or screens')}>{d.volume}</Detail>}
      <Detail name={t('From')}>{d.name}<span className="block text-[15px] text-muted-foreground">{t(ROLE_WORDS[d.role])} · {t(COUNTRY_WORDS[d.country])}</span></Detail>
      <Detail name={t('Email')}><a className="font-semibold text-accent" href={`mailto:${d.email}`}><bdi dir="ltr">{d.email}</bdi></a></Detail>
      {d.phone && <Detail name={t('Phone')}><a className="font-semibold text-accent" href={`tel:${d.phone.replace(/[^+\d]/g, '')}`}><bdi dir="ltr">{d.phone}</bdi></a></Detail>}
      <Detail name={t('Sent')}>{when(row.createdAt)}</Detail>
    </Details>
    <button type="button" className={`${quiet} w-full`} onClick={() => { onClose(); onSetRate(row); }} data-testid={`button-set-rate-${row.id}`}>{t('Set a custom rate')}</button>
    <div className="space-y-4 border-t border-border pt-4">
      <label className="block"><span className={label}>{t('Status')}</span>
        <select className={field} value={status} onChange={(e) => setStatus(e.target.value as DealStatus)} data-testid={`select-deal-status-${row.id}`}>
          {DEAL_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_WORDS[value])}</option>)}
        </select>
      </label>
      <label className="block"><span className={label}>{t('Team note (only the ORKIVA team sees it)')}</span>
        <textarea className={field} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`input-deal-note-${row.id}`} />
      </label>
      {(d.history ?? []).length > 1 && <ul className="space-y-1 text-[14px] text-muted-foreground">{d.history.slice(1).map((step, n) => <li key={n}>{tf('{status} by {name}, {when}', { status: t(STATUS_WORDS[step.status]), name: step.by, when: when(step.at) })}</li>)}</ul>}
    </div>
  </Sheet>;
}

/** Requests from "Need a custom deal?" on the pricing page. "Set a custom rate" opens the commission form above. */
export function DealRequestsPanel({ onSetRate }: { onSetRate: (row: DealRequestRow) => void }) {
  const requests = useLoad(() => listDealRequests());
  const [filter, setFilter] = useState<DealStatus | 'open' | 'all'>('open');
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = openId ? (requests.data ?? []).find((row) => row.id === openId) : undefined;
  const rows = (requests.data ?? []).filter((row) => filter === 'all' || (filter === 'open' ? row.status !== 'won' && row.status !== 'lost' : row.status === filter));
  const waiting = (requests.data ?? []).filter((row) => row.status === 'new').length;
  return <Section title={`${t('Custom deal requests')}${waiting ? ` (${waiting})` : ''}`} testId="deal-requests-panel"
    action={requests.data?.length ? <select className={`${field} !w-auto`} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label={t('Show')} data-testid="select-deal-filter">
      <option value="open">{t('Still open')}</option>
      <option value="all">{t('All')}</option>
      {DEAL_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_WORDS[value])}</option>)}
    </select> : undefined}>
    <Problem text={requests.error} onRetry={requests.refresh} />
    {!requests.data ? (requests.error ? null : <Loading />) : rows.length === 0
      ? <Empty kind={THINGS.company} title={t('No requests here')} line={t('They come from the pricing page.')} />
      : <Rows label={t('Custom deal requests')}>{rows.map((row) => <Row key={row.id} testId={`deal-request-${row.id}`} opens="dialog" onClick={() => setOpenId(row.id)} lead={<Tile kind={THINGS.company} />} title={row.data.company}
        line={<>{(row.data.message || row.data.volume) && <span className="line-clamp-2">{row.data.message || row.data.volume}</span>}<span className="block">{t(ROLE_WORDS[row.data.role])} · {t(COUNTRY_WORDS[row.data.country])} · {when(row.createdAt)}</span></>} end={<span className={row.status === 'new' ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}>{t(STATUS_WORDS[row.status])}</span>} />)}</Rows>}
    {opened && <DealRequestSheet key={opened.id} row={opened} onSaved={requests.refresh} onSetRate={onSetRate} onClose={() => setOpenId(null)} />}
  </Section>;
}

/** What "Set a custom rate" puts in the commission form: the company if it already has an account, and a note. The team still picks and checks. */
export type DealPrefill = { organizationId: string; note: string; at: number };
const plain = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function dealPrefillFor(row: DealRequestRow, organizations: Array<{ id: string; name: string }>): DealPrefill {
  const wanted = plain(row.data.company);
  const match = wanted ? organizations.find((o) => plain(o.name) === wanted) : undefined;
  return { organizationId: match?.id ?? '', note: `Custom deal: ${row.data.company}`.slice(0, 200), at: Date.now() };
}
