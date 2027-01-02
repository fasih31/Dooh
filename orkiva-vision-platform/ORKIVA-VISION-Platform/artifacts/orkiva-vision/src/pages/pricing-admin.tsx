import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { card, field, label, Loading, primary, Problem, quiet, useLoad } from '@/components/app-ui';
import { when } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { fillRates, isInternalPath, type Bilingual, type PricingCard, type PricingFaq, type PricingPageContent, type PricingRates } from '@/lib/pricing-content';
import { DEAL_STATUSES, listDealRequests, loadPricingPage, savePricingPage, updateDealRequest, type DealRequestRow, type DealStatus, type PricingLimits } from '@/lib/pricing-client';

/**
 * Admin, for the ORKIVA team: the public pricing page (/pricing) and the
 * custom deal requests sent from it. Sits under the commission rates, since
 * the page can show those rates with {brandPercent} and {ownerPercent}.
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
  return <div className="grid gap-2 sm:grid-cols-2">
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
  return <div className="rounded-xl border border-border p-4" data-testid="pricing-preview">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b className="text-[13px]">{t('Preview')}</b>
      <div className="flex gap-1">
        <button type="button" className={lang === 'en' ? primary : quiet} onClick={() => setLang('en')}>{t('English')}</button>
        <button type="button" className={lang === 'ar' ? primary : quiet} onClick={() => setLang('ar')}>{t('Arabic')}</button>
      </div>
    </div>
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="mt-3 space-y-3">
      <div className="text-center"><div className="text-[18px] font-semibold">{say(draft.hero.title)} <em>{say(draft.hero.accent)}</em></div><div className="text-[14px] text-muted-foreground">{say(draft.hero.lead)}</div></div>
      {lang === 'ar' && <p className="text-[12px] text-muted-foreground">{t('Empty Arabic shows the English here. On the site, a line that was there from the start keeps its own Arabic.')}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        {shown.map((row) => <div key={row.id} className={`rounded-lg border p-3 ${row.featured ? 'border-primary' : 'border-border'}`}>
          <div className="text-[12px] font-semibold uppercase text-muted-foreground">{say(row.audience)}</div>
          <div className="text-[18px] font-semibold">{say(row.price)}</div>
          <div className="text-[13px] text-muted-foreground">{say(row.note)}</div>
          <ul className="mt-2 list-disc ps-4 text-[13px]">{row.points.map((point, n) => <li key={n}>{say(point)}</li>)}</ul>
          {row.buttonText.en && <div className="mt-2 text-[13px] font-semibold text-primary">{say(row.buttonText)} → <span className="font-normal text-muted-foreground">{row.buttonLink}</span></div>}
        </div>)}
      </div>
      {shown.length === 0 && <p className="text-[13px] text-muted-foreground">{t('No cards are shown.')}</p>}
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
  return <div className={`rounded-xl border p-4 ${hidden ? 'border-dashed border-border opacity-80' : 'border-border'}`} data-testid={`pricing-card-${index}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b className="text-[14px]">{row.audience.en || tf('Card {n}', { n: index + 1 })}{hidden && <span className="ms-2 text-[12px] font-normal text-muted-foreground">{t('Hidden')}</span>}{row.featured && <span className="ms-2 text-[12px] font-normal text-primary">{t('Highlighted')}</span>}</b>
      <div className="flex flex-wrap gap-1">
        <IconButton title={t('Move up')} onClick={() => onMove(index - 1)} disabled={index === 0}><ArrowUp size={15} /></IconButton>
        <IconButton title={t('Move down')} onClick={() => onMove(index + 1)} disabled={index === count - 1}><ArrowDown size={15} /></IconButton>
        <IconButton title={hidden ? t('Show on the page') : t('Hide from the page')} onClick={() => set({ visible: hidden })} testId={`button-card-visible-${index}`}>{hidden ? <Eye size={15} /> : <EyeOff size={15} />}</IconButton>
        <IconButton title={t('Remove card')} onClick={onRemove}><Trash2 size={15} /></IconButton>
      </div>
    </div>
    <div className="mt-3 space-y-3">
      <BiField name={t('Who it is for')} value={row.audience} max={limits.audience} onChange={(audience) => set({ audience })} testId={`card-${index}-audience`} />
      <BiField name={t('Price')} value={row.price} max={limits.price} onChange={(price) => set({ price })} testId={`card-${index}-price`} />
      <BiField name={t('Note under the price')} value={row.note} max={limits.note} onChange={(note) => set({ note })} />
      <div className="space-y-2">
        <span className={label}>{tf('Points (up to {n})', { n: limits.points })}</span>
        {row.points.map((point, n) => <div key={n} className="flex items-start gap-2">
          <div className="flex-1"><BiField name={tf('Point {n}', { n: n + 1 })} value={point} max={limits.point} onChange={(next) => set({ points: row.points.map((p, i) => (i === n ? next : p)) })} /></div>
          <div className="pt-6"><IconButton title={t('Remove point')} onClick={() => set({ points: row.points.filter((_, i) => i !== n) })}><Trash2 size={15} /></IconButton></div>
        </div>)}
        {row.points.length < limits.points && <button type="button" className={quiet} onClick={() => set({ points: [...row.points, blank()] })}><Plus size={15} /> {t('Add point')}</button>}
      </div>
      <BiField name={t('Button text')} value={row.buttonText} max={limits.buttonText} onChange={(buttonText) => set({ buttonText })} />
      <div className="grid gap-2 sm:grid-cols-2 sm:items-end">
        <label className="block"><span className={label}>{t('Button link (a page on this site, like /create-account)')}</span>
          <input className={field} dir="ltr" value={row.buttonLink} maxLength={limits.buttonLink} onChange={(e) => set({ buttonLink: e.target.value.trim() })} aria-invalid={badLink} data-testid={`card-${index}-link`} />
        </label>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[14px] sm:min-h-0"><input type="checkbox" className="h-4 w-4" checked={row.featured} onChange={(e) => set({ featured: e.target.checked })} /> {t('Highlight this card')}</label>
      </div>
      {badLink && <p className="text-[13px] text-destructive">{t('The link must start with one "/" and point to a page on this site.')}</p>}
    </div>
  </div>;
}

/** The team edits the public pricing page: cards, questions and the title, in English and Arabic. */
export function PricingPageEditor() {
  const loaded = useLoad(() => loadPricingPage());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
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

  return <div className={card} data-testid="pricing-page-editor">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <b className="text-[14px]">{t('Pricing page')}</b>
        <p className="mt-1 text-[14px] text-muted-foreground">{t('What visitors see at /pricing. Changing it never changes a rate or a bill.')}</p>
      </div>
      <div className="flex flex-wrap gap-2 text-[14px]">
        <a className={quiet} href="/pricing" target="_blank" rel="noopener" data-testid="link-view-pricing">{t('View pricing page')} <ExternalLink size={14} /></a>
        <a className={quiet} href="/ar/pricing" target="_blank" rel="noopener">{t('Arabic page')} <ExternalLink size={14} /></a>
      </div>
    </div>
    <Problem text={loaded.error || problem} onRetry={loaded.error ? loaded.refresh : undefined} />
    {message && <p className="mt-2 text-[14px] text-emerald-600" role="status">{message}</p>}
    {!data || !draft ? (loaded.error ? null : <Loading />) : <div className="mt-4 space-y-5">
      <p className="text-[13px] text-muted-foreground">
        {t('In any text, write {brandPercent} or {ownerPercent} to show the standard rate set above. Today:')}{' '}
        <code>{'{brandPercent}'}</code> = {data.rates.brandPercent}%, <code>{'{ownerPercent}'}</code> = {data.rates.ownerPercent}%. {t("A company's own rate is never shown.")}
      </p>

      <div className="space-y-3">
        <b className="text-[13px]">{t('Title')}</b>
        <BiField name={t('Title')} value={draft.hero.title} max={data.limits.heroTitle} onChange={(title) => change({ ...draft, hero: { ...draft.hero, title } })} testId="hero-title" />
        <BiField name={t('Highlighted words after the title')} value={draft.hero.accent} max={data.limits.heroAccent} onChange={(accent) => change({ ...draft, hero: { ...draft.hero, accent } })} />
        <BiField name={t('Line under the title')} value={draft.hero.lead} max={data.limits.heroLead} onChange={(lead) => change({ ...draft, hero: { ...draft.hero, lead } })} />
      </div>

      <div className="space-y-3">
        <b className="text-[13px]">{tf('Plan cards (up to {n})', { n: data.limits.cards })}</b>
        {draft.cards.map((row, index) => <CardEditor key={row.id} row={row} index={index} count={draft.cards.length} limits={data.limits}
          onChange={(next) => setCard(index, next)}
          onMove={(to) => change({ ...draft, cards: move(draft.cards, index, to) })}
          onRemove={() => change({ ...draft, cards: draft.cards.filter((_, i) => i !== index) })} />)}
        {draft.cards.length < data.limits.cards && <button type="button" className={quiet} data-testid="button-add-card" onClick={() => change({
          ...draft, cards: [...draft.cards, { id: `card-${Date.now().toString(36)}`, audience: blank(), price: blank(), note: blank(), points: [], buttonText: blank(), buttonLink: '', featured: false, visible: true }],
        })}><Plus size={15} /> {t('Add card')}</button>}
      </div>

      <div className="space-y-3">
        <b className="text-[13px]">{tf('Questions (up to {n})', { n: data.limits.faq })}</b>
        {draft.faq.map((row, index) => <div key={index} className="rounded-xl border border-border p-4">
          <div className="mb-2 flex justify-end gap-1">
            <IconButton title={t('Move up')} onClick={() => change({ ...draft, faq: move(draft.faq, index, index - 1) })} disabled={index === 0}><ArrowUp size={15} /></IconButton>
            <IconButton title={t('Move down')} onClick={() => change({ ...draft, faq: move(draft.faq, index, index + 1) })} disabled={index === draft.faq.length - 1}><ArrowDown size={15} /></IconButton>
            <IconButton title={t('Remove question')} onClick={() => change({ ...draft, faq: draft.faq.filter((_, i) => i !== index) })}><Trash2 size={15} /></IconButton>
          </div>
          <div className="space-y-2">
            <BiField name={tf('Question {n}', { n: index + 1 })} value={row.question} max={data.limits.question} onChange={(question) => setFaq(index, { ...row, question })} />
            <BiField name={t('Answer')} value={row.answer} max={data.limits.answer} long onChange={(answer) => setFaq(index, { ...row, answer })} />
          </div>
        </div>)}
        {draft.faq.length < data.limits.faq && <button type="button" className={quiet} onClick={() => change({ ...draft, faq: [...draft.faq, { question: blank(), answer: blank() }] })}><Plus size={15} /> {t('Add question')}</button>}
      </div>

      <Preview draft={draft} rates={data.rates} />

      {data.canEdit === false ? <p className="rounded-lg bg-muted px-3 py-2 text-[14px] text-muted-foreground" data-testid="pricing-read-only">{t('Only an ORKIVA administrator can save changes to this page.')}</p> : <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primary} disabled={busy} onClick={() => void save()} data-testid="button-save-pricing-page">{busy ? t('Saving…') : t('Save pricing page')}</button>
        <button type="button" className={quiet} disabled={busy} onClick={() => { setDraft(toDraft(data.page)); setProblem(''); setMessage(''); }}>{t('Undo changes')}</button>
        <button type="button" className={quiet} disabled={busy} onClick={() => change(toDraft(data.defaults))} data-testid="button-pricing-defaults">{t('Start again from the original page')}</button>
      </div>}
      {data.page.updatedBy && <p className="text-[13px] text-muted-foreground">{tf('Last changed by {name}, {when}', { name: data.page.updatedBy.name, when: when(data.page.updatedBy.at) })}</p>}
    </div>}
  </div>;
}

// ------------------------------------------------------------------ custom deal requests

const STATUS_WORDS: Record<DealStatus, string> = { new: 'New', contacted: 'Contacted', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
const ROLE_WORDS: Record<DealRequestRow['data']['role'], string> = { brand: 'Brand', agency: 'Agency', owner: 'Screen owner', government: 'Government', other: 'Other' };
const COUNTRY_WORDS: Record<DealRequestRow['data']['country'], string> = { AE: 'UAE', SA: 'Saudi Arabia', QA: 'Qatar' };

function DealRequestCard({ row, onSaved, onSetRate }: { row: DealRequestRow; onSaved: () => Promise<unknown>; onSetRate: (row: DealRequestRow) => void }) {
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
  return <div className="rounded-xl border border-border p-4" data-testid={`deal-request-${row.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <b>{d.company}</b> · {t(ROLE_WORDS[d.role])} · {t(COUNTRY_WORDS[d.country])}
        <div className="text-[14px] text-muted-foreground">{d.name} · <a className="text-primary" href={`mailto:${d.email}`}>{d.email}</a>{d.phone && <> · <span dir="ltr">{d.phone}</span></>}</div>
        <div className="text-[13px] text-muted-foreground">{tf('Sent {when}', { when: when(row.createdAt) })}</div>
      </div>
      <span className="rounded-full bg-muted px-2 py-0.5 text-[13px] font-medium">{t(STATUS_WORDS[row.status])}</span>
    </div>
    {d.volume && <p className="mt-2 text-[14px]"><span className="text-muted-foreground">{t('Spend or screens:')}</span> {d.volume}</p>}
    {d.message && <p className="mt-2 whitespace-pre-wrap text-[14px]">{d.message}</p>}
    <div className="mt-3 grid gap-2 sm:grid-cols-[180px_1fr]">
      <label className="block"><span className={label}>{t('Status')}</span>
        <select className={field} value={status} onChange={(e) => setStatus(e.target.value as DealStatus)} data-testid={`select-deal-status-${row.id}`}>
          {DEAL_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_WORDS[value])}</option>)}
        </select>
      </label>
      <label className="block"><span className={label}>{t('Team note (only the ORKIVA team sees it)')}</span>
        <textarea className={field} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`input-deal-note-${row.id}`} />
      </label>
    </div>
    <Problem text={problem} />
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={primary} disabled={busy || !changed} onClick={() => void save()} data-testid={`button-save-deal-request-${row.id}`}>{busy ? t('Saving…') : t('Save')}</button>
      <button type="button" className={quiet} onClick={() => onSetRate(row)} data-testid={`button-set-rate-${row.id}`}>{t('Set a custom rate')}</button>
    </div>
    {(d.history ?? []).length > 1 && <p className="mt-2 text-[12px] text-muted-foreground">{d.history.slice(1).map((step) => tf('{status} by {name}, {when}', { status: t(STATUS_WORDS[step.status]), name: step.by, when: when(step.at) })).join(' · ')}</p>}
  </div>;
}

/** Requests from "Need a custom deal?" on the pricing page. "Set a custom rate" opens the commission form above. */
export function DealRequestsPanel({ onSetRate }: { onSetRate: (row: DealRequestRow) => void }) {
  const requests = useLoad(() => listDealRequests());
  const [filter, setFilter] = useState<DealStatus | 'open' | 'all'>('open');
  const rows = (requests.data ?? []).filter((row) => filter === 'all' || (filter === 'open' ? row.status !== 'won' && row.status !== 'lost' : row.status === filter));
  const waiting = (requests.data ?? []).filter((row) => row.status === 'new').length;
  return <div className={card} data-testid="deal-requests-panel">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <b className="text-[14px]">{t('Custom deal requests')}</b>
        <p className="mt-1 text-[14px] text-muted-foreground">{waiting ? tf('{n} new, from "Need a custom deal?" on the pricing page.', { n: waiting }) : t('From "Need a custom deal?" on the pricing page.')}</p>
      </div>
      <select className={`${field} w-auto`} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label={t('Show')} data-testid="select-deal-filter">
        <option value="open">{t('Still open')}</option>
        <option value="all">{t('All')}</option>
        {DEAL_STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_WORDS[value])}</option>)}
      </select>
    </div>
    <Problem text={requests.error} onRetry={requests.refresh} />
    {!requests.data ? (requests.error ? null : <Loading />) : rows.length === 0
      ? <p className="mt-3 text-[14px] text-muted-foreground">{t('No requests here.')}</p>
      : <div className="mt-3 space-y-3">{rows.map((row) => <DealRequestCard key={row.id} row={row} onSaved={requests.refresh} onSetRate={onSetRate} />)}</div>}
  </div>;
}

/** What "Set a custom rate" puts in the commission form: the company if it already has an account, and a note. The team still picks and checks. */
export type DealPrefill = { organizationId: string; note: string; at: number };
const plain = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function dealPrefillFor(row: DealRequestRow, organizations: Array<{ id: string; name: string }>): DealPrefill {
  const wanted = plain(row.data.company);
  const match = wanted ? organizations.find((o) => plain(o.name) === wanted) : undefined;
  return { organizationId: match?.id ?? '', note: `Custom deal: ${row.data.company}`.slice(0, 200), at: Date.now() };
}
