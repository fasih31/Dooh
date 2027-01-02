import { Link } from 'wouter';
import { Page, quiet } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { verdictText, verdictTone } from '@/components/booking/words';
import { DemoNextStep } from '@/components/demo-role-bar';
import { GetHelpLink } from '@/components/get-help';
import { useReviewRights } from '@/lib/approval-authority';
import { aed, when, type Stored, type Submission } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';

/** After sending: what happens next, and what it will cost once approved. */
export function SentPage({ ad, total, onMore }: { ad: Stored<Submission>; total: { amount: number; currency?: string } | null; onMore: () => void }) {
  // Who reviews now, so no sentence names a government that isn't reviewing.
  const { mode } = useReviewRights();
  const { check } = ad.data;
  const fixes = (check.fit ?? []).filter((f) => f.level === 'fix');
  return <Page testId="send-ad" title={t('Sent for approval')}>
    <section className="max-w-[680px] space-y-6 text-[16px] leading-6" data-testid="send-ad-done">
      <div>
        <p className={`font-semibold ${verdictTone[check.verdict]}`}>{tf('Sent. Content check: {verdict}', { verdict: t(verdictText[check.verdict]) })}</p>
        <p className="mt-1 text-muted-foreground">{check.summary}</p>
        {fixes.length > 0 && <p className="mt-1 text-amber-700 dark:text-amber-400" data-testid="sent-fit">{fixes.map((f) => f.title).join('. ')}. {t('The reviewer sees these too.')}</p>}
      </div>
      {ad.status === 'signoff' && <p className="rounded-xl bg-amber-500/10 p-4 text-amber-800 dark:text-amber-300" data-testid="sent-signoff">
        <b>{t("Waiting for your team's sign-off")}.</b> {tf('Your workflows ask for a sign-off first. The screens are held until {date}, and the reviewer sees the ad once it is signed off.', { date: when(ad.data.signoff?.expiresAt ?? ad.data.validFrom) })} <Link href="/workflows" className="font-semibold underline">{t('Open Workflows')}</Link>
      </p>}
      {total && <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-y border-border py-3" data-testid="sent-total">
        <span className="text-muted-foreground">{t('To pay once approved, with fee and VAT')}</span>
        <b className="whitespace-nowrap text-[22px]">{aed(total.amount, total.currency)}</b>
      </div>}
      <ol className="list-decimal space-y-2 ps-5">
        <li>{mode === 'orkiva' ? t('ORKIVA Verification reviews it, usually within a day.') : t('The government reviewer checks it, usually within a day.')}</li>
        <li>{t('Once approved, the bill shows under Bills. Pay it before the start.')} <Link href="/billing" className="font-semibold text-accent underline-offset-2 hover:underline" data-testid="link-sent-bills">{t('Open Bills')}</Link></li>
        <li>{t('It plays once paid. Refused means nothing to pay.')}</li>
        {ad.data.links?.length ? <li>{t("Each screen has its own QR code. Scans show under Results once it's approved.")}</li> : null}
      </ol>
      <DemoNextStep role="compliance" text={mode === 'orkiva' ? t('Next in this demo: approve the ad as ORKIVA Verification.') : t('Next in this demo: approve the ad as the government reviewer.')} action={t('Open the reviewer')} />
      <div className="flex flex-wrap gap-2">
        <Link href={`/campaigns/${encodeURIComponent(ad.id)}`} className={mainButton} data-testid="button-see-ads">{t('See your ad')}</Link>
        <button type="button" className={`${quiet} max-sm:w-full`} onClick={onMore} data-testid="button-book-more">{t('Book more screens')}</button>
      </div>
    </section>
    <GetHelpLink topic="approval" refId={ad.id} label="Questions about this ad? Get help" />
  </Page>;
}
