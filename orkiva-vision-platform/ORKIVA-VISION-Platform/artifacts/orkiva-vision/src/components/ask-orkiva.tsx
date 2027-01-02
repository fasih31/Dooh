import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ArrowRight, CornerDownLeft, FileText, Loader2, MessageCircle, Monitor, Search, Sparkles, X, type LucideIcon } from 'lucide-react';
import { useLocation } from 'wouter';
import { aiLabel, listListings, listSubmissions } from '@/lib/market-client';
import type { Space } from '@/lib/space';
import { answerFor, askExamples as examples, type Shown } from '@/lib/ask-answer';
import { onSessionChange } from '@/lib/session-cache';
import { useDialog } from '@/lib/use-dialog';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/**
 * The one box at the top of the app, in English or Arabic: it finds a page, one of the person's own ads or screens,
 * or answers a question. Answers come from the person's own account (ads, bills, earnings, screens) or a help
 * article; when the server has nothing, the website's guides are searched here in the browser. Every answer comes
 * with a button that opens the right page. It never acts by itself: the person always does the step on that page.
 */

export type SearchPage = { href: string; label: string; /** The same name in the other language, so either one finds it. */ other: string; icon: LucideIcon };
type Thing = { href: string; label: string; icon: LucideIcon };
type Row = { id: string; href?: string; label: string; icon: LucideIcon; group: string };

/** Other words people use for a page. */
const WORDS: Record<string, string> = {
  '/send-ad': 'new ad book booking reserve campaign إعلان جديد حجز حملة',
  '/campaigns': 'my ads campaigns refused approved إعلاناتي حملات',
  '/billing': 'invoice invoices pay payment bill vat company check فاتورة دفع سداد ضريبة',
  '/results': 'plays report impressions reach عرض مشاهدات تقرير',
  '/studio': 'design make picture video تصميم صورة',
  '/listings': 'my screens add screen price permit شاشاتي إضافة شاشة سعر تصريح',
  '/earnings': 'payout payouts money bank bookings أموال دفعات بنك حجوزات',
  '/screen-health': 'offline online player key status غير متصلة مشغل',
  '/pricing-ai': 'price prices rate سعر أسعار',
  '/print-jobs': 'poster printed مطبوع ملصق',
  '/customers': 'clients brands عملاء',
  '/team': 'people colleague invite user زميل دعوة مستخدم',
  '/settings': 'password security privacy language sign-in code account notifications كلمة المرور أمان خصوصية لغة حساب',
  '/help': 'support ticket contact question دعم تذكرة سؤال',
  '/activity': 'history log record سجل',
  '/approvals-queue': 'approve refuse review queue موافقة رفض مراجعة',
  '/emergency': 'alert message تنبيه',
  '/market-map': 'map location خريطة موقع',
};
const fold = (text: string) => text.toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();

/** The person's own ads or screens, asked for once when they start typing and kept for a minute. */
let kept: { at: number; space: Space; things: Promise<Thing[]> } | null = null;
onSessionChange(() => { kept = null; });
function ownThings(space: Space): Promise<Thing[]> {
  if (space !== 'brands' && space !== 'owners') return Promise.resolve([]);
  if (kept && kept.space === space && Date.now() - kept.at < 60_000) return kept.things;
  const things: Promise<Thing[]> = (space === 'brands'
    ? listSubmissions().then(({ submissions }) => submissions.map((ad): Thing => ({ href: `/campaigns/${encodeURIComponent(ad.id)}`, label: ad.data.title, icon: FileText })))
    : listListings().then(({ screens }) => screens.map((screen): Thing => ({ href: '/listings', label: placeName(screen.name, screen.nameAr), icon: Monitor }))))
    .catch(() => { kept = null; return []; });
  kept = { at: Date.now(), space, things };
  return things;
}

export function AskOrkiva({ open, onClose, space, rtl, pages, onChat }: { open: boolean; onClose: () => void; space: Space; rtl: boolean; pages: SearchPage[]; /** Opens the help chat. Left out for the team, who answer it. */ onChat?: () => void }) {
  const [, navigate] = useLocation();
  const uid = useId();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [things, setThings] = useState<Thing[]>([]);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const panel = useDialog<HTMLDivElement>(open, onClose, input);

  useEffect(() => { if (open) { setAnswer(null); setError(''); setQuestion(''); setAt(0); } }, [open]);
  const words = fold(question);
  const searching = words.length >= 2;
  useEffect(() => {
    if (!open || !searching) return;
    let live = true;
    void ownThings(space).then((found) => { if (live) setThings(found); });
    return () => { live = false; };
  }, [open, searching, space]);

  const rows = useMemo<Row[]>(() => {
    if (!searching || answer || busy) return [];
    const parts = words.split(/\s+/);
    const has = (text: string) => parts.every((part) => ` ${text}`.includes(` ${part}`));
    const found = pages
      .map((page) => { const name = fold(page.label); const all = `${name} ${fold(page.other)}`; return { page, rank: name.startsWith(words) ? 0 : has(all) ? 1 : has(`${all} ${fold(WORDS[page.href] ?? '')}`) ? 2 : 9 }; })
      .filter((row) => row.rank < 9).sort((a, b) => a.rank - b.rank).slice(0, 5)
      .map(({ page }): Row => ({ id: `page-${page.href}`, href: page.href, label: page.label, icon: page.icon, group: t('Pages') }));
    const own = things.filter((thing) => fold(thing.label).includes(words)).slice(0, 5)
      .map((thing, i): Row => ({ id: `own-${i}`, href: thing.href, label: thing.label, icon: thing.icon, group: space === 'owners' ? t('Your screens') : t('Your ads') }));
    const ask: Row = { id: 'ask', label: tf('Ask ORKIVA: {question}', { question: question.trim() }), icon: Sparkles, group: t('Answer') };
    // A whole question goes to the answer first; a word or two is usually a page or a name.
    const isQuestion = /[?؟]/.test(question) || parts.length > 3;
    return isQuestion ? [ask, ...found, ...own] : [...found, ...own, ask];
  }, [searching, answer, busy, words, question, pages, things, space]);
  const current = Math.min(at, Math.max(0, rows.length - 1));

  if (!open) return null;
  const ask = async (text: string) => {
    if (text.trim().length < 2 || busy) return;
    setQuestion(text);
    setBusy(true);
    setError('');
    try {
      setAnswer(await answerFor(text));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Ask ORKIVA could not answer'));
    } finally {
      setBusy(false);
    }
  };
  const go = (path: string) => { onClose(); navigate(path); };
  const pick = (row: Row | undefined) => { if (!row) void ask(question); else if (row.href) go(row.href); else void ask(question); };
  const onKey = (event: ReactKeyboardEvent) => {
    if (!rows.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    setAt((current + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
  };
  const optionId = (index: number) => `${uid}-option-${index}`;

  return <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/35 p-3 pt-[8vh] backdrop-blur-[2px] sm:p-4 sm:pt-[12vh]" dir={rtl ? 'rtl' : 'ltr'} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} role="dialog" aria-modal="true" aria-label={t('Search or ask')} className="max-h-[calc(100dvh-10vh)] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl outline-none" data-testid="ask-orkiva">
      <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); if (answer) void ask(question); else pick(rows[current]); }}>
        <div className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg px-2 focus-within:ring-2 focus-within:ring-ring">
          <Search size={20} className="shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={input}
            value={question}
            onChange={(event) => { setQuestion(event.target.value); setAnswer(null); setError(''); setAt(0); }}
            onKeyDown={onKey}
            maxLength={600}
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={`${uid}-list`}
            aria-activedescendant={rows.length ? optionId(current) : undefined}
            aria-autocomplete="list"
            aria-label={t('Search or ask')}
            placeholder={t('A page, an ad, a screen or a question')}
            autoComplete="off"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent py-2 text-[16px] outline-none placeholder:text-muted-foreground"
            data-testid="input-ask-orkiva"
          />
          {busy && <Loader2 size={16} className="shrink-0 animate-spin text-muted-foreground" aria-label={t('Loading')} />}
        </div>
        <button type="button" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close')}><X size={20} aria-hidden /></button>
      </form>

      <div id={`${uid}-list`} role="listbox" aria-label={t('Results')} hidden={!rows.length} className="mt-2 border-t border-border pt-2">
        {rows.map((row, index) => <div key={row.id}>
          {row.group !== rows[index - 1]?.group && <div aria-hidden className="px-3 pb-1 pt-2 text-[14px] text-muted-foreground">{row.group}</div>}
          <div id={optionId(index)} role="option" aria-selected={index === current} onMouseMove={() => { if (index !== current) setAt(index); }} onClick={() => pick(row)}
            className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[16px] ${index === current ? 'bg-muted' : ''}`} data-testid={row.href ? `search-result-${row.href}` : 'search-ask'}>
            <row.icon size={20} strokeWidth={1.75} className="shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 break-words">{row.label}</span>
            {index === current && <CornerDownLeft size={14} className="hidden shrink-0 text-muted-foreground rtl:-scale-x-100 sm:block" aria-hidden />}
          </div>
        </div>)}
      </div>

      {!searching && !answer && !busy && <div className="mt-2 border-t border-border pt-3">
        <p className="px-3 text-[14px] text-muted-foreground">{t('You can ask')}</p>
        <ul className="mt-1">{(rtl ? examples[space].ar : examples[space].en).map((example) => <li key={example}><button type="button" onClick={() => void ask(example)} className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-[16px] hover:bg-muted"><Sparkles size={18} className="shrink-0 text-muted-foreground" aria-hidden />{example}</button></li>)}</ul>
      </div>}
      {error && <div role="alert" className="mt-3 rounded-lg bg-destructive/10 p-3 text-[15px] text-destructive">{t(error)}</div>}
      <div aria-live="polite">
        {answer && <div className="mt-2 space-y-3 border-t border-border px-3 pb-1 pt-3">
          <div dir={answer.arabic ? 'rtl' : 'ltr'} lang={answer.arabic ? 'ar' : 'en'}>
            <p className="whitespace-pre-line text-[16px] leading-7" data-testid="ask-answer">{answer.answer}</p>
            {answer.steps.length > 0 && <ol className="mt-2 list-decimal space-y-1.5 ps-5 text-[16px] leading-7">{answer.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
          </div>
          <div className="flex flex-wrap gap-2">
            {answer.actions.map((action, index) => <button key={action.id} type="button" onClick={() => go(action.path)} className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-[15px] font-medium ${index === 0 ? 'bg-primary text-primary-foreground hover:opacity-90' : 'border border-border hover:bg-muted'}`} data-testid={`ask-action-${action.id}`}>
              {t(action.label)} <ArrowRight size={14} className="rtl:rotate-180" aria-hidden />
            </button>)}
            {answer.guide && <button type="button" onClick={() => go(answer.guide!.href)} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border px-4 py-2 text-[15px] font-medium hover:bg-muted" data-testid="ask-guide">{t('Read the guide')}</button>}
          </div>
          <div className="text-[13px] text-muted-foreground">{t(aiLabel(answer.ai))}</div>
        </div>}
      </div>
      {onChat && <div className="mt-2 border-t border-border pt-2">
        <button type="button" onClick={() => { onClose(); onChat(); }} className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-[16px] text-muted-foreground hover:bg-muted hover:text-foreground" data-testid="button-search-chat"><MessageCircle size={20} strokeWidth={1.75} className="shrink-0" aria-hidden />{t('Open the help chat, or talk to a person')}</button>
      </div>}
    </div>
  </div>;
}
