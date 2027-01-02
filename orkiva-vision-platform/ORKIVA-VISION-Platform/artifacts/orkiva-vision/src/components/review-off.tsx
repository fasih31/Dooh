import { BarChart3, Map } from 'lucide-react';
import { Row, Rows, Tile } from '@/components/rows';
import { t } from '@/lib/site-lang';

/** The server's words when a government office's countries are all reviewed by ORKIVA Verification. */
export const REVIEW_OFF = 'Government review is switched off. ORKIVA Verification reviews ads for now.';
export const isReviewOff = (message: string | null | undefined) => (message ?? '').trim() === REVIEW_OFF;

/**
 * Shown to a government reviewer instead of an error while ORKIVA Verification reviews their
 * countries: a calm note on what is happening and what stays open, with no "Try again" that can't help.
 */
export function ReviewOffNotice({ testId = 'review-off' }: { testId?: string }) {
  return <section className="space-y-3" data-testid={testId}>
    <div className="rounded-xl bg-muted/50 p-5">
      <h2 className="text-[18px] font-semibold leading-6 tracking-[-.015em]">{t('ORKIVA Verification is reviewing for now')}</h2>
      <p className="mt-2 max-w-2xl text-[16px] leading-6 text-muted-foreground">{t('Ads, screen permits and emergency messages in your country are reviewed by ORKIVA Verification until government review is switched back on, so nothing waits for you here. Reports and the screen map stay open to you.')}</p>
    </div>
    <Rows>
      <Row lead={<Tile kind={{ icon: BarChart3, color: '#1d4ed8' }} />} title={t('Open reports')} href="/area-reports" />
      <Row lead={<Tile kind={{ icon: Map, color: '#0f766e' }} />} title={t('Open the screen map')} href="/market-map" />
    </Rows>
  </section>;
}
