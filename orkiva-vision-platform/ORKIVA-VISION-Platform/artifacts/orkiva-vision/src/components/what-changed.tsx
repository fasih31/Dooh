import type { ReactNode } from 'react';
import type { AdChange, FixOf } from '@/lib/market-client';
import { momentSentence } from '@/lib/moment-words';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';

/**
 * For the reviewer: a refused ad came back. The refusal note sits next to
 * exactly what the brand changed, so the second review is quick.
 */

const changeLabels: Record<AdChange['what'], string> = {
  file: 'File', words: 'Words on the ad', name: 'Name', screens: 'Screens', dates: 'Dates', hours: 'Daily hours', website: 'Website behind the QR codes', moment: 'When it plays', live: 'Live text over the ad', permit: 'Ad permit number',
};

function Change({ change }: { change: AdChange }) {
  if (change.what === 'words' && change.parts) {
    return <div className="leading-relaxed" dir="auto" data-testid="change-words">
      {change.parts.map((part, index) => part.kind === 'same'
        ? <span key={index}>{part.text} </span>
        : part.kind === 'added'
          ? <ins key={index} className="rounded bg-emerald-500/15 px-0.5 text-emerald-800 no-underline dark:text-emerald-300" title={t('Added')}>{part.text}</ins>
          : <del key={index} className="rounded bg-destructive/10 px-0.5 text-destructive" title={t('Taken out')}>{part.text}</del>)}
    </div>;
  }
  if (change.what === 'screens') {
    return <div className="space-y-0.5">
      {(change.added ?? []).length > 0 && <div><span className="font-medium text-emerald-700 dark:text-emerald-400">{t('Added')}: </span>{change.added!.join(', ')}</div>}
      {(change.removed ?? []).length > 0 && <div><span className="font-medium text-destructive">{t('Taken out')}: </span>{change.removed!.join(', ')}</div>}
    </div>;
  }
  if (change.what === 'file') return <div>{change.label === 'New file' ? t('A new file was sent.') : t(change.label)}</div>;
  const shown = (value: string | undefined) => (change.what === 'moment' ? momentSentence(t(value ?? '')) : t(value ?? ''));
  return <div className="flex flex-wrap items-center gap-x-2" dir="auto">
    <del className="text-muted-foreground">{shown(change.before)}</del>
    <span aria-hidden className="text-muted-foreground rtl:rotate-180">→</span>
    <span className="font-medium">{shown(change.after)}</span>
  </div>;
}

/** What changed, as short names for one line: "Words on the ad, Dates". */
export const changedWhat = (fix: FixOf) => fix.changes.map((change) => t(changeLabels[change.what]));

/** Every change with what it was before. The new picture is already on the page, so only the old one is shown here. */
export function WhatChanged({ fix, preview }: { fix: FixOf; preview: (creativeId: string, mime: string) => ReactNode }) {
  const said = { name: fix.refusedBy || t('the reviewer'), date: fmtDate(fix.refusedAt, { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') };
  return <div className="space-y-3 rounded-lg bg-muted/50 p-3 text-[14px]" data-testid="what-changed">
    <p className="text-[13px] text-muted-foreground">{fix.asked ? tf('Changes asked by {name} on {date}', said) : tf('Refused by {name} on {date}', said)}</p>
    {fix.brandNote && <p><span className="text-muted-foreground">{t('What the brand says they changed:')}</span> <bdi data-no-translate>“{fix.brandNote}”</bdi></p>}
    <ul className="space-y-2" data-testid="what-changed-list">
      {fix.changes.map((change) => <li key={change.what}>
        <div className="text-[13px] text-muted-foreground">{t(changeLabels[change.what])}</div>
        <Change change={change} />
      </li>)}
    </ul>
    {fix.sameFile
      ? <p className="font-medium text-amber-700 dark:text-amber-400" data-testid="what-changed-same-file">{fix.asked ? t('The picture or video is the same file as before.') : t('The picture or video is the same file as the refused ad.')}</p>
      : <div data-testid="what-changed-files"><div className="mb-1 text-[13px] text-muted-foreground">{fix.asked ? t('Before') : t('Refused version')}</div>{preview(fix.before.creativeId, fix.before.mime)}</div>}
  </div>;
}
