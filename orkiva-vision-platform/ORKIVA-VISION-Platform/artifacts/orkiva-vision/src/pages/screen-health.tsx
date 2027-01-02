import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { screenHealth, spaceOf, when, type Health, type HealthRow } from '@/lib/market-client';
import { AdviceLine } from '@/components/advice-line';
import { Loading, Page, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { Empty, NumberTile, Row, Rows, SearchBox, Tile } from '@/components/rows';
import { GetHelpLink } from '@/components/get-help';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { SidePanel } from '@/components/side-panel';
import { counted, listSep } from '@/lib/counted';
import { placeKind, THINGS } from '@/lib/kinds';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';

/** Screen health: what needs someone comes first, each row opening the way to put it right. Screens that are fine are one line each. */

const tone = { good: 'text-emerald-700 dark:text-emerald-400', attention: 'text-amber-700 dark:text-amber-400', problem: 'text-destructive' } as const;
const word = { good: 'Fine', attention: 'Needs a look', problem: 'Fix now' } as const;
const CONNECTS = new Set(['never_connected', 'offline']);
const PERMITS = new Set(['permit_missing', 'permit_refused', 'permit_expired', 'permit_expiring']);
const needsConnecting = (s: HealthRow) => s.format !== 'printed' && s.reasons.some((r) => CONNECTS.has(r.code));
const playsCounted = (n: number) => counted(n, { one: '1 play this week', two: '2 plays this week', few: '{n} plays this week, 3 to 10', many: '{n} plays this week' });

const lastSeen = (s: HealthRow) => `${placeName(s.area, s.areaAr)}${s.format === 'printed' ? ` · ${t('printed billboard')}` : s.lastSeenAt ? ` · ${tf('seen {date}', { date: when(s.lastSeenAt) })}` : ''}`;
const SEARCH_FROM = 20;
const FIRST_FINE = 10;

/** The steps to connect one screen, opened from its row. */
function ConnectSteps({ screen, keys }: { screen: HealthRow; keys: boolean }) {
  const wasOn = screen.reasons.some((r) => r.code === 'offline');
  const steps: ReactNode[] = [
    ...(wasOn ? [t('Check that the screen has power and internet, then reload the player.')] : []),
    <>{t('On the screen itself, open this page in the browser:')} <Link href="/screen-player" className="inline-flex min-h-[44px] items-center font-medium text-accent hover:underline sm:min-h-0">{t('Player page')}</Link></>,
    t("Enter this screen's player key there."),
  ];
  return <div className="space-y-4" data-testid="connect-help">
    <ol className="space-y-3">{steps.map((text, i) => <li key={i} className="flex items-center gap-3 text-[16px] leading-6"><NumberTile n={i + 1} /><span className="min-w-0 flex-1">{text}</span></li>)}</ol>
    {keys && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-4 text-[15px]"><span className="text-muted-foreground">{t('Lost the key?')}</span><PlayerKeyButton screenId={screen.id} screenName={placeName(screen.name, screen.nameAr)} /></div>}
  </div>;
}

/** A screen that needs someone: what is wrong, and where a press leads to put it right. */
function ProblemRow({ screen: s, canFix, onOpen }: { screen: HealthRow; canFix: boolean; onOpen: () => void }) {
  const connect = canFix && needsConnecting(s);
  const permit = canFix && !connect && s.reasons.some((r) => PERMITS.has(r.code));
  return <Row lead={<Tile kind={placeKind(s.venue, s.name)} />} title={placeName(s.name, s.nameAr)} testId={`health-${s.id}`}
    line={<>
      <span className="block">{lastSeen(s)}</span>
      {/* How to connect is in the steps, so here it is only what is wrong. Anything else about the screen is in the panel too. */}
      {(connect ? s.reasons.filter((r) => CONNECTS.has(r.code)) : s.reasons).map((r) => <span key={r.code} className="mt-1 block text-[15px] text-foreground">{r.text}{!CONNECTS.has(r.code) && !permit && <span className="text-muted-foreground"> {r.fix}</span>}</span>)}
      <span className={`mt-1 block font-semibold ${tone[s.state]}`}>{t(word[s.state])}{connect ? ` · ${t('Connect')}` : permit ? ` · ${t('Update the permit')}` : ''}</span>
    </>}
    {...(connect ? { onClick: onOpen, opens: 'dialog' as const } : permit ? { href: `/listings?edit=${encodeURIComponent(s.id)}` } : {})} />;
}

export function ScreenHealthPage() {
  const health = useLoad<Health>(() => screenHealth());
  const { session } = useWorkspace();
  const keys = canGetPlayerKey(session);
  // A government office watches; the people who run the screens fix them.
  const canFix = session ? spaceOf(session) !== 'government' : false;
  const [openId, setOpenId] = useState('');
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  useEffect(() => { const timer = window.setInterval(() => void health.refresh(), 30_000); return () => window.clearInterval(timer); }, [health.refresh]);
  const rows = health.data?.screens ?? [];
  const wanted = search.trim().toLowerCase();
  const found = wanted ? rows.filter((s) => [s.name, s.nameAr, s.area, s.areaAr].some((text) => text?.toLowerCase().includes(wanted))) : rows;
  const wrong = found.filter((s) => s.state !== 'good').sort((a, b) => Number(b.state === 'problem') - Number(a.state === 'problem'));
  const fine = found.filter((s) => s.state === 'good');
  const bad = rows.filter((s) => s.state !== 'good');
  const now = bad.filter((s) => s.state === 'problem').length;
  const opened = rows.find((s) => s.id === openId);
  return <Page testId="screen-health" title={t('Screen health')}
    intro={!health.data || !rows.length ? undefined : !bad.length ? t('Every screen is fine.') : [now ? tf('{n} to fix now', { n: now }) : '', bad.length > now ? tf('{n} to look at', { n: bad.length - now }) : ''].filter(Boolean).join(listSep())}
    actions={<GetHelpLink topic="screens" className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] text-muted-foreground hover:text-foreground" />}>
    <Problem text={health.error} onRetry={health.refresh} />
    {!health.data ? (health.error ? null : <Loading />) : <>
      {rows.length === 0 && <Empty kind={THINGS.screen} title={t('No screens yet.')} line={canFix ? t('Add a screen to see its health here.') : undefined}>{canFix && <Link href="/listings" className={quiet}>{t('Your screens')}</Link>}</Empty>}
      {rows.length > SEARCH_FROM && <SearchBox label={t('Find a screen')} value={search} onChange={setSearch} found={tf('Screens found: {n}', { n: found.length })} testId="health-search" />}
      {rows.length > 0 && found.length === 0 && <p className="text-[15px] text-muted-foreground">{t('No screen matches. Try its name, its area or a shorter word.')}</p>}
      {wrong.length > 0 && <Section title={canFix ? t('Needs you') : t('Needs attention')} testId="health-problems">
        <Rows>{wrong.map((s) => <ProblemRow key={s.id} screen={s} canFix={canFix} onOpen={() => setOpenId(s.id)} />)}</Rows></Section>}
      <AdviceLine written={health.data} aiOnly />
      {fine.length > 0 && <Section title={tf('Fine ({n})', { n: fine.length })} testId="health-fine">
        <Rows>{(all || wanted ? fine : fine.slice(0, FIRST_FINE)).map((s) => {
          const notes = s.reasons.filter((r) => r.level === 'info');
          const line = <>{placeName(s.area, s.areaAr)}{s.format === 'printed' ? ` · ${t('printed billboard')}` : s.playsThisWeek > 0 ? ` · ${playsCounted(s.playsThisWeek)}` : ''}{notes.map((r) => <span key={r.code} className="block">{r.text}</span>)}</>;
          // A printed billboard opens its print jobs; a screen opens its player, where a lost key is replaced.
          return <Row key={s.id} lead={<Tile kind={placeKind(s.venue, s.name)} />} title={placeName(s.name, s.nameAr)} line={line} end={<span className={tone.good}>{t('Fine')}</span>} testId={`health-fine-${s.id}`}
            {...(s.format === 'printed' ? { href: '/print-jobs' } : keys ? { onClick: () => setOpenId(s.id), opens: 'dialog' as const } : {})} />;
        })}</Rows>
        {fine.length > FIRST_FINE && !wanted && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Show fewer') : tf('Show all {n} screens', { n: fine.length })}</button>}</Section>}
    </>}
    {opened && <SidePanel title={placeName(opened.name, opened.nameAr)} subtitle={lastSeen(opened)} onClose={() => setOpenId('')} testId="health-screen"><div className="space-y-5">
      {needsConnecting(opened) ? <><p className="text-[16px] font-medium">{opened.reasons.filter((r) => CONNECTS.has(r.code)).map((r) => r.text).join(' ')}</p><ConnectSteps screen={opened} keys={keys} />{opened.reasons.filter((r) => !CONNECTS.has(r.code)).map((r) => <p key={r.code} className="border-t border-border pt-4 text-[15px] leading-6">{r.text} <span className="text-muted-foreground">{r.fix}</span></p>)}</>
        : <>{opened.format !== 'printed' && <p className={`text-[16px] font-medium ${tone.good}`}>{t('Player connected')}</p>}{keys && <div className="space-y-3"><p className="text-[15px] leading-6 text-muted-foreground">{t("Lost the screen's player key? Get a new one. The old key stops working at once.")}</p><PlayerKeyButton screenId={opened.id} screenName={placeName(opened.name, opened.nameAr)} /></div>}</>}
    </div></SidePanel>}
  </Page>;
}
