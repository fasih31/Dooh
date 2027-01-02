import { lazy, Suspense, useState } from 'react';
import { Loading, useLoad } from '@/components/app-ui';
import { myCompanyCheck } from '@/lib/market-client';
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
    <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-primary" onClick={() => setOpen(false)} data-testid="button-company-check-close">{view?.status === 'waiting' ? t('Back to the booking') : t('Close')}</button>
  </div>;
  if (!view || !view.required || view.status === 'verified') return null;
  const text = view.status === 'waiting'
    ? t("The ORKIVA team is still checking your company. You can prepare the ad now and send it once it's verified.")
    : view.status === 'refused' ? t("Your company document wasn't accepted. Send it again before you send ads.")
    : view.status === 'expired' ? t('Your company document has expired. Send the renewed one before you send ads.')
    : t('Before your first ad, send your trade licence or commercial registration. The ORKIVA team checks it once.');
  return <p className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14px]" data-testid="company-check-notice">{text} {view.status !== 'waiting' && <button type="button" className="inline-flex min-h-[44px] items-center font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setOpen(true)} data-testid="button-company-check-open">{t('Send it now')}</button>}</p>;
}
