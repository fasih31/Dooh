import { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, Sparkles, Trash2, Zap } from 'lucide-react';
import { deleteMoment, getSignals, listMoments, parseMoment, saveMoment, type ParseMomentResponse, type SavedMoment, type SignalSnapshot } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from '@/components/ai/ai-trace-badge';

const EXAMPLES = [
  'Show the iced coffee ad when it is above 38 degrees between 12pm and 4pm',
  'Play the iftar menu ad more often in the hour before iftar during Ramadan',
  'Pause the burger ad during prayer times',
  'Show the celebration ad when Al Ain wins',
  'Boost the family offer ad on weekends during Dubai Shopping Festival',
];

/** Feature 5: Gulf moment triggers. Rules in plain words, checked against live signals, approved by the publisher. */
export function Moments() {
  const [text, setText] = useState(EXAMPLES[0]!);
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
    try { setParsed(await parseMoment(text)); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The rule could not be read'); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!parsed?.rule) return;
    try { const stored = await saveMoment(parsed.rule); setSaved([...saved, stored]); setParsed(null); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The rule could not be saved'); }
  };

  const remove = async (id: string) => {
    try { await deleteMoment(id); setSaved(saved.filter((rule) => rule.id !== id)); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The rule could not be removed'); }
  };

  const signalLabel = (name: string) => labels[name]?.label ?? name;

  return <div className="mx-auto max-w-[1180px] space-y-5">
    <header>
      <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">Gulf moments / context-triggered playback</div>
      <h1 className="mt-2 text-[clamp(30px,4vw,44px)] font-extrabold tracking-[-.06em]">Play the right ad at the right moment.</h1>
      <p className="mt-3 max-w-3xl text-[12px] leading-5 text-muted-foreground">Say when an ad should play, in plain words: heat, time of day, Ramadan and iftar, prayer times, match results, traffic or events. ORKIVA turns it into a rule you can read, checks it against the current conditions, and sends it to the publisher for approval before any screen uses it.</p>
    </header>

    <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
      <textarea value={text} onChange={(event) => setText(event.target.value)} dir="auto" maxLength={400} data-testid="input-moment-text" className="field min-h-20" />
      <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((example) => <button key={example} onClick={() => setText(example)} className="rounded-full border border-border px-3 py-1 text-[10px] text-muted-foreground hover:bg-secondary">{example}</button>)}</div>
      <div className="mt-4 flex justify-end"><button onClick={() => void run()} disabled={busy || text.trim().length < 6} data-testid="button-parse-moment" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}Make it a rule</button></div>
      <ErrorNote message={error} />
      {parsed && <div className="mt-5 space-y-3 border-t border-border pt-4" data-testid="moment-preview">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-[13px] font-extrabold">{parsed.description ?? parsed.message}</div><AiTraceBadge trace={parsed.ai} /></div>
        {parsed.unmatched.length > 0 && parsed.rule && <p className="text-[11px] text-amber-700 dark:text-amber-300">Not part of the rule: {parsed.unmatched.join('; ')}</p>}
        {parsed.preview && <div className="space-y-1.5">{parsed.preview.results.map((result, index) => <div key={index} className="flex items-start gap-2 text-[11px]">{result.met ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" /> : <CircleDashed size={13} className="mt-0.5 shrink-0 text-muted-foreground" />}<span><b>{signalLabel(result.condition.signal)}</b> {result.condition.op} {String(result.condition.value)} · now: {result.actual === null ? 'no reading yet' : String(result.actual)}</span></div>)}
          <div className="mt-2 text-[11px] font-bold">{parsed.preview.fires ? 'This rule would play right now.' : 'This rule would not play right now.'}</div></div>}
        {parsed.rule && <div className="flex justify-end"><button onClick={() => void save()} data-testid="button-save-moment" className="rounded-lg border border-primary/40 px-3.5 py-2 text-[11px] font-bold text-primary">Save and send for publisher approval</button></div>}
      </div>}
    </section>

    <div className="grid gap-5 lg:grid-cols-[1fr_.6fr]">
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-2 text-[13px] font-extrabold"><Zap size={15} className="text-primary" />Saved rules</div>
        {saved.length === 0 ? <p className="mt-3 text-[11px] text-muted-foreground">No rules yet.</p> : <div className="mt-3 space-y-2">{saved.map((rule) => <div key={rule.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 text-[11px]"><div><div className="font-bold">{rule.description}</div><div className="mt-1 text-[10px] text-muted-foreground">{rule.status === 'awaiting_publisher_approval' ? 'Waiting for publisher approval' : rule.status} · waits {rule.cooldownMinutes} min before playing again</div></div><button onClick={() => void remove(rule.id)} aria-label="Delete rule" className="rounded p-1 text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button></div>)}</div>}
        <p className="mt-3 text-[10px] text-muted-foreground">Rules are kept in memory on this server for now and reset when it restarts.</p>
      </section>
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
        <div className="text-[13px] font-extrabold">Conditions right now</div>
        {signals ? <div className="mt-3 space-y-1.5 text-[11px]">{Object.entries(signals).filter(([key]) => key !== 'observedAt' && key !== 'sources').map(([key, value]) => <div key={key} className="flex justify-between gap-3"><span className="text-muted-foreground">{signalLabel(key)}</span><span className="font-mono">{String(value)}</span></div>)}
          <div className="mt-3 border-t border-border pt-2 text-[9px] text-muted-foreground">{Object.entries(signals.sources).map(([key, source]) => <div key={key}>{signalLabel(key)}: {source}</div>)}</div>
          <p className="mt-2 text-[9px] text-muted-foreground">Signals with no reading never trigger a rule. Iftar, prayer times, match results and traffic need a connected feed or an operator to set them.</p></div> : <p className="mt-3 text-[11px] text-muted-foreground">Loading…</p>}
      </section>
    </div>
  </div>;
}
