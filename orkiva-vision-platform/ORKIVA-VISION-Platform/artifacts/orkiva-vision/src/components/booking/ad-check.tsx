import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, XCircle } from 'lucide-react';
import { quiet } from '@/components/app-ui';
import { GetHelpLink } from '@/components/get-help';
import type { AdCheck, FitFinding } from '@/lib/market-client';
import { placeList, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

const levelTone: Record<FitFinding['level'], string> = { blocked: 'text-destructive', fix: 'text-amber-700 dark:text-amber-400', tip: 'text-muted-foreground' };
const levelWord: Record<FitFinding['level'], string> = { blocked: 'Not accepted', fix: 'Fix before approval', tip: 'Tip' };

/** One line per thing the check found, with the screens it applies to. */
export function FitList({ findings, testId, flat }: { findings: FitFinding[]; testId?: string; /** Inside a panel that already has a frame: rows with lines between them, not boxes in a box. */ flat?: boolean }) {
  if (!findings.length) return null;
  return <ul className={flat ? 'divide-y divide-foreground/10 border-t border-foreground/10 text-[14px]' : 'space-y-2 text-[14px] sm:text-[13px]'} data-testid={testId}>
    {findings.map((finding) => <li key={finding.id} className={flat ? 'py-2.5 last:pb-0' : 'rounded-lg border border-border p-2.5'}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="font-semibold">{finding.title}</b><span className={`text-[13px] font-semibold ${levelTone[finding.level]}`}>{t(levelWord[finding.level])}</span></div>
      <p className="mt-0.5 text-muted-foreground">{finding.detail}</p>
      <p className="mt-0.5 text-muted-foreground">{finding.screens.length === 1 ? placeName(finding.screens[0]!.name, finding.screens[0]!.nameAr) : `${tf('{n} screens: {names}', { n: finding.screens.length, names: placeList(finding.screens.slice(0, 4).map((s) => placeName(s.name, s.nameAr))) })}${finding.screens.length > 4 ? '…' : ''}`}{finding.matched?.length ? ` · "${finding.matched.join('", "')}"` : ''}</p>
    </li>)}
  </ul>;
}

/**
 * The ad check before sending: one line that says how it went, with everything it found a tap away.
 * Only something that stops the ad (a screen whose owner doesn't take it, or an ad no screen may show) stays open.
 */
export function AdCheckLine({ check, checking, onRemove }: { check: AdCheck | null; checking: boolean; onRemove: (ids: string[]) => void }) {
  if (!check) return checking ? <p role="status" className="flex items-center gap-2 text-[14px] text-muted-foreground" data-testid="ad-check-loading"><Loader2 size={16} className="shrink-0 animate-spin" aria-hidden /> {t('Checking your ad against each screen…')}</p> : null;
  // Something that can't run on any screen here: removing screens wouldn't help, so only the message and the way out show.
  if (check.banned) return <div className="space-y-2 rounded-lg bg-destructive/10 p-3 text-[14px]" role="alert" data-testid="ad-check-banned">
    <p className="flex items-start gap-2 font-semibold"><XCircle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /><span className="min-w-0">{check.banned.message}</span></p>
    <GetHelpLink topic="approval" label="Think this is a mistake? Ask support" />
  </div>;
  const blocked = check.blockedScreens;
  const others = check.findings.filter((finding) => finding.level !== 'blocked');
  const fixes = others.some((finding) => finding.level === 'fix');
  const icon = blocked.length ? <XCircle size={16} className="mt-[3px] shrink-0 text-destructive" aria-hidden /> : fixes ? <AlertTriangle size={16} className="mt-[3px] shrink-0 text-amber-600 dark:text-amber-400" aria-hidden /> : <CheckCircle2 size={16} className="mt-[3px] shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />;
  const line = <span className="flex min-w-0 items-start gap-2">{icon}<span className="min-w-0 font-medium" data-testid="ad-check-summary">{check.summary}</span></span>;
  return <div className={`text-[14px] ${blocked.length ? 'space-y-3 rounded-lg bg-destructive/10 p-3' : ''}`} data-testid="ad-check">
    {blocked.length > 0 && <div role="alert" className="space-y-2" data-testid="ad-check-blocked">
      {line}
      <ul className="space-y-1">{blocked.map((screen) => <li key={screen.id}><b className="font-semibold">{placeName(screen.name)}</b>: {screen.reasons.join('; ')}.</li>)}</ul>
      <button type="button" className={quiet} onClick={() => onRemove(blocked.map((screen) => screen.id))} data-testid="button-remove-blocked">{blocked.length === 1 ? t('Remove this screen') : tf('Remove these {n} screens', { n: blocked.length })}</button>
    </div>}
    {others.length > 0 ? <details className="group">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        {blocked.length ? <span className="font-medium">{t('What else we noticed')}</span> : line}
        <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-muted-foreground">{t('Details')} <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden /></span>
      </summary>
      <FitList findings={others} testId="ad-check-findings" flat />
    </details> : blocked.length ? null : <div className="flex min-h-[44px] items-center">{line}</div>}
  </div>;
}
