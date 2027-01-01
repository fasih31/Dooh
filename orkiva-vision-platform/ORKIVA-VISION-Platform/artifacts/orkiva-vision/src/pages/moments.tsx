import { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, Sparkles, Trash2, Zap } from 'lucide-react';
import { deleteMoment, getSignals, listMoments, parseMoment, saveMoment, type ParseMomentResponse, type SavedMoment, type SignalSnapshot } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from '@/components/ai/ai-trace-badge';
import { siteLang, t, tf } from '@/lib/site-lang';
import { momentSentence } from '@/lib/moment-words';

const EXAMPLES = [
  'Show the iced coffee ad between 12pm and 4pm',
  'Play the iftar menu ad more often in the hour before iftar during Ramadan',
  'Pause the burger ad during prayer times',
  'Show the dinner ad after sunset',
  'Play the family offer ad more often on weekends',
];

/** Feature 5: Gulf moment triggers. Rules in plain words, checked against live signals, approved by the publisher. */
export function Moments() {
  // Examples show in the reader's language; the rule reader gets their English words (see run).
  const shown = (example: string) => (siteLang() === 'ar' ? t(example) : example);
  const [text, setText] = useState(() => shown(EXAMPLES[0]!));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState<ParseMomentResponse | null>(null);
  const [saved, setSaved] = useState<SavedMoment[]>([]);
  const [signals, setSignals] = useState<SignalSnapshot | null>(null);
  const [labels, setLabels] = useState<Record<string, { kind: string; label: string }>>({});

  useEffect(() => {
    void listMoments().then((result) => setSaved(result.rules)).catch(() => undefined);
    void getSignals().then((result) => { setSignals(result.snapshot); setLabels(result.definitions); }).catch(() => undefined);
  }, []);

  const run = async () => {
    setBusy(true); setError('');
    const english = EXAMPLES.find((example) => shown(example) === text.trim()) ?? text;
    try { setParsed(await parseMoment(english)); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The rule could not be read')); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!parsed?.rule) return;
    try { const stored = await saveMoment(parsed.rule); setSaved([...saved, stored]); setParsed(null); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The rule could not be saved')); }
  };

  const remove = async (id: string) => {
    try { await deleteMoment(id); setSaved(saved.filter((rule) => rule.id !== id)); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The rule could not be removed')); }
  };

  const signalLabel = (name: string) => labels[name]?.label ?? name;

  const arabic = siteLang() === 'ar';
  return <div className="mx-auto max-w-[1040px] space-y-5">
    <header>
      <h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-.025em]">{t('Moments')}</h1>
      <p className="mt-2 max-w-3xl text-[15px] leading-6 text-muted-foreground">{t('Say when an ad should play, in plain words: time of day, days of the week, Ramadan and iftar, or prayer times. ORKIVA turns it into a rule you can read, checks it against the current conditions, and sends it to the screen owner for approval before any screen uses it.')}</p>
    </header>

    <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
      <textarea aria-label={t('Describe when the ad should play')} value={text} onChange={(event) => setText(event.target.value)} dir="auto" lang={arabic && /^[\x00-\x7F]*$/.test(text) ? 'en' : undefined} maxLength={400} data-testid="input-moment-text" rows={3} className="field min-h-[112px]" />
      {/* The examples are English phrasings the rule reader knows; kept whole, so no part of them is half translated. */}
      {/* The rule reader understands English phrasings best: an example fills in its words in the reader's language and is read from its English. */}
      {arabic && <p className="mt-2 text-[14px] text-muted-foreground">{t('Start from an example, or write your own rule in Arabic or English.')}</p>}
      <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((example) => <button key={example} type="button" onClick={() => setText(shown(example))} className="min-h-[44px] rounded-full border border-border px-3.5 py-2 text-start text-[14px] text-muted-foreground hover:bg-secondary">{t(example)}</button>)}</div>
      <div className="mt-4 flex justify-end"><button onClick={() => void run()} disabled={busy || text.trim().length < 6} data-testid="button-parse-moment" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[14px] font-semibold text-primary-foreground disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{t('Make it a rule')}</button></div>
      <ErrorNote message={error} />
      {parsed && <div className="mt-5 space-y-3 border-t border-border pt-4" data-testid="moment-preview">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-[13px] font-semibold">{parsed.description ? momentSentence(parsed.description) : parsed.message}</div><AiTraceBadge trace={parsed.ai} /></div>
        {parsed.unmatched.length > 0 && parsed.rule && <p className="text-[13px] text-amber-700 dark:text-amber-300">{tf('Not part of the rule: {items}', { items: parsed.unmatched.join('; ') })}</p>}
        {parsed.preview && <div className="space-y-1.5">{parsed.preview.results.map((result, index) => <div key={index} className="flex items-start gap-2 text-[13px]">{result.met ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" /> : <CircleDashed size={13} className="mt-0.5 shrink-0 text-muted-foreground" />}<span><b>{signalLabel(result.condition.signal)}</b> {opWord(result.condition.op)} {plainValue(result.condition.value)} · {tf('now: {value}', { value: result.actual === null ? t('no reading yet') : plainValue(result.actual) })}</span></div>)}
          <div className="mt-2 text-[13px] font-semibold">{parsed.preview.fires ? t('This rule would play right now.') : t('This rule would not play right now.')}</div></div>}
        {parsed.rule && <div className="flex justify-end"><button onClick={() => void save()} data-testid="button-save-moment" className="min-h-[44px] rounded-lg border border-primary/40 px-3.5 py-2 text-[14px] font-semibold text-primary">{t('Save and send for publisher approval')}</button></div>}
      </div>}
    </section>

    <div className="grid gap-5 lg:grid-cols-[1fr_.6fr]">
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-2 text-[13px] font-semibold"><Zap size={15} className="text-primary" />{t('Saved rules')}</div>
        {saved.length === 0 ? <p className="mt-3 text-[13px] text-muted-foreground">{t('No rules yet.')}</p> : <div className="mt-3 space-y-2">{saved.map((rule) => <div key={rule.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 text-[13px]"><div><div className="font-semibold">{momentSentence(rule.description)}</div><div className="mt-1 text-[13px] text-muted-foreground">{rule.status === 'awaiting_publisher_approval' ? t('Waiting for publisher approval') : rule.status === 'paused' ? t('Paused') : rule.status} · {tf('waits {n} min before playing again', { n: rule.cooldownMinutes })}</div></div><button onClick={() => void remove(rule.id)} aria-label={t('Delete rule')} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button></div>)}</div>}
        <p className="mt-3 text-[13px] text-muted-foreground">{t('For now, saved rules are cleared when ORKIVA is updated, so keep a copy of any rule you need.')}</p>
      </section>
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
        <div className="text-[13px] font-semibold">{t('Conditions right now')}</div>
        {signals ? <div className="mt-3 space-y-1.5 text-[13px]">{Object.entries(signals).filter(([key]) => key !== 'observedAt' && key !== 'sources').map(([key, value]) => <div key={key} className="flex justify-between gap-3"><span className="text-muted-foreground">{signalLabel(key)}</span><span className="">{plainValue(value)}</span></div>)}
          <div className="mt-3 border-t border-border pt-2 text-[13px] text-muted-foreground">{Object.entries(signals.sources).map(([key, source]) => <div key={key}>{signalLabel(key)}: {source}</div>)}</div>
          <p className="mt-2 text-[13px] text-muted-foreground">{t('Signals with no reading never trigger a rule. Iftar, sunset and prayer times are worked out from the sun. Weather needs its live source, and match results, traffic and events have none yet.')}</p></div> : <p className="mt-3 text-[13px] text-muted-foreground">{t('Loading…')}</p>}
      </section>
    </div>
  </div>;
}

const VALUE_WORDS: Record<string, string> = {
  sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday',
  sunny: 'Sunny', clear: 'Clear', cloud: 'Cloudy', clouds: 'Cloudy', rain: 'Rain', dust: 'Dusty', fog: 'Foggy', storm: 'Storm',
  low: 'Low', medium: 'Moderate', high: 'Heavy', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night',
};
function plainValue(value: unknown): string {
  if (value === true) return t('Yes');
  if (value === false) return t('No');
  if (value === null || value === undefined) return t('No reading yet');
  if (typeof value === 'string') { const word = VALUE_WORDS[value.toLowerCase()]; return word ? t(word) : value.charAt(0).toUpperCase() + value.slice(1); }
  if (Array.isArray(value)) return value.map(plainValue).join(', ');
  if (typeof value === 'object') return t('Set');
  return String(value);
}
function opWord(op: string): string {
  const word = ({ '==': 'is', '=': 'is', '!=': 'is not', '>': 'above', '>=': 'at least', '<': 'below', '<=': 'at most', in: 'is one of' } as Record<string, string>)[op];
  return word ? t(word) : op;
}
