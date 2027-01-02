import { useReviewRights } from '@/lib/approval-authority';
import { t } from '@/lib/site-lang';

/** Says who reviews, and whether this page is read-only for the person looking. */
export function ReviewerNotice({ testId, what }: { testId: string; what: 'ads' | 'messages' }) {
  const { mode, canAct, team } = useReviewRights();
  if (!team && mode === 'government') return null;
  const text = mode === 'orkiva'
    ? (canAct ? t('ORKIVA Verification is on. You review ads, permits and emergency messages for every country.') : t('ORKIVA Verification is on. ORKIVA administrators and compliance staff review here.'))
    : what === 'ads' ? t('Read only. The government reviewer approves or refuses ads and checks permits.') : t('Read only. The government reviewer sends and ends emergency messages.');
  return <p className="rounded-lg bg-muted/50 p-3 text-[15px] leading-6 text-muted-foreground" data-testid={testId}>{text}</p>;
}
