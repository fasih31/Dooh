import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { MoreHorizontal } from 'lucide-react';
import { screenHealth, spaceOf, when, type Health, type HealthRow } from '@/lib/market-client';
import { AdviceLine } from '@/components/advice-line';
import { card, Loading, Page, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { GetHelpLink } from '@/components/get-help';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { counted } from '@/lib/counted';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';

/** Screen health: what needs someone comes first, each with one thing to press. Screens that are fine are one line each. */

const tone = { good: 'text-emerald-700 dark:text-emerald-400', attention: 'text-amber-700 dark:text-amber-400', problem: 'text-destructive' } as const;
const word = { good: 'Fine', attention: 'Needs a look', problem: 'Fix now' } as const;
const CONNECTS = new Set(['never_connected', 'offline']);
const PERMITS = new Set(['permit_missing', 'permit_refused', 'permit_expired', 'permit_expiring']);
const needsConnecting = (s: HealthRow) => s.format !== 'printed' && s.reasons.some((r) => CONNECTS.has(r.code));
const playsCounted = (n: number) => counted(n, { one: '1 play this week', two: '2 plays this week', few: '{n} plays this week, 3 to 10', many: '{n} plays this week' });

/** The steps to connect one screen, opened from its row. Only one row has them open, so they are on the page once. */
function ConnectSteps({ screen, keys }: { screen: HealthRow; keys: boolean }) {
  const wasOn = screen.reasons.some((r) => r.code === 'offline');
  const steps: ReactNode[] = [
    ...(wasOn ? [t('Check that the screen has power and internet, then reload the player.')] : []),
    <>{t('On the screen itself, open this page in the browser:')} <Link href="/screen-player" className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline sm:min-h-0">{t('Player page')}</Link></>,
    t("Enter this screen's player key there."),
  ];
  return <div className="space-y-3 rounded-lg bg-muted/50 p-3" data-testid="connect-help">
    <ol className="space-y-2">{steps.map((text, i) => <li key={i} className="flex gap-2"><span className="w-4 shrink-0 text-muted-foreground tabular-nums">{i + 1}</span><span className="min-w-0">{text}</span></li>)}</ol>
    {keys && <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><span className="text-muted-foreground">{t('Lost the key?')}</span><PlayerKeyButton screenId={screen.id} screenName={placeName(screen.name, screen.nameAr)} /></div>}
  </div>;
}

function ProblemRow({ screen: s, canFix, keys, open, onToggle }: { screen: HealthRow; canFix: boolean; keys: boolean; open: boolean; onToggle: () => void }) {
  const panel = useId();
  const connect = canFix && needsConnecting(s);
  const permit = canFix && !connect && s.reasons.some((r) => PERMITS.has(r.code));
  return <li className="space-y-3 py-3 text-[14px]" data-testid={`health-${s.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-[240px]">
        <div className="flex flex-wrap items-baseline gap-x-2"><h3 className="font-semibold [overflow-wrap:anywhere]">{placeName(s.name, s.nameAr)}</h3><span className={`text-[13px] font-medium ${tone[s.state]}`}>{t(word[s.state])}</span></div>
        <div className="text-[13px] text-muted-foreground">{placeName(s.area, s.areaAr)}{s.format === 'printed' ? ` · ${t('printed billboard')}` : s.lastSeenAt ? ` · ${tf('seen {date}', { date: when(s.lastSeenAt) })}` : ''}</div>
        {/* How to connect is in the steps, so here it is only what is wrong. */}
        <ul className="mt-1 space-y-1">{s.reasons.map((r) => <li key={r.code}><span>{r.text}</span>{!CONNECTS.has(r.code) && <> <span className="text-muted-foreground">{r.fix}</span></>}</li>)}</ul>
      </div>
      {connect && <button type="button" className={quiet} aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle} data-testid={`connect-${s.id}`}>{t('Connect')}</button>}
      {permit && <Link href={`/listings?edit=${encodeURIComponent(s.id)}`} className={quiet}>{t('Update the permit')}</Link>}
    </div>
    {connect && open && <div id={panel}><ConnectSteps screen={s} keys={keys} /></div>}
  </li>;
}

function FineRow({ screen: s, keys }: { screen: HealthRow; keys: boolean }) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const name = placeName(s.name, s.nameAr);
  const notes = s.reasons.filter((r) => r.level === 'info');
  return <li className="py-1 text-[14px]">
    <div className="flex min-h-[44px] items-center gap-3">
      <div className="min-w-0 flex-1"><h3 className="inline font-medium [overflow-wrap:anywhere]">{name}</h3> <span className="text-[13px] text-muted-foreground">{placeName(s.area, s.areaAr)}{s.format === 'printed' ? <> · <Link href="/print-jobs" className="text-primary hover:underline">{t('print jobs')}</Link></> : s.playsThisWeek > 0 ? ` · ${playsCounted(s.playsThisWeek)}` : ''}</span>
        {notes.map((r) => <span key={r.code} className="block text-[13px] text-muted-foreground">{r.text}</span>)}</div>
      <span className={`shrink-0 text-[13px] ${tone.good}`}>{t('Fine')}</span>
      {keys && s.format !== 'printed' && <button type="button" aria-label={tf('More for {name}', { name })} aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setOpen(!open)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11" data-testid={`health-more-${s.id}`}><MoreHorizontal size={16} aria-hidden /></button>}
    </div>
    {open && <div id={panel} className="flex justify-end pb-2"><PlayerKeyButton screenId={s.id} screenName={name} /></div>}
  </li>;
}

export function ScreenHealthPage() {
  const health = useLoad<Health>(() => screenHealth());
  const { session } = useWorkspace();
  const keys = canGetPlayerKey(session);
  // A government office watches; the people who run the screens fix them.
  const canFix = session ? spaceOf(session) !== 'government' : false;
  const [connecting, setConnecting] = useState('');
  const [all, setAll] = useState(false);
  useEffect(() => { const timer = window.setInterval(() => void health.refresh(), 30_000); return () => window.clearInterval(timer); }, [health.refresh]);
  const rows = health.data?.screens ?? [];
  const wrong = rows.filter((s) => s.state !== 'good');
  const fine = rows.filter((s) => s.state === 'good');
  const now = wrong.filter((s) => s.state === 'problem').length;
  return <Page testId="screen-health" title={t('Screen health')}
    intro={!health.data || !rows.length ? undefined : !wrong.length ? t('Every screen is fine.') : now ? tf('To fix now: {n}. To look at: {m}.', { n: now, m: wrong.length - now }) : tf('To look at: {m}.', { m: wrong.length })}
    actions={<GetHelpLink topic="screens" className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] text-muted-foreground hover:text-foreground" />}>
    <Problem text={health.error} onRetry={health.refresh} />
    {!health.data ? (health.error ? null : <Loading />) : <>
      <AdviceLine written={health.data} aiOnly />
      {rows.length === 0 && <div className={card}><p className="text-[14px] text-muted-foreground">{t('No screens yet. Add a screen to see its health here.')}</p></div>}
      {wrong.length > 0 && <Section title={canFix ? t('Needs you') : t('Needs attention')} testId="health-problems"><ul className={`${card} divide-y divide-border !py-1`}>
        {wrong.map((s) => <ProblemRow key={s.id} screen={s} canFix={canFix} keys={keys} open={connecting === s.id} onToggle={() => setConnecting(connecting === s.id ? '' : s.id)} />)}</ul></Section>}
      {fine.length > 0 && <Section title={tf('Fine ({n})', { n: fine.length })} testId="health-fine"><ul className={`${card} divide-y divide-border !py-1`}>
        {(all ? fine : fine.slice(0, 10)).map((s) => <FineRow key={s.id} screen={s} keys={keys} />)}</ul>
        {fine.length > 10 && !all && <button type="button" className={quiet} onClick={() => setAll(true)}>{tf('Show all {n} screens', { n: fine.length })}</button>}</Section>}
    </>}
  </Page>;
}
