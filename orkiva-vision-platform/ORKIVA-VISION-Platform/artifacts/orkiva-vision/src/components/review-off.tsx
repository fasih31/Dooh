import { Link } from 'wouter';
import { BarChart3, Map, ShieldCheck } from 'lucide-react';
import { t } from '@/lib/site-lang';

/** The server's words when a government office's countries are all reviewed by ORKIVA Verification. */
export const REVIEW_OFF = 'Government review is switched off. ORKIVA Verification reviews ads for now.';
export const isReviewOff = (message: string | null | undefined) => (message ?? '').trim() === REVIEW_OFF;

/**
 * Shown to a government reviewer instead of an error while ORKIVA Verification reviews their
 * countries: a calm note on what is happening and what stays open, with no "Try again" that can't help.
 */
export function ReviewOffNotice({ testId = 'review-off' }: { testId?: string }) {
  const link = 'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-[14px] font-medium text-foreground hover:bg-muted sm:min-h-[38px]';
  return <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm" data-testid={testId}>
    <h2 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-.02em]"><ShieldCheck size={17} className="shrink-0 text-primary" aria-hidden />{t('ORKIVA Verification is reviewing for now')}</h2>
    <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{t('Ads, screen permits and emergency messages in your country are reviewed by ORKIVA Verification until government review is switched back on, so nothing waits for you here. Reports and the screen map stay open to you.')}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Link href="/area-reports" className={link}><BarChart3 size={15} aria-hidden />{t('Open reports')}</Link>
      <Link href="/market-map" className={link}><Map size={15} aria-hidden />{t('Open the screen map')}</Link>
    </div>
  </section>;
}
