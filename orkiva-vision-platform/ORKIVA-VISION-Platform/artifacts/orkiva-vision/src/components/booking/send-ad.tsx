import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loading, Page, primary, Problem, quiet, Segmented, useLoad } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { AdStep, fileProblem, measureMedia, type AdFile, type AdProblems, type Media } from '@/components/booking/ad-step';
import { CompanyCheckNotice } from '@/components/booking/company-notice';
import { DatesStep, PickedScreens, type DailyHours, type LiveText, type Moment, type MomentAction } from '@/components/booking/dates-step';
import { ForecastPanel } from '@/components/booking/forecast';
import { PickStep } from '@/components/booking/pick-step';
import { CopyPlanLink } from '@/components/booking/plan-link';
import { AiPlanner, plannerStart } from '@/components/booking/planner';
import { ReviewStep } from '@/components/booking/review-step';
import { SentPage } from '@/components/booking/sent';
import { daysCounted, hoursFit, screensCounted } from '@/components/booking/words';
import { hoursText, useApprovalTimes } from '@/components/approval-meter';
import { GetHelpLink } from '@/components/get-help';
import { useScreenFilters } from '@/components/screen-filters';
import { clearHandedAd, waitingAd } from '@/lib/ad-handoff';
import { drawVersion, loadImage, shapeGroups, targetOf, type FitMode, type MadeVersion, type ShapeGroup } from '@/lib/ad-resize';
import { addDays, afterEarliest, dayOf, endOfDay, firstWholeDay, isWholeDays, startInstant, startOfDay, stillAhead, todayInDubai } from '@/lib/booking-dates';
import { LINK_SCREENS, screensInLink } from '@/lib/booking-link';
import { dubaiInput, fromDubai } from '@/lib/booking-time';
import { fmtDate } from '@/lib/dates';
import { isSandboxBuild } from '@/lib/demo-link';
import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import { aed, audiencePackages, bookableScreens, checkAd, forecast, isPrinted, listSubmissions, marketMap, quote, sendAd, uploadAdVersion, when, type AdCheck, type AudiencePackage, type CampaignPlan, type Forecast, type PlanResult, type Quote, type SavedMoment, type Stored, type Submission, type TargetAge } from '@/lib/market-client';
import { momentPhrase } from '@/lib/moment-words';
import { drawSampleAd, SAMPLE_AD } from '@/lib/sample-ad';
import type { FilterState } from '@/lib/screen-filters';
import { t, tf } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';
import './booking.css';

/**
 * Booking in four steps: screens, dates, ad, review. This file holds what was chosen and the calls to the server;
 * each step draws its own part. Nothing has a hidden default: until dates are picked there is a price a day, not a total.
 */
type BookingDraft = {
  picked: string[]; from: string; to: string; hours: DailyHours; title: string; copy: string; landingUrl: string; qrOnScreen: boolean;
  momentAction: MomentAction; momentText: string; liveText: string; livePosition: 'top' | 'bottom'; step: number; fileName: string;
  adPermit?: string; targetAge?: TargetAge | null;
};
const STEPS = ['Screens', 'Dates', 'Ad', 'Review'] as const;
/** What the button at the bottom leads to, so it never just says Next. */
const NEXT = ['Pick dates', 'Add your ad', 'Check and send'] as const;
const NO_HOURS: DailyHours = { start: '', end: '' };
const NO_MOMENT: Moment = { action: 'always', text: '' };
const shortDate = (day: string) => fmtDate(`${day}T12:00:00Z`, { day: 'numeric', month: 'short', timeZone: 'UTC' }, 'en-GB');

/** Loads something the first time it is needed, and keeps it. */
function useWanted<T>(load: () => Promise<T>, wanted: boolean): T | null {
  const [data, setData] = useState<T | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current) return;
    asked.current = true;
    load().then(setData).catch(() => { asked.current = false; });
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

export function SendAdPage() {
  const owner = useWorkspace().session?.sub;
  const screens = useLoad(() => bookableScreens().then((r) => r.screens));
  const list = screens.data;

  // ---------------------------------------------------------------- how the person arrived
  // Screens named in the address (a shared plan, a Book button) or picked while browsing before signing in.
  const [carried] = useState(() => {
    const named = screensInLink(window.location.search);
    if (named.length) return named;
    try { const kept = localStorage.getItem('orkiva.screen') ?? ''; return /^[\w-]{1,80}$/.test(kept) ? [kept] : []; } catch { return []; }
  });
  useEffect(() => { try { localStorage.removeItem('orkiva.screen'); } catch { /* private mode */ } }, []);
  // Fixing a refused ad: start from it, keep its file unless a new one is added, and tell the reviewer what changed.
  const [fixesId] = useState(() => { const id = new URLSearchParams(window.location.search).get('fixes') ?? ''; return /^[\w-]{1,40}$/.test(id) ? id : ''; });
  // An ad just made in the Ad maker ("Use in a booking"): its picture, name and words start this booking.
  const [fromMaker] = useState(() => waitingAd());

  // ---------------------------------------------------------------- what is chosen
  const [view, setView] = useState<'pick' | 'plan'>(() => (new URLSearchParams(window.location.search).get('ask')?.trim() ? 'plan' : 'pick'));
  const [planner, setPlanner] = useState(plannerStart);
  const [picked, setPicked] = useState<string[]>(carried);
  const [filters, setFilters] = useScreenFilters({ carry: true });
  // Dates come from the person: here, in the filter, on a link or from a plan. Ones that have passed are dropped.
  const [from, setFrom] = useState(() => (filters.from && filters.to && filters.to >= filters.from && stillAhead(startOfDay(filters.from)) ? startOfDay(filters.from) : ''));
  const [to, setTo] = useState(() => (from ? endOfDay(filters.to) : ''));
  useEffect(() => { if (!from && (filters.from || filters.to)) setFilters((now) => ({ ...now, from: '', to: '' })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [moved, setMoved] = useState(false);
  const [hours, setHours] = useState<DailyHours>(NO_HOURS);
  const [moment, setMoment] = useState<Moment>(NO_MOMENT);
  // A refused ad's moment as it was saved: sent back as it is unless its words are changed here.
  const [savedMoment, setSavedMoment] = useState<{ text: string; conditions: SavedMoment['conditions'] } | null>(null);
  const [live, setLive] = useState<LiveText>({ text: '', position: 'bottom' });
  const [title, setTitle] = useState('');
  const [copy, setCopy] = useState('');
  const [file, setFile] = useState<AdFile | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [draftFile, setDraftFile] = useState('');
  const [landingUrl, setLandingUrl] = useState('');
  const [qrOnScreen, setQrOnScreen] = useState(true);
  const [adPermit, setAdPermit] = useState('');
  // The ages an AI plan was made for, so the reviewer knows who the ad is aimed at.
  const [targetAge, setTargetAge] = useState<TargetAge | null>(null);
  const [fixing, setFixing] = useState<Stored<Submission> | null>(null);
  const [fixNote, setFixNote] = useState('');
  // Resized versions for screens of another shape, made in this browser.
  const [fits, setFits] = useState<Record<string, FitMode>>({});
  const [made, setMade] = useState<MadeVersion[]>([]);
  const [resizeProblem, setResizeProblem] = useState('');
  const [leftOut, setLeftOut] = useState({ gone: 0, abroad: 0 });

  const pickedScreens = useMemo(() => (list ?? []).filter((s) => picked.includes(s.id)), [list, picked]);
  const printed = pickedScreens.filter((s) => isPrinted(s.details));
  // Printed billboards show one poster all day: no daily hours, moments or live text, and no video.
  const anyPrinted = printed.length > 0;
  const anyDigital = pickedScreens.length > printed.length;
  const dailyHours = !anyPrinted && hours.start && hours.end ? hours : undefined;
  const fixedCountry = pickedScreens.length ? pickedScreens[0]!.country ?? 'AE' : undefined;
  const countryOf = useCallback((id: string) => list?.find((s) => s.id === id)?.country ?? 'AE', [list]);

  /** The booking's days and the filter's are the same days, so the list shows what is free for them and the address keeps them. */
  const setDates = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom); setTo(nextTo); setMoved(false);
    const both = Boolean(nextFrom && nextTo);
    setFilters((now) => ({ ...now, from: both ? dayOf(nextFrom) : '', to: both ? dayOf(nextTo) : '' }));
  };
  const onFilters = (next: FilterState) => {
    if (next.from !== filters.from || next.to !== filters.to) { setFrom(startOfDay(next.from)); setTo(endOfDay(next.to)); setMoved(false); }
    setFilters(next);
  };

  // ---------------------------------------------------------------- steps
  const [step, setStep] = useState(carried.length ? 1 : 0);
  const firstStep = useRef(step);
  const stepNow = useRef(step);
  stepNow.current = step;
  // Coming from Edit on the review: the next button goes straight back there.
  const [editing, setEditing] = useState(false);
  /** Each step forward is a step in the browser's history, so Back goes to the step before instead of leaving the booking. */
  const goTo = useCallback((next: number, replace = next <= stepNow.current) => {
    window.history[replace ? 'replaceState' : 'pushState']({ ...(window.history.state ?? {}), bookingStep: next }, '', window.location.href);
    setStep(next);
    window.requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  }, []);
  const allowed = useRef(0);
  useEffect(() => {
    // Closing a filter or a screen's details also steps back in the history, on the same booking step.
    const onPop = () => {
      const wanted = Math.min((window.history.state as { bookingStep?: number } | null)?.bookingStep ?? firstStep.current, allowed.current);
      if (wanted !== stepNow.current) { setStep(wanted); setEditing(false); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!fromMaker) return;
    clearHandedAd();
    setFile({ name: fromMaker.name, dataUrl: fromMaker.dataUrl }); setTitle(fromMaker.title); setCopy(fromMaker.copy);
    void measureMedia(fromMaker.dataUrl, fromMaker.dataUrl.slice(5, fromMaker.dataUrl.indexOf(';'))).then(setMedia);
  }, [fromMaker]);

  useEffect(() => {
    if (!fixesId) return undefined;
    let on = true;
    listSubmissions('refused').then(({ submissions }) => {
      const found = submissions.find((row) => row.id === fixesId)?.data;
      if (!on || !found) return;
      setFixing(submissions.find((row) => row.id === fixesId)!);
      setPicked(found.screens); setTitle(found.title); setCopy(found.copy);
      const start = dubaiInput(new Date(found.validFrom));
      if (stillAhead(start)) setDates(start, dubaiInput(new Date(found.validTo)));
      if (found.dailyHours) setHours(found.dailyHours);
      if (found.moment) { const text = momentPhrase(found.moment.description); setMoment({ action: found.moment.action, text }); setSavedMoment({ text, conditions: found.moment.conditions }); }
      if (found.adPermit) setAdPermit(found.adPermit);
      if (found.targetAge) setTargetAge(found.targetAge);
      if (found.liveLine) setLive({ text: found.liveLine.template, position: found.liveLine.position });
      if (found.landingUrl) { setLandingUrl(found.landingUrl); setQrOnScreen(found.qrOnScreen !== false); }
      // Its dates may have passed while it waited: then those come first.
      goTo(stillAhead(start) ? 2 : 1, true);
    }).catch(() => undefined);
    return () => { on = false; };
  }, [fixesId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A screen on a link or in a saved booking may no longer take bookings: it is left out, and the page says so.
  useEffect(() => {
    if (!list) return;
    const known = picked.filter((id) => list.some((s) => s.id === id));
    // One booking is for one country, also when a link names screens in two.
    const keep = known.filter((id) => countryOf(id) === countryOf(known[0]!));
    if (keep.length === picked.length) return;
    setLeftOut({ gone: picked.length - known.length, abroad: known.length - keep.length }); setPicked(keep);
    if (!keep.length) goTo(0, true);
  }, [list, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- picking up where they left off
  // Picks, dates and words are kept in this browser while booking, so a reload, a trip to Bills for the company check
  // or a new sign-in doesn't lose them. Files aren't kept. A booking that starts from a link or a refused ad is a new one.
  const fresh = Boolean(fixesId) || carried.length > 0;
  const [draft, setDraft] = useState(() => (fresh ? null : loadDraft<BookingDraft>('booking', owner)));
  useEffect(() => { if (!draft && !fresh && owner) setDraft(loadDraft<BookingDraft>('booking', owner)); }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps
  const resume = (saved: BookingDraft) => {
    const keep = [...new Set([...picked, ...saved.picked.filter((id) => !list || list.some((s) => s.id === id))])];
    setPicked(keep);
    const ahead = stillAhead(saved.from) && saved.to > saved.from;
    if (ahead) setDates(saved.from, saved.to);
    setHours(saved.hours); setLandingUrl(saved.landingUrl); setQrOnScreen(saved.qrOnScreen);
    setMoment({ action: saved.momentAction, text: saved.momentText }); setLive({ text: saved.liveText, position: saved.livePosition });
    setAdPermit(saved.adPermit ?? ''); setTargetAge(saved.targetAge ?? null);
    // An ad just made keeps its own words; only the screens and dates come back.
    if (!fromMaker) { setTitle(saved.title); setCopy(saved.copy); setDraftFile(saved.fileName); }
    setDraft(null); setView('pick');
    goTo(!keep.length ? 0 : ahead ? Math.max(1, Math.min(saved.step, 2)) : 1);
  };
  const [sent, setSent] = useState<{ ad: Stored<Submission>; total: { amount: number; currency?: string } | null } | null>(null);
  useEffect(() => {
    if (fixing || fixesId || sent || draft) return undefined;
    if (!picked.length && !title.trim() && !copy.trim()) return undefined;
    const timer = window.setTimeout(() => saveDraft<BookingDraft>('booking', owner, {
      picked, from, to, hours, title, copy, landingUrl, qrOnScreen, momentAction: moment.action, momentText: moment.text, liveText: live.text, livePosition: live.position, step, fileName: file?.name ?? draftFile, adPermit, targetAge,
    }), 400);
    return () => window.clearTimeout(timer);
  }, [picked, from, to, hours, title, copy, landingUrl, qrOnScreen, moment, live, step, file, owner, fixing, sent, draft, adPermit, targetAge]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the picks differ from the link that brought them, the address stops naming them, so a reload doesn't bring the old ones back.
  useEffect(() => {
    if (!carried.length || (picked.length === carried.length && picked.every((id) => carried.includes(id)))) return;
    const query = new URLSearchParams(window.location.search);
    if (!query.has('screen') && !query.has('screens')) return;
    query.delete('screen'); query.delete('screens');
    const text = query.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
  }, [picked, carried]);

  // ---------------------------------------------------------------- the first day an ad can start
  // An ad approved after its start loses days that were paid for, so the first day leaves time for approval.
  // In the demo a visitor approves and pays the ad themselves within minutes, so it may start today.
  const approval = useApprovalTimes(isSandboxBuild ? undefined : fixedCountry);
  const lead = Math.max(0, ...printed.map((s) => s.details.leadDays ?? 3));
  const { earliest, earliestWhy } = useMemo(() => {
    const today = todayInDubai();
    const approved = approval ? firstWholeDay(approval.suggestedStart) : today;
    const put = lead ? firstWholeDay(Date.now() + lead * 86_400_000 - 3_600_000) : today;
    const first = [today, approved, put].sort().at(-1)!;
    return { earliest: first, earliestWhy: first === today ? null : put >= approved ? 'print' as const : 'approval' as const };
  }, [approval, lead]);
  useEffect(() => {
    const next = afterEarliest(from, to, earliest);
    if (!next) return;
    setDates(next.from, next.to); setMoved(true);
  }, [earliest, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const soon = Boolean(from && !isWholeDays(from, to) && approval && fromDubai(from).getTime() < Date.parse(approval.suggestedStart));
  const startEarliest = () => {
    const length = fromDubai(to).getTime() - fromDubai(from).getTime();
    const last = dayOf(to) >= earliest ? dayOf(to) : addDays(earliest, Math.max(0, Math.round(length / 86_400_000) - 1 || 0));
    setDates(startOfDay(earliest), endOfDay(last));
  };

  // ---------------------------------------------------------------- price and forecast
  const [priced, setPriced] = useState<{ key: string; quote: Quote } | null>(null);
  const [priceProblem, setPriceProblem] = useState('');
  const [outlook, setOutlook] = useState<Forecast | null>(null);
  const dated = Boolean(from && to);
  const request = useCallback(() => ({ screens: picked, validFrom: startInstant(from).toISOString(), validTo: fromDubai(to).toISOString(), dailyHours }), [picked, from, to, dailyHours?.start, dailyHours?.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const askKey = picked.length && dated && list ? JSON.stringify([picked, from, to, dailyHours]) : '';
  useEffect(() => {
    setPriceProblem('');
    if (!askKey) return undefined;
    let on = true;
    const timer = window.setTimeout(() => {
      if (Number.isNaN(fromDubai(to).getTime()) || Number.isNaN(startInstant(from).getTime())) return;
      quote(request()).then((next) => { if (on) setPriced({ key: askKey, quote: next }); })
        .catch((problem) => { if (on) { setPriceProblem(problem instanceof Error ? problem.message : t('Could not price this booking')); } });
    }, 250);
    return () => { on = false; window.clearTimeout(timer); };
  }, [askKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A price counts only for exactly what is chosen now, so an old total never stands beside new dates.
  const price = askKey && priced?.key === askKey && !priceProblem ? priced.quote : null;
  // The forecast is extra: it is asked for only where it shows, and if it fails the booking still works.
  const outlookKey = useRef('');
  const wantsOutlook = step === 1 || step === 3;
  useEffect(() => {
    if (!askKey) { setOutlook(null); outlookKey.current = ''; return undefined; }
    if (!wantsOutlook || outlookKey.current === askKey || !price) return undefined;
    let on = true;
    forecast(request()).then((next) => { if (on) { setOutlook(next); outlookKey.current = askKey; } }).catch(() => { if (on) setOutlook(null); });
    return () => { on = false; };
  }, [askKey, wantsOutlook, price]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- picking
  // Only More filters shows these two, so they load when it opens, or when a link already filters by them.
  const [needMore, setNeedMore] = useState(Boolean(filters.pkg || filters.free || filters.sort === 'free'));
  const packages = useWanted(audiencePackages, needMore);
  const freeToday = useWanted(() => marketMap().then((r) => new Map(r.screens.map((s) => [s.id, s.freeSlots]))), needMore);
  const [pendingCountry, setPendingCountry] = useState<string | null>(null);
  useEffect(() => { if (!fixedCountry) setPendingCountry(null); }, [fixedCountry]);
  // A pick made elsewhere (a link, a refused ad being fixed) shows its country in the filter too.
  useEffect(() => { if (fixedCountry) setFilters((now) => (now.country === fixedCountry ? now : { ...now, country: fixedCountry, city: '', area: '', min: null, max: null })); }, [fixedCountry]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useCallback((id: string) => setPicked((now) => {
    if (now.includes(id)) return now.filter((other) => other !== id);
    // One country per booking: the first pick fixes it.
    return now.length && countryOf(now[0]!) !== countryOf(id) ? now : [...now, id];
  }), [countryOf]);
  const addScreens = (ids: string[], group?: AudiencePackage) => {
    const target = picked.length ? countryOf(picked[0]!) : countryOf(ids[0]!);
    const next = [...new Set([...picked, ...ids.filter((id) => countryOf(id) === target)])];
    setPicked(next);
    // An audience group's hours are used only when every picked screen is on for all of them; otherwise the ad runs whenever each screen is on.
    const fit = group?.hours && next.every((id) => hoursFit(list?.find((s) => s.id === id)?.details?.openHours ?? null, group.hours));
    if (fit && !hours.start && !hours.end) setHours(group.hours!);
  };
  const takePlan = (plan: CampaignPlan, result: PlanResult) => {
    const first = dayOf(dubaiInput(new Date(Date.parse(plan.quote.from) + 3_600_000)));
    setPendingCountry(null);
    setFilters((now) => ({ ...now, country: result.ask.country, city: '', area: '', min: null, max: null }));
    setPicked(plan.screens.map((s) => s.id));
    setDates(startOfDay(first), endOfDay(addDays(first, plan.quote.days - 1)));
    setHours(result.ask.hours ?? NO_HOURS);
    setTargetAge(result.ask.ageMin === null && result.ask.ageMax === null ? null : { min: result.ask.ageMin, max: result.ask.ageMax });
    if (!title && result.ask.product) setTitle(result.ask.product.slice(0, 120));
    goTo(1);
  };
  const clearPicks = () => { setPicked([]); setPendingCountry(null); setTargetAge(null); };
  const removeScreen = (id: string) => { const left = picked.filter((other) => other !== id); setPicked(left); if (!left.length) goTo(0); };

  // ---------------------------------------------------------------- the ad
  const [adProblems, setAdProblems] = useState<AdProblems>({});
  const takeFile = (next: AdFile, mime: string) => { setFile(next); setMedia(null); setAdProblems((now) => ({ ...now, file: undefined })); void measureMedia(next.dataUrl, mime).then(setMedia); };
  const choose = (input: File | undefined) => {
    if (!input) return;
    const problem = fileProblem(input, anyPrinted);
    if (problem) { setAdProblems((now) => ({ ...now, file: problem })); return; }
    const reader = new FileReader();
    reader.onload = () => {
      takeFile({ name: input.name, dataUrl: String(reader.result) }, input.type);
      if (!title) setTitle(input.name.replace(/\.[^.]+$/, ''));
    };
    reader.readAsDataURL(input);
  };
  /** The demo's made-up ad, at the first picked screen's shape. */
  const sampleAd = () => {
    try {
      takeFile({ name: SAMPLE_AD.name, dataUrl: drawSampleAd(pickedScreens[0] ? targetOf(pickedScreens[0].details) : null) }, 'image/png');
      if (!title) setTitle(SAMPLE_AD.title);
      if (!copy) setCopy(SAMPLE_AD.copy);
    } catch (problem) { setAdProblems((now) => ({ ...now, file: problem instanceof Error ? t(problem.message) : t('Something went wrong') })); }
  };
  const groups: ShapeGroup[] = useMemo(() => (media?.kind === 'image' ? shapeGroups(pickedScreens, media) : []), [media, pickedScreens]);
  useEffect(() => {
    if (!file || media?.kind !== 'image' || !groups.length) { setMade([]); return undefined; }
    let on = true;
    setResizeProblem('');
    void loadImage(file.dataUrl).then((img) => {
      if (!on) return;
      setMade(groups.flatMap((group) => {
        const mode = fits[group.key] ?? 'fill';
        return mode === 'off' ? [] : [{ key: group.key, ...drawVersion(img, group, mode), screens: group.screens.map((s) => s.id), fit: mode }];
      }));
    }).catch((problem) => { if (on) { setMade([]); setResizeProblem(problem instanceof Error ? problem.message : t('The picture could not be resized')); } });
    return () => { on = false; };
  }, [file, media, groups, fits]);
  const printedVideo = anyPrinted && Boolean(file?.dataUrl.startsWith('data:video/'));
  const missing = (): AdProblems => ({
    file: printedVideo ? t('Printed billboards need a picture, not a video.') : !file && !fixing ? t('Add a picture or video first.') : undefined,
    title: title.trim() ? undefined : t('Give the ad a name.'),
  });
  const adReady = Boolean((file || fixing) && title.trim()) && !printedVideo;

  // The ad check: owner rules, shape, length and words.
  const [adCheck, setAdCheck] = useState<AdCheck | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (step !== 3 || !picked.length || (!file && !fixing)) return undefined;
    let on = true;
    setChecking(true);
    const timer = window.setTimeout(() => {
      checkAd({ screens: picked, title, copy, media, versions: made.map((v) => ({ width: v.width, height: v.height, screens: v.screens })) })
        .then((result) => { if (on) setAdCheck(result); })
        .catch(() => { if (on) setAdCheck(null); })
        .finally(() => { if (on) setChecking(false); });
    }, 250);
    return () => { on = false; window.clearTimeout(timer); };
  }, [step, picked, title, copy, media, file, made]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- sending
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [change, setChange] = useState<{ from: number; to: number; currency?: string } | null>(null);
  useEffect(() => setChange(null), [askKey]);
  // Versions already sent stay usable when the person presses Send again (a new price, a lost connection).
  const uploads = useRef(new Map<string, string>());
  const submit = async (agreed?: number) => {
    setError('');
    if (!adReady || !picked.length || !dated) { setError(t('Add the file, a name and at least one screen.')); return; }
    const seen = agreed ?? price?.totalAed;
    setBusy(true);
    try {
      const versions: Array<{ creativeId: string; screens: string[]; fit: 'fill' | 'crop' }> = [];
      for (const version of made.filter((v) => v.screens.some((id) => picked.includes(id)))) {
        let id = uploads.current.get(version.dataUrl);
        if (!id) { id = (await uploadAdVersion({ title: `${title.trim()} ${version.width}×${version.height}`, dataUrl: version.dataUrl })).id; uploads.current.set(version.dataUrl, id); }
        versions.push({ creativeId: id, screens: version.screens.filter((screen) => picked.includes(screen)), fit: version.fit });
      }
      const ad = await sendAd({
        title, copy, dataUrl: file?.dataUrl, ...request(),
        ...(fixing ? { fixes: fixing.id, fixNote: fixNote.trim() || undefined } : {}),
        moment: !anyPrinted && moment.action !== 'always' && moment.text.trim() ? { action: moment.action, text: moment.text.trim(), ...(savedMoment?.conditions?.length && savedMoment.text === moment.text ? { conditions: savedMoment.conditions } : {}) } : undefined,
        adPermit: adPermit.trim() || (fixing ? '' : undefined), targetAge: targetAge ?? undefined,
        liveLine: !anyPrinted && live.text.trim() ? { template: live.text.trim(), position: live.position } : undefined,
        landingUrl: landingUrl.trim() || undefined, qrOnScreen: anyDigital ? qrOnScreen : undefined,
        versions: versions.length ? versions : undefined,
        seenTotalAed: seen, seenCurrency: price?.currency,
      });
      const charged = ad.data.price;
      setSent({ ad, total: charged ? { amount: charged.totalAed, currency: charged.currency } : price ? { amount: price.totalAed, currency: price.currency } : null });
      clearDraft('booking', owner); setDraftFile(''); uploads.current.clear();
      setFile(null); setMedia(null); setPicked([]); setTitle(''); setCopy(''); setLandingUrl(''); setMade([]); setFits({}); setFixing(null); setFixNote(''); setSavedMoment(null); setMoment(NO_MOMENT); setLive({ text: '', position: 'bottom' }); setHours(NO_HOURS); setAdPermit(''); setTargetAge(null); setChange(null); setAdCheck(null); setDates('', '');
      setPlanner((now) => ({ ...now, used: '' }));
      window.scrollTo({ top: 0 });
    } catch (problem) {
      const { code, body } = problem as { code?: string; body?: { totalAed?: unknown; currency?: string } | null };
      if (code === 'PRICE_CHANGED' && seen !== undefined) {
        // The price was changed while the person was looking: show the new one and let them decide.
        const now = await quote(request()).catch(() => null);
        if (now) setPriced({ key: askKey, quote: now });
        const next = [now?.totalAed, body?.totalAed].find((total): total is number => typeof total === 'number' && total !== seen);
        if (next !== undefined) { setChange({ from: seen, to: next, currency: now?.currency ?? body?.currency ?? price?.currency }); return; }
      }
      setChange(null);
      setError(problem instanceof Error ? problem.message : t('The ad could not be sent'));
    } finally { setBusy(false); }
  };

  // ---------------------------------------------------------------- the page
  const okScreens = picked.length > 0;
  const okDates = okScreens && dated && !priceProblem;
  const okAd = okDates && adReady;
  const reach = okAd ? 3 : okDates ? 2 : okScreens ? 1 : 0;
  allowed.current = reach;
  // The furthest step seen: a step already done can be opened again from the line at the top.
  const [seenStep, setSeenStep] = useState(0);
  useEffect(() => setSeenStep((now) => Math.max(now, step)), [step]);
  const docked = !sent && (step > 0 || okScreens);
  // The app's own tab bar steps aside on a phone while the booking's bar is there. The last step has no bar, so it comes back.
  const barShown = docked && step < 3;
  useEffect(() => {
    if (!barShown) return undefined;
    document.body.dataset.booking = '';
    return () => { delete document.body.dataset.booking; };
  }, [barShown]);

  if (sent) return <SentPage ad={sent.ad} total={sent.total} onMore={() => { setSent(null); setSeenStep(0); goTo(0, true); }} />;

  const next = () => {
    if (step === 2 && !adReady) {
      setAdProblems(missing());
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="send-ad"] [aria-invalid="true"]')?.focus());
      return;
    }
    setAdProblems({});
    goTo(editing && okAd ? 3 : step + 1);
    setEditing(false);
  };
  const canNext = step === 0 ? okScreens : step === 1 ? okDates : true;
  const perDay = pickedScreens.reduce((sum, s) => sum + s.dailyAed, 0);
  const currency = pickedScreens[0]?.currency;
  const first = dayOf(from);

  return <Page testId="send-ad" title={fixing ? t('Fix and send again') : t('Book screens')}>
    {draft && step === 0 && !picked.length && !(view === 'plan' && planner.result) && (draft.value.picked.length > 0 || draft.value.title.trim()) && <div className="ox-fade space-y-3 rounded-xl bg-muted/60 p-4 text-[15px] sm:flex sm:items-center sm:justify-between sm:gap-4 sm:space-y-0" role="region" aria-label={t('Continue where you left off')} data-testid="booking-draft">
      <p className="min-w-0 [overflow-wrap:anywhere]"><b className="block text-[16px] font-semibold">{t('Continue where you left off?')}</b>
        <span className="text-muted-foreground">{[draft.value.picked.length ? screensCounted(draft.value.picked.length) : '', draft.value.title.trim() ? `“${draft.value.title.trim()}”` : '', tf('saved {when}', { when: when(new Date(draft.savedAt).toISOString()) })].filter(Boolean).join(' · ')}</span></p>
      <div className="flex shrink-0 gap-2">
        <button type="button" className={`${primary} flex-1 sm:flex-none`} onClick={() => resume(draft.value)} data-testid="button-draft-continue">{t('Continue')}</button>
        <button type="button" className={`${quiet} flex-1 sm:flex-none`} onClick={() => { clearDraft('booking', owner); setDraft(null); }} data-testid="button-draft-start-over">{t('Start over')}</button>
      </div>
    </div>}
    {fromMaker && file?.dataUrl === fromMaker.dataUrl && step < 2 && <p role="status" className="rounded-xl bg-muted/60 p-4 text-[15px]" data-testid="ad-from-maker"><b className="font-semibold">{t('Your ad is ready.')}</b> {t('Pick the screens and dates.')}</p>}
    {(leftOut.gone > 0 || leftOut.abroad > 0) && <p role="status" className="rounded-xl bg-amber-500/10 p-4 text-[15px]" data-testid="screens-gone">{[
      leftOut.gone === 1 ? t("One screen can't be booked any more, so it was left out.") : leftOut.gone ? tf("{n} screens can't be booked any more, so they were left out.", { n: leftOut.gone }) : '',
      leftOut.abroad ? t('A booking is for one country, so screens in other countries were left out.') : '',
    ].filter(Boolean).join(' ')}</p>}
    {fixing && <div className="ox-fade space-y-1 rounded-xl bg-amber-500/10 p-4 text-[15px] leading-6" data-testid="fixing-banner">
      <div><b className="font-semibold">{tf('Fixing “{title}”.', { title: fixing.data.title })}</b> {t('The reviewer said:')}</div>
      <div className="font-medium" dir="auto">“{fixing.data.decision?.note}”</div>
      <div className="text-muted-foreground">{t('Everything else is filled in from the refused ad.')}</div>
    </div>}
    <ol className="grid grid-cols-4 gap-2" aria-label={t('Steps')} data-testid="send-ad-steps">
      {STEPS.map((name, index) => <li key={name}>
        <button type="button" disabled={index > Math.min(reach, Math.max(step, seenStep)) && index !== step} onClick={() => { setEditing(false); goTo(index); }} aria-current={index === step ? 'step' : undefined} className="w-full rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
          <span className="block h-1 overflow-hidden rounded-full bg-muted"><span className={`block h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-out rtl:origin-right ${index <= step ? 'scale-x-100' : 'scale-x-0'}`} /></span>
          <span className={`mt-1.5 block text-[14px] leading-5 ${index === step ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{t(name)}</span>
        </button>
      </li>)}
    </ol>
    <p className="sr-only" aria-live="polite">{tf('Step {n} of 4: {name}', { n: step + 1, name: t(STEPS[step]!) })}</p>

    {step > 0 && <CompanyCheckNotice />}
    {step === 0 && <div className="space-y-4">
      <Segmented<'pick' | 'plan'> wide name={t('How to choose screens')} value={view} options={[['pick', t('Pick screens')], ['plan', t('Plan it for me')]] as const} onChange={setView} testId="book-mode" />
      {view === 'plan' ? <AiPlanner state={planner} onState={setPlanner} onUse={takePlan}
        onPlanned={(result) => { if (!picked.length && result.plans.length) setFilters((now) => (now.country === result.ask.country ? now : { ...now, country: result.ask.country, city: '', area: '', min: null, max: null })); }} />
        : <PickStep screens={list} error={screens.error} onRetry={screens.refresh} picked={picked} onToggle={toggle} onAdd={addScreens} onClear={clearPicks}
          filters={filters} onFilters={onFilters} fixedCountry={fixedCountry} pendingCountry={pendingCountry} onPendingCountry={setPendingCountry}
          onSwitchCountry={(code) => { clearPicks(); setFilters((now) => ({ ...now, country: code, city: '', area: '', min: null, max: null })); }}
          packages={packages} freeToday={freeToday} onNeedMore={() => setNeedMore(true)}
          dates={dated ? { from, to, kind: 'local', hours: dailyHours } : null} />}
      <CompanyCheckNotice />
    </div>}
    {step > 0 && !list && (screens.error ? <Problem text={screens.error} onRetry={screens.refresh} /> : <Loading />)}
    {step === 1 && list && <div className="space-y-6">
      <PickedScreens screens={pickedScreens} onRemove={removeScreen} onAdd={() => { setView('pick'); goTo(0); }} />
      <DatesStep screens={pickedScreens} from={from} to={to} onDates={(a, b) => (/Z$/.test(a) ? setDates(dubaiInput(new Date(a)), dubaiInput(new Date(b))) : setDates(a, b))}
        earliest={earliest} earliestWhy={earliestWhy} moved={moved} soon={soon} onUseEarliest={startEarliest}
        hours={hours} onHours={setHours} moment={moment} onMoment={setMoment} live={live} onLive={setLive} problem={priceProblem}
        onSwap={(oldId, newId) => setPicked((now) => [...new Set(now.map((id) => (id === oldId ? newId : id)))])} />
      {outlook && <ForecastPanel outlook={outlook} />}
      {picked.length <= LINK_SCREENS && !fixing && <CopyPlanLink screens={picked} from={dated ? first : ''} to={dated ? dayOf(to) : ''} />}
    </div>}
    {step === 2 && list && <div className="ox-fade"><AdStep file={file} media={media} onFile={choose} onSample={sampleAd} draftFile={draftFile} keepsFile={Boolean(fixing)}
      title={title} onTitle={(text) => { setTitle(text); if (text.trim()) setAdProblems((now) => ({ ...now, title: undefined })); }} copy={copy} onCopy={setCopy}
      landingUrl={landingUrl} onLandingUrl={setLandingUrl} qrOnScreen={qrOnScreen} onQrOnScreen={setQrOnScreen} anyPrinted={anyPrinted} anyDigital={anyDigital}
      slots={pickedScreens.filter((s) => !isPrinted(s.details) && (s.details?.spotSeconds ?? 0) > 0).map((s) => s.details.spotSeconds)} problems={adProblems}
      fit={{ groups, made, fits, onChange: (key, mode) => setFits({ ...fits, [key]: mode }), problem: resizeProblem }} /></div>}
    {step === 3 && list && <ReviewStep title={title} file={file} fixing={fixing} made={made} screens={pickedScreens} from={from} to={to} hours={dailyHours ?? NO_HOURS} targetAge={targetAge} landingUrl={landingUrl}
      onEdit={(to) => { setEditing(true); if (to === 0) setView('pick'); goTo(to); }} onBack={() => goTo(2)} fixNote={fixNote} onFixNote={setFixNote} adPermit={adPermit} onAdPermit={setAdPermit}
      check={adCheck} checking={checking} onRemove={(ids) => { const left = picked.filter((id) => !ids.includes(id)); setPicked(left); setAdCheck(null); if (!left.length) goTo(0); }}
      approval={isSandboxBuild ? <span data-testid="demo-approval-note">{t('In this demo you approve it yourself: send it, then open the reviewer.')}</span>
        : soon ? <span className="text-amber-700 dark:text-amber-400">{t('This start may come before the ad is approved.')}</span>
        : approval?.mostHours ? tf('Most ads are decided within {most}.', { most: approval.mostHours < 1 ? t('an hour') : hoursText(approval.mostHours) }) : null}
      price={price} outlook={outlook} priceProblem={priceProblem} error={error} busy={busy} onSend={() => void submit()} change={change} onAgree={() => void submit(change!.to)} onDecline={() => setChange(null)} />}

    <div><GetHelpLink topic={fixing ? 'approval' : 'booking'} refId={fixing?.id} label="Stuck booking? Get help" className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] text-muted-foreground hover:text-foreground" /></div>

    {/* Once a screen is picked the bar stays at the bottom: what is picked, what it costs, and the next step by name. Before dates it says the price a day, never a total. */}
    {barShown && <div className="bk-bar is-docked" data-testid="send-ad-footer" data-sticky-actions="">
      {step > 0 && <button type="button" className={`${quiet} max-sm:hidden`} onClick={() => goTo(step - 1)}>{t('Back')}</button>}
      <div className="min-w-0 flex-1 text-[16px] leading-5" data-testid="send-ad-footer-text" aria-live="polite">
        {pickedScreens.length > 0 && <>
          <div className="truncate font-semibold tabular-nums" data-testid="send-ad-footer-total">
            {price ? <><span className="sm:hidden">{aed(price.totalAed, price.currency)}</span><span className="max-sm:hidden">{tf('{days} from {date}: {amount}, fee and VAT included', { days: daysCounted(price.days), date: shortDate(first), amount: aed(price.totalAed, price.currency) })}</span></> : <span data-testid="send-ad-footer-count">{screensCounted(pickedScreens.length)}</span>}</div>
          <div className="truncate text-[14px] text-muted-foreground">
            {price ? <><span data-testid="send-ad-footer-count">{screensCounted(pickedScreens.length)}</span><span className="sm:hidden"> · {tf('{days}, all in', { days: daysCounted(price.days) })}</span></> : dated && !priceProblem ? t('Working out the price…') : tf('{amount} a day', { amount: aed(perDay, currency) })}</div>
        </>}
      </div>
      <button type="button" className={`${mainButton} !w-auto !min-w-0 shrink-0 !px-5`} disabled={!canNext} onClick={next} data-testid="button-next-step">{editing && okAd ? t('Back to review') : t(NEXT[step] ?? 'Next')}</button>
    </div>}
  </Page>;
}
