import type { ReactNode } from 'react';
import { History } from 'lucide-react';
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

export function WhatChanged({ fix, after, preview }: { fix: FixOf; after: { creativeId: string; mime: string }; preview: (creativeId: string, mime: string) => ReactNode }) {
  return <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3" data-testid="what-changed">
    <div className="flex items-center gap-2 font-semibold"><History size={15} className="text-primary" aria-hidden /> {fix.asked ? t('Sent back with the changes asked for') : tf('Sent again after a refusal: "{title}"', { title: fix.title })}</div>
    <div className="rounded-md border border-border bg-background p-2.5 text-[14px]">
      <div className="text-[13px] text-muted-foreground">{(() => { const said = { name: fix.refusedBy || t('the reviewer'), date: fmtDate(fix.refusedAt, { day: 'numeric', month: 'short', year: 'numeric' }) }; return fix.asked ? tf('Changes asked by {name} on {date}', said) : tf('Refused by {name} on {date}', said); })()}</div>
      <div className="mt-0.5" dir="auto">“{fix.note}”</div>
    </div>
    {fix.brandNote && <div className="text-[14px]"><span className="text-muted-foreground">{t('What the brand says they changed:')} </span><span dir="auto">“{fix.brandNote}”</span></div>}
    <ul className="space-y-2 text-[14px]" data-testid="what-changed-list">
      {fix.changes.map((change) => <li key={change.what} className="grid gap-1 sm:grid-cols-[150px_1fr]">
        <span className="text-[13px] font-semibold text-muted-foreground">{t(changeLabels[change.what])}</span>
        <Change change={change} />
      </li>)}
    </ul>
    {fix.sameFile
      ? <p className="text-[13px] font-medium text-amber-700 dark:text-amber-400" data-testid="what-changed-same-file">{fix.asked ? t('The picture or video is the same file as before.') : t('The picture or video is the same file as the refused ad.')}</p>
      : <div className="grid grid-cols-2 gap-2" data-testid="what-changed-files">
        <div className="space-y-1 text-[12px]"><div className="font-semibold text-muted-foreground">{fix.asked ? t('Before') : t('Refused version')}</div>{preview(fix.before.creativeId, fix.before.mime)}</div>
        <div className="space-y-1 text-[12px]"><div className="font-semibold text-muted-foreground">{t('New version')}</div>{preview(after.creativeId, after.mime)}</div>
      </div>}
  </div>;
}
