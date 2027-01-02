import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { ChevronDown, ChevronLeft, Globe2, Loader2, MapPin, Plus, SlidersHorizontal } from 'lucide-react';
import { Empty, MainAction, mainButton, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { THINGS, type Kind } from '@/lib/kinds';
import {
  addAdminArea, addAdminCity, addAdminCountry, CountryError, getAdminCountry, listAdminCountries, updateAdminArea, updateAdminCity, updateAdminCountry,
  type AdminArea, type AdminCity, type AdminCountry, type AdminCountryRow, type AdminCountryView, type CountryChange, type CountryImpact, type CountryStatus, type PaymentMethod,
} from '@/lib/countries-admin-client';
import { siteLang, t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';

/**
 * Country and city onboarding for the ORKIVA Super Admin (Admin settings, Countries): the list of
 * countries, adding one, and each country's page with its General, Tax and invoices, Approvals and
 * permits, Money, and Cities and areas sections. The server checks every field and the role; these
 * pages say what each setting does and ask before a change that reaches running bookings.
 * A country opens on a short list of its parts, each saying how it is set now.
 */

const card = 'rounded-xl border border-card-border bg-card p-4 sm:p-6';
const button = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-[15px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${button} bg-primary text-primary-foreground hover:opacity-90`;
const quiet = `${button} border border-border bg-card text-foreground hover:bg-muted`;
const field = 'w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2.5 text-[16px] outline-none focus:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelText = 'mb-1.5 block text-[14px] font-medium text-foreground/80';
const help = 'mt-1.5 block text-[14px] leading-5 text-muted-foreground';
const h2 = 'text-[18px] font-semibold tracking-[-.02em]';
const COUNTRY: Kind = { icon: Globe2, color: '#1d4ed8' };
const CITY: Kind = { icon: MapPin, color: '#0f766e' };

const ar = () => siteLang() === 'ar';
const nameOf = (row: { nameEn: string; nameAr: string }) => (ar() ? row.nameAr || row.nameEn : row.nameEn);
const otherName = (row: { nameEn: string; nameAr: string }) => (ar() ? row.nameEn : row.nameAr);
const errorOf = (problem: unknown) => (problem instanceof Error ? t(problem.message) : t('Something went wrong'));
const pct = (value: number) => `${Math.round(value * 100) / 100}%`;
/** "1 area", "12 areas"; in Arabic the one, two, three to ten, and eleven and more forms. */
function areaCount(n: number) {
  if (!ar()) return n === 1 ? '1 area' : `${n} areas`;
  if (n === 1) return 'منطقة واحدة';
  if (n === 2) return 'منطقتان';
  return n % 100 >= 3 && n % 100 <= 10 ? `${n} مناطق` : `${n} منطقة`;
}

const STATUS_WORDS: Record<CountryStatus, string> = { live: 'Live', pilot: 'Pilot', off: 'Off' };
const STATUS_HELP: Record<CountryStatus, string> = {
  live: 'Open to everyone: the public site, sign-up, new screens and bookings.',
  pilot: 'Only for signed-in people: the ORKIVA team adds screens and brands can book. Not on the public site.',
  off: 'No new screens, sign-ups or bookings. Bookings already made keep running.',
};
const STATUS_TONE: Record<CountryStatus, string> = {
  live: 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300',
  pilot: 'bg-amber-500/15 text-amber-900 dark:text-amber-200',
  off: 'bg-muted text-muted-foreground',
};
const SCHEME_WORDS = { zatca: 'ZATCA, with QR code', 'pint-ae': 'PINT AE, through a provider', none: 'Normal invoice' } as const;
const MODE_WORDS = { default: 'Follow the platform setting', government: 'Government reviewers', orkiva: 'ORKIVA Verification' } as const;
const PAYMENT_WORDS: Record<PaymentMethod, string> = { card: 'Card', bank_transfer: 'Bank transfer', mada: 'mada', apple_pay: 'Apple Pay' };
const DAY_WORDS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME_ZONES = ['Asia/Dubai', 'Asia/Riyadh', 'Asia/Qatar', 'Asia/Bahrain', 'Asia/Kuwait', 'Asia/Muscat', 'Africa/Cairo', 'Asia/Amman'];

function StatusPill({ status }: { status: CountryStatus }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold leading-none ${STATUS_TONE[status]}`} data-testid={`status-${status}`}>{t(STATUS_WORDS[status])}</span>;
}

function Shell({ title, intro, back, action, children, testId }: { title: string; intro?: ReactNode; back?: { href: string; label: string }; action?: ReactNode; children: ReactNode; testId: string }) {
  return <div className="mx-auto max-w-[1040px] space-y-6 sm:space-y-8" data-testid={testId}>
    <header>
      {back && <Link href={back.href} className="mb-2 inline-flex min-h-[44px] items-center gap-1 text-[15px] font-semibold text-accent" data-testid="countries-back"><ChevronLeft size={18} aria-hidden className="rtl:-scale-x-100" />{back.label}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-3"><h1 className="min-w-0 text-[28px] font-semibold leading-[1.2] tracking-[-.025em]">{title}</h1>{action}</div>
      {intro && <div className="mt-1.5 max-w-2xl text-[16px] leading-6 text-muted-foreground">{intro}</div>}
    </header>
    {children}
  </div>;
}

function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-[15px] leading-6 text-destructive">{text}</p> : null;
}
function Saved({ text }: { text: string }) {
  return text ? <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-[15px] leading-6 text-emerald-800 dark:text-emerald-300">{text}</p> : null;
}
function Spinner() {
  return <div role="status" className="flex min-h-[64px] items-center justify-center gap-2 text-[14px] text-muted-foreground"><Loader2 size={16} className="animate-spin" aria-hidden />{t('Loading…')}</div>;
}
function Field({ name, hint, children }: { name: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="block min-w-0"><span className={labelText}>{name}</span>{children}{hint && <span className={help}>{hint}</span>}</label>;
}
function Check({ checked, onChange, children, testId }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode; testId?: string }) {
  return <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[16px] leading-6">
    <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
    <span>{children}</span>
  </label>;
}

/** Shown when someone other than a Super Admin opens these pages: the server refuses them too. */
function NotAllowed({ text }: { text: string }) {
  return <div className={card} data-testid="countries-not-allowed"><p className="text-[15px] leading-6">{text}</p></div>;
}

// ------------------------------------------------------------------ the list

export function CountriesPage() {
  const [rows, setRows] = useState<AdminCountryRow[] | null>(null);
  const [problem, setProblem] = useState<{ text: string; forbidden: boolean } | null>(null);
  useEffect(() => {
    listAdminCountries().then((data) => setRows(data.countries), (error) => setProblem({ text: errorOf(error), forbidden: error instanceof CountryError && error.status === 403 }));
  }, []);
  return <Shell testId="admin-countries" title={t('Countries')} action={rows && <Link href="/admin/countries/new" className={primary} data-testid="add-country"><Plus size={16} aria-hidden />{t('Add a country')}</Link>}>
    {problem ? (problem.forbidden ? <NotAllowed text={t('Only an ORKIVA Super Admin can onboard countries and cities')} /> : <Problem text={problem.text} />) : !rows ? <Spinner /> : <div className="space-y-4">
      <Rows testId="countries-list" label={t('Countries')}>{rows.map((row) => <Row key={row.code} href={`/admin/countries/${row.code}`} testId={`country-${row.code}`} lead={<Tile kind={COUNTRY} />} title={nameOf(row)}
        line={<><bdi dir="ltr">{row.currency}</bdi> · {t('VAT')} <bdi dir="ltr">{pct(row.vatPercent)}</bdi> · {t('Cities')}: {row.activeCities === row.cities ? row.cities : tf('{a} of {b}', { a: row.activeCities, b: row.cities })}</>} end={<StatusPill status={row.status} />} />)}</Rows>
      <p className="text-[15px] leading-6 text-muted-foreground">{t('Tax rates and rules here are settings, not advice. Confirm each one with a tax adviser before invoicing in a country.')}</p>
    </div>}
  </Shell>;
}

// ------------------------------------------------------------------ adding a country

export function AddCountryPage() {
  const [, navigate] = useLocation();
  const [form, setForm] = useState({ code: '', iso3: '', nameEn: '', nameAr: '', currency: '', timeZone: '', vatPercent: '0', status: 'pilot' as CountryStatus, latitude: '', longitude: '', label: '' });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try {
      const created = await addAdminCountry({
        code: form.code, iso3: form.iso3, nameEn: form.nameEn, nameAr: form.nameAr, currency: form.currency, timeZone: form.timeZone, vatPercent: form.vatPercent, status: form.status,
        centre: { latitude: form.latitude, longitude: form.longitude, label: form.label },
      });
      navigate(`/admin/countries/${created.country.code}?section=cities&added=1`);
    } catch (error) { setProblem(errorOf(error)); } finally { setBusy(false); }
  };
  return <Shell testId="admin-add-country" title={t('Add a country')} back={{ href: '/admin/countries', label: t('Countries') }}
    intro={t('Start with the basics. A new country starts as a pilot, so only signed-in people see it. Set its tax, approvals, money, cities and areas next, then make it live.')}>
    <form className={`${card} space-y-5`} onSubmit={submit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name={t('Country code')} hint={t('Two letters, like OM for Oman')}><input className={field} dir="ltr" maxLength={2} autoCapitalize="characters" value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} required data-testid="new-code" /></Field>
        <Field name={t('Three-letter code')} hint={t('Like OMN. Used in screen feeds to partners.')}><input className={field} dir="ltr" maxLength={3} value={form.iso3} onChange={(e) => set({ iso3: e.target.value.toUpperCase() })} data-testid="new-iso3" /></Field>
        <Field name={t('Name in English')}><input className={field} dir="ltr" lang="en" maxLength={80} value={form.nameEn} onChange={(e) => set({ nameEn: e.target.value })} required data-testid="new-name-en" /></Field>
        <Field name={t('Name in Arabic')}><input className={field} dir="rtl" lang="ar" maxLength={80} value={form.nameAr} onChange={(e) => set({ nameAr: e.target.value })} required data-testid="new-name-ar" /></Field>
        <Field name={t('Currency')} hint={t('Three letters, like OMR')}><input className={field} dir="ltr" maxLength={3} value={form.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} required data-testid="new-currency" /></Field>
        <Field name={t('Time zone')} hint={t('Region and city, like Asia/Muscat')}><input className={field} dir="ltr" list="country-time-zones" value={form.timeZone} onChange={(e) => set({ timeZone: e.target.value })} required data-testid="new-time-zone" /></Field>
        <Field name={t('VAT (%)')} hint={t('0 where there is no VAT. Confirm with a tax adviser.')}><input className={field} dir="ltr" inputMode="decimal" value={form.vatPercent} onChange={(e) => set({ vatPercent: e.target.value })} data-testid="new-vat" /></Field>
        <Field name={t('Status')} hint={t(STATUS_HELP[form.status])}>
          <select className={field} value={form.status} onChange={(e) => set({ status: e.target.value as CountryStatus })} data-testid="new-status">
            {(['pilot', 'live', 'off'] as CountryStatus[]).map((s) => <option key={s} value={s}>{t(STATUS_WORDS[s])}</option>)}
          </select>
        </Field>
      </div>
      <fieldset className="space-y-3">
        <legend className="text-[17px] font-semibold">{t('Map centre')}</legend>
        <p className="text-[15px] leading-5 text-muted-foreground">{t('Where the map starts for this country, usually the capital.')}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field name={t('Latitude')}><input className={field} dir="ltr" inputMode="decimal" value={form.latitude} onChange={(e) => set({ latitude: e.target.value })} data-testid="new-lat" /></Field>
          <Field name={t('Longitude')}><input className={field} dir="ltr" inputMode="decimal" value={form.longitude} onChange={(e) => set({ longitude: e.target.value })} data-testid="new-lng" /></Field>
          <Field name={t('City at the centre')}><input className={field} maxLength={60} value={form.label} onChange={(e) => set({ label: e.target.value })} data-testid="new-label" /></Field>
        </div>
      </fieldset>
      <datalist id="country-time-zones">{TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={mainButton} disabled={busy} data-testid="new-save">{busy ? t('Adding…') : t('Add country')}</button>
        <Link href="/admin/countries" className={quiet}>{t('Cancel')}</Link>
      </div>
    </form>
  </Shell>;
}

// ------------------------------------------------------------------ one country

type Section = 'general' | 'tax' | 'approvals' | 'money' | 'cities';
const SECTIONS: Array<[Section, string, Kind]> = [['general', 'General', { icon: SlidersHorizontal, color: '#475569' }], ['tax', 'Tax and invoices', THINGS.bill], ['approvals', 'Approvals and permits', THINGS.permit], ['money', 'Money', THINGS.payout], ['cities', 'Cities and areas', CITY]];

/** How a part of a country is set now, in one line. */
function setNow(id: Section, { country: c, cities }: AdminCountryView): string {
  if (id === 'general') return [t(STATUS_WORDS[c.status]), c.timeZone].join(' · ');
  if (id === 'tax') return [`${t('VAT')} ${pct(c.vatPercent)}`, t(SCHEME_WORDS[c.einvoiceScheme])].join(' · ');
  if (id === 'approvals') return t(MODE_WORDS[c.approvalMode]);
  if (id === 'money') return [c.currency, ...c.paymentMethods.map((m) => t(PAYMENT_WORDS[m]))].join(ar() ? '، ' : ', ');
  return cities.length ? cities.slice(0, 3).map(nameOf).join(ar() ? '، ' : ', ') + (cities.length > 3 ? ` ${tf('and {n} more', { n: cities.length - 3 })}` : '') : t('No cities yet.');
}

export function CountryPage({ code }: { code: string }) {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const section = SECTIONS.find(([id]) => id === params.get('section'));
  const [view, setView] = useState<AdminCountryView | null>(null);
  const [problem, setProblem] = useState<{ text: string; forbidden: boolean } | null>(null);
  useEffect(() => {
    setView(null); setProblem(null);
    getAdminCountry(code).then(setView, (error) => setProblem({ text: errorOf(error), forbidden: error instanceof CountryError && error.status === 403 }));
  }, [code]);
  const country = view?.country;
  // Each part is its own page, so it starts at its top, and the phone's Back button returns to the list.
  const part = section?.[0];
  useEffect(() => { window.scrollTo({ top: 0 }); }, [part]);

  return <Shell testId="admin-country" title={section && country ? t(section[1]) : country ? nameOf(country) : t('Country')} back={section ? { href: `/admin/countries/${code}`, label: country ? nameOf(country) : t('Country') } : { href: '/admin/countries', label: t('Countries') }}
    intro={country && !section ? <span className="inline-flex flex-wrap items-center gap-2"><StatusPill status={country.status} /><span><span lang={ar() ? 'en' : 'ar'} dir={ar() ? 'ltr' : 'rtl'}>{otherName(country)}</span> · <bdi dir="ltr">{country.code}</bdi></span></span> : undefined}>
    {problem ? (problem.forbidden ? <NotAllowed text={t('Only an ORKIVA Super Admin can onboard countries and cities')} /> : <Problem text={problem.text} />) : !view || !country ? <Spinner /> : <>
      {params.get('added') === '1' && <Saved text={t('Country added as a pilot. Add its cities and areas, check its tax settings, then make it live.')} />}
      {!section && <>
        <Rows testId="country-sections" label={t('Country sections')}>{SECTIONS.map(([id, words, kind]) => <Row key={id} href={`/admin/countries/${code}?section=${id}`} testId={`country-section-${id}`} lead={<Tile kind={kind} />} title={t(words)} line={setNow(id, view)} />)}</Rows>
        <ChangesList changes={view.changes} />
      </>}
      {part === 'general' && <GeneralSection view={view} onSaved={setView} />}
      {part === 'tax' && <TaxSection view={view} onSaved={setView} />}
      {part === 'approvals' && <ApprovalsSection view={view} onSaved={setView} />}
      {part === 'money' && <MoneySection view={view} onSaved={setView} />}
      {part === 'cities' && <CitiesSection view={view} onSaved={setView} />}
    </>}
  </Shell>;
}

/**
 * Saves a section. A change the server asks to confirm (switching the country off, changing VAT)
 * comes back with what it reaches; the section shows that and saves again once confirmed.
 */
function useSave(code: string, onSaved: (view: AdminCountryView) => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const [confirm, setConfirm] = useState<{ message: string; impact?: CountryImpact; input: Record<string, unknown> } | null>(null);
  const save = async (input: Record<string, unknown>, confirmed = false) => {
    setBusy(true); setProblem(''); setSaved('');
    try {
      const view = await updateAdminCountry(code, confirmed ? { ...input, confirm: true } : input);
      setConfirm(null);
      onSaved(view);
      setSaved(t('Saved'));
    } catch (error) {
      if (error instanceof CountryError && error.code === 'CONFIRM_NEEDED') setConfirm({ message: error.message, impact: error.impact, input });
      else setProblem(errorOf(error));
    } finally { setBusy(false); }
  };
  return { busy, problem, saved, confirm, setConfirm, save };
}

function SaveBar({ state, testId }: { state: ReturnType<typeof useSave>; testId: string }) {
  return <>
    <Problem text={state.problem} />
    <Saved text={state.saved} />
    {state.confirm && <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-[15px] leading-5" role="alertdialog" aria-label={t('Confirm the change')} data-testid={`${testId}-confirm`}>
      <p className="font-semibold">{t('This change reaches running business. Check before you confirm.')}</p>
      <p>{t(state.confirm.message)}</p>
      {state.confirm.impact && <ul className="list-disc space-y-1 ps-5">
        <li>{tf('Open bookings: {n}. They keep the rate and currency they were made with.', { n: state.confirm.impact.openBookings })}</li>
        <li>{tf('Unpaid invoices: {n}. Issued invoices never change.', { n: state.confirm.impact.unpaidInvoices })}</li>
        <li>{tf('Screens listed here: {n}.', { n: state.confirm.impact.listedScreens })}</li>
      </ul>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={state.busy} onClick={() => void state.save(state.confirm!.input, true)} data-testid={`${testId}-confirm-yes`}>{t('Confirm and save')}</button>
        <button type="button" className={quiet} disabled={state.busy} onClick={() => state.setConfirm(null)} data-testid={`${testId}-confirm-no`}>{t('Cancel')}</button>
      </div>
    </div>}
    {!state.confirm && <MainAction><button type="submit" className={mainButton} disabled={state.busy} data-testid={`${testId}-save`}>{state.busy ? t('Saving…') : t('Save')}</button></MainAction>}
  </>;
}

type SectionProps = { view: AdminCountryView; onSaved: (view: AdminCountryView) => void };

function GeneralSection({ view, onSaved }: SectionProps) {
  const c = view.country;
  const state = useSave(c.code, onSaved);
  const [f, setF] = useState({
    nameEn: c.nameEn, nameAr: c.nameAr, inTextEn: c.inTextEn, iso3: c.iso3, status: c.status, timeZone: c.timeZone, weekendDays: c.weekendDays,
    latitude: String(c.centre.latitude), longitude: String(c.centre.longitude), label: c.centre.label,
    south: String(c.bounds.lat[0]), north: String(c.bounds.lat[1]), west: String(c.bounds.lng[0]), east: String(c.bounds.lng[1]),
    dataLocationNoteEn: c.dataLocationNoteEn, dataLocationNoteAr: c.dataLocationNoteAr,
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const toggleDay = (day: number, on: boolean) => set({ weekendDays: on ? [...new Set([...f.weekendDays, day])].sort() : f.weekendDays.filter((d) => d !== day) });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void state.save({
      nameEn: f.nameEn, nameAr: f.nameAr, inTextEn: f.inTextEn, iso3: f.iso3, status: f.status, timeZone: f.timeZone, weekendDays: f.weekendDays,
      centre: { latitude: f.latitude, longitude: f.longitude, label: f.label }, bounds: { south: f.south, north: f.north, west: f.west, east: f.east },
      dataLocationNoteEn: f.dataLocationNoteEn, dataLocationNoteAr: f.dataLocationNoteAr,
    });
  };
  return <form className={`${card} space-y-5`} onSubmit={submit} noValidate data-testid="country-general">
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('Name in English')}><input className={field} dir="ltr" lang="en" value={f.nameEn} onChange={(e) => set({ nameEn: e.target.value })} data-testid="general-name-en" /></Field>
      <Field name={t('Name in Arabic')}><input className={field} dir="rtl" lang="ar" value={f.nameAr} onChange={(e) => set({ nameAr: e.target.value })} data-testid="general-name-ar" /></Field>
      <Field name={t('Name inside a sentence')} hint={t('How messages say it: "in the UAE", "in Saudi Arabia".')}><input className={field} dir="ltr" lang="en" value={f.inTextEn} onChange={(e) => set({ inTextEn: e.target.value })} /></Field>
      <Field name={t('Three-letter code')}><input className={field} dir="ltr" maxLength={3} value={f.iso3} onChange={(e) => set({ iso3: e.target.value.toUpperCase() })} /></Field>
      <Field name={t('Status')} hint={t(STATUS_HELP[f.status])}>
        <select className={field} value={f.status} onChange={(e) => set({ status: e.target.value as CountryStatus })} data-testid="general-status">
          {(['live', 'pilot', 'off'] as CountryStatus[]).map((s) => <option key={s} value={s}>{t(STATUS_WORDS[s])}</option>)}
        </select>
      </Field>
      <Field name={t('Time zone')} hint={tf('Screen hours, dates and reports use this time zone (UTC{o}).', { o: `${c.utcOffsetMinutes >= 0 ? '+' : '-'}${Math.abs(c.utcOffsetMinutes) / 60}` })}>
        <input className={field} dir="ltr" list="country-time-zones" value={f.timeZone} onChange={(e) => set({ timeZone: e.target.value })} data-testid="general-time-zone" />
      </Field>
    </div>
    <fieldset>
      <legend className="text-[17px] font-semibold">{t('Weekend days')}</legend>
      <p className="mt-1 text-[15px] leading-5 text-muted-foreground">{t('Used for busy-hour estimates.')}</p>
      <div className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-4">{DAY_WORDS.map((day, i) => <Check key={day} checked={f.weekendDays.includes(i)} onChange={(on) => toggleDay(i, on)} testId={`weekend-${i}`}>{t(day)}</Check>)}</div>
    </fieldset>
    <fieldset className="space-y-3">
      <legend className="text-[17px] font-semibold">{t('Map')}</legend>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field name={t('Centre latitude')}><input className={field} dir="ltr" inputMode="decimal" value={f.latitude} onChange={(e) => set({ latitude: e.target.value })} /></Field>
        <Field name={t('Centre longitude')}><input className={field} dir="ltr" inputMode="decimal" value={f.longitude} onChange={(e) => set({ longitude: e.target.value })} /></Field>
        <Field name={t('City at the centre')}><input className={field} value={f.label} onChange={(e) => set({ label: e.target.value })} /></Field>
      </div>
      <p className="text-[15px] leading-5 text-muted-foreground">{t('A screen pin must fall inside this box. South is below north, west is before east.')}</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field name={t('South')}><input className={field} dir="ltr" inputMode="decimal" value={f.south} onChange={(e) => set({ south: e.target.value })} /></Field>
        <Field name={t('North')}><input className={field} dir="ltr" inputMode="decimal" value={f.north} onChange={(e) => set({ north: e.target.value })} /></Field>
        <Field name={t('West')}><input className={field} dir="ltr" inputMode="decimal" value={f.west} onChange={(e) => set({ west: e.target.value })} /></Field>
        <Field name={t('East')}><input className={field} dir="ltr" inputMode="decimal" value={f.east} onChange={(e) => set({ east: e.target.value })} /></Field>
      </div>
    </fieldset>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('Where data is kept (English)')} hint={t('A note for government reviewers on data location. Confirm with your hosting provider.')}><textarea className={`${field} min-h-[88px]`} dir="ltr" lang="en" value={f.dataLocationNoteEn} onChange={(e) => set({ dataLocationNoteEn: e.target.value })} /></Field>
      <Field name={t('Where data is kept (Arabic)')}><textarea className={`${field} min-h-[88px]`} dir="rtl" lang="ar" value={f.dataLocationNoteAr} onChange={(e) => set({ dataLocationNoteAr: e.target.value })} /></Field>
    </div>
    <datalist id="country-time-zones">{TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
    <SaveBar state={state} testId="general" />
  </form>;
}

function TaxSection({ view, onSaved }: SectionProps) {
  const c = view.country;
  const state = useSave(c.code, onSaved);
  const [f, setF] = useState({
    vatPercent: String(c.vatPercent), taxAuthorityEn: c.taxAuthorityEn, taxAuthorityAr: c.taxAuthorityAr, taxIdLabelEn: c.taxIdLabelEn, taxIdLabelAr: c.taxIdLabelAr,
    taxIdPattern: c.taxIdPattern, taxIdHintEn: c.taxIdHintEn, taxIdHintAr: c.taxIdHintAr, einvoiceScheme: c.einvoiceScheme,
    arabicInvoiceRequired: c.arabicInvoiceRequired, invoiceQrRequired: c.invoiceQrRequired, taxNoteEn: c.taxNoteEn, taxNoteAr: c.taxNoteAr,
  });
  const [tryNumber, setTry] = useState('');
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const matches = (() => {
    const value = tryNumber.replace(/[\s-]/g, '');
    if (!value) return null;
    try { return f.taxIdPattern ? new RegExp(f.taxIdPattern, 'u').test(value) : /^[A-Za-z0-9]{3,30}$/.test(value); } catch { return false; }
  })();
  const submit = (event: FormEvent) => { event.preventDefault(); void state.save({ ...f }); };
  const note = ar() ? c.taxNoteAr || c.taxNoteEn : c.taxNoteEn;
  return <form className={`${card} space-y-5`} onSubmit={submit} noValidate data-testid="country-tax">
    {note && <p className="rounded-lg bg-muted/60 p-3 text-[15px] leading-6" data-testid="tax-note">{note}</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('VAT (%)')} hint={t('New quotes use this rate. Open bookings and issued invoices keep the rate they were made with. Confirm with a tax adviser.')}>
        <input className={field} dir="ltr" inputMode="decimal" value={f.vatPercent} onChange={(e) => set({ vatPercent: e.target.value })} data-testid="tax-vat" />
      </Field>
      <Field name={t('E-invoice')} hint={t('Which e-invoice the platform makes for this country. Invoices already issued keep theirs.')}>
        <select className={field} value={f.einvoiceScheme} onChange={(e) => set({ einvoiceScheme: e.target.value as typeof f.einvoiceScheme })} data-testid="tax-scheme">
          {(Object.keys(SCHEME_WORDS) as Array<keyof typeof SCHEME_WORDS>).map((s) => <option key={s} value={s}>{t(SCHEME_WORDS[s])}</option>)}
        </select>
      </Field>
      <Field name={t('Tax authority (English)')}><input className={field} dir="ltr" lang="en" value={f.taxAuthorityEn} onChange={(e) => set({ taxAuthorityEn: e.target.value })} data-testid="tax-authority-en" /></Field>
      <Field name={t('Tax authority (Arabic)')}><input className={field} dir="rtl" lang="ar" value={f.taxAuthorityAr} onChange={(e) => set({ taxAuthorityAr: e.target.value })} data-testid="tax-authority-ar" /></Field>
      <Field name={t('Tax number name (English)')}><input className={field} dir="ltr" lang="en" value={f.taxIdLabelEn} onChange={(e) => set({ taxIdLabelEn: e.target.value })} /></Field>
      <Field name={t('Tax number name (Arabic)')}><input className={field} dir="rtl" lang="ar" value={f.taxIdLabelAr} onChange={(e) => set({ taxIdLabelAr: e.target.value })} /></Field>
      <Field name={t('Tax number rule')} hint={<>{t('A pattern the whole number must match, after spaces and dashes are removed. Leave empty to accept any number.')} {t('For example')} <bdi dir="ltr" className="font-mono">{'^\\d{15}$'}</bdi> {t('means exactly 15 digits.')}</>}>
        <input className={`${field} font-mono`} dir="ltr" value={f.taxIdPattern} onChange={(e) => set({ taxIdPattern: e.target.value })} data-testid="tax-pattern" />
      </Field>
      <Field name={t('Try a number')} hint={matches === null ? t('Type a number to see whether the rule accepts it.') : matches ? t('The rule accepts this number.') : t('The rule refuses this number.')}>
        <input className={field} dir="ltr" inputMode="numeric" value={tryNumber} onChange={(e) => setTry(e.target.value)} data-testid="tax-try" />
      </Field>
      <Field name={t('How to write it (English)')}><input className={field} dir="ltr" lang="en" value={f.taxIdHintEn} onChange={(e) => set({ taxIdHintEn: e.target.value })} /></Field>
      <Field name={t('How to write it (Arabic)')}><input className={field} dir="rtl" lang="ar" value={f.taxIdHintAr} onChange={(e) => set({ taxIdHintAr: e.target.value })} /></Field>
    </div>
    <fieldset>
      <legend className="text-[17px] font-semibold">{t('Invoice requirements')}</legend>
      <Check checked={f.arabicInvoiceRequired} onChange={(v) => set({ arabicInvoiceRequired: v })} testId="tax-arabic">{t('Invoices must carry Arabic')}</Check>
      <Check checked={f.invoiceQrRequired} onChange={(v) => set({ invoiceQrRequired: v })} testId="tax-qr">{t('Invoices must carry a QR code')}</Check>
    </fieldset>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('Help text (English)')} hint={t('Shown on this page. Say what to confirm with a tax adviser.')}><textarea className={`${field} min-h-[110px]`} dir="ltr" lang="en" value={f.taxNoteEn} onChange={(e) => set({ taxNoteEn: e.target.value })} /></Field>
      <Field name={t('Help text (Arabic)')}><textarea className={`${field} min-h-[110px]`} dir="rtl" lang="ar" value={f.taxNoteAr} onChange={(e) => set({ taxNoteAr: e.target.value })} /></Field>
    </div>
    <SaveBar state={state} testId="tax" />
  </form>;
}

function ApprovalsSection({ view, onSaved }: SectionProps) {
  const c = view.country;
  const state = useSave(c.code, onSaved);
  const [mode, setMode] = useState(c.approvalMode);
  const [docs, setDocs] = useState(c.permitDocuments.length ? c.permitDocuments : [{ en: '', ar: '' }]);
  const setDoc = (i: number, patch: Partial<{ en: string; ar: string }>) => setDocs((list) => list.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const submit = (event: FormEvent) => { event.preventDefault(); void state.save({ approvalMode: mode, permitDocuments: docs }); };
  return <form className={`${card} space-y-5`} onSubmit={submit} noValidate data-testid="country-approvals">
    <fieldset>
      <legend className="text-[17px] font-semibold">{t('Who reviews ads here')}</legend>
      <p className="mt-1 text-[15px] leading-5 text-muted-foreground">{t('Government reviewers of a country reviewed by ORKIVA Verification are refused, as with the platform switch under Who reviews.')}</p>
      <div className="mt-2 space-y-1">{(Object.keys(MODE_WORDS) as Array<keyof typeof MODE_WORDS>).map((m) => <label key={m} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[16px]">
        <input type="radio" name="approval-mode" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={mode === m} onChange={() => setMode(m)} data-testid={`mode-${m}`} />{t(MODE_WORDS[m])}
      </label>)}</div>
    </fieldset>
    <fieldset className="space-y-3">
      <legend className="text-[17px] font-semibold">{t('Permit documents')}</legend>
      <p className="text-[15px] leading-5 text-muted-foreground">{t('The documents a screen owner shows for a screen here, in English and Arabic.')}</p>
      {docs.map((doc, i) => <div key={i} className="grid gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field name={t('English')}><input className={field} dir="ltr" lang="en" value={doc.en} onChange={(e) => setDoc(i, { en: e.target.value })} data-testid={`doc-en-${i}`} /></Field>
        <Field name={t('Arabic')}><input className={field} dir="rtl" lang="ar" value={doc.ar} onChange={(e) => setDoc(i, { ar: e.target.value })} data-testid={`doc-ar-${i}`} /></Field>
        <button type="button" className={quiet} onClick={() => setDocs((list) => list.filter((_, j) => j !== i))} data-testid={`doc-remove-${i}`}>{t('Remove')}</button>
      </div>)}
      <button type="button" className={quiet} onClick={() => setDocs((list) => [...list, { en: '', ar: '' }])} data-testid="doc-add"><Plus size={16} aria-hidden />{t('Add a document')}</button>
    </fieldset>
    <SaveBar state={state} testId="approvals" />
  </form>;
}

function MoneySection({ view, onSaved }: SectionProps) {
  const c = view.country;
  const state = useSave(c.code, onSaved);
  const [f, setF] = useState({
    currency: c.currency, brandFeePercent: c.brandFeePercent === null ? '' : String(c.brandFeePercent), ownerCommissionPercent: c.ownerCommissionPercent === null ? '' : String(c.ownerCommissionPercent),
    paymentMethods: c.paymentMethods, legalEntity: { ...c.legalEntity },
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const setEntity = (patch: Partial<typeof f.legalEntity>) => setF((x) => ({ ...x, legalEntity: { ...x.legalEntity, ...patch } }));
  const togglePay = (m: PaymentMethod, on: boolean) => set({ paymentMethods: on ? [...new Set([...f.paymentMethods, m])] : f.paymentMethods.filter((x) => x !== m) });
  const submit = (event: FormEvent) => { event.preventDefault(); void state.save({ ...f }); };
  return <form className={`${card} space-y-5`} onSubmit={submit} noValidate data-testid="country-money">
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('Currency')} hint={t('New listings and quotes here are priced in this currency. Existing bookings keep theirs.')}><input className={field} dir="ltr" maxLength={3} value={f.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} data-testid="money-currency" /></Field>
      <div />
      <Field name={t('Service fee on brand bills (%)')} hint={t('Leave empty to use the platform rate in Commission. A company with its own rate keeps it.')}><input className={field} dir="ltr" inputMode="decimal" value={f.brandFeePercent} onChange={(e) => set({ brandFeePercent: e.target.value })} data-testid="money-brand-fee" /></Field>
      <Field name={t('ORKIVA share of owner earnings (%)')} hint={t('Leave empty to use the platform rate in Commission. An owner with its own rate keeps it.')}><input className={field} dir="ltr" inputMode="decimal" value={f.ownerCommissionPercent} onChange={(e) => set({ ownerCommissionPercent: e.target.value })} data-testid="money-owner-fee" /></Field>
    </div>
    <fieldset>
      <legend className="text-[17px] font-semibold">{t('Ways to pay')}</legend>
      <div className="mt-1 grid grid-cols-2 gap-x-4">{(Object.keys(PAYMENT_WORDS) as PaymentMethod[]).map((m) => <Check key={m} checked={f.paymentMethods.includes(m)} onChange={(on) => togglePay(m, on)} testId={`pay-${m}`}>{t(PAYMENT_WORDS[m])}</Check>)}</div>
    </fieldset>
    <fieldset className="space-y-3">
      <legend className="text-[17px] font-semibold">{t('ORKIVA legal entity in this country')}</legend>
      <p className="text-[15px] leading-5 text-muted-foreground">{t('The company that issues invoices here. Leave fields empty until the registration is done; invoices show a sample seller until then.')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name={t('Registered name (English)')}><input className={field} dir="ltr" lang="en" value={f.legalEntity.nameEn} onChange={(e) => setEntity({ nameEn: e.target.value })} data-testid="entity-name-en" /></Field>
        <Field name={t('Registered name (Arabic)')}><input className={field} dir="rtl" lang="ar" value={f.legalEntity.nameAr} onChange={(e) => setEntity({ nameAr: e.target.value })} /></Field>
        <Field name={t('Licence or registration number')}><input className={field} dir="ltr" value={f.legalEntity.licenceNumber} onChange={(e) => setEntity({ licenceNumber: e.target.value })} /></Field>
        <Field name={c.taxIdLabelEn ? t(c.taxIdLabelEn) : t('Tax number')} hint={c.taxIdHintEn ? t(c.taxIdHintEn) : undefined}><input className={field} dir="ltr" inputMode="numeric" value={f.legalEntity.taxNumber} onChange={(e) => setEntity({ taxNumber: e.target.value })} data-testid="entity-tax" /></Field>
        <Field name={t('Registered address')}><input className={field} value={f.legalEntity.address} onChange={(e) => setEntity({ address: e.target.value })} /></Field>
      </div>
    </fieldset>
    <SaveBar state={state} testId="money" />
  </form>;
}

// ------------------------------------------------------------------ cities and areas

function CitiesSection({ view, onSaved }: SectionProps) {
  const c = view.country;
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const shown = words ? view.cities.filter((city) => [city.nameEn, city.nameAr, ...city.otherNames, ...city.areas.flatMap((a) => [a.nameEn, a.nameAr])].join(' ').toLowerCase().includes(words)) : view.cities;
  const opened = openId ? view.cities.find((city) => city.id === openId) : undefined;
  const add = <button type="button" className={view.cities.length ? quiet : mainButton} onClick={() => setAdding(true)} data-testid="add-city"><Plus size={16} aria-hidden />{t('Add a city')}</button>;
  return <section className="space-y-4" data-testid="country-cities">
    {view.cities.length > 20 && <SearchBox label={t('Find a city or an area')} value={find} onChange={setFind} found={tf('Cities found: {n}', { n: shown.length })} testId="city-search" />}
    {view.cities.length === 0 ? <Empty kind={CITY} title={t('No cities yet')} line={t('Screens can be listed here once a city is added.')}>{add}</Empty> : <>
      {shown.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('Try fewer letters.')}</p> : <Rows label={t('Cities and areas')}>{shown.map((city) => {
        const on = city.areas.filter((a) => a.status === 'active').length;
        return <Row key={city.id} testId={`city-row-${city.id}`} opens="dialog" onClick={() => setOpenId(city.id)} lead={<Tile kind={CITY} />} title={nameOf(city)} line={city.areas.length === 0 ? t('No areas yet') : on === city.areas.length ? areaCount(city.areas.length) : tf('Areas on: {a} of {b}', { a: on, b: city.areas.length })}
          end={city.status === 'off' ? <span className="text-muted-foreground">{t('Off')}</span> : undefined} />;
      })}</Rows>}
      {add}
      <p className="text-[15px] leading-6 text-muted-foreground">{t('Sign-up, screen listing and the filters offer only cities and areas that are on. Switching one off keeps its screens and bookings.')}</p>
    </>}
    {adding && <Sheet title={t('New city')} onClose={() => setAdding(false)}><CityForm onSubmit={async (input) => { const next = await addAdminCity(c.code, input); onSaved(next); setAdding(false); }} testId="new-city" /></Sheet>}
    {opened && <Sheet title={nameOf(opened)} onClose={() => setOpenId(null)} testId="city-sheet"><CityPart key={opened.id} city={opened} onSaved={onSaved} /></Sheet>}
  </section>;
}

type CityInput = { nameEn: string; nameAr: string; latitude: string; longitude: string; radiusKm: string; otherNames: string };

function CityForm({ city, onSubmit, onCancel, testId }: { city?: AdminCity; onSubmit: (input: Record<string, unknown>) => Promise<void>; onCancel?: () => void; testId: string }) {
  const [f, setF] = useState<CityInput>({
    nameEn: city?.nameEn ?? '', nameAr: city?.nameAr ?? '', latitude: city?.latitude === null || city?.latitude === undefined ? '' : String(city.latitude),
    longitude: city?.longitude === null || city?.longitude === undefined ? '' : String(city.longitude), radiusKm: city?.radiusKm === null || city?.radiusKm === undefined ? '' : String(city.radiusKm),
    otherNames: city?.otherNames.join(', ') ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<CityInput>) => setF((x) => ({ ...x, ...patch }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try { await onSubmit({ nameEn: f.nameEn, nameAr: f.nameAr, latitude: f.latitude, longitude: f.longitude, radiusKm: f.radiusKm, otherNames: f.otherNames }); }
    catch (error) { setProblem(errorOf(error)); } finally { setBusy(false); }
  };
  return <form className="space-y-4" onSubmit={submit} noValidate data-testid={testId}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name={t('Name in English')}><input className={field} dir="ltr" lang="en" maxLength={80} value={f.nameEn} onChange={(e) => set({ nameEn: e.target.value })} data-testid={`${testId}-en`} /></Field>
      <Field name={t('Name in Arabic')}><input className={field} dir="rtl" lang="ar" maxLength={80} value={f.nameAr} onChange={(e) => set({ nameAr: e.target.value })} data-testid={`${testId}-ar`} /></Field>
    </div>
    <details className="group rounded-lg bg-muted/40 px-3 py-1">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-medium [&::-webkit-details-marker]:hidden">{t('Map centre and other names (optional)')}<ChevronDown size={18} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <Field name={t('Latitude')}><input className={field} dir="ltr" inputMode="decimal" value={f.latitude} onChange={(e) => set({ latitude: e.target.value })} /></Field>
        <Field name={t('Longitude')}><input className={field} dir="ltr" inputMode="decimal" value={f.longitude} onChange={(e) => set({ longitude: e.target.value })} /></Field>
        <Field name={t('Reach (km)')} hint={t('Screens with a pin this close count as this city.')}><input className={field} dir="ltr" inputMode="numeric" value={f.radiusKm} onChange={(e) => set({ radiusKm: e.target.value })} /></Field>
      </div>
      <div className="mt-4"><Field name={t('Other names')} hint={t('Districts and spellings that also mean this city, separated by commas.')}><input className={field} dir="ltr" value={f.otherNames} onChange={(e) => set({ otherNames: e.target.value })} /></Field></div>
    </details>
    <Problem text={problem} />
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={`${mainButton} sm:w-full`} disabled={busy} data-testid={`${testId}-save`}>{busy ? t('Saving…') : t('Save city')}</button>
      {onCancel && <button type="button" className={quiet} onClick={onCancel}>{t('Cancel')}</button>}
    </div>
  </form>;
}

function OnOff({ on, busy, onChange, testId, name }: { on: boolean; busy: boolean; onChange: (on: boolean) => void; testId: string; name: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={tf('{name} is on', { name })} disabled={busy} onClick={() => onChange(!on)} data-testid={testId}
    className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-1 text-[15px] font-medium disabled:opacity-50">
    <span className={`relative inline-block h-6 w-11 rounded-full transition ${on ? 'bg-primary' : 'bg-input'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'start-[22px]' : 'start-0.5'}`} />
    </span>
    {on ? t('On') : t('Off')}
  </button>;
}

/** One city open: on or off, its name, then its areas. */
function CityPart({ city, onSaved }: { city: AdminCity; onSaved: (view: AdminCountryView) => void }) {
  const [editing, setEditing] = useState(false);
  const [addingArea, setAddingArea] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const toggle = async (on: boolean) => {
    setBusy(true); setProblem('');
    try { onSaved(await updateAdminCity(city.id, { status: on ? 'active' : 'off' })); } catch (error) { setProblem(errorOf(error)); } finally { setBusy(false); }
  };
  if (editing) return <CityForm city={city} onCancel={() => setEditing(false)} testId={`edit-city-${city.id}`}
    onSubmit={async (input) => { onSaved(await updateAdminCity(city.id, input)); setEditing(false); }} />;
  return <div className="space-y-5" data-testid={`city-${city.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border py-2">
      <span className="text-[16px]" lang={ar() ? 'en' : 'ar'} dir={ar() ? 'ltr' : 'rtl'}>{otherName(city)}</span>
      <span className="flex items-center gap-2"><button type="button" className="inline-flex min-h-[44px] items-center px-2 text-[15px] font-semibold text-accent" onClick={() => setEditing(true)} data-testid={`city-edit-${city.id}`}>{t('Rename')}</button>
        <OnOff on={city.status === 'active'} busy={busy} onChange={(on) => void toggle(on)} testId={`city-toggle-${city.id}`} name={nameOf(city)} /></span>
    </div>
    <Problem text={problem} />
    <div className="space-y-2" data-testid={`city-areas-${city.id}`}>
      <h3 className={h2}>{t('Areas')}</h3>
      {city.areas.length > 0 ? <ul className="divide-y divide-border">{city.areas.map((area) => <li key={area.id}><AreaRow area={area} onSaved={onSaved} /></li>)}</ul> : <p className="text-[16px] text-muted-foreground">{t('No areas yet')}</p>}
      {addingArea
        ? <AreaForm onCancel={() => setAddingArea(false)} testId={`new-area-${city.id}`} onSubmit={async (input) => { onSaved(await addAdminArea(city.id, input)); setAddingArea(false); }} />
        : <button type="button" className={quiet} onClick={() => setAddingArea(true)} data-testid={`add-area-${city.id}`}><Plus size={16} aria-hidden />{t('Add an area')}</button>}
    </div>
  </div>;
}

function AreaForm({ area, onSubmit, onCancel, testId }: { area?: AdminArea; onSubmit: (input: Record<string, unknown>) => Promise<void>; onCancel: () => void; testId: string }) {
  const [nameEn, setEn] = useState(area?.nameEn ?? '');
  const [nameAr, setAr] = useState(area?.nameAr ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try { await onSubmit({ nameEn, nameAr }); } catch (error) { setProblem(errorOf(error)); } finally { setBusy(false); }
  };
  return <form className="space-y-3 rounded-lg bg-muted/40 p-3" onSubmit={submit} noValidate data-testid={testId}>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field name={t('Area name in English')}><input className={field} dir="ltr" lang="en" maxLength={80} value={nameEn} onChange={(e) => setEn(e.target.value)} data-testid={`${testId}-en`} /></Field>
      <Field name={t('Area name in Arabic')}><input className={field} dir="rtl" lang="ar" maxLength={80} value={nameAr} onChange={(e) => setAr(e.target.value)} data-testid={`${testId}-ar`} /></Field>
    </div>
    <Problem text={problem} />
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={primary} disabled={busy} data-testid={`${testId}-save`}>{busy ? t('Saving…') : t('Save area')}</button>
      <button type="button" className={quiet} onClick={onCancel}>{t('Cancel')}</button>
    </div>
  </form>;
}

function AreaRow({ area, onSaved }: { area: AdminArea; onSaved: (view: AdminCountryView) => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (editing) return <div className="py-2"><AreaForm area={area} onCancel={() => setEditing(false)} testId={`edit-area-${area.id}`} onSubmit={async (input) => { onSaved(await updateAdminArea(area.id, input)); setEditing(false); }} /></div>;
  const toggle = async (on: boolean) => {
    setBusy(true); setProblem('');
    try { onSaved(await updateAdminArea(area.id, { status: on ? 'active' : 'off' })); } catch (error) { setProblem(errorOf(error)); } finally { setBusy(false); }
  };
  return <div className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`area-${area.id}`}>
    <div className="min-w-0 text-[16px] leading-6"><b className="font-medium">{nameOf(area)}</b> <span className="text-muted-foreground">· <span lang={ar() ? 'en' : 'ar'} dir={ar() ? 'ltr' : 'rtl'}>{otherName(area)}</span></span></div>
    <div className="ms-auto flex items-center gap-1">
      <button type="button" className="inline-flex min-h-[44px] items-center px-2 text-[15px] font-semibold text-accent" onClick={() => setEditing(true)} data-testid={`area-edit-${area.id}`}>{t('Rename')}</button>
      <OnOff on={area.status === 'active'} busy={busy} onChange={(on) => void toggle(on)} testId={`area-toggle-${area.id}`} name={nameOf(area)} />
    </div>
    <Problem text={problem} />
  </div>;
}

// ------------------------------------------------------------------ the audit record

const ACTION_WORDS: Record<string, string> = {
  'country.added': 'Country added', 'country.changed': 'Settings changed', 'country.city_added': 'City added', 'country.city_changed': 'City changed',
  'country.area_added': 'Area added', 'country.area_changed': 'Area changed',
};
const FIELD_WORDS: Record<string, string> = {
  nameEn: 'Name in English', nameAr: 'Name in Arabic', status: 'Status', currency: 'Currency', vatRate: 'VAT', timeZone: 'Time zone', weekendDays: 'Weekend days',
  einvoiceScheme: 'E-invoice', approvalMode: 'Who reviews ads here', taxIdPattern: 'Tax number rule', brandFeePercent: 'Service fee on brand bills (%)',
  ownerCommissionPercent: 'ORKIVA share of owner earnings (%)', paymentMethods: 'Ways to pay', legalEntity: 'ORKIVA legal entity in this country', permitDocuments: 'Permit documents',
  iso3: 'Three-letter code', inTextEn: 'Name inside a sentence', adjectiveEn: 'Name inside a sentence', taxAuthorityEn: 'Tax authority (English)', taxAuthorityAr: 'Tax authority (Arabic)',
  taxIdLabelEn: 'Tax number name (English)', taxIdLabelAr: 'Tax number name (Arabic)', taxIdHintEn: 'How to write it (English)', taxIdHintAr: 'How to write it (Arabic)',
  arabicInvoiceRequired: 'Invoices must carry Arabic', invoiceQrRequired: 'Invoices must carry a QR code', taxNoteEn: 'Help text (English)', taxNoteAr: 'Help text (Arabic)',
  dataLocationNoteEn: 'Where data is kept (English)', dataLocationNoteAr: 'Where data is kept (Arabic)', bounds: 'Map', centre: 'Map centre',
  latitude: 'Latitude', longitude: 'Longitude', radiusKm: 'Reach (km)', otherNames: 'Other names',
};

function ChangesList({ changes }: { changes: CountryChange[] }) {
  if (!changes.length) return null;
  return <section className="space-y-3" data-testid="country-changes">
    <h2 className={h2}>{t('Recent changes')}</h2>
    <Rows label={t('Recent changes')}>{changes.slice(0, 10).map((change) => {
      const fields = Object.keys((change.detail?.changes as Record<string, unknown> | undefined) ?? {});
      return <Row key={change.id} title={t(ACTION_WORDS[change.action] ?? 'Settings changed')} line={<>{fields.length > 0 && <span className="block text-foreground">{fields.map((key) => t(FIELD_WORDS[key] ?? key)).join(ar() ? '، ' : ', ')}</span>}{change.by} · {fmtDateTime(change.at)}</>} />;
    })}</Rows>
  </section>;
}

/** The row on Admin settings that leads here. */
export function CountriesLinkCard() {
  return <Rows><Row href="/admin/countries" testId="countries-link" lead={<Tile kind={COUNTRY} />} title={t('Countries')} line={t("Onboard countries and cities, with each country's tax, e-invoices, reviewers and fees.")} /></Rows>;
}
