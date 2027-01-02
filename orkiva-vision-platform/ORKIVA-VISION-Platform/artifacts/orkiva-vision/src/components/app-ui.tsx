import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { keepAnswer, keptAnswer } from '@/lib/kept-answers';
import { sessionTurn } from '@/lib/session-cache';
import { t } from '@/lib/site-lang';

/**
 * The look every signed-in page shares: one spacing scale (4, 8, 12, 16, 24, 32), two heading sizes,
 * one kind of card, one kind of button and field. Kept apart from the pages, so a small part of a page
 * never pulls a whole other page with it.
 */

/** One level of box only: inside a card, use a line or a quiet fill, never a second border. */
export const card = 'rounded-xl border border-card-border bg-card p-4 sm:p-5';
export const button = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-[15px] font-medium transition disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[40px] pointer-coarse:min-h-[44px]';
export const primary = `${button} bg-primary text-primary-foreground hover:opacity-90`;
export const quiet = `${button} border border-border bg-card text-foreground hover:bg-muted`;
/** A secondary button that removes, suspends or refuses: red words and border, so it never looks like the next step. */
export const danger = `${button} border border-destructive/45 bg-card text-destructive hover:bg-destructive/10`;
export const field = 'w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2.5 text-[16px] outline-none focus:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-[15px] pointer-coarse:min-h-[44px] pointer-coarse:text-[16px]';
export const label = 'mb-1.5 block text-[14px] font-medium text-foreground/80';
/** A section's title on a page or in a card. */
export const h2Class = 'text-[18px] font-semibold leading-6 tracking-[-.015em]';

/**
 * One page: its title, an optional line that adds something, and quiet actions at the far end of the title.
 * Everything on it is 32px apart (24px on a phone), and a heading sits 12px above what it names.
 */
export function Page({ title, intro, actions, children, testId, bare }: { title: string; intro?: string; actions?: ReactNode; children: ReactNode; testId: string; bare?: boolean }) {
  return <div className="app-page mx-auto w-full max-w-[1040px] space-y-6 sm:space-y-8" data-testid={testId}>
    <header className={bare ? 'sr-only' : 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3'}>
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-[1.2] tracking-[-.025em]">{title}</h1>
        {intro && <p className="mt-1.5 max-w-xl text-[16px] leading-6 text-muted-foreground">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
    {children}
  </div>;
}

/** A titled part of a page, with its own quiet action at the far end of the title. */
export function Section({ title, hint, action, children, testId }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; testId?: string }) {
  return <section className="space-y-3" data-testid={testId}>
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0"><h2 className={h2Class}>{title}</h2>{hint && <p className="mt-0.5 text-[15px] text-muted-foreground">{hint}</p>}</div>
      {action}
    </div>
    {children}
  </section>;
}

/** A choice between a few views or periods: one rounded track with the current one raised, never a row of black buttons. */
export function Segmented<T extends string | number>({ name, value, options, onChange, testId, wide }: { name: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void; testId?: string; wide?: boolean }) {
  return <div role="group" aria-label={name} data-testid={testId} className={`inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1 ${wide ? 'w-full sm:w-auto' : ''}`}>
    {options.map(([option, text]) => <button key={String(option)} type="button" aria-pressed={option === value} onClick={() => onChange(option)} data-testid={testId ? `${testId}-${option}` : undefined}
      className={`inline-flex min-h-[44px] items-center justify-center rounded-md px-4 text-[15px] font-medium transition-colors sm:min-h-[36px] pointer-coarse:min-h-[44px] ${wide ? 'flex-1 sm:flex-none' : ''} ${option === value ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/.12)] dark:bg-white/15' : 'text-muted-foreground hover:text-foreground'}`}>{text}</button>)}
  </div>;
}

/** Something went wrong. Give it an id, and name that id on the field it is about (aria-describedby). */
export function Problem({ text, onRetry, id }: { text: string; onRetry?: () => unknown; id?: string }) {
  return text ? <div id={id} role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-[15px] text-destructive">
    <span>{text}</span>
    {onRetry && <RetryButton onRetry={onRetry} />}
  </div> : null;
}

function RetryButton({ onRetry }: { onRetry: () => unknown }) {
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-destructive/30 px-3 py-1.5 font-semibold hover:bg-destructive/10 disabled:opacity-60"
    onClick={() => { setBusy(true); void Promise.resolve(onRetry()).finally(() => { if (live.current) setBusy(false); }); }}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{busy ? t('Trying…') : t('Try again')}</button>;
}

export function Loading() {
  return <div role="status" aria-live="polite" className="flex items-center gap-2 text-[15px] text-muted-foreground"><Loader2 size={14} className="animate-spin" aria-hidden /> {t('Loading…')}</div>;
}

export function Stat({ name, value, tone, hint }: { name: string; value: ReactNode; tone?: 'good' | 'bad' | 'warn'; hint?: string }) {
  // A long amount (AED 1,234,567.50) is a size smaller on phones, so it never breaks in the middle of the number.
  const long = typeof value === 'string' && value.length > 11;
  const color = tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-amber-600' : tone === 'good' ? 'text-emerald-600' : '';
  return <div className="min-w-0 border-t border-border pt-4"><div className="text-[14px] text-muted-foreground">{name}</div><div className={`mt-1 break-words text-[22px] font-semibold leading-tight tracking-[-.025em] tabular-nums sm:text-[24px] ${long ? 'max-sm:text-[18px]' : ''} ${color}`}>{value}</div>{hint && <div className="mt-1 text-[13px] text-muted-foreground">{hint}</div>}</div>;
}

/**
 * Loads a page's data. With `key`, going back to the page within 30 seconds shows its last answer at once and asks for
 * a fresh one quietly. Give each list on a page its own key. Leave it out where the answer fills a form the person
 * edits, or where an old figure for a moment would mislead. Kept in memory only, and emptied when the session changes.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = [], { clear = false, key = '' }: { /** Another period or list: show a loading line, never the old figures under the new choice. */ clear?: boolean; key?: string } = {}) {
  const name = key && `${window.location.pathname} ${key} ${JSON.stringify(deps)}`;
  const [data, setData] = useState<T | null>(() => keptAnswer<T>(name));
  const [error, setError] = useState('');
  const turn = useRef(0);
  const refresh = useCallback(async () => {
    // Only the newest request counts, so a slow older answer never replaces a newer one.
    const mine = ++turn.current;
    const asked = sessionTurn();
    try { const next = await load(); if (mine === turn.current) { keepAnswer(name, next, asked); setData(next); setError(''); } }
    catch (problem) { if (mine === turn.current) setError(problem instanceof Error ? problem.message : t('Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { if (clear) { setData(keptAnswer<T>(name)); setError(''); } void refresh(); }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, refresh, setError };
}

