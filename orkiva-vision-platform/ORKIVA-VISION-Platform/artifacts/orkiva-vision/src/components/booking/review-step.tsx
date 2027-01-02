import { useEffect, useId, useState, type ReactNode } from 'react';
import { Loader2, Send } from 'lucide-react';
import { card, field, h2Class, label, primary, Problem, quiet } from '@/components/app-ui';
import { AdCheckLine } from '@/components/booking/ad-check';
import type { AdFile } from '@/components/booking/ad-step';
import type { DailyHours } from '@/components/booking/dates-step';
import { ageWords, daysCounted, fmtDay, listSep, screensCounted } from '@/components/booking/words';
import { ScreenScene } from '@/components/motion';
import { targetOf, type MadeVersion } from '@/lib/ad-resize';
import { apiUrl } from '@/lib/api-url';
import { dayOf, isWholeDays } from '@/lib/booking-dates';
import { aed, countryName, creativeBlobUrl, isPrinted, percentText, vatLabel, views, type AdCheck, type BookableScreen, type Forecast, type Quote, type Stored, type Submission, type TargetAge } from '@/lib/market-client';
import { placeList, placeName } from '@/lib/place-names';
import { dateRangeText } from '@/lib/screen-filters';
import { lh, t, tf } from '@/lib/site-lang';

/** The ad on its first screen: over the screen's own photo, or a drawn one, in the screen's shape. */
function AdOnScreen({ screen, src, video }: { screen: BookableScreen; src: string; video: boolean }) {
  const target = targetOf(screen.details) ?? { width: 16, height: 9 };
  const ratio = target.width / target.height;
  const photo = screen.photos?.[0];
  return <figure className="m-0" data-testid="ad-on-screen">
    <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-black">
      <div className="absolute inset-0 opacity-60 [&>*]:h-full [&>*]:w-full [&>*]:object-cover" aria-hidden>
        {photo ? <img src={apiUrl(photo)} alt="" decoding="async" /> : <ScreenScene id={screen.id} venue={screen.venue} resolution={screen.details?.resolution} orientation={screen.details?.orientation ?? undefined} playing={false} />}
      </div>
      <div className="absolute inset-0 grid place-items-center">
        <div className="grid place-items-center overflow-hidden rounded-[3px] bg-black shadow-[0_10px_40px_rgb(0_0_0/.6)] ring-1 ring-white/50" style={{ aspectRatio: `${target.width} / ${target.height}`, ...(ratio >= 1.6 ? { width: '76%' } : { height: '76%' }) }}>
          {!src ? <Loader2 size={20} className="animate-spin text-white" aria-hidden /> : video ? <video src={src} muted playsInline autoPlay loop className="h-full w-full object-contain" aria-label={t('Your ad')} /> : <img src={src} alt={t('Your ad')} className="h-full w-full object-contain" />}
        </div>
      </div>
    </div>
    <figcaption className="mt-1.5 text-[13px] text-muted-foreground">{tf('A preview on {screen}, not to scale.', { screen: placeName(screen.name, screen.nameAr) })}</figcaption>
  </figure>;
}

function Fact({ name, children, onEdit, edit, testId }: { name: string; children: ReactNode; onEdit?: () => void; edit?: string; testId?: string }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-3" data-testid={testId}>
    <dt className="text-[13px] text-muted-foreground">{name}</dt><dd className="m-0 mt-0.5 [overflow-wrap:anywhere] [grid-column:1]">{children}</dd>
    {onEdit && <dd className="m-0 self-center [grid-column:2] [grid-row:1/span_2]"><button type="button" className="-my-2 inline-flex min-h-[44px] items-center px-2 font-semibold text-primary underline-offset-4 hover:underline" onClick={onEdit} aria-label={edit}>{t('Edit')}</button></dd>}
  </div>;
}

const Row = ({ name, value, testId }: { name: ReactNode; value: string; testId?: string }) => <div className="flex justify-between gap-3"><span className="text-muted-foreground" data-testid={testId}>{name}</span><span className="whitespace-nowrap tabular-nums">{value}</span></div>;

/** Step 4: the ad as it will look, what was chosen, and the price beside it with the one button that sends it. */
export function ReviewStep(p: {
  title: string; file: AdFile | null; fixing: Stored<Submission> | null; made: MadeVersion[]; screens: BookableScreen[]; from: string; to: string; hours: DailyHours; targetAge: TargetAge | null; landingUrl: string;
  onEdit: (step: 0 | 1 | 2) => void; onBack: () => void;
  fixNote: string; onFixNote: (note: string) => void; adPermit: string; onAdPermit: (permit: string) => void;
  check: AdCheck | null; checking: boolean; onRemove: (ids: string[]) => void;
  /** One line on how long approval takes, or the demo's own. */ approval: ReactNode;
  price: Quote | null; outlook: Forecast | null; priceProblem: string; error: string; busy: boolean; onSend: () => void;
  /** The price moved between looking and sending: both totals, and whether to go on. */ change: { from: number; to: number; currency?: string } | null; onAgree: () => void; onDecline: () => void;
}) {
  const uid = useId();
  const { price, check, made, screens, fixing } = p;
  const first = screens[0];
  const [kept, setKept] = useState('');
  // Fixing a refused ad with its own file: the file comes from ORKIVA, since this browser doesn't have it.
  const keptId = !p.file && fixing ? fixing.data.creativeId : '';
  useEffect(() => {
    if (!keptId) { setKept(''); return undefined; }
    let live = true; let url = '';
    creativeBlobUrl(keptId).then((next) => { url = next; if (live) setKept(next); else URL.revokeObjectURL(next); }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [keptId]);
  const video = p.file ? p.file.dataUrl.startsWith('data:video/') : Boolean(fixing?.data.mime.startsWith('video/'));
  const src = (first && made.find((v) => v.screens.includes(first.id))?.dataUrl) || p.file?.dataUrl || kept;
  const dates = isWholeDays(p.from, p.to) ? dateRangeText(dayOf(p.from), dayOf(p.to)) : tf('from {from} to {to}', { from: fmtDay(p.from), to: fmtDay(p.to) });
  const blocked = (check?.blockedScreens.length ?? 0) > 0 || Boolean(check?.banned);

  return <div className="ox-fade grid gap-6 text-[14px] lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8">
    <div className="min-w-0 space-y-4">
      {first && <AdOnScreen screen={first} src={src} video={video} />}
      <dl className="m-0 divide-y divide-border border-y border-border" data-testid="send-ad-summary">
        <Fact name={t('Ad')} onEdit={() => p.onEdit(2)} edit={t('Edit the ad')}><b className="font-semibold"><bdi>{p.title}</bdi></b>{!p.file && fixing ? <span className="text-muted-foreground"> ({t('same file as before')})</span> : null}
          {made.length > 0 && <span className="mt-0.5 block text-muted-foreground" data-testid="send-ad-versions">{t('Resized:')} {made.map((v) => (v.screens.length === 1 ? tf('{size} version for 1 screen', { size: `${v.width}×${v.height}` }) : tf('{size} version for {n} screens', { size: `${v.width}×${v.height}`, n: v.screens.length }))).join(listSep())}</span>}</Fact>
        <Fact name={t('Dates')} onEdit={() => p.onEdit(1)} edit={t('Edit the dates')}>{dates}{p.hours.start && p.hours.end ? `${listSep()}${tf('{start} to {end} daily', { start: p.hours.start, end: p.hours.end })}` : ''}</Fact>
        <Fact name={t('Screens')} onEdit={() => p.onEdit(0)} edit={t('Edit the screens')}>{placeList(screens.map((s) => `${placeName(s.name, s.nameAr)} (${placeName(s.area, s.areaAr)}${isPrinted(s.details) ? `${listSep()}${t('printed')}` : ''})`))}</Fact>
        {p.targetAge && <Fact name={t('Who it is aimed at')} testId="send-ad-ages">{tf('ages {ages}', { ages: ageWords(p.targetAge.min, p.targetAge.max) })}</Fact>}
        {p.landingUrl.trim() && <Fact name={t('QR codes go to')}><bdi>{p.landingUrl.trim()}</bdi></Fact>}
      </dl>
      <AdCheckLine check={check} checking={p.checking} onRemove={p.onRemove} />
      {(check?.permitNeeded || p.adPermit) && !check?.banned && <div data-testid="ad-permit">
        <label htmlFor={`${uid}-ad-permit`} className={label}>{t('Ad permit number (optional)')}</label>
        <input id={`${uid}-ad-permit`} className={field} value={p.adPermit} onChange={(e) => p.onAdPermit(e.target.value)} maxLength={60} dir="ltr" autoComplete="off" aria-describedby={`${uid}-permit-hint`} data-testid="input-ad-permit" />
        <p id={`${uid}-permit-hint`} className="mt-1 text-[13px] text-muted-foreground">{t('Ads like this usually need a permit. Add its number, or the reviewer may ask for it.')}</p>
      </div>}
      {fixing && <div data-testid="fix-note"><label htmlFor={`${uid}-fix-note`} className={label}>{t('What you changed (optional, the reviewer sees it)')}</label><input id={`${uid}-fix-note`} className={field} value={p.fixNote} onChange={(e) => p.onFixNote(e.target.value)} maxLength={300} placeholder={t('e.g. Added the offer terms in Arabic')} data-testid="input-fix-note" /></div>}
    </div>

    <section className={`${card} space-y-3 lg:sticky lg:top-20`} aria-labelledby={`${uid}-price`} data-testid="send-ad-quote">
      <h2 id={`${uid}-price`} className={h2Class}>{t('Price')}</h2>
      <Problem text={p.priceProblem} />
      {!price && !p.priceProblem && <p role="status" className="flex items-center gap-2 text-muted-foreground"><Loader2 size={16} className="animate-spin" aria-hidden /> {t('Working out the price…')}</p>}
      {price && <>
        <div className="space-y-1">
          <Row name={`${tf('{days} of play on {screens}', { days: daysCounted(price.days), screens: screensCounted(price.lines.length) })}${price.dayShare < 1 ? `${listSep()}${tf('{pct}% of each day', { pct: Math.round(price.dayShare * 100) })}` : ''}`} value={aed(price.subtotalAed, price.currency)} />
          {price.lines.some((l) => l.printAed) && <Row name={t('Includes printing and putting up')} value={aed(price.lines.reduce((sum, l) => sum + (l.printAed ?? 0), 0), price.currency)} />}
          {price.serviceFeeAed > 0 && <Row name={tf('ORKIVA service fee {pct}', { pct: percentText(price.brandFeeRate) })} value={aed(price.serviceFeeAed, price.currency)} />}
          <Row testId="send-ad-vat" name={`${t(vatLabel(price.vatRate))}${price.country && price.country !== 'AE' ? ` (${t(countryName(price.country))})` : ''}`} value={aed(price.vatAed, price.currency)} />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border pt-3"><span className="font-semibold">{t('Total, with fee and VAT')}</span><span className="whitespace-nowrap text-[20px] font-semibold tracking-[-.02em] tabular-nums" data-testid="send-ad-total">{aed(price.totalAed, price.currency)}</span></div>
        {price.views > 0 && <p className="text-[13px] text-muted-foreground" data-testid="send-ad-views">{p.outlook && p.outlook.views.high > p.outlook.views.low ? tf('{low} to {high} views expected (estimate)', { low: views(p.outlook.views.low), high: views(p.outlook.views.high) }) : tf('About {n} views expected (estimate)', { n: views(price.views) })}</p>}
      </>}
      <Problem text={p.error} />
      {p.change ? <div role="alertdialog" aria-labelledby={`${uid}-change`} className="space-y-3 rounded-lg bg-amber-500/10 p-3" data-testid="price-changed">
        <p id={`${uid}-change`} className="leading-6">{tf('The price changed from {old} to {new}. Send at the new price?', { old: aed(p.change.from, p.change.currency), new: aed(p.change.to, p.change.currency) })}</p>
        <button type="button" autoFocus className={`${primary} w-full`} disabled={p.busy} onClick={p.onAgree} data-testid="button-send-new-price">{p.busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />} {tf('Send at {amount}', { amount: aed(p.change.to, p.change.currency) })}</button>
        <button type="button" className={`${quiet} w-full`} disabled={p.busy} onClick={p.onDecline}>{t('Not now')}</button>
      </div> : <button type="button" className={`${primary} w-full py-3 text-[15px]`} disabled={p.busy || !price || blocked || !screens.length} onClick={p.onSend} data-testid="button-send-ad">{p.busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />} {p.busy ? t('Sending…') : t('Send for approval')}</button>}
      <p className="text-[13px] text-muted-foreground">{t('You pay after approval, and nothing if it is refused.')} {p.approval}</p>
      <p className="text-[13px] text-muted-foreground" data-testid="send-ad-policies">{t('What applies:')} <a href={lh('/legal/content-policy')} target="_blank" rel="noopener" className="font-medium text-foreground underline underline-offset-4">{t('Advertising Content Policy')}</a> · <a href={lh('/legal/advertiser-terms')} target="_blank" rel="noopener" className="font-medium text-foreground underline underline-offset-4">{t('Advertiser Terms')}</a></p>
      <button type="button" className="inline-flex min-h-[44px] items-center font-medium text-muted-foreground hover:text-foreground" onClick={p.onBack} data-testid="button-review-back">{t('Back')}</button>
    </section>
  </div>;
}
