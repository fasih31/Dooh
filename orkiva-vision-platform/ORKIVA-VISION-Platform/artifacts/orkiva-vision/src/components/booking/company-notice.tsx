import { lazy, Suspense, useState } from 'react';
import { Loading, useLoad } from '@/components/app-ui';
import { myCompanyCheck } from '@/lib/market-client';
import { ChosenRow } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { t } from '@/lib/site-lang';

/** Tells a brand before it starts that ads wait for the company check, and where to send it. */
// The company check form opens right here in the booking, so nobody leaves their picks to go to Bills.
const CompanyCheckCard = lazy(() => import('@/pages/company-check').then((m) => ({ default: m.CompanyCheckCard })));

export function CompanyCheckNotice() {
  const check = useLoad(() => myCompanyCheck().catch(() => null));
  const [open, setOpen] = useState(false);
  const view = check.data;
  if (open) return <div className="space-y-2" data-testid="company-check-inline">
    <Suspense fallback={<Loading />}><CompanyCheckCard onChanged={() => check.refresh()} /></Suspense>
    <button type="button" className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent" onClick={() => setOpen(false)} data-testid="button-company-check-close">{view?.status === 'waiting' ? t('Back to the booking') : t('Close')}</button>
  </div>;
  if (!view || !view.required || view.status === 'verified') return null;
  if (view.status === 'waiting') return <p className="rounded-xl bg-muted/60 p-4 text-[15px] leading-6" data-testid="company-check-notice">{t("The ORKIVA team is still checking your company. You can prepare the ad now and send it once it's verified.")}</p>;
  return <div data-testid="company-check-notice"><ChosenRow kind={THINGS.company} testId="button-company-check-open" change={t('Send')} onChange={() => setOpen(true)}
    title={view.status === 'refused' ? t('Send your company document again') : view.status === 'expired' ? t('Send your renewed company document') : t('Verify your company')}
    line={view.status === 'refused' ? t("The last one wasn't accepted. Needed before you send ads.") : view.status === 'expired' ? t('The old one has expired. Needed before you send ads.') : t('Needed once, before your first ad goes out.')} /></div>;
}
