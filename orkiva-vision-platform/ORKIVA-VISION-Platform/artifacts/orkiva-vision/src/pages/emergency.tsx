import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CloudLightning, DoorOpen, Droplets, Flame, PencilLine, Siren, TrafficCone } from 'lucide-react';
import { endAlert, listAlerts, marketMap, sendAlert, when, type AlertClaims, type AlertRecord, type Stored } from '@/lib/market-client';
import { useReviewRights } from '@/lib/approval-authority';
import { card, field, h2Class, label, Loading, Page, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { ReviewerNotice } from '@/components/reviewer-notice';
import { ChoiceGrid, ChosenRow, Empty, Row, Rows, SearchBox, Tile } from '@/components/rows';
import { counted, listSep, screensCounted } from '@/lib/counted';
import { THINGS, type Kind } from '@/lib/kinds';
import { placeList, placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';

/**
 * Emergency messages: a signed message over the ads. It starts from what is happening, then the words with the screen
 * as people will see it beside them, then where it shows. Sending always asks once more.
 */

type Severity = AlertClaims['severity'];
type Draft = { headline: string; message: string; headlineAr: string; messageAr: string; severity: Severity; minutes: number };
const emptyAlert: Draft = { headline: '', message: '', headlineAr: '', messageAr: '', severity: 'emergency', minutes: 60 };

/** What is happening, with starter words for the most common cases. The reviewer changes them to fit; their own words are never replaced. */
type What = 'fire' | 'leave' | 'storm' | 'flood' | 'road' | 'other';
type Words = Pick<Draft, 'headline' | 'message' | 'headlineAr' | 'messageAr'>;
const CASES: ReadonlyArray<{ id: What; text: string; kind: Kind; severity: Severity; words?: Words }> = [
  { id: 'fire', text: 'Fire', kind: { icon: Flame, color: '#b91c1c' }, severity: 'emergency', words: { headline: 'Fire in this area', message: 'Keep away. Let emergency services through.', headlineAr: 'حريق في هذه المنطقة', messageAr: 'ابتعدوا عن المكان وأفسحوا الطريق لفرق الطوارئ.' } },
  { id: 'leave', text: 'People must leave', kind: { icon: DoorOpen, color: '#be2a72' }, severity: 'emergency', words: { headline: 'Leave this area now', message: 'Walk calmly to the nearest exit and follow instructions.', headlineAr: 'غادروا هذه المنطقة الآن', messageAr: 'توجهوا بهدوء إلى أقرب مخرج واتبعوا التعليمات.' } },
  { id: 'storm', text: 'Storm warning', kind: { icon: CloudLightning, color: '#3730a3' }, severity: 'warning', words: { headline: 'Storm warning', message: 'Stay indoors. Keep away from the sea and valleys.', headlineAr: 'تحذير من عاصفة', messageAr: 'ابقوا في الداخل وابتعدوا عن البحر والأودية.' } },
  { id: 'flood', text: 'Flooded roads', kind: { icon: Droplets, color: '#1d4ed8' }, severity: 'warning', words: { headline: 'Flooded roads', message: "Don't drive through water. Take another road.", headlineAr: 'طرق غمرتها المياه', messageAr: 'لا تقودوا في المياه. اسلكوا طريقًا آخر.' } },
  { id: 'road', text: 'Road closed', kind: { icon: TrafficCone, color: '#a14a07' }, severity: 'information', words: { headline: 'Road closed', message: 'Please take another road.', headlineAr: 'الطريق مغلق', messageAr: 'يُرجى سلوك طريق آخر.' } },
  { id: 'other', text: 'Something else', kind: { icon: PencilLine, color: '#475569' }, severity: 'emergency' },
];
const WORD_KEYS = ['headline', 'message', 'headlineAr', 'messageAr'] as const;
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
  return <figure className="min-w-0 lg:sticky lg:top-20 lg:order-2 lg:self-start">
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
  const [what, setWhat] = useState<What | null>(null);
  const [choosing, setChoosing] = useState(true);
  const [findArea, setFindArea] = useState('');
  const [more, setMore] = useState(5);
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
      setForm(emptyAlert); setPicked([]); setWhere(''); setWhat(null); setChoosing(true); setFindArea('');
      window.scrollTo({ top: 0 });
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
  const pick = (id: What) => {
    const next = CASES.find((c) => c.id === id)!;
    setForm((now) => {
      const draft = { ...now, severity: next.severity };
      // Only an empty field, or one that still holds starter words, takes the new ones.
      for (const key of WORD_KEYS) if (!now[key].trim() || CASES.some((c) => c.words?.[key] === now[key])) draft[key] = next.words?.[key] ?? '';
      return draft;
    });
    setWhat(id); setChoosing(false);
  };
  const shownAreas = areas.filter((a) => !findArea.trim() || `${a} ${placeName(a)}`.toLowerCase().includes(findArea.trim().toLowerCase()));
  const words = (key: 'headline' | 'message' | 'headlineAr' | 'messageAr', name: string) => {
    const arabic = key.endsWith('Ar'); const long = key.startsWith('message');
    const shared = { id: `${uid}-${key}`, className: field, dir: arabic ? 'rtl' : 'ltr', lang: arabic ? 'ar' : 'en', value: form[key], maxLength: long ? 280 : 80, 'data-testid': `input-alert-${long ? 'message' : 'headline'}${arabic ? '-ar' : ''}` } as const;
    return <div><label htmlFor={shared.id} className={label}>{name}</label>
      {long ? <textarea {...shared} rows={3} onChange={(e) => set(key, e.target.value)} /> : <input {...shared} onChange={(e) => set(key, e.target.value)} />}</div>;
  };
  const row = (a: Stored<AlertRecord>) => <Row key={a.id} lead={<Tile kind={a.status === 'live' ? THINGS.emergency : { ...THINGS.emergency, color: '#475569' }} />}
    title={siteLang() === 'ar' && a.data.claims.headlineAr ? a.data.claims.headlineAr : a.data.claims.headline}
    line={`${a.data.claims.areas.length ? placeList(a.data.claims.areas.map((area) => placeName(area))) : t('all areas')} · ${screensCounted(a.data.claims.screens.length)} · ${a.status === 'live' ? tf('until {date}', { date: when(a.data.claims.validTo) }) : tf('ended {date}', { date: when(a.data.endedBy?.at ?? a.data.claims.validTo) })}`}
    below={a.status === 'live' && canAct && <ConfirmStep label={t('End now')} question={t('End this message now? It comes off every screen it is on, and the ads carry on.')} yes={t('Yes, end it')} tone="danger" busy={busy} onYes={() => stop(a.id)} testId={`alert-end-${a.id}`} />} />;
  const chosen = CASES.find((c) => c.id === what);

  // While ORKIVA Verification reviews this office's countries the server refuses the list; say why instead of a form that can't send.
  if (isReviewOff(alerts.error)) return <Page testId="emergency" title={t('Emergency messages')}><ReviewOffNotice /></Page>;
  return <Page testId="emergency" title={t('Emergency messages')}>
    {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[16px] font-medium text-emerald-800 dark:text-emerald-300" data-testid="alert-done">{done}</p>}
    <Problem text={alerts.error} onRetry={alerts.refresh} />
    {live.length > 0 && <Section title={tf('On screens now: {n}', { n: live.length })}><Rows label={tf('On screens now: {n}', { n: live.length })}>{live.map(row)}</Rows></Section>}
    {canAct && <section className="space-y-6" aria-label={t('New message')}>
      {choosing || !chosen ? <ChoiceGrid name={t('What is happening?')} options={CASES.map((c) => ({ id: c.id, text: t(c.text), kind: c.kind }))} chosen={what} onPick={pick} testId="alert-what" />
        : <ChosenRow kind={chosen.kind} title={t(chosen.text)} line={t('What is happening')} onChange={() => setChoosing(true)} testId="alert-what-chosen" />}
      {/* The rest comes once there is something to say. */}
      {chosen && <div className={`${card} grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <ScreenPreview draft={form} from={office} />
        <div className="min-w-0 space-y-6">
          <div className="space-y-3">
            <div><h2 className={h2Class}>{t('The words')}</h2>{chosen.words && <p className="mt-0.5 text-[15px] text-muted-foreground">{t('Change them to fit what is happening.')}</p>}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-3">{words('headline', t('English headline'))}{words('message', t('English message'))}</div>
              <div className="space-y-3">{words('headlineAr', t('Arabic headline'))}{words('messageAr', t('Arabic message'))}</div>
            </div>
            <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
              <div><label htmlFor={`${uid}-type`} className={label}>{t('Type')}</label><select id={`${uid}-type`} className={field} value={form.severity} onChange={(e) => set('severity', e.target.value as Severity)} data-testid="select-alert-type"><option value="emergency">{t('Emergency (red)')}</option><option value="warning">{t('Warning (amber)')}</option><option value="information">{t('Information (blue)')}</option></select></div>
              <div><label htmlFor={`${uid}-show-for`} className={label}>{t('Show for')}</label><select id={`${uid}-show-for`} className={field} value={form.minutes} onChange={(e) => set('minutes', Number(e.target.value))}>{[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{forHowLong(m)}</option>)}</select></div>
            </div>
          </div>
          <div className="space-y-3">
            <ChoiceGrid name={t('Where it shows')} options={[{ id: 'every', text: t('Every screen') }, { id: 'areas', text: t('Only some areas') }] as const} chosen={where || null} onPick={(id) => setWhere(id as typeof where)} testId="alert-where" />
            {where === 'areas' && (places.error ? <Problem text={`${t('The areas could not be loaded, so you can\'t pick one.')} ${t(places.error)}`} onRetry={places.refresh} /> : !places.data ? <Loading />
              : areas.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('No digital screens are registered yet.')}</p>
                : <>
                  {areas.length > 20 && <SearchBox label={t('Find an area')} value={findArea} onChange={setFindArea} found={tf('Areas found: {n}', { n: shownAreas.length })} testId="alert-area-search" />}
                  <div role="group" aria-label={t('Areas')} className="flex max-h-72 flex-wrap gap-2 overflow-y-auto p-0.5">{shownAreas.map((a) => { const on = picked.includes(a); return <button key={a} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== a) : [...picked, a])} className={`min-h-[44px] rounded-full border px-4 text-[15px] font-medium ${on ? 'border-accent bg-accent/10 text-foreground ring-1 ring-accent' : 'border-border text-muted-foreground hover:bg-muted'}`}>{placeName(a)}</button>; })}</div>
                  {picked.length > 0 && areas.length > 20 && <p className="text-[15px]">{tf('Chosen: {areas}', { areas: placeList(picked.map((area) => placeName(area))) })}</p>}
                </>)}
          </div>
        </div>
        <div className="space-y-3 border-t border-border pt-4 lg:order-3 lg:col-span-2">
          <Problem text={error} />
          {missing.length > 0 && <p className="text-[15px] text-muted-foreground">{tf('Still needed: {items}.', { items: missing.join(listSep()) })}</p>}
          <div className="flex flex-wrap items-center gap-2 [&>button]:min-h-[50px] [&>button]:px-6 [&>button]:text-[16px] [&>button]:font-semibold max-sm:[&>button]:w-full">
            <ConfirmStep label={<><Siren size={18} aria-hidden /> {t('Review and send')}</>} tone="danger" disabled={missing.length > 0} busy={busy} onYes={send} yes={t('Send now')} testId="button-alert-review"
              question={`${t('Send this message?')} ${tf('It covers the ads on {where} for {duration}.', { where: where === 'every' ? t('every screen') : tf('screens in {areas}', { areas: placeList(picked.map((area) => placeName(area))) }), duration: forHowLong(form.minutes) })}${places.data ? ` ${tf('Screens: {n}.', { n: count })}` : ''}`} />
          </div>
        </div>
      </div>}
    </section>}
    {!alerts.data ? (alerts.error ? null : <Loading />) : <>
      {!live.length && (canAct ? <p className="text-[16px] text-muted-foreground" data-testid="no-live-alert">{t('No message is showing right now.')}</p> : <Empty kind={THINGS.emergency} title={t('No message is showing right now.')} testId="no-live-alert" />)}
      {earlier.length > 0 && <Section title={t('Earlier messages')} testId="earlier-alerts"><Rows label={t('Earlier messages')}>{earlier.slice(0, more).map(row)}</Rows>
        {earlier.length > more && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setMore(more + 10)}>{t('Show more')}</button>}</Section>}
    </>}
    <ReviewerNotice testId="emergency-reviewer-notice" what="messages" />
  </Page>;
}
