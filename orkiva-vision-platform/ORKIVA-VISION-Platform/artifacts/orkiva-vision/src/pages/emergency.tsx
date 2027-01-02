import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Siren } from 'lucide-react';
import { endAlert, listAlerts, marketMap, sendAlert, when, type AlertClaims, type AlertRecord, type Stored } from '@/lib/market-client';
import { useReviewRights } from '@/lib/approval-authority';
import { card, field, label, Loading, Page, Problem, Section, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { Fold } from '@/components/fold';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { ReviewerNotice } from '@/components/reviewer-notice';
import { counted, listSep, screensCounted } from '@/lib/counted';
import { placeList, placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';

/** Emergency messages: a signed message over the ads, with the screen as people will see it beside the form. */

type Severity = AlertClaims['severity'];
type Draft = { headline: string; message: string; headlineAr: string; messageAr: string; severity: Severity; minutes: number };
const emptyAlert: Draft = { headline: '', message: '', headlineAr: '', messageAr: '', severity: 'emergency', minutes: 60 };
const forHowLong = (minutes: number) => minutes < 60 ? tf('{n} minutes', { n: minutes }) : minutes === 1440 ? t('24 hours')
  : counted(minutes / 60, { one: '1 hour', two: '2 hours', few: '{n} hours, 3 to 10', many: '{n} hours' });

// The same colours, words and sizes as the message on a screen (AlertOverlay in pages/screen-player.tsx), measured
// against this small frame instead of the whole window. Change both together.
const ALERT_STYLE = { emergency: 'bg-red-700', warning: 'bg-amber-600', information: 'bg-blue-700' } as const;
const ALERT_WORD = { emergency: 'Emergency', warning: 'Warning', information: 'Notice' } as const;
const ALERT_WORD_AR = { emergency: 'تنبيه طارئ', warning: 'تحذير', information: 'إشعار' } as const;

/** The message as it will look on a screen. What isn't written yet shows as faint sample words. */
function ScreenPreview({ draft, from }: { draft: Draft; from: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  // As on the screen: the words are as large as the frame allows, and always all there.
  useLayoutEffect(() => {
    const fit = () => {
      const box = frame.current; const text = words.current;
      if (!box || !text) return;
      const room = getComputedStyle(box);
      const high = box.clientHeight - parseFloat(room.paddingTop) - parseFloat(room.paddingBottom);
      let size = 1;
      text.style.setProperty('--fit', '1');
      while (size > 0.2 && (text.offsetHeight > high || text.scrollWidth > text.clientWidth + 1)) { size -= 0.04; text.style.setProperty('--fit', size.toFixed(2)); }
    };
    fit();
    const watch = new ResizeObserver(fit);
    if (frame.current) watch.observe(frame.current);
    return () => watch.disconnect();
  }, [draft.headline, draft.headlineAr, draft.message, draft.messageAr]);
  const big = 'font-extrabold leading-[1.15] text-[calc(var(--fit)*min(7cqw,13cqh))]';
  const small = 'leading-snug text-[calc(var(--fit)*min(3.2cqw,6cqh))]';
  const part = (text: string, sample: string) => text.trim() ? text : <span className="opacity-50">{sample}</span>;
  return <figure className="min-w-0 lg:sticky lg:top-20">
    <figcaption className={label}>{t('How it looks on a screen')}</figcaption>
    {/* The form already reads out every word of it. */}
    <div aria-hidden data-no-translate className="aspect-video w-full overflow-hidden rounded-lg [container-type:size]" data-testid="alert-preview" data-severity={draft.severity}>
      <div ref={frame} className={`flex h-full w-full items-center justify-center overflow-hidden p-[3cqmin] text-center text-white ${ALERT_STYLE[draft.severity]}`}>
        <div ref={words} className="flex w-full flex-col items-center gap-[calc(var(--fit)*2.5cqh)] [overflow-wrap:anywhere]">
          <div className="font-mono text-[max(8px,1.6cqmin)] uppercase tracking-[.3em] text-white/80"><span dir="ltr">{ALERT_WORD[draft.severity]}</span> · <span dir="rtl">{ALERT_WORD_AR[draft.severity]}</span></div>
          <div dir="ltr" lang="en" className={big}>{part(draft.headline, 'Headline')}</div>
          <div dir="rtl" lang="ar" className={big}>{part(draft.headlineAr, 'العنوان')}</div>
          <div dir="ltr" lang="en" className={small}>{part(draft.message, 'What people should do')}</div>
          <div dir="rtl" lang="ar" className={small}>{part(draft.messageAr, 'ما المطلوب من الناس')}</div>
          <div className="font-mono text-[max(8px,1.4cqmin)] text-white/80">{from}</div>
        </div>
      </div>
    </div>
  </figure>;
}

export function EmergencyPage() {
  const uid = useId();
  const { canAct } = useReviewRights();
  const office = useWorkspace().session?.organizationName ?? '';
  const alerts = useLoad(() => listAlerts().then((r) => r.alerts));
  // Digital screens by area, permit or not: an emergency message reaches them all. A printed billboard can't show one.
  const places = useLoad(() => marketMap().then((r) => r.screens.filter((s) => s.details?.format !== 'printed')));
  const areas = useMemo(() => [...new Set((places.data ?? []).map((s) => s.area))].sort(), [places.data]);
  const [form, setForm] = useState<Draft>(emptyAlert);
  // Where it shows is always picked: every screen, or some areas. Nothing is picked to begin with.
  const [where, setWhere] = useState<'' | 'every' | 'areas'>('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const count = (places.data ?? []).filter((s) => where === 'every' || (where === 'areas' && picked.includes(s.area))).length;
  const missing = [
    where === 'every' || (where === 'areas' && picked.length) ? '' : t('where it shows'),
    form.headline.trim() && form.message.trim() ? '' : t('the English headline and message'),
    form.headlineAr.trim() && form.messageAr.trim() ? '' : t('the Arabic headline and message'),
  ].filter(Boolean);
  const send = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const sent = await sendAlert({ ...form, everyScreen: where === 'every', areas: where === 'areas' ? picked : [] });
      const n = sent.data.claims.screens.length;
      const now = sent.data.reachedNow ?? 0;
      setDone(`${tf('Sent. It shows on {screens} until {time}.', { screens: screensCounted(n), time: when(sent.data.claims.validTo) })}${now < n ? ` ${tf('Connected right now: {n}. A screen that is offline shows it as soon as it reconnects.', { n: now })}` : ''}`);
      setForm(emptyAlert); setPicked([]); setWhere('');
      await alerts.refresh();
    } catch (problem) { setError(t(problem instanceof Error ? problem.message : 'The message could not be sent')); } finally { setBusy(false); }
  };
  const stop = async (id: string) => {
    setBusy(true); setDone('');
    try { await endAlert(id); setDone(t('Ended. Screens that are connected go back to their ads now.')); await alerts.refresh(); }
    catch (problem) { alerts.setError(problem instanceof Error ? problem.message : t('Could not end it')); } finally { setBusy(false); }
  };
  const live = (alerts.data ?? []).filter((a) => a.status === 'live');
  const earlier = (alerts.data ?? []).filter((a) => a.status !== 'live').slice(0, 30);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((now) => ({ ...now, [key]: value }));
  const words = (key: 'headline' | 'message' | 'headlineAr' | 'messageAr', name: string) => {
    const arabic = key.endsWith('Ar'); const long = key.startsWith('message');
    const shared = { id: `${uid}-${key}`, className: field, dir: arabic ? 'rtl' : 'ltr', lang: arabic ? 'ar' : 'en', value: form[key], maxLength: long ? 280 : 80, 'data-testid': `input-alert-${long ? 'message' : 'headline'}${arabic ? '-ar' : ''}` } as const;
    return <div><label htmlFor={shared.id} className={label}>{name}</label>
      {long ? <textarea {...shared} rows={3} onChange={(e) => set(key, e.target.value)} /> : <input {...shared} onChange={(e) => set(key, e.target.value)} />}</div>;
  };
  const row = (a: Stored<AlertRecord>) => <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-[14px]">
    <div className="min-w-0 flex-1 basis-[220px]"><div className="font-medium [overflow-wrap:anywhere]">{siteLang() === 'ar' && a.data.claims.headlineAr ? a.data.claims.headlineAr : a.data.claims.headline}</div>
      <div className="text-[13px] text-muted-foreground">{a.data.claims.areas.length ? placeList(a.data.claims.areas.map((area) => placeName(area))) : t('all areas')} · {screensCounted(a.data.claims.screens.length)} · {a.status === 'live' ? tf('until {date}', { date: when(a.data.claims.validTo) }) : tf('ended {date}', { date: when(a.data.endedBy?.at ?? a.data.claims.validTo) })}</div></div>
    {a.status === 'live' && canAct && <ConfirmStep label={t('End now')} question={t('End this message now? It comes off every screen it is on, and the ads carry on.')} yes={t('Yes, end it')} tone="danger" busy={busy} onYes={() => stop(a.id)} testId={`alert-end-${a.id}`} />}
  </li>;

  // While ORKIVA Verification reviews this office's countries the server refuses the list; say why instead of a form that can't send.
  if (isReviewOff(alerts.error)) return <Page testId="emergency" title={t('Emergency messages')}><ReviewOffNotice /></Page>;
  return <Page testId="emergency" title={t('Emergency messages')}>
    <ReviewerNotice testId="emergency-reviewer-notice" what="messages" />
    {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" data-testid="alert-done">{done}</p>}
    <Problem text={alerts.error} onRetry={alerts.refresh} />
    {live.length > 0 && <Section title={tf('On screens now: {n}', { n: live.length })}><ul className={`${card} divide-y divide-border !py-1`}>{live.map(row)}</ul></Section>}
    {canAct && <section className={`${card} grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`} aria-label={t('New message')}>
      <div className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor={`${uid}-type`} className={label}>{t('Type')}</label><select id={`${uid}-type`} className={field} value={form.severity} onChange={(e) => set('severity', e.target.value as Severity)} data-testid="select-alert-type"><option value="emergency">{t('Emergency (red)')}</option><option value="warning">{t('Warning (amber)')}</option><option value="information">{t('Information (blue)')}</option></select></div>
          <div><label htmlFor={`${uid}-show-for`} className={label}>{t('Show for')}</label><select id={`${uid}-show-for`} className={field} value={form.minutes} onChange={(e) => set('minutes', Number(e.target.value))}>{[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{forHowLong(m)}</option>)}</select></div>
          <div><label htmlFor={`${uid}-where`} className={label}>{t('Where it shows')}</label><select id={`${uid}-where`} className={field} value={where} onChange={(e) => setWhere(e.target.value as typeof where)} data-testid="select-alert-where"><option value="">{t('Pick one')}</option><option value="every">{t('Every screen')}</option><option value="areas">{t('Only some areas')}</option></select></div>
        </div>
        {where === 'areas' && (places.error ? <Problem text={`${t('The areas could not be loaded, so you can\'t pick one.')} ${t(places.error)}`} onRetry={places.refresh} /> : !places.data ? <Loading />
          : areas.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No digital screens are registered yet.')}</p>
            : <div role="group" aria-label={t('Areas')} className="flex flex-wrap gap-2">{areas.map((a) => { const on = picked.includes(a); return <button key={a} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== a) : [...picked, a])} className={`min-h-[44px] rounded-full border px-4 text-[14px] font-medium sm:min-h-[38px] pointer-coarse:min-h-[44px] ${on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted'}`}>{placeName(a)}</button>; })}</div>)}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">{words('headline', t('English headline'))}{words('message', t('English message'))}</div>
          <div className="space-y-3">{words('headlineAr', t('Arabic headline'))}{words('messageAr', t('Arabic message'))}</div>
        </div>
      </div>
      <ScreenPreview draft={form} from={office} />
      <div className="space-y-2 lg:col-span-2">
        <Problem text={error} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ConfirmStep label={<><Siren size={14} aria-hidden /> {t('Review and send')}</>} tone="danger" disabled={missing.length > 0} busy={busy} onYes={send} yes={t('Send now')} testId="button-alert-review"
            question={`${t('Send this message?')} ${tf('It covers the ads on {where} for {duration}.', { where: where === 'every' ? t('every screen') : tf('screens in {areas}', { areas: placeList(picked.map((area) => placeName(area))) }), duration: forHowLong(form.minutes) })}${places.data ? ` ${tf('Screens: {n}.', { n: count })}` : ''}`} />
          {missing.length > 0 && <span className="text-[14px] text-muted-foreground">{tf('Still needed: {items}.', { items: missing.join(listSep()) })}</span>}
        </div>
      </div>
    </section>}
    {!alerts.data ? (alerts.error ? null : <Loading />) : <>
      {!live.length && <p className="text-[14px] text-muted-foreground" data-testid="no-live-alert">{t('No message is showing right now.')}</p>}
      {earlier.length > 0 && <Fold className={`${card} !py-1`} title={tf('Earlier messages ({n})', { n: earlier.length })} testId="earlier-alerts"><ul className="divide-y divide-border">{earlier.map(row)}</ul></Fold>}
    </>}
  </Page>;
}
