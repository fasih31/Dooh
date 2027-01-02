import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { field, quiet } from '@/components/app-ui';
import { copyText, planLink } from '@/lib/booking-link';
import { t } from '@/lib/site-lang';

/** Copies a link with only the picked screens and days, so a colleague opens the same plan in their own account. */
export function CopyPlanLink({ screens, from, to }: { screens: string[]; from: string; to: string }) {
  const [state, setState] = useState<'' | 'done' | 'failed'>('');
  const link = planLink(window.location.origin, { screens, from, to });
  const copy = async () => {
    const done = await copyText(link);
    setState(done ? 'done' : 'failed');
    if (done) window.setTimeout(() => setState(''), 2500);
  };
  return <span className="inline-flex max-w-full flex-wrap items-center gap-2">
    <button type="button" className={quiet} onClick={() => void copy()} data-testid="button-copy-plan">{state === 'done' ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />} <span aria-live="polite">{state === 'done' ? t('Link copied') : t('Copy a link to this plan')}</span></button>
    {state === 'failed' && <input className={`${field} sm:w-72`} readOnly value={link} autoFocus onFocus={(event) => event.target.select()} aria-label={t('Copy this link')} data-testid="input-plan-link" />}
  </span>;
}
