import { apiUrl } from '@/lib/api-url';
import { ApprovalAuthoritySetting } from '@/components/approval-authority-setting';
import { CountriesLinkCard } from '@/pages/countries-admin';
import { citiesOf, useCountries } from '@/lib/countries';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { countText } from '@/lib/site-count';
import { Link, useLocation } from 'wouter';
import {
  adminOverview, aed, cancelAd, currentBookings, moneyTotal, vatLabel, countryName, COUNTRIES, currencyOf, listRegulators, saveRegulatorCountries, type Country, commissionSettings, decidePayout, percentText, removeCommissionDeal, saveCommission, saveCommissionDeal, type AdminOverview, listBookings, listCompanyChecks, listInvoices, listListings, markInvoicePaid, ownerEarnings, payInvoice,
  myCompanyCheck, requestPayout, saveListing, saveScreenNames, addScreenMedia, removeScreenMedia, when, NEARBY, type NearbyTag, listPartners, createPartner, revokePartner, listStudies, updateStudy, type InvoiceRow, invoiceNumber, shortInvoiceId, einvoiceQrUrl, einvoiceXmlUrl, saveBlob, getTaxDetails, saveTaxDetails, listCreditNotes, issueCreditNote, creditNoteQrUrl, creditNoteXmlUrl, type EInvoiceStamp, type TaxAddress, type TaxDetailsView, type ListingRow, audienceWords, views, getBrandRules, saveBrandRules, type BrandRulesView, type TopicId,
} from '@/lib/market-client';
import { card, counted, field, label, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/pages/market';
import { openPermitFile, readPermit, readPermitUpload, registerScreen, updatePermit, type PermitUpload } from '@/lib/governance-client';
import { authOptions, invitePerson, listTeam, removeTeamMember, type TeamMember } from '@/lib/account-client';
import { useWorkspace } from '@/lib/workspace-context';
import { PayoutAccountCard, PayoutBankDetails, usePayoutAccount } from '@/components/payout-account';
import { useReviewRights } from '@/lib/approval-authority';
import { ConfirmStep } from '@/components/confirm-step';
import { PinField, type Pin } from '@/components/pin-field';
import { CompanyCheckCard, CompanyChecksPanel } from '@/pages/company-check';
import { crmDashboard } from '@/lib/crm-client';
import { BulkUpload, RefundBox, RefundRequestsPanel, ScreenCalendarPanel, useRefunds } from '@/pages/market-extras';
import { lh, siteLang, t, tf } from '@/lib/site-lang';
import { track } from '@/lib/analytics';
import { fmtDate } from '@/lib/dates';
import { builtInArabic, placeLine, placeList, placeName } from '@/lib/place-names';
import { EmailSettings } from '@/components/email-admin';
import { AccountsPanel, DeletionRequestsPanel } from '@/components/account-access';
import { GetHelpLink } from '@/components/get-help';
import { DemoNextStep } from '@/components/demo-role-bar';
import { PlayElsewhereNote, PlayHereButton } from '@/components/play-here';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { DealRequestsPanel, PricingPageEditor, dealPrefillFor, type DealPrefill } from '@/pages/pricing-admin';

const day = (iso: string) => fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
/** A yyyy-mm-dd day (a permit's last day) as people read it: 31 Dec 2027. */
const ymd = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? day(`${value}T12:00:00Z`) : value ?? '');
/** A booking's state in words. A confirmed booking whose last day has passed reads as finished, not booked. */
const bookingState = (b: { status: string; unpaid?: boolean; data: { to: string; pulled?: { reason: string } } }) => (b.data.pulled ? tf('Taken off by the reviewer: {reason}', { reason: b.data.pulled.reason }) : b.status === 'held' ? t('Waiting for approval') : b.status === 'confirmed' && b.unpaid ? t('Approved, waiting for payment') : b.status === 'confirmed' ? (Date.parse(b.data.to) < Date.now() ? t('Finished') : t('Booked')) : t('Released, not running'));
/**
 * Current and coming bookings first; finished and released ones after, folded away so the list stays short.
 * "Current" is the same rule as the Bookings figure on the home page (currentBookings), so the two always agree.
 */
const splitBookings = <B extends { status: string; data: { from: string; to: string } }>(list: B[]) => {
  const current = new Set(currentBookings(list));
  return {
    now: list.filter((b) => current.has(b)).sort((a, b) => Date.parse(a.data.from) - Date.parse(b.data.from)),
    past: list.filter((b) => !current.has(b)).sort((a, b) => Date.parse(b.data.to) - Date.parse(a.data.to)),
  };
};
const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));
/** A translated sentence with one link or button in it, standing where {slot} is. */
const withNode = (text: string, node: ReactNode) => { const [before, after = ''] = text.split('{slot}'); return <>{before}{node}{after}</>; };

/** A plain bill, made while ORKIVA's tax details aren't set up: never called a tax invoice. */
const plainBill = (stamp?: EInvoiceStamp) => stamp?.taxDocument === false;

/** The e-invoice part of a bill or credit note: its number, the ZATCA QR in Saudi Arabia, and the XML file. */
function EInvoiceBox({ id, stamp, credit }: { id: string; stamp?: EInvoiceStamp; credit?: boolean }) {
  const [qr, setQr] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!stamp?.qr) return undefined;
    let url = '';
    let live = true;
    (credit ? creditNoteQrUrl : einvoiceQrUrl)(id).then((made) => { url = made; if (live) setQr(made); else URL.revokeObjectURL(made); }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [id, stamp?.qr, credit]);
  if (!stamp) return null;
  if (plainBill(stamp)) return <div className="mt-3 rounded-xl border border-border p-3 text-[14px]" data-testid={`einvoice-${id}`}>
    <div className="font-semibold">{credit ? t('Credit note') : t('Bill')} {stamp.number}</div>
    <div className="text-muted-foreground">{credit ? t("Not a tax credit note. ORKIVA's tax details aren't set up yet.") : t("Not a tax invoice. ORKIVA's tax details aren't set up yet.")}</div>
  </div>;
  const download = async () => {
    setProblem('');
    try { const url = await (credit ? creditNoteXmlUrl : einvoiceXmlUrl)(id); saveBlob(url, `${stamp.number}.xml`); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); } catch (error) { setProblem(errorText(error)); }
  };
  const kind = stamp.profile === 'zatca'
    ? (stamp.type === 'standard' ? (credit ? t('Saudi standard tax credit note') : t('Saudi standard tax invoice')) : (credit ? t('Saudi simplified tax credit note') : t('Saudi simplified tax invoice')))
    : stamp.profile === 'pint-ae' ? (credit ? t('UAE e-credit note') : t('UAE e-invoice')) : credit ? t('Credit note') : t('Invoice');
  const sent = stamp.clearance.status === 'accepted' ? (stamp.profile === 'zatca' ? t('Reported to ZATCA') : t('Sent to the tax system'))
    : stamp.clearance.status === 'rejected' ? t('Returned by the tax system, the ORKIVA team is fixing it') : t('Not yet sent to the tax system');
  return <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-border p-3" data-testid={`einvoice-${id}`}>
    {qr && <img src={qr} alt={credit ? tf('ZATCA QR code for credit note {number}', { number: stamp.number }) : tf('ZATCA QR code for invoice {number}', { number: stamp.number })} className="h-24 w-24 rounded bg-white p-1" />}
    <div className="min-w-[12rem] flex-1 text-[14px]">
      <div className="font-semibold">{stamp.sampleSeller ? (credit ? t('Sample credit note') : t('Sample tax invoice')) : credit ? t('Credit note') : t('Tax invoice')} {stamp.number}</div>
      <div className="text-muted-foreground">{kind} · {sent}</div>
      {stamp.sampleSeller && <div className="text-muted-foreground">{t("Sample only, for this demo. The seller's VAT number and address are made up.")}</div>}
      {problem && <div className="text-destructive">{problem}</div>}
    </div>
    <button type="button" className={quiet} onClick={() => void download()}>{t('Download e-invoice (XML)')}</button>
  </div>;
}

/** The internal id, folded away: support asks for it, people read the invoice number. */
function InvoiceReference({ id }: { id: string }) {
  return <details className="text-[14px] text-muted-foreground" data-testid={`invoice-reference-${id}`}>
    <summary className="cursor-pointer py-[11px] leading-[22px] sm:py-1">{t('Reference for support')}</summary>
    <code className="block select-all break-all pb-1 text-[13px]"><bdi dir="ltr">{id}</bdi></code>
  </details>;
}

function InvoiceState({ row }: { row: InvoiceRow }) {
  if (row.status === 'void') return <span className="rounded-full bg-muted px-2 py-0.5 text-[13px] font-medium text-muted-foreground">{t('Cancelled, nothing to pay')}</span>;
  if (row.status === 'paid') return <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[13px] font-medium text-emerald-600">{t('Paid')}</span>;
  if (row.overdue) return <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[13px] font-medium text-destructive">{t('Overdue')}</span>;
  return <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[13px] font-medium text-amber-600">{tf('Due on {date}', { date: day(row.data.dueOn) })}</span>;
}

// ------------------------------------------------------------------ owners and team: prices and slots

const permitWords: Record<string, string> = {
  valid: 'Permit checked',
  unchecked: 'Permit waiting to be checked',
  refused: 'Permit not accepted',
  expired: 'Permit expired',
  missing: 'No permit yet',
};

/** Picks the permit document: a PDF, or a clear photo of it. It goes to the reviewer with the number. */
function PermitFilePicker({ value, onChange, onProblem, onRead, testId }: { value: PermitUpload | null; onChange: (file: PermitUpload | null) => void; onProblem: (text: string) => void; onRead: (found: { permitRef: string | null; expiresOn: string | null }) => void; testId: string }) {
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState('');
  const picked = async (file: File | undefined) => {
    onProblem(''); setNote('');
    if (!file) { onChange(null); return; }
    try {
      const upload = await readPermitUpload(file);
      onChange(upload);
      setReading(true);
      const found = await readPermit(upload);
      setNote(found.note);
      onRead(found);
    } catch (error) { onChange(null); onProblem(errorText(error)); } finally { setReading(false); }
  };
  return <label className="block">
    <span className={label}>{t('Permit document (PDF or photo)')}</span>
    <span className={`${field} flex cursor-pointer items-center gap-2 text-muted-foreground focus-within:ring-2 focus-within:ring-primary/30`}>
      <span aria-hidden className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-[11px] font-semibold text-primary">PDF</span>
      <span className="truncate">{value ? value.name : t('Choose a file')}</span>
      <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/webp" data-testid={testId}
        onChange={(e) => void picked(e.target.files?.[0])} />
    </span>
    {(reading || note) && <span className="mt-1.5 flex items-start gap-1.5 text-[13px] text-muted-foreground" data-testid={`${testId}-note`}>
      <span aria-hidden className="mt-[3px] h-2 w-2 shrink-0 rounded-full bg-primary" />{reading ? t('Reading the permit…') : note}
    </span>}
  </label>;
}

/** Opens a permit document inside the page, fetched with the person's own session. */
function PermitFileLink({ screenId, name }: { screenId: string; name: string }) {
  const [problem, setProblem] = useState('');
  const open = async () => {
    setProblem('');
    try { const { url } = await openPermitFile(screenId); window.open(url, '_blank', 'noopener'); } catch (error) { setProblem(errorText(error)); }
  };
  return <span><button type="button" className="-my-3 inline-block py-3 text-primary underline underline-offset-2" onClick={() => void open()}>{name}</button>{problem && <span className="ms-2 text-destructive">{problem}</span>}</span>;
}

/** Shown until a screen's permit is checked: send a permit number, or a new one after a refusal. */
/** Days until a permit's last day, counted in UAE dates. */
const permitDaysLeft = (expiresOn: string | null) => expiresOn ? Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000) : null;
/** A checked permit that ends within 30 days, which the owner can renew now without stopping bookings. */
const renewSoon = (row: ListingRow) => row.permitStatus === 'valid' && !row.renewalWaiting && (permitDaysLeft(row.permitExpiresOn) ?? 999) <= 30;

type PermitDraft = { permitRef: string; permitExpiresOn: string; permitFile?: PermitUpload };
function PermitForm({ row, onSaved, onDraft }: { row: ListingRow; onSaved: () => void; /** The screen's own Save sends the permit too, so this has no button of its own. */ onDraft?: (draft: PermitDraft | null) => void }) {
  const { mode } = useReviewRights();
  const fresh = row.permitStatus === 'refused' || row.permitStatus === 'expired' || renewSoon(row) || Boolean(row.renewalRefused);
  const [permitRef, setRef] = useState(fresh ? '' : row.permitRef ?? '');
  const [permitExpiresOn, setExpires] = useState(fresh ? '' : row.permitExpiresOn ?? '');
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => { onDraft?.(permitRef.trim() || permitExpiresOn || file ? { permitRef: permitRef.trim(), permitExpiresOn, ...(file ? { permitFile: file } : {}) } : null); }, [permitRef, permitExpiresOn, file]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      await updatePermit(row.screenId, { permitRef: permitRef.trim(), permitExpiresOn, ...(file ? { permitFile: file } : {}) });
      setMessage(t("Sent. We email you when it's checked."));
      onSaved();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  if (row.renewalWaiting) return <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[14px]" data-testid={`permit-renewal-${row.screenId}`}>{tf("New permit {ref}, valid until {until}, is waiting to be checked. Brands can still book this screen up to {accepted} meanwhile, and you'll get an email.", { ref: row.permitRef ?? '', until: ymd(row.permitExpiresOn), accepted: ymd(row.acceptedUntil) })}</p>;
  if (row.permitStatus === 'unchecked') return <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[14px]">{row.permitFile ? withNode(tf('Permit {ref} is waiting to be checked, with {slot} attached.', { ref: row.permitRef ?? '', slot: '{slot}' }), <PermitFileLink screenId={row.screenId} name={row.permitFile.name} />) : tf('Permit {ref} is waiting to be checked.', { ref: row.permitRef ?? '' })} {t("Brands can book this screen once it's accepted, and you'll get an email.")}</p>;
  return <div className="mt-3 rounded-lg border border-amber-500/30 p-3 text-[14px]">
    {row.permitStatus === 'refused' && <p className="mb-2"><b>{tf("The reviewer didn't accept permit {ref}.", { ref: row.permitRef ?? '' })}</b>{row.permitReviewNote ? tf(' Their note: “{note}”', { note: row.permitReviewNote }) : ''} {t('Send the right permit below.')}</p>}
    {row.permitStatus === 'expired' && <p className="mb-2"><b>{tf('Permit {ref} ended on {date}.', { ref: row.permitRef ?? '', date: ymd(row.permitExpiresOn) })}</b> {t('Send the renewed permit below.')}</p>}
    {row.renewalRefused && <p className="mb-2" data-testid={`permit-renewal-refused-${row.screenId}`}><b>{tf("The reviewer didn't accept the new permit {ref}.", { ref: row.permitRef ?? '' })}</b>{row.permitReviewNote ? tf(' Their note: “{note}”', { note: row.permitReviewNote }) : ''} {tf('Brands can still book this screen up to {date}, when the current permit ends.', { date: ymd(row.acceptedUntil) })} {t('Send the right permit below.')}</p>}
    {renewSoon(row) && <p className="mb-2" data-testid={`permit-renew-${row.screenId}`}><b>{(() => { const left = permitDaysLeft(row.permitExpiresOn) ?? 0; const values = { ref: row.permitRef ?? '', date: ymd(row.permitExpiresOn), n: left }; return left <= 0 ? tf('Permit {ref} ends on {date}, today.', values) : left === 1 ? tf('Permit {ref} ends on {date}, tomorrow.', values) : tf('Permit {ref} ends on {date}, in {n} days.', values); })()}</b> {t('Send the renewed permit now. Brands can keep booking up to that date while it is checked.')}</p>}
    {row.permitStatus === 'missing' && <p className="mb-2">{t('Bookable once the permit is checked.')}</p>}
    <div className="grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[1fr_170px_1fr_auto]">
      <label><span className={label}>{t('Permit number')}</span><input className={field} value={permitRef} onChange={(e) => setRef(e.target.value)} maxLength={80} data-testid={`permit-ref-${row.screenId}`} /></label>
      <label><span className={label}>{t('Valid until')}</span><input className={field} type="date" value={permitExpiresOn} onChange={(e) => setExpires(e.target.value)} data-testid={`permit-date-${row.screenId}`} /></label>
      <PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => { if (found.permitRef) setRef(found.permitRef); if (found.expiresOn) setExpires(found.expiresOn); }} testId={`permit-file-${row.screenId}`} />
      {!onDraft && <button className={primary} disabled={busy || !permitRef.trim() || !permitExpiresOn} onClick={send} data-testid={`permit-send-${row.screenId}`}>{busy ? t('Sending…') : renewSoon(row) ? t('Renew the permit') : t('Send for checking')}</button>}
    </div>
    <p className="mt-2 text-[13px] text-muted-foreground">{mode === 'orkiva' ? t('The document goes only to ORKIVA Verification.') : tf('The document goes only to the government reviewer for {country}.', { country: t(countryName(row.country ?? 'AE')) })}</p>
    <Problem text={problem} />
    {message && <p className="mt-2 text-emerald-600">{message}</p>}
  </div>;
}

type ArabicNamesValue = { nameAr: string; areaAr: string; venueAr: string };
const emptyArabic = (): ArabicNamesValue => ({ nameAr: '', areaAr: '', venueAr: '' });

/** The three optional Arabic fields an owner fills for a screen. Arabic pages show them instead of the English. */
function ArabicNameFields({ value, onChange, area, testId }: { value: ArabicNamesValue; onChange: (next: ArabicNamesValue) => void; area: string; testId: string }) {
  const areaHint = builtInArabic(area);
  const set = (patch: Partial<ArabicNamesValue>) => onChange({ ...value, ...patch });
  return <div data-testid={testId}>
    <div className="grid gap-3 sm:grid-cols-3">
      <label><span className={label}>{t('Arabic name')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} value={value.nameAr} onChange={(e) => set({ nameAr: e.target.value })} data-testid={`${testId}-name`} /></label>
      <label><span className={label}>{t('Arabic area')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} placeholder={areaHint ?? ''} value={value.areaAr} onChange={(e) => set({ areaAr: e.target.value })} data-testid={`${testId}-area`} /></label>
      <label><span className={label}>{t('Arabic address or venue')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} value={value.venueAr} onChange={(e) => set({ venueAr: e.target.value })} data-testid={`${testId}-venue`} /></label>
    </div>
    <p className="mt-1 text-[13px] text-muted-foreground">{t('Optional. Arabic pages show these instead of the English. Leave a field empty to keep the English.')}</p>
    {areaHint && !value.areaAr.trim() && <p className="mt-1 text-[13px] text-muted-foreground">{withNode(t('Empty area uses ours: {slot}'), <span dir="rtl" lang="ar" className="font-medium text-foreground">{areaHint}</span>)}</p>}
  </div>;
}

/** Whether the screen's player is connected, in the same words as Screen health, so the list and Home agree. */
const PLAYER_ONLINE_MS = 90_000;
function Connected({ row }: { row: ListingRow }) {
  if (row.listing?.details?.format === 'printed' || row.lastSeenAt === undefined) return null;
  if (row.lastSeenAt && Date.now() - Date.parse(row.lastSeenAt) < PLAYER_ONLINE_MS) return <div className="text-emerald-600" data-testid={`listing-online-${row.screenId}`}>{t('Player connected')}</div>;
  return <Link href="/screen-health" className="inline-flex min-h-[44px] items-center font-semibold text-destructive underline-offset-2 hover:underline sm:min-h-0" data-testid={`listing-offline-${row.screenId}`}>{row.lastSeenAt ? t('Player offline, see Screen health') : t('Player not connected yet, see how')}</Link>;
}

/**
 * The waiting payouts as plain lines, one per owner, with a total per currency, for finance or the bank's
 * batch transfer. Nothing is paid by copying: each payout is still marked here once it's sent.
 */
function CopyPayouts({ rows }: { rows: Array<{ id: string; data: { ownerName: string; amountAed: number; currency?: string; requestedAt: string } }> }) {
  const [copied, setCopied] = useState(false);
  const text = () => {
    const lines = rows.map((p) => `${p.data.ownerName}\t${aed(p.data.amountAed, p.data.currency)}\t${tf('asked {date}', { date: when(p.data.requestedAt) })}\t${p.id}`);
    const totals = new Map<string, number>();
    for (const p of rows) totals.set(p.data.currency ?? 'AED', (totals.get(p.data.currency ?? 'AED') ?? 0) + p.data.amountAed);
    return [...lines, '', ...[...totals].map(([currency, amount]) => tf('Total {amount}', { amount: aed(amount, currency) }))].join('\n');
  };
  return <button type="button" className={quiet} onClick={() => { void navigator.clipboard?.writeText(text()).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2500); }); }} data-testid="button-copy-payouts">
    {copied ? t('Copied') : counted(rows.length, { one: 'Copy 1 payout for the bank', two: 'Copy 2 payouts for the bank', few: 'Copy {n} payouts for the bank, 3 to 10', many: 'Copy {n} payouts for the bank' })}
  </button>;
}

function ListingEditor({ row, onSaved, others = [] }: { row: ListingRow; onSaved: () => void; /** The owner's other listed screens, to copy settings from. */ others?: ListingRow[] }) {
  const current = row.listing;
  const [dailyAed, setDaily] = useState(String(current?.dailyAed ?? ''));
  const [priceBy, setPriceBy] = useState<'day' | 'views'>(current?.audience?.cpmAed ? 'views' : 'day');
  const [cpm, setCpm] = useState(current?.audience?.cpmAed != null ? String(current.audience.cpmAed) : '');
  const [dailyViews, setViews] = useState(current?.audience?.dailyViews != null ? String(current.audience.dailyViews) : '');
  const [slots, setSlots] = useState(String(current?.slots ?? 6));
  // The country that checked the screen's permit: a listing can't move to another one.
  const country: Country = row.country ?? current?.country ?? 'AE';
  const money = currencyOf(country);
  const [pin, setPin] = useState<Pin | null>(current?.latitude != null && current.longitude != null ? { latitude: current.latitude, longitude: current.longitude } : null);
  const [arabic, setArabic] = useState<ArabicNamesValue>({ nameAr: row.ownArabic?.nameAr ?? '', areaAr: row.ownArabic?.areaAr ?? '', venueAr: row.ownArabic?.venueAr ?? '' });
  const [permit, setPermit] = useState<PermitDraft | null>(null);
  const [paused, setPaused] = useState(current?.paused ?? false);
  const [pausedNote, setNote] = useState(current?.pausedNote ?? '');
  const d = current?.details;
  const [details, setDetails] = useState({
    building: d?.building ?? '', street: d?.street ?? '', widthM: d?.widthM != null ? String(d.widthM) : '', heightM: d?.heightM != null ? String(d.heightM) : '',
    resolution: d?.resolution ?? '', orientation: d?.orientation ?? '', openFrom: d?.openHours?.start ?? '', openTo: d?.openHours?.end ?? '', spotSeconds: String(d?.spotSeconds ?? 10),
    powerW: d?.powerW != null ? String(d.powerW) : '',
  });
  const [nearby, setNearby] = useState<NearbyTag[]>(d?.nearby ?? []);
  const [format, setFormat] = useState<'digital' | 'printed'>(d?.format ?? 'digital');
  const printed = format === 'printed';
  const [print, setPrint] = useState({ printAed: String(d?.printAed ?? 0), minDays: String(d?.minDays ?? 7), leadDays: String(d?.leadDays ?? 3), lit: d?.lit ?? false });
  const setDetail = (patch: Partial<typeof details>) => setDetails((now) => ({ ...now, ...patch }));
  // A new screen often matches one already listed: its price, size, hours and kind of board are copied in one pick.
  // The place (address, map pin, what's nearby) and the audience count stay this screen's own.
  const [copiedFrom, setCopiedFrom] = useState('');
  const copyFrom = (id: string) => {
    const from = others.find((o) => o.screenId === id)?.listing;
    if (!from) return;
    const fd = from.details;
    setCopiedFrom(id);
    if (from.audience?.cpmAed != null) { setPriceBy('views'); setCpm(String(from.audience.cpmAed)); } else { setPriceBy('day'); setDaily(String(from.dailyAed)); }
    setSlots(String(from.slots));
    setFormat(fd?.format ?? 'digital');
    setDetails((now) => ({ ...now,
      widthM: fd?.widthM != null ? String(fd.widthM) : now.widthM, heightM: fd?.heightM != null ? String(fd.heightM) : now.heightM,
      resolution: fd?.resolution || now.resolution, orientation: fd?.orientation ?? now.orientation,
      openFrom: fd?.openHours?.start ?? now.openFrom, openTo: fd?.openHours?.end ?? now.openTo, spotSeconds: String(fd?.spotSeconds ?? now.spotSeconds),
      powerW: fd?.powerW != null ? String(fd.powerW) : now.powerW }));
    if (fd?.format === 'printed') setPrint({ printAed: String(fd.printAed ?? 0), minDays: String(fd.minDays ?? 7), leadDays: String(fd.leadDays ?? 3), lit: fd.lit ?? false });
  };
  const copyChoices = !current ? others.filter((o) => o.listing && o.screenId !== row.screenId) : [];
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  // A screen that is listed with a checked permit folds into one line, so a long list stays easy to scan on a phone.
  const needsWork = !current || row.permitStatus !== 'valid' || Boolean(row.renewalWaiting || row.renewalRefused) || renewSoon(row);
  // "Use on this screen" in Suggested prices opens this screen with the price filled in; only Save changes it.
  const [suggested] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const price = Number(params.get('views-price') ?? params.get('day-price'));
    return params.get('screen') === row.screenId && Number.isFinite(price) && price > 0 ? { by: params.has('day-price') ? 'day' as const : 'views' as const, price: String(price) } : null;
  });
  useEffect(() => {
    if (!suggested) return;
    setPriceBy(suggested.by); if (suggested.by === 'day') setDaily(suggested.price); else setCpm(suggested.price);
    window.history.replaceState(null, '', window.location.pathname);
    window.setTimeout(() => document.getElementById(`listing-${row.screenId}`)?.scrollIntoView({ block: 'start' }), 60);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [wanted] = useState(() => new URLSearchParams(window.location.search).get('edit') === row.screenId);
  const [open, setOpen] = useState(!current || Boolean(suggested) || wanted);
  useEffect(() => { if (wanted) window.setTimeout(() => document.getElementById(`listing-${row.screenId}`)?.scrollIntoView({ block: 'start' }), 60); }, [wanted, row.screenId]);

  const save = async () => {
    // A permit already waiting to be checked isn't sent again.
    const sendPermit = !current && row.permitStatus !== 'unchecked' && !row.renewalWaiting ? permit : null;
    if (sendPermit && (!sendPermit.permitRef || !sendPermit.permitExpiresOn)) { setMessage(''); setProblem(t('Add both the permit number and its last day, or leave the permit empty for now.')); return; }
    const arabicChanged = (['nameAr', 'areaAr', 'venueAr'] as const).some((key) => arabic[key].trim() !== (row.ownArabic?.[key] ?? ''));
    setBusy(true); setProblem(''); setMessage('');
    try {
      await saveListing(row.screenId, {
        ...(priceBy === 'views' ? { cpmAed: Number(cpm) } : { dailyAed: Number(dailyAed) }),
        dailyViews: dailyViews.trim() ? Number(dailyViews.replace(/,/g, '')) : null, slots: printed ? 1 : Number(slots), paused, pausedNote: paused ? pausedNote : '',
        country, latitude: pin?.latitude ?? null, longitude: pin?.longitude ?? null,
        ...(arabicChanged ? { nameAr: arabic.nameAr.trim(), areaAr: arabic.areaAr.trim(), venueAr: arabic.venueAr.trim() } : {}),
        building: details.building.trim(), street: details.street.trim(),
        widthM: details.widthM.trim() ? Number(details.widthM) : null, heightM: details.heightM.trim() ? Number(details.heightM) : null,
        resolution: details.resolution.trim(), orientation: details.orientation === 'landscape' || details.orientation === 'portrait' ? details.orientation : null,
        nearby, format, powerW: details.powerW.trim() ? Number(details.powerW.replace(/,/g, '')) : null,
        ...(printed
          ? { printAed: Number(print.printAed || 0), minDays: Number(print.minDays || 1), leadDays: Number(print.leadDays || 0), lit: print.lit }
          : { openFrom: details.openFrom, openTo: details.openTo, spotSeconds: Number(details.spotSeconds) }),
      });
      if (sendPermit) {
        try { await updatePermit(row.screenId, sendPermit); }
        catch (error) { onSaved(); setProblem(tf("The price is saved, but the permit wasn't sent: {reason}", { reason: t(errorText(error)) })); return; }
      }
      const wasPaused = current?.paused ?? false;
      setMessage(paused && !wasPaused ? t('Saved. Brands can\'t book this screen until you open it again. Bookings already made still run.')
        : paused ? t('Saved. The screen is still closed to new bookings.')
        : wasPaused && row.permitStatus === 'valid' ? t('Saved. Brands can book this screen again.')
        : row.permitStatus === 'valid' ? t('Saved. Brands see the new price straight away.') : sendPermit || row.permitStatus === 'unchecked' ? t("Saved. Brands can book this screen once its permit is accepted.") : t('Saved. Add the permit so brands can book this screen.'));
      onSaved();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <div id={`listing-${row.screenId}`} className={`${card} scroll-mt-24`} data-testid={`listing-${row.screenId}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><b className="text-[16px]">{placeName(row.name, row.nameAr)}</b><div className="text-[14px] text-muted-foreground">{placeLine([row.area, row.areaAr], [row.venue, row.venueAr], row.owner)}</div></div>
      <div className="text-[14px] text-muted-foreground sm:text-end">
        <div className={row.permitStatus === 'valid' ? 'text-emerald-600' : 'font-semibold text-amber-600'}>{permitWords[row.permitStatus] ? t(permitWords[row.permitStatus]) : tf('Permit: {status}', { status: row.permitStatus })}</div>
        <div>{tf('{n} booked right now', { n: row.bookedNow })}</div>
        <Connected row={row} />
        {!current && <div className="font-semibold text-amber-600">{t("Not listed yet, brands can't book it")}</div>}
      </div>
    </div>
    {current && <div className="mt-3 flex flex-wrap items-center justify-between gap-2" data-testid={`listing-summary-${row.screenId}`}>
      <p className="text-[14px] text-muted-foreground">
        {current.audience?.cpmAed != null ? tf('{price} per 1000 views', { price: aed(current.audience.cpmAed, money) }) : tf('{price} a day', { price: aed(current.dailyAed, money) })}
        {' · '}{current.paused ? <span className="font-semibold text-amber-600">{t('Not taking new bookings')}</span> : row.permitStatus === 'valid' ? <span className="text-emerald-600">{t('Open for booking')}</span> : <span className="font-semibold text-amber-600">{t('Bookable once the permit is checked.')}</span>}
      </p>
      <button type="button" className={quiet} aria-expanded={open} onClick={() => setOpen(!open)} data-testid={`listing-toggle-${row.screenId}`}>{open ? t('Close') : t('Edit screen')}</button>
    </div>}
    {open && <>
    {copyChoices.length > 0 && <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3" data-testid={`copy-from-${row.screenId}`}>
      <label className="block"><span className={label}>{t('Same as another screen? Copy its settings')}</span>
        <select className={field} value={copiedFrom} onChange={(e) => copyFrom(e.target.value)} data-testid={`copy-from-select-${row.screenId}`}>
          <option value="">{t('Choose a screen to copy from')}</option>
          {copyChoices.map((o) => <option key={o.screenId} value={o.screenId}>{placeName(o.name, o.nameAr)}</option>)}
        </select></label>
      <p className="mt-1.5 text-[13px] text-muted-foreground">{copiedFrom ? t('Copied the price, size, hours and kind of board. Check them, add the address and map pin, then save.') : t('Copies the price, size, hours and kind of board. The address and map pin stay this screen\'s own.')}</p>
    </div>}
    <fieldset className="mt-3" data-testid={`format-${row.screenId}`}>
      <legend className={label}>{t('What kind of board')}</legend>
      <div className="flex flex-wrap gap-2">
        {([['digital', 'Digital screen', 'Plays ads in turn, with a player'], ['printed', 'Printed billboard', 'One poster at a time, put up by you']] as const).map(([value, title, hint]) =>
          <label key={value} className={`flex min-w-[200px] flex-1 cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-[14px] focus-within:ring-2 focus-within:ring-primary/30 ${format === value ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <input type="radio" name={`format-${row.screenId}`} className="mt-1" checked={format === value} onChange={() => setFormat(value)} data-testid={`format-${row.screenId}-${value}`} />
            <span><b className="block">{t(title)}</b><span className="text-[13px] text-muted-foreground">{t(hint)}</span></span>
          </label>)}
      </div>
    </fieldset>
    {suggested && <p className="mt-3 rounded-lg bg-primary/5 px-3 py-2 text-[14px]" data-testid={`suggested-price-${row.screenId}`}>{t('The suggested price is filled in below. Press Save to use it.')}</p>}
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label><span className={label}>{t('Price by')}</span><select className={field} value={priceBy} onChange={(e) => setPriceBy(e.target.value as 'day' | 'views')} data-testid={`select-price-by-${row.screenId}`}><option value="day">{t('Day')}</option><option value="views">{t('1000 views')}</option></select></label>
      {priceBy === 'day'
        ? <label><span className={label}>{tf('Price per day ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={dailyAed} onChange={(e) => setDaily(e.target.value)} /></label>
        : <label><span className={label}>{tf('Price per 1000 views ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={cpm} onChange={(e) => setCpm(e.target.value)} data-testid={`input-cpm-${row.screenId}`} /></label>}
    </div>
    {printed && <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid={`printed-${row.screenId}`}>
      <label><span className={label}>{tf('Print and put-up charge ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={print.printAed} onChange={(e) => setPrint({ ...print, printAed: e.target.value })} data-testid={`input-print-${row.screenId}`} /></label>
      <label><span className={label}>{t('Shortest booking (days)')}</span><input className={field} inputMode="numeric" value={print.minDays} onChange={(e) => setPrint({ ...print, minDays: e.target.value })} data-testid={`input-min-days-${row.screenId}`} /></label>
      <label><span className={label}>{t('Days to print and put up')}</span><input className={field} inputMode="numeric" value={print.leadDays} onChange={(e) => setPrint({ ...print, leadDays: e.target.value })} data-testid={`input-lead-${row.screenId}`} /></label>
      <label className="flex min-h-[44px] items-center gap-2 self-end text-[14px]"><input type="checkbox" className="h-5 w-5" checked={print.lit} onChange={(e) => setPrint({ ...print, lit: e.target.checked })} /> {t('Lit at night')}</label>
    </div>}
    {printed && <p className="mt-1 text-[13px] text-muted-foreground">{t('One brand at a time, all day. The charge is added once per booking. Brands must pay before the print date.')}</p>}
    <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_2fr]">
      <div><span className={label}>{t('Country')}</span><p className="text-[15px] font-medium leading-[44px]" data-testid={`listing-country-${row.screenId}`}>{t(countryName(country))}</p><p className="text-[13px] text-muted-foreground">{t("Set by the screen's permit.")}</p></div>
      <PinField value={pin} onChange={setPin} needed={country !== 'AE'} testId={`pin-${row.screenId}`} />
    </div>
    {country !== 'AE' && <p className="mt-1 text-[13px] text-muted-foreground">{country === 'SA' ? tf('Priced in {currency}, 15% VAT.', { currency: money }) : tf('Priced in {currency}, no VAT.', { currency: money })}</p>}
    {(row.permitStatus !== 'valid' || row.renewalWaiting || row.renewalRefused || renewSoon(row)) && <PermitForm row={row} onSaved={onSaved} onDraft={current ? undefined : setPermit} />}
    <details className="mt-3 rounded-lg border border-border p-3" data-testid={`more-${row.screenId}`}>
      <summary className="cursor-pointer text-[14px] font-semibold">{t('More details')}</summary>
      <p className="mt-1 text-[13px] text-muted-foreground">{t("Skip what you don't know.")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label><span className={label}>{t('People passing a day (estimate)')}</span><input className={field} inputMode="numeric" placeholder={`${views(row.reach.dailyViews)} (${t(audienceWords[row.reach.source])})`} value={dailyViews} onChange={(e) => setViews(e.target.value)} data-testid={`input-views-${row.screenId}`} /></label>
        {!printed && <label><span className={label}>{t('Ads at once (slots)')}</span><input className={field} inputMode="numeric" value={slots} onChange={(e) => setSlots(e.target.value)} /></label>}
        <label><span className={label}>{t('Building or mall')}</span><input className={field} maxLength={120} placeholder={t('e.g. Marina Mall')} value={details.building} onChange={(e) => setDetail({ building: e.target.value })} /></label>
        <label><span className={label}>{t('Street')}</span><input className={field} maxLength={120} placeholder={t('e.g. Sheikh Zayed Road')} value={details.street} onChange={(e) => setDetail({ street: e.target.value })} /></label>
        <label><span className={label}>{t('Width (metres)')}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 6')} value={details.widthM} onChange={(e) => setDetail({ widthM: e.target.value })} /></label>
        <label><span className={label}>{t('Height (metres)')}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 3')} value={details.heightM} onChange={(e) => setDetail({ heightM: e.target.value })} /></label>
        {!printed && <><label><span className={label}>{t('Resolution (pixels)')}</span><input className={field} maxLength={20} placeholder={t('e.g. 1920x1080')} value={details.resolution} onChange={(e) => setDetail({ resolution: e.target.value })} /></label>
        <label><span className={label}>{t('Shape')}</span><select className={field} value={details.orientation} onChange={(e) => setDetail({ orientation: e.target.value as typeof details.orientation })}><option value="">{t('Work it out from the size')}</option><option value="landscape">{t('Landscape (wide)')}</option><option value="portrait">{t('Portrait (tall)')}</option></select></label>
        <label><span className={label}>{t('On from (local time)')}</span><input className={field} type="time" value={details.openFrom} onChange={(e) => setDetail({ openFrom: e.target.value })} /></label>
        <label><span className={label}>{t('Off at')}</span><input className={field} type="time" value={details.openTo} onChange={(e) => setDetail({ openTo: e.target.value })} /></label>
        <label><span className={label}>{t('Each ad shows for')}</span><select className={field} value={details.spotSeconds} onChange={(e) => setDetail({ spotSeconds: e.target.value })}>{[5, 10, 15, 20, 30, 60].map((n) => <option key={n} value={n}>{tf('{n} seconds', { n })}</option>)}</select></label></>}
        {(!printed || print.lit) && <label><span className={label}>{t('Average power (watts)')}</span><input className={field} inputMode="numeric" placeholder={t('From the meter or spec sheet')} value={details.powerW} onChange={(e) => setDetail({ powerW: e.target.value })} data-testid={`input-power-${row.screenId}`} /></label>}
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">{row.reach.source === 'counter' ? tf("From your own people counter: {views} a day over {days} days.", { views: views(row.reach.dailyViews), days: row.reach.countedDays ?? '' }) : t('Leave it empty to use our estimate from the type of venue. Nobody counts the people who see a screen.')}</p>
      {!printed && <p className="mt-2 text-[13px] text-muted-foreground">{t('Empty hours mean on all day.')}</p>}
      {(!printed || print.lit) && <p className="mt-1 text-[13px] text-muted-foreground">{t("Brands see an estimate of each booking's energy and CO₂. With the average power it uses your figure; without it, we work it out from the size.")}</p>}
      <fieldset className="mt-3" data-testid={`nearby-${row.screenId}`}>
        <legend className={label}>{t("What's nearby")}</legend>
        <div className="flex flex-wrap gap-1.5">{NEARBY.map(([id, words]) => <label key={id} className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-[14px] focus-within:ring-2 focus-within:ring-primary/30 ${nearby.includes(id) ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border'}`}>
          <input type="checkbox" className="sr-only" checked={nearby.includes(id)} onChange={() => setNearby((now) => now.includes(id) ? now.filter((x) => x !== id) : [...now, id])} data-testid={`nearby-${row.screenId}-${id}`} />{t(words)}</label>)}</div>
      </fieldset>
      <div className="mt-4 border-t border-border pt-4"><ArabicNameFields value={arabic} onChange={setArabic} area={row.area} testId={`arabic-${row.screenId}`} /></div>
    </details>
    <label className="mt-3 flex min-h-[44px] items-center gap-2 text-[14px]"><input type="checkbox" className="h-5 w-5" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> {t('Stop taking new bookings')}</label>
    {paused && <input aria-label={t('Why, for example: maintenance until 20 Dec')} className={`${field} mt-2`} placeholder={t('Why, for example: maintenance until 20 Dec')} value={pausedNote} onChange={(e) => setNote(e.target.value)} />}
    <Problem text={problem} />
    {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button className={primary} disabled={busy || (priceBy === 'day' ? !dailyAed : !cpm)} onClick={save}>{busy ? t('Saving…') : current ? t('Save') : t('List this screen')}</button>
      <Link href={current ? `/pricing-ai?screen=${encodeURIComponent(row.screenId)}` : "/pricing-ai"} className={quiet}>{t('Suggest a price')}</Link>
    </div>
    <CalendarDetails screenId={row.screenId} />
    <ScreenPhotos row={row} onSaved={onSaved} />
    {d?.format !== 'printed' && <PlayerKeyDetails row={row} />}
    </>}
    {!open && message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
  </div>;
}

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error(t("Couldn't read that file")));
  reader.readAsDataURL(file);
});

/** Photos and a short video of the screen. Brands see them on the marketplace before they book. */
function ScreenPhotos({ row, onSaved }: { row: ListingRow; onSaved: () => void }) {
  const photos = row.photos ?? [];
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const add = async (kind: 'photo' | 'video', file: File | undefined) => {
    if (!file) return;
    setProblem('');
    const limit = kind === 'photo' ? 3 : 8;
    if (file.size > limit * 1024 * 1024) { setProblem(kind === 'photo' ? t('Each photo must be under 3 MB.') : t('The video must be under 8 MB.')); return; }
    setBusy(kind === 'photo' ? t('Adding the photo…') : t('Adding the video…'));
    try { await addScreenMedia(row.screenId, { kind, name: file.name, dataUrl: await readDataUrl(file) }); onSaved(); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const drop = async (url: string) => {
    setProblem(''); setBusy(t('Removing…'));
    try { await removeScreenMedia(row.screenId, url); onSaved(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <details className="mt-3 rounded-lg border border-border px-3 py-2" data-testid={`media-${row.screenId}`}>
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 text-[14px] font-medium">
      <span>{t('Photos and video')}</span>
      <span className="font-normal text-muted-foreground">{tf('{n} of 4 photos', { n: photos.length })}{row.videoUrl ? t(' · video added') : ''}</span>
    </summary>
    <p className="mt-2 text-[13px] text-muted-foreground">{t('Brands see these on the marketplace. Show the screen in its place, in daylight if you can.')}</p>
    {(photos.length > 0 || row.videoUrl) && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {photos.map((url, i) => <figure key={url} className="overflow-hidden rounded-md border border-border bg-muted">
        <img src={apiUrl(url)} alt={tf('Photo {n} of {name}', { name: row.name, n: i + 1 })} className="aspect-[16/10] w-full object-cover" loading="lazy" />
        <button type="button" className="flex min-h-[44px] w-full items-center justify-center bg-card text-[14px] text-muted-foreground hover:text-destructive" onClick={() => void drop(url)} disabled={Boolean(busy)} aria-label={tf('Remove photo {n}', { n: i + 1 })}>{t('Remove')}</button>
      </figure>)}
      {row.videoUrl && <figure className="overflow-hidden rounded-md border border-border bg-black">
        <video src={apiUrl(row.videoUrl)} className="aspect-[16/10] w-full object-cover" muted playsInline controls preload="metadata" aria-label={tf('Video of {name}', { name: row.name })} />
        <button type="button" className="flex min-h-[44px] w-full items-center justify-center bg-card text-[14px] text-muted-foreground hover:text-destructive" onClick={() => void drop(row.videoUrl!)} disabled={Boolean(busy)} aria-label={t('Remove the video')}>{t('Remove')}</button>
      </figure>}
    </div>}
    <div className="mt-2 flex flex-wrap gap-2">
      {photos.length < 4 && <label className={`${quiet} cursor-pointer`}>{t('Add a photo')}<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(e) => { void add('photo', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-photo-${row.screenId}`} /></label>}
      <label className={`${quiet} cursor-pointer`}>{row.videoUrl ? t('Replace the video') : t('Add a video')}<input type="file" className="sr-only" accept="video/mp4,video/webm" disabled={Boolean(busy)} onChange={(e) => { void add('video', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-video-${row.screenId}`} /></label>
    </div>
    <p className="mt-1 text-[13px] text-muted-foreground">{t('Photos: JPEG, PNG or WebP, under 3 MB each. Video: MP4 or WebM, under 8 MB.')}</p>
    {busy && <p className="mt-1 text-[13px] text-muted-foreground" role="status">{busy}</p>}
    <Problem text={problem} />
  </details>;
}

/** Opens the screen's month view only when asked, so a long list of screens loads fast. */
/** The screen's player key: shown once when the screen was added; a lost one is replaced here. */
function PlayerKeyDetails({ row }: { row: ListingRow }) {
  const { session } = useWorkspace();
  if (!canGetPlayerKey(session)) return null;
  return <details className="mt-3 rounded-lg border border-border p-3" data-testid={`player-key-box-${row.screenId}`}>
    <summary className="cursor-pointer text-[14px] font-semibold">{t('Player key')}</summary>
    <p className="mt-2 text-[14px] leading-6 text-muted-foreground">{t("The screen's player signs in with this key, shown once when the screen was added. If it's lost, get a new one. The old key stops working at once.")}</p>
    <div className="mt-3"><PlayerKeyButton screenId={row.screenId} screenName={placeName(row.name, row.nameAr)} /></div>
  </details>;
}

function CalendarDetails({ screenId }: { screenId: string }) {
  const [open, setOpen] = useState(false);
  const { session } = useWorkspace();
  return <details className="mt-3 rounded-lg border border-border p-3" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} data-testid={`calendar-open-${screenId}`}>
    <summary className="cursor-pointer text-[14px] font-medium">{t('Calendar and closed days')}</summary>
    {open && <ScreenCalendarPanel screenId={screenId} canClose={session?.portal === 'publisher'} />}
  </details>;
}

function AddScreen({ onAdded, open }: { onAdded: () => void; open: boolean }) {
  const { mode } = useReviewRights();
  const [shown, setShown] = useState(open);
  // Only countries that take new screens, and their cities and areas that are on (Admin settings, Countries).
  const places = useCountries();
  const [form, setForm] = useState({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', price: '', country: (places[0]?.code ?? 'AE') as Country });
  const [pin, setPin] = useState<Pin | null>(null);
  const currency = currencyOf(form.country);
  const areaChoices = citiesOf(form.country).flatMap((c) => [...c.areas.map((a) => (siteLang() === 'ar' ? a.nameAr : a.nameEn)), siteLang() === 'ar' ? c.nameAr : c.nameEn]);
  const [arabic, setArabic] = useState<ArabicNamesValue>(emptyArabic);
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState<{ name: string; deviceKey: string; priced: boolean; why?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try {
      const result = await registerScreen({
        name: form.name.trim(), area: form.area.trim(), venue: form.venue.trim() || undefined, country: form.country,
        ...(arabic.nameAr.trim() ? { nameAr: arabic.nameAr.trim() } : {}), ...(arabic.areaAr.trim() ? { areaAr: arabic.areaAr.trim() } : {}), ...(arabic.venueAr.trim() ? { venueAr: arabic.venueAr.trim() } : {}),
        permitRef: form.permitRef.trim() || undefined, permitExpiresOn: form.permitExpiresOn || undefined,
        ...(file ? { permitFile: file } : {}),
      });
      // The screen exists and its key is shown once, so a price that didn't save never hides the key.
      let priced = false; let why: string | undefined;
      if (form.price.trim()) {
        try { await saveListing(result.screen.id, { dailyAed: Number(form.price.replace(/,/g, '')), country: form.country, ...(pin ?? {}) }); priced = true; } catch (error) { why = errorText(error); }
      }
      setAdded({ name: result.screen.name, deviceKey: result.deviceKey, priced, why });
      setForm({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', price: '', country: form.country });
      setPin(null);
      setArabic(emptyArabic());
      setFile(null);
      onAdded();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  if (added) return <div className={`${card} border-emerald-500/40`} data-testid="screen-added">
    <b className="text-[14px]">{added.priced ? tf('{name} is added, with its price.', { name: added.name }) : tf('{name} is added. Set its price below to list it.', { name: added.name })}</b>
    {added.why && <p className="mt-1 text-[14px] text-destructive" role="alert">{tf("The price wasn't saved: {reason}", { reason: t(added.why) })}</p>}
    <p className="mt-2 text-[14px] text-muted-foreground">{t("This is the screen's player key. It is shown once, so copy it before you leave this page.")}</p>
    <code dir="ltr" className="mt-2 block break-all rounded-lg bg-muted px-3 py-2 text-[14px]">{added.deviceKey}</code>
    <div className="mt-2"><PlayElsewhereNote /></div>
    <div className="mt-3 flex flex-wrap gap-2">
      <PlayHereButton deviceKey={added.deviceKey} testId="screen-added-play-here" />
      <button className={quiet} onClick={() => { void navigator.clipboard?.writeText(added.deviceKey).then(() => setCopied(true)); }}>{copied ? t('Copied') : t('Copy key')}</button>
      <button className={quiet} onClick={() => { setAdded(null); setCopied(false); setShown(true); }}>{t('Add another screen')}</button>
    </div>
  </div>;

  if (!shown) return <button className={primary} onClick={() => setShown(true)} data-testid="add-screen-open">{t('Add a screen')}</button>;

  return <form className={card} onSubmit={submit} data-testid="add-screen">
    <b className="text-[14px]">{t('Add a screen')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Brands can book it once it has a price and an accepted permit. You can add either later.')}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label><span className={label}>{t('Screen name')}</span><input className={field} required minLength={2} placeholder={t('e.g. Marina Walk north')} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label><span className={label}>{t('Area')}</span><input className={field} required minLength={2} list="add-screen-areas" placeholder={t('e.g. Dubai Marina')} value={form.area} onChange={(e) => set({ area: e.target.value })} data-testid="add-screen-area" /><datalist id="add-screen-areas">{[...new Set(areaChoices)].map((name) => <option key={name} value={name} />)}</datalist></label>
      <label><span className={label}>{tf('Price per day ({currency})', { currency })}</span><input className={field} inputMode="decimal" placeholder={t('e.g. 500')} value={form.price} onChange={(e) => set({ price: e.target.value })} data-testid="add-screen-price" /></label>
      <label><span className={label}>{t('Country')}</span><select className={field} value={form.country} onChange={(e) => set({ country: e.target.value as Country })} data-testid="add-screen-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}</select></label>
      <div className="sm:col-span-2"><PinField value={pin} onChange={setPin} needed={form.country !== 'AE'} testId="add-screen-pin" /></div>
      <div className="sm:col-span-3"><PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => set({ ...(found.permitRef ? { permitRef: found.permitRef } : {}), ...(found.expiresOn ? { permitExpiresOn: found.expiresOn } : {}) })} testId="add-screen-permit-file" /></div>
      <label><span className={label}>{t('Permit number (optional)')}</span><input className={field} value={form.permitRef} onChange={(e) => set({ permitRef: e.target.value })} data-testid="add-screen-permit" /></label>
      <label><span className={label}>{t('Permit expiry')}</span><input className={field} type="date" value={form.permitExpiresOn} onChange={(e) => set({ permitExpiresOn: e.target.value })} data-testid="add-screen-permit-date" /></label>
    </div>
    <details className="mt-3 rounded-lg border border-border p-3" data-testid="add-screen-arabic">
      <summary className="cursor-pointer text-[14px] font-semibold">{t('More details')}</summary>
      <label className="mt-3 block"><span className={label}>{t('Venue (optional)')}</span><input className={field} placeholder={t('Mall, roadside, lobby…')} value={form.venue} onChange={(e) => set({ venue: e.target.value })} /></label>
      <div className="mt-3"><ArabicNameFields value={arabic} onChange={setArabic} area={form.area} testId="add-screen-ar" /></div>
    </details>
    <p className="mt-2 text-[13px] text-muted-foreground">{mode === 'orkiva' ? t('ORKIVA Verification checks the permit.') : tf('The government reviewer for {country} checks the permit.', { country: t(countryName(form.country)) })}</p>
    <p className="text-[14px] text-muted-foreground" data-testid="add-screen-policies">{t('What applies:')} <a href={lh('/legal/publisher-terms')} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">{t('Publisher Terms')}</a></p>
    <Problem text={problem} />
    <div className="mt-3 flex flex-wrap gap-2">
      <button className={primary} disabled={busy}>{busy ? t('Adding…') : t('Add screen')}</button>
      <button type="button" className={quiet} onClick={() => setShown(false)}>{t('Cancel')}</button>
    </div>
  </form>;
}

export function ListingsPage() {
  const data = useLoad(() => listListings().then((r) => r.screens));
  const { session } = useWorkspace();
  const canAdd = session?.portal === 'publisher' || session?.portal === 'compliance';
  // The ORKIVA team opens this page as "Listings" from its menu and sees every owner's screens.
  const team = session?.portal === 'admin';
  return <Page testId="listings" title={team ? t('Listings') : t('Your screens')} intro={team ? t("Every owner's screens, their prices and permits.") : t('Add screens, set a price, add the permit.')}>
    <Problem text={data.error} onRetry={data.refresh} />
    <GetHelpLink topic="screens" label="Stuck adding a screen or a permit? Get help" />
    {canAdd && data.data && <div className="flex flex-wrap items-start gap-2 [&>.rounded-xl]:min-w-0 [&>.rounded-xl]:basis-full">
      <AddScreen open={data.data.length === 0} onAdded={() => void data.refresh()} />
      {session?.portal === 'publisher' && <BulkUpload onAdded={() => void data.refresh()} />}
    </div>}
    {session?.portal === 'publisher' && data.data && data.data.length > 0 && <BrandSafety />}
    {!data.data ? (data.error ? null : <Loading />) : data.data.length === 0 ? <div className={card}>{t('You have no screens yet. Add your first one above.')}</div> : <div className="space-y-3">
      {data.data.map((row) => <ListingEditor key={row.screenId} row={row} onSaved={() => void data.refresh()} others={data.data!} />)}
    </div>}
  </Page>;
}

/** What the owner won't show on their screens. Brands see it before they send, and can't send past it. */
function BrandSafety() {
  const uid = useId();
  const loaded = useLoad(() => getBrandRules());
  const [topics, setTopics] = useState<TopicId[]>([]);
  const [words, setWords] = useState('');
  const [protectKids, setProtectKids] = useState(true);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const take = (view: BrandRulesView) => { setTopics(view.rules.topics); setWords(view.rules.words.join('\n')); setProtectKids(view.rules.protectKids); };
  useEffect(() => { if (loaded.data) take(loaded.data); }, [loaded.data]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setProblem(''); setSaved('');
    try {
      const view = await saveBrandRules({ topics, words: words.split(/[\n,]+/).map((w) => w.trim()).filter(Boolean), protectKids });
      take(view); setSaved(t('Saved. Brands see these before they send.'));
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const count = topics.length + (words.trim() ? words.split(/[\n,]+/).filter((w) => w.trim()).length : 0);
  return <details className={card} data-testid="brand-safety">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[17px] font-semibold tracking-[-.02em]">{t("What your screens won't show")}</span>
      <span className="text-[14px] text-muted-foreground">{count ? tf('Rules: {n}', { n: count }) : t('No rules yet')}{protectKids ? t(' · kids areas protected') : ''}</span>
    </summary>
    <form className="mt-4 space-y-4" onSubmit={(event) => void save(event)}>
      <p className="text-[14px] text-muted-foreground">{t("These apply to all your screens. Every ad is checked against them on ORKIVA's own servers before a brand can send it.")}</p>
      <fieldset>
        <legend className={label}>{t("Topics you don't show")}</legend>
        <div className="grid gap-1 sm:grid-cols-2">{loaded.data.topics.map((topic) => <label key={topic.id} className="flex min-h-[44px] items-center gap-2 text-[14px]">
          <input type="checkbox" checked={topics.includes(topic.id)} onChange={() => setTopics(topics.includes(topic.id) ? topics.filter((t) => t !== topic.id) : [...topics, topic.id])} data-testid={`topic-${topic.id}`} /> {topic.label}
        </label>)}</div>
      </fieldset>
      <div>
        <span id={`${uid}-brand-words`} className={label}>{t("Brands or words you don't accept")}</span>
        <textarea aria-labelledby={`${uid}-brand-words`} className={field} rows={3} value={words} onChange={(e) => setWords(e.target.value)} maxLength={2200} placeholder={t("One per line, e.g. a tenant's competitors")} data-testid="input-brand-words" />
        <p className="mt-1 text-[13px] text-muted-foreground">{t('Up to 50. Whole words only, so "Centre" doesn\'t stop "Centrepoint".')}</p>
      </div>
      <label className="flex min-h-[44px] items-start gap-2 text-[14px]"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={protectKids} onChange={(e) => setProtectKids(e.target.checked)} data-testid="check-protect-kids" />
        <span>{t("Keep products that can't be advertised to children off screens near schools and kids areas")}<span className="block text-[13px] text-muted-foreground">{tf('Uses the "Nearby" places on each screen. Covers {topics}.', { topics: loaded.data.topics.filter((topic) => topic.kids).map((topic) => (siteLang() === 'ar' ? t(topic.label) : topic.label.toLowerCase())).join(siteLang() === 'ar' ? '، ' : ', ') })}</span></span>
      </label>
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-brand-rules">{t('Save rules')}</button>
    </form>
  </details>;
}

// ------------------------------------------------------------------ brands: invoices and bookings

type TaxRow = { vatNumber: string } & Required<TaxAddress>;
const emptyTaxRow = (): TaxRow => ({ vatNumber: '', building: '', street: '', district: '', city: '', postalCode: '' });

/** A business brand's VAT numbers and registered addresses, which go on invoices issued after saving. */
function TaxDetailsForm() {
  const loaded = useLoad(() => getTaxDetails());
  const [legalName, setLegalName] = useState('');
  const [rows, setRows] = useState<Partial<Record<Country, TaxRow>>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const take = (view: TaxDetailsView) => {
    setLegalName(view.details.legalName);
    setRows(Object.fromEntries(view.countries.map(({ country }) => {
      const found = view.details.registrations[country];
      return [country, found ? { ...emptyTaxRow(), ...found.address, vatNumber: found.vatNumber } : emptyTaxRow()];
    })));
  };
  useEffect(() => { if (loaded.data) take(loaded.data); }, [loaded.data]);
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const view = loaded.data;
  const registered = Object.keys(view.details.registrations) as Country[];
  const change = (country: Country, key: keyof TaxRow, value: string) => setRows((all) => ({ ...all, [country]: { ...(all[country] ?? emptyTaxRow()), [key]: value } }));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setProblem(''); setSaved('');
    try {
      const registrations = Object.fromEntries(Object.entries(rows).map(([country, row]) => {
        const { vatNumber, ...address } = row!;
        return [country, { vatNumber, address }];
      }));
      const next = await saveTaxDetails({ legalName, registrations });
      take(next);
      setSaved(Object.keys(next.details.registrations).length ? t('Saved. New invoices will show your VAT number and address.') : t('Saved. Your invoices stay without a VAT number.'));
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  return <details className={card} data-testid="tax-details">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[17px] font-semibold tracking-[-.02em]">{t("Your company's tax details")}</span>
      <span className="text-[14px] text-muted-foreground">{registered.length ? tf('VAT number for {countries}', { countries: registered.map((c) => t(countryName(c))).join(t(' and ')) }) : t('None yet')}</span>
    </summary>
    <form className="mt-4 space-y-5" onSubmit={(event) => void save(event)}>
      {view.countries.some((info) => info.taxInvoices === false) && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[14px] text-amber-700 dark:text-amber-400" data-testid="tax-not-ready">{tf("ORKIVA's own tax details aren't set up yet for {countries}, so bills there aren't tax invoices and can't be used to claim VAT back.", { countries: view.countries.filter((info) => info.taxInvoices === false).map((info) => t(info.name)).join(t(' and ')) })}</p>}
      <p className="text-[14px] text-muted-foreground">{t("If your company is registered for VAT, add your number so your invoices are full tax invoices you can claim the VAT back on. It applies to invoices issued after you save. Leave a country empty if you aren't registered there.")}</p>
      <label className="block"><span className={label}>{t('Registered company name')}</span>
        <input className={field} value={legalName} onChange={(e) => setLegalName(e.target.value)} maxLength={120} placeholder={t('As it is on your VAT certificate')} autoComplete="organization" data-testid="input-legal-name" />
      </label>
      {view.countries.map((info) => {
        const row = rows[info.country] ?? emptyTaxRow();
        const saudi = info.country === 'SA';
        return <fieldset key={info.country} className="space-y-3 border-t border-border pt-4" data-testid={`tax-${info.country}`}>
          <legend className="text-[15px] font-semibold">{t(info.name)}</legend>
          <label className="block"><span className={label}>{t('VAT number')}</span>
            <input className={field} inputMode="numeric" value={row.vatNumber} onChange={(e) => change(info.country, 'vatNumber', e.target.value)} maxLength={20} placeholder={info.vatNumber} data-testid={`input-vat-${info.country}`} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {saudi && <label className="block"><span className={label}>{t('Building number')}</span><input className={field} inputMode="numeric" value={row.building} onChange={(e) => change(info.country, 'building', e.target.value)} maxLength={4} placeholder={t('4 digits')} data-testid={`input-building-${info.country}`} /></label>}
            <label className={`block ${saudi ? '' : 'sm:col-span-2'}`}><span className={label}>{t('Street')}</span><input className={field} value={row.street} onChange={(e) => change(info.country, 'street', e.target.value)} maxLength={120} autoComplete="address-line1" data-testid={`input-street-${info.country}`} /></label>
            {saudi && <label className="block"><span className={label}>{t('District')}</span><input className={field} value={row.district} onChange={(e) => change(info.country, 'district', e.target.value)} maxLength={60} data-testid={`input-district-${info.country}`} /></label>}
            <label className="block"><span className={label}>{t('City')}</span><input className={field} value={row.city} onChange={(e) => change(info.country, 'city', e.target.value)} maxLength={60} autoComplete="address-level2" data-testid={`input-city-${info.country}`} /></label>
            <label className="block"><span className={label}>{saudi ? t('Postal code') : t('Postal code or PO box')}</span><input className={field} value={row.postalCode} onChange={(e) => change(info.country, 'postalCode', e.target.value)} maxLength={12} placeholder={saudi ? t('5 digits') : ''} autoComplete="postal-code" data-testid={`input-postal-${info.country}`} /></label>
          </div>
        </fieldset>;
      })}
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-tax-details">{saving ? t('Saving…') : t('Save tax details')}</button>
    </form>
  </details>;
}

/** Bills to pay first (overdue at the top), then the rest as they came. */
function billsInOrder<B extends { status: string; overdue?: boolean }>(rows: B[]): B[] {
  const rank = (row: B) => (row.status === 'due' ? (row.overdue ? 0 : 1) : 2);
  return rows.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row) - rank(b.row) || a.index - b.index).map(({ row }) => row);
}

export function BillingPage() {
  const invoiceData = useLoad(() => listInvoices());
  const invoices = { ...invoiceData, data: invoiceData.data?.invoices ?? null };
  // Online card payment isn't set up everywhere; then the bill is paid by bank transfer.
  const payOnline = invoiceData.data?.paymentReady !== false;
  const bankFor = (row: InvoiceRow) => invoiceData.data?.bankDetails?.[row.data.country ?? 'AE'] ?? null;
  const credits = useLoad(() => listCreditNotes().then((r) => r.creditNotes));
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const refunds = useRefunds();
  const [paying, setPaying] = useState('');
  const [justPaid, setJustPaid] = useState(false);
  // What happened to a payment, shown on the bill it was for.
  const [result, setResult] = useState<{ id: string; problem?: string; paid?: boolean } | null>(null);

  const pay = async (id: string) => {
    setPaying(id); setResult(null);
    // Only the amount and currency go to analytics, never the invoice or the company.
    const invoice = invoices.data?.find((row) => row.id === id);
    const money = invoice ? { value: invoice.data.totalAed, currency: invoice.data.currency ?? 'AED' } : {};
    track('begin_checkout', money);
    try {
      const paid = await payInvoice(id);
      const settled = paid.status === 'paid';
      if (settled) { track('purchase', money); setJustPaid(true); }
      setResult({ id, paid: settled });
      await invoices.refresh();
      // A paid bill moves down the list: keep it, and what it says, in view.
      window.setTimeout(() => document.getElementById(`invoice-${id}`)?.scrollIntoView({ block: 'center' }), 60);
    } catch (error) { setResult({ id, problem: errorText(error) }); } finally { setPaying(''); }
  };
  const due = (invoices.data ?? []).filter((i) => i.status === 'due');
  const loaded = Boolean(invoices.data);
  // "Pay now" on Home and on an ad's page opens /billing#invoice-<id>: show that bill once the list is in.
  useEffect(() => {
    if (!loaded || !/^#invoice-[\w-]+$/.test(window.location.hash)) return;
    window.setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }), 60);
  }, [loaded]);
  // With nothing to pay, the total still shows in the currency the person's bills are in.
  const billCurrency = (invoices.data ?? []).find((i) => i.data.currency)?.data.currency;

  return <Page testId="billing" title={t('Bills')} intro={t('Pay each invoice before the ad starts.')}>
    <Problem text={invoices.error || bookings.error} onRetry={() => Promise.all([invoices.refresh(), bookings.refresh()])} />
    {/* A bill to pay comes first; the company's own papers wait under the bills. */}
    {loaded && !invoices.data?.length && <><CompanyCheckCard /><TaxDetailsForm /></>}
    {justPaid && <DemoNextStep role="publisher" text={t('Paid. Next in this demo: open the screen owner, go to Screen health and get a player key to see the ad play.')} action={t('Open the screen owner')} />}
    {!invoices.data ? (invoices.error ? null : <Loading />) : <>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <Stat name={t('To pay')} value={moneyTotal(due.map((i) => ({ amount: i.data.totalAed, currency: i.data.currency })), billCurrency)} tone={due.some((i) => i.overdue) ? 'bad' : undefined} />
        <Stat name={t('Overdue')} value={due.filter((i) => i.overdue).length} tone={due.some((i) => i.overdue) ? 'bad' : 'good'} />
        <Stat name={t('Paid so far')} value={moneyTotal(invoices.data.filter((i) => i.status === 'paid').map((i) => ({ amount: i.data.totalAed, currency: i.data.currency })), billCurrency)} />
      </div>
      <div className="space-y-3">
        {invoices.data.length === 0 && <div className={card}>{t('No invoices yet.')}</div>}
        {billsInOrder(invoices.data).map((row) => <div key={row.id} id={`invoice-${row.id}`} className={`${card} scroll-mt-24`} data-testid={`invoice-${row.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><b className="text-[15px]">{row.data.title}</b><div className="text-[14px] font-medium text-foreground/80" data-testid={`invoice-number-${row.id}`}>{tf(plainBill(row.data.einvoice) ? 'Bill {number}' : 'Invoice {number}', { number: invoiceNumber(row) })}</div><div className="text-[14px] text-muted-foreground">{`${day(row.data.from)} – ${day(row.data.to)}`}</div></div>
            <InvoiceState row={row} />
          </div>
          <table className="mt-3 w-full text-[14px]"><tbody>
            {/* Two cells on every width (the days and daily price sit under the screen name), so each amount lines up with the fee, VAT and total below it. */}
            {row.data.lines.map((line) => <tr key={line.screenId} className="border-t border-border"><td colSpan={2} className="py-1.5">{placeName(line.screenName, line.screenNameAr)}<span className="text-muted-foreground"> · {placeName(line.area, line.areaAr)}</span><span className="block text-muted-foreground">{countText(line.days, 'day')} × {aed(line.dailyAed, row.data.currency)}</span></td><td className="whitespace-nowrap py-1.5 ps-3 text-end align-top font-semibold"><span>{aed(line.amountAed, row.data.currency)}</span></td></tr>)}
            {(row.data.serviceFeeAed ?? 0) > 0 && <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-end text-muted-foreground">{row.data.brandFeeRate !== undefined ? tf('ORKIVA service fee {rate}', { rate: percentText(row.data.brandFeeRate) }) : t('ORKIVA service fee')}</td><td className="whitespace-nowrap py-1.5 ps-3 text-end"><span>{aed(row.data.serviceFeeAed ?? 0, row.data.currency)}</span></td></tr>}
            <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-end text-muted-foreground">{t(vatLabel(row.data.vatRate))}{row.data.country && row.data.country !== 'AE' ? ` (${t(countryName(row.data.country))})` : ''}</td><td className="whitespace-nowrap py-1.5 ps-3 text-end"><span>{aed(row.data.vatAed, row.data.currency)}</span></td></tr>
            <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-end font-semibold">{t('Total')}</td><td className="whitespace-nowrap py-1.5 ps-3 text-end text-[14px] font-semibold"><span>{aed(row.data.totalAed, row.data.currency)}</span></td></tr>
          </tbody></table>
          {row.status === 'due' && (!payOnline || bankFor(row)) && <div className="mt-3 rounded-xl border border-border p-3 text-[14px]" data-testid={`bank-details-${row.id}`}>
            <p>{payOnline ? t('You can also pay by bank transfer.') : t('Pay this bill by bank transfer.')} {t('The ORKIVA team marks it paid when the money arrives.')}</p>
            {bankFor(row) ? <>
              <p className="mt-2 select-text whitespace-pre-line break-words font-medium"><bdi dir="ltr" className="whitespace-pre-line" data-no-translate>{bankFor(row)!.join('\n')}</bdi></p>
              <p className="mt-2 text-muted-foreground">{tf('Write {number} as the transfer reference.', { number: invoiceNumber(row) })}</p>
            </> : <p className="mt-1 text-muted-foreground">{t("We'll send you the bank details. Ask from Help if you don't have them yet.")} <Link href="/help" className="inline-flex min-h-[44px] items-center font-semibold text-primary sm:min-h-0">{t('Open Help')}</Link></p>}
          </div>}
          {row.status === 'due' && payOnline && <button className={`${primary} mt-3`} disabled={paying === row.id} onClick={() => pay(row.id)}>{paying === row.id ? t('Paying…') : tf('Pay {amount} now', { amount: aed(row.data.totalAed, row.data.currency) })}</button>}
          {result?.id === row.id && (result.problem
            ? <div className="mt-3 space-y-1" data-testid={`pay-problem-${row.id}`}><Problem text={`${t("The payment didn't go through.")} ${t(result.problem)}`} /><GetHelpLink topic="payment" refId={row.id} label="Payment didn't go through? Get help" /></div>
            : <p role="status" className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" data-testid={`pay-done-${row.id}`}>{!result.paid ? t('Your payment is being confirmed. This bill changes to paid when it arrives.') : Date.parse(row.data.from) > Date.now() ? tf('Paid. Your ad plays from {date}.', { date: day(row.data.from) }) : t('Paid. Your ad can play now.')}</p>)}
          <EInvoiceBox id={row.id} stamp={row.data.einvoice} />
          {row.data.buyerVatNumber && <p className="mt-2 text-[14px] text-muted-foreground" data-testid={`invoice-buyer-${row.id}`}>{tf('Billed to {name} · VAT number {vat}', { name: row.data.buyerLegalName ?? row.data.brandName, vat: row.data.buyerVatNumber })}</p>}
          {(credits.data ?? []).filter((note) => note.data.invoiceId === row.id).map((note) => <div key={note.id} className="mt-3 rounded-xl bg-emerald-500/5 p-3 text-[14px]" data-testid={`credit-note-${note.id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{tf('{amount} back to you', { amount: aed(note.data.totalAed, note.data.currency) })}</b><span className="text-muted-foreground">{day(note.data.issuedAt)}</span></div>
            <div className="text-muted-foreground">{note.data.credit.reason}</div>
            <EInvoiceBox id={note.id} stamp={note.data.einvoice} credit />
          </div>)}
          {row.status === 'paid' && row.data.payment && <p className="mt-2 text-[14px] text-muted-foreground">{tf('Paid {when} · reference {ref}', { when: when(row.data.payment.at), ref: row.data.payment.reference })}{row.data.payment.live ? '' : t(' (test ledger, no real money moved)')}</p>}
          {row.status === 'paid' && <RefundBox row={row} requests={refunds.data ?? []} onChanged={() => { void refunds.refresh(); void credits.refresh(); void invoices.refresh(); }} />}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><GetHelpLink topic="payment" refId={row.id} label="A problem with this bill or payment?" /><InvoiceReference id={row.id} /></div>
        </div>)}
      </div>
      {invoices.data.length > 0 && <><CompanyCheckCard /><TaxDetailsForm /></>}
      <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Your bookings')}</h2>
      {!bookings.data ? (bookings.error ? null : <Loading />) : bookings.data.length === 0 ? <div className={card}>{t('No bookings yet.')} <Link href="/market-map" className="font-semibold text-primary">{t('Pick screens on the map')}</Link>.</div> :
        <BookingGroups list={bookings.data} render={(rows) => <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[560px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Ad')}</th><th className="p-3">{t('Dates')}</th><th className="p-3">{t('Screens')}</th><th className="p-3">{t('State')}</th><th className="p-3 text-end">{t('Screen time, before fee and VAT')}</th></tr></thead><tbody>
          {rows.map((b) => <tr key={b.id} className="border-t border-border"><td className="p-3 font-semibold">{b.data.title}</td><td data-label={t('Dates')} className="p-3">{`${day(b.data.from)} – ${day(b.data.to)}`}</td><td data-label={t('Screens')} className="p-3">{placeList(b.data.lines.map((l) => placeName(l.screenName, l.screenNameAr)))}</td>
            <td data-label={t('State')} className="p-3">{bookingState(b)}</td><td data-label={t('Screen time, before fee and VAT')} className="p-3 text-end">{aed(b.data.subtotalAed, b.data.currency)}</td></tr>)}
        </tbody></table></div>} />}
    </>}
  </Page>;
}

/** Current and coming bookings in view; finished ones behind one tap. */
const FIRST_BOOKINGS = 8;
function BookingGroups<B extends { id: string; status: string; data: { from: string; to: string } }>({ list, render }: { list: B[]; render: (rows: B[]) => ReactNode }) {
  const { now, past } = splitBookings(list);
  // A long list shows the next few first; the rest are one press away, so the page doesn't run for screens.
  const [all, setAll] = useState(false);
  const shown = all ? now : now.slice(0, FIRST_BOOKINGS);
  return <div className="space-y-3">
    {now.length > 0 && <p className="text-[14px] font-semibold text-muted-foreground" data-testid="current-bookings-count">{tf('Running now or coming up ({n})', { n: now.length })}</p>}
    {now.length ? render(shown) : <div className={card}>{t('Nothing booked right now or coming up.')}</div>}
    {now.length > FIRST_BOOKINGS && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-bookings">{all ? t('Show fewer') : tf('Show all {n}', { n: now.length })}</button>}
    {past.length > 0 && <details className="group" data-testid="past-bookings">
      <summary className={`${quiet} cursor-pointer list-none`}>{past.some((b) => b.status === 'released') ? tf('Finished or released bookings ({n})', { n: past.length }) : tf('Finished bookings ({n})', { n: past.length })}</summary>
      <div className="mt-3">{render(past)}</div>
    </details>}
  </div>;
}

// ------------------------------------------------------------------ owners: earnings and payouts

export function EarningsPage() {
  const uid = useId();
  const data = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  // Payouts wait for the company check when ORKIVA asks for one, so the button says so instead of failing on a press.
  const companyCheck = useLoad(() => myCompanyCheck().catch(() => null));
  const payoutBlocked = Boolean(companyCheck.data?.required && companyCheck.data.status !== 'verified');
  const account = usePayoutAccount();
  const noAccount = Boolean(account.data && !account.data.account);
  const [amount, setAmount] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  // Screens in more than one country earn in more than one currency; each is paid out on its own.
  const currencies = data.data ? Object.entries(data.data.byCurrency ?? {}).filter(([c, t]) => c === (data.data!.currency ?? 'AED') || t.earnedAed > 0 || t.paidOutAed > 0 || t.paidAheadAed > 0).map(([c]) => c) : [];
  const currency = picked && currencies.includes(picked) ? picked : data.data?.currency ?? 'AED';
  const totals = data.data ? data.data.byCurrency?.[currency] ?? data.data.totals : null;

  const ask = async () => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      const payout = await requestPayout(amount.trim() ? Number(amount) : undefined, currency);
      setMessage(tf('Asked for {amount}. The ORKIVA team sends it to your bank.', { amount: aed(payout.data.amountAed, payout.data.currency) }));
      setAmount(''); await data.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <Page testId="earnings" title={t('Bookings and earnings')} intro={t('Bookings, earnings and payouts.')}>
    <Problem text={data.error || bookings.error} onRetry={() => { void data.refresh(); void bookings.refresh(); }} />
    <GetHelpLink topic="payout" label="Questions about earnings or a payout? Get help" />
    {!data.data || !totals ? (data.error ? null : <Loading />) : <>
      {currencies.length > 1 && <div className="flex flex-wrap gap-1.5" data-testid="earnings-currency">{currencies.map((c) => <button key={c} type="button" onClick={() => setPicked(c)}
        className={`rounded-full border px-3 py-1 text-[14px] font-medium ${c === currency ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>{c}</button>)}</div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat name={t('Paid by brands')} value={aed(totals.grossAed, currency)} />
        <Stat name={tf('ORKIVA fee ({n}%)', { n: data.data.feePercent })} value={aed(totals.feeAed, currency)} />
        <Stat name={t('Paid out to you')} value={aed(totals.paidOutAed, currency)} />
        <Stat name={t('On the way')} value={aed(totals.onTheWayAed, currency)} hint={t('Gets ready as each booked day runs')} />
        <Stat name={t('Ready to pay out')} value={aed(totals.availableAed, currency)} tone={totals.availableAed > 0 ? 'good' : undefined} />
      </div>
      <p className="text-[14px] text-muted-foreground" data-testid="earnings-how">{t('Brands pay before their ad plays. Your share gets ready to pay out as each booked day runs.')}</p>
      {totals.paidAheadAed > 0 && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[14px] text-amber-700 dark:text-amber-400" data-testid="earnings-paid-ahead">{tf('You were paid {amount} ahead for days that were later refunded. It comes off your next bookings.', { amount: aed(totals.paidAheadAed, currency) })}</p>}
      {/* The company check only matters for payouts, so it sits beside the payout box instead of above the figures. */}
      <CompanyCheckCard onChanged={companyCheck.refresh} />
      <PayoutAccountCard account={account} />
      <div className={card}>
        <b id={`${uid}-payout`} className="text-[14px]">{t('Ask for a payout')}</b>
        <p className="mt-1 text-[14px] text-muted-foreground">{t('Leave the amount empty to ask for everything that is ready.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input aria-labelledby={`${uid}-payout`} className={`${field} sm:max-w-[220px]`} inputMode="decimal" placeholder={aed(totals.availableAed, currency)} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button className={primary} disabled={busy || totals.availableAed <= 0 || payoutBlocked || noAccount} onClick={ask} data-testid="button-ask-payout">{busy ? t('Sending…') : t('Ask for payout')}</button>
        </div>
        {payoutBlocked && <p className="mt-2 text-[14px] text-muted-foreground" data-testid="payout-needs-check">{companyCheck.data?.status === 'waiting' ? t('Payouts open once the ORKIVA team has checked your company.') : t('Verify your company above first. Payouts open once the ORKIVA team has checked it.')}</p>}
        {!payoutBlocked && totals.availableAed <= 0 && <p className="mt-2 text-[14px] text-muted-foreground">{totals.onTheWayAed > 0 ? tf('Nothing is ready to pay out yet. {amount} is on the way and gets ready as each booked day runs.', { amount: aed(totals.onTheWayAed, currency) }) : t('Nothing is ready to pay out yet. Your share gets ready as each paid booking runs.')}</p>}
        {!payoutBlocked && noAccount && account.data?.ready && totals.availableAed > 0 && <p className="mt-2 text-[14px] text-muted-foreground" data-testid="payout-needs-account">{t('Add your bank account above first.')}</p>}
        {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
        {/* Shown beside the button, so the reason a payout can't go is where the person is looking. */}
        {problem && <div className="mt-3"><Problem text={problem} /></div>}
      </div>
      {data.data.payouts.length > 0 && <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[560px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Asked')}</th><th className="p-3">{t('Amount')}</th><th className="p-3">{t('State')}</th><th className="p-3">{t('Note')}</th></tr></thead><tbody>
        {data.data.payouts.map((p) => <tr key={p.id} className="border-t border-border"><td data-label={t('Asked')} className="p-3">{when(p.data.requestedAt)}</td><td data-label={t('Amount')} className="p-3 font-semibold">{aed(p.data.amountAed, p.data.currency)}</td>
          <td data-label={t('State')} className="p-3">{p.status === 'paid' ? t('Sent') : p.status === 'rejected' ? t('Not sent') : t('Waiting for ORKIVA')}</td><td data-label={t('Note')} className="p-3 text-muted-foreground">{p.data.decision?.note || (p.data.decision?.reference ? tf('Payment reference {ref}', { ref: p.data.decision.reference }) : '')}</td></tr>)}
      </tbody></table></div>}
      <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Earned from paid invoices')}</h2>
      {data.data.earnings.length === 0 ? <div className={card}>{t('Nothing yet.')}</div> :
        <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[560px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Ad')}</th><th className="p-3">{t('Screen')}</th><th className="p-3">{t('Paid')}</th><th className="p-3 text-end">{t('Brand paid')}</th><th className="p-3 text-end">{t('You get')}</th></tr></thead><tbody>
          {data.data.earnings.map((e) => <tr key={`${e.invoiceId}-${e.screenName}`} className="border-t border-border"><td className="p-3">{e.title}<div className="text-muted-foreground">{e.brandName}</div></td><td data-label={t('Screen')} className="p-3">{placeName(e.screenName, e.screenNameAr)}</td><td data-label={t('Paid')} className="p-3">{day(e.paidAt)}</td><td data-label={t('Brand paid')} className="p-3 text-end">{aed(e.grossAed, e.currency)}</td><td data-label={t('You get')} className="p-3 text-end font-semibold"><div>{aed(e.netAed, e.currency)}{e.onTheWayAed > 0 && <div className="font-normal text-muted-foreground">{e.onTheWayAed >= e.netAed ? t('On the way') : tf('{amount} on the way', { amount: aed(e.onTheWayAed, e.currency) })}</div>}</div></td></tr>)}
        </tbody></table></div>}
      <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Bookings on your screens')}</h2>
      {!bookings.data ? (bookings.error ? null : <Loading />) : bookings.data.length === 0 ? <div className={card}>{t('No bookings yet.')} <Link href="/listings" className="font-semibold text-primary">{t('Check your prices and slots')}</Link>.</div> :
        <BookingGroups list={bookings.data} render={(rows) => <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[560px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Brand')}</th><th className="p-3">{t('Ad')}</th><th className="p-3">{t('Dates')}</th><th className="p-3">{t('Screens')}</th><th className="p-3">{t('State')}</th></tr></thead><tbody>
          {rows.map((b) => <tr key={b.id} className="border-t border-border"><td className="p-3 font-semibold">{b.data.brandName}</td><td data-label={t('Ad')} className="p-3">{b.data.title}</td><td data-label={t('Dates')} className="p-3">{`${day(b.data.from)} – ${day(b.data.to)}`}</td><td data-label={t('Screens')} className="p-3">{placeList(b.data.lines.map((l) => placeName(l.screenName, l.screenNameAr)))}</td>
            <td data-label={t('State')} className="p-3">{bookingState(b)}</td></tr>)}
        </tbody></table></div>} />}
    </>}
  </Page>;
}

// ------------------------------------------------------------------ brands and owners: their own team

/** Whether ORKIVA can send email now. Taken as on until read, so nothing flashes; the server decides in any case. */
function useEmailOn(): boolean {
  const options = useLoad(() => authOptions().catch(() => null));
  return options.data?.email?.configured !== false;
}

/** Shown once, when email is off: the one-time link, for the inviter to pass on. */
function InviteLink({ link }: { link: { url: string; name: string } }) {
  const [copied, setCopied] = useState(false);
  return <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[14px]" data-testid="invite-link">
    <b>{tf('Send this link to {name} yourself. Nothing was emailed.', { name: link.name })}</b>
    <code dir="ltr" className="mt-2 block break-all rounded-lg bg-background px-3 py-2 text-[13px]">{link.url}</code>
    <p className="mt-2 text-muted-foreground">{t('It works once, for 7 days, and it is shown only now. Anyone who has it can join in their name, so send it only to them.')}</p>
    <button type="button" className={`${quiet} mt-2`} onClick={() => { void navigator.clipboard?.writeText(link.url).then(() => setCopied(true)); }}>{copied ? t('Copied') : t('Copy the link')}</button>
  </div>;
}

export function TeamPage() {
  const { session } = useWorkspace();
  const team = useLoad(() => listTeam());
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const emailOn = useEmailOn();
  const [removing, setRemoving] = useState('');
  const [removeProblem, setRemoveProblem] = useState('');
  const [removed, setRemoved] = useState('');
  const owner = (team.data ?? []).some((m: TeamMember) => m.role === 'Owner' && m.email === session?.email);
  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage('');
    try {
      const invited = await invitePerson({ name: name.trim(), email: email.trim(), kind: 'colleague' });
      setLink(invited.link ? { url: invited.link, name: name.trim() } : null);
      setMessage(invited.link ? '' : tf('Invitation sent to {email}. The link works for 7 days.', { email: email.trim() }));
      setName(''); setEmail(''); await team.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const remove = async (member: TeamMember) => {
    setRemoving(member.id); setRemoveProblem(''); setRemoved('');
    try { await removeTeamMember(member.id); setRemoved(tf('{name} was removed and signed out.', { name: member.name })); await team.refresh(); } catch (error) { setRemoveProblem(errorText(error)); } finally { setRemoving(''); }
  };
  return <Page testId="team" title={t('Your team')} intro={t('People who can sign in. Only the owner invites.')}>
    <Problem text={team.error || removeProblem} onRetry={team.error ? team.refresh : undefined} />
    {removed && <p role="status" className="text-[14px] text-emerald-600" data-testid="team-removed">{removed}</p>}
    {!team.data ? (team.error ? null : <Loading />) : <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[480px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Name')}</th><th className="p-3">{t('Email')}</th><th className="p-3">{t('Role')}</th><th className="p-3">{t('State')}</th>{owner && <th className="p-3"><span className="sr-only">{t('Remove')}</span></th>}</tr></thead><tbody>
      {team.data.map((m) => <tr key={m.email} className="border-t border-border"><td className="p-3 font-semibold">{m.name}</td><td data-label={t('Email')} className="break-all p-3">{m.email}</td><td data-label={t('Role')} className="p-3">{t(m.role)}</td><td data-label={t('State')} className="p-3">{m.status === 'active' ? t('Can sign in') : t('Invited, not joined yet')}</td>{owner && <td className="p-3 text-end max-lg:text-start">{m.role !== 'Owner' && <ConfirmStep tone="danger" label={t('Remove')} busy={removing === m.id} testId={`team-remove-${m.id}`}
        question={tf("Remove {name}? They are signed out at once and can't come back unless you invite them again. Their work stays.", { name: m.name })} yes={t('Yes, remove')} onYes={() => remove(m)} />}</td>}</tr>)}
      {team.data.length === 0 && session && <tr className="border-t border-border"><td className="p-3 font-semibold">{session.name}</td><td data-label={t('Email')} className="break-all p-3">{session.email}</td><td data-label={t('Role')} className="p-3">{t('You')}</td><td data-label={t('State')} className="p-3">{t('Can sign in')}</td></tr>}
    </tbody></table></div>}
    {team.data && !owner && <p className="text-[14px] text-muted-foreground">{t('To add someone, ask the owner of your company\'s account.')}</p>}
    {owner && <form className={card} onSubmit={invite}>
      <b className="text-[14px]">{t('Invite a colleague')}</b>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label><span className={label}>{t('Full name')}</span><input className={field} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span className={label}>{t('Work email')}</span><input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className={primary} disabled={busy}>{busy ? t('One moment…') : emailOn ? t('Send invitation') : t('Make an invitation link')}</button>
      </div>
      {!emailOn && <p className="mt-2 text-[14px] text-muted-foreground" data-testid="invite-email-off">{t("ORKIVA can't send email right now, so you get a link to send them yourself.")}</p>}
      <Problem text={problem} />
      {message && <p role="status" className="mt-2 text-[14px] text-emerald-600">{message}</p>}
      {link && <InviteLink link={link} />}
    </form>}
  </Page>;
}

// ------------------------------------------------------------------ ORKIVA team: admin

/** Programmatic partners: the team gives an exchange or DSP a key to read screens and send orders. */
function RegulatorCountriesPanel() {
  const offices = useLoad(() => listRegulators());
  // The server says who may change which office reviews which country (a Super Admin); everyone else sees it read-only.
  const canChangeOffices = offices.data?.canChange === true;
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const toggle = async (organizationId: string, current: Country[], code: Country) => {
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    if (!next.length) { setProblem(t('Each office reviews at least one country.')); return; }
    setBusy(organizationId); setProblem('');
    try { await saveRegulatorCountries(organizationId, next); await offices.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <section className={card} data-testid="regulator-countries">
    <b className="text-[14px]">{t('Countries and regulators')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Each office reviews only its own countries.')}</p>
    {offices.data && <p className="mt-2 text-[14px]">{offices.data.countries.map((c) => tf('{country}: {currency}, VAT {n}%', { country: t(c.name), currency: c.currency, n: c.vatPercent })).join(' · ')}</p>}
    <Problem text={offices.error || problem} onRetry={offices.error ? offices.refresh : undefined} />
    {offices.data && (offices.data.offices.length === 0
      ? <p className="mt-2 text-[14px] text-muted-foreground">{canChangeOffices ? t('No office yet. Invite its first reviewer under People.') : t('No office yet.')}</p>
      : <div className="mt-3 space-y-2">{offices.data.offices.map((o) => <div key={o.organizationId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-[14px]" data-testid={`office-${o.organizationId}`}>
          <b>{o.name}</b>
          {canChangeOffices
            ? <div className="flex flex-wrap gap-x-4 gap-y-1">{COUNTRIES.map((c) => <label key={c.code} className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-0"><input type="checkbox" className="h-4 w-4" disabled={busy === o.organizationId} checked={o.countries.includes(c.code)} onChange={() => void toggle(o.organizationId, o.countries, c.code)} />{t(c.name)}</label>)}</div>
            : <span className="text-muted-foreground" data-testid={`office-countries-${o.organizationId}`}>{tf('Reviews: {countries}', { countries: placeList(COUNTRIES.filter((c) => o.countries.includes(c.code)).map((c) => t(c.name))) })}</span>}
        </div>)}</div>)}
    {offices.data && !canChangeOffices && <p className="mt-2 text-[13px] text-muted-foreground" data-testid="regulator-countries-read-only">{t('Only a Super Admin can change this.')}</p>}
  </section>;
}

function PartnersPanel() {
  const loaded = useLoad(() => listPartners());
  const partners = { data: loaded.data?.partners, error: loaded.error, refresh: loaded.refresh };
  // Only a Super Admin issues a key (the server's rule); any team member may still turn one off.
  const canCreate = loaded.data?.canCreate === true;
  const [form, setForm] = useState({ name: '', contactEmail: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [key, setKey] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setKey('');
    try {
      const made = await createPartner({ name: form.name.trim(), contactEmail: form.contactEmail.trim() });
      setKey(made.key);
      setForm({ name: '', contactEmail: '' });
      await partners.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const [done, setDone] = useState('');
  const revoke = async (id: string, name: string) => {
    setBusy(true); setProblem(''); setDone('');
    try { await revokePartner(id); setDone(tf("{name}'s key is off.", { name })); await partners.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <section className={card} data-testid="partners-panel">
    <b className="text-[14px]">{t('Programmatic partners')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Partners book through the API. Their ads still get checked.')}</p>
    <Problem text={partners.error} onRetry={partners.refresh} />
    {(partners.data ?? []).length > 0 && <div className="mt-3 overflow-x-auto"><table className="stack-table w-full min-w-[520px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="py-2">{t('Partner')}</th><th>{t('Key starts')}</th><th>{t('Last used')}</th><th /></tr></thead><tbody>
      {partners.data!.map((p) => <tr key={p.id} className="border-t border-border"><td className="py-2"><b>{p.name}</b><span className="block text-muted-foreground">{p.contactEmail}</span></td><td data-label={t('Key starts')}><bdi dir="ltr">{p.keyPrefix}…</bdi></td><td data-label={t('Last used')}>{p.lastUsedAt ? when(p.lastUsedAt) : t('Not yet')}</td>
        <td className="text-end">{p.status === 'active' ? <ConfirmStep tone="danger" label={t('Turn off key')} question={tf("Turn off {name}'s key? It stops working at once and can't be turned on again. They would need a new key.", { name: p.name })} yes={t('Yes, turn it off')} busy={busy} onYes={() => revoke(p.id, p.name)} testId={`partner-off-${p.id}`} /> : <span className="text-muted-foreground">{t('Turned off')}</span>}</td></tr>)}
    </tbody></table></div>}
    {loaded.data && (partners.data ?? []).length === 0 && !canCreate && <p className="mt-2 text-[14px] text-muted-foreground">{t('No partners yet.')}</p>}
    {loaded.data && !canCreate && <p className="mt-2 text-[13px] text-muted-foreground" data-testid="partners-read-only">{t('Only a Super Admin can add a partner. Any team member can turn off a key.')}</p>}
    {canCreate && <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={submit}>
      <label><span className={label}>{t('Partner name')}</span><input className={field} required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-partner-name" /></label>
      <label><span className={label}>{t('Contact email')}</span><input className={field} required type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} data-testid="input-partner-email" /></label>
      <button className={primary} disabled={busy} data-testid="button-add-partner">{t('Add partner')}</button>
    </form>}
    <Problem text={problem} />
    {done && <p role="status" className="mt-2 text-[14px] text-emerald-600">{done}</p>}
    {key && <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[14px]" data-testid="partner-key">
      <b>{t("Copy this key now. It won't be shown again.")}</b>
      <code className="mt-1 block break-all">{key}</code>
      <span className="mt-1 block text-muted-foreground">{t('The partner sends it as "Authorization: Partner <key>" to /api/partner/inventory and /api/partner/orders.')}</span>
    </div>}
  </section>;
}

function InvitePeople() {
  const { session } = useWorkspace();
  const allowed = session?.role === 'Super Admin';
  const offices = useLoad(() => (allowed ? listRegulators().then((r) => r.offices) : Promise.resolve([])), [allowed]);
  const emailOn = useEmailOn();
  // officeId: an office already here, or '' for a new one.
  const [form, setForm] = useState({ email: '', name: '', kind: 'regulator' as 'regulator' | 'team', officeId: '', organizationName: '', countries: ['AE'] as Country[] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  if (!allowed) return null;
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  const reviewer = form.kind === 'regulator';
  const newOffice = reviewer && !form.officeId;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage(''); setLink(null);
    try {
      const invited = await invitePerson({ email: form.email.trim(), name: form.name.trim(), kind: form.kind,
        ...(reviewer && form.officeId ? { organizationId: form.officeId } : {}), ...(newOffice ? { organizationName: form.organizationName.trim() || undefined, countries: form.countries } : {}) });
      setLink(invited.link ? { url: invited.link, name: form.name.trim() } : null);
      setMessage(invited.link ? '' : tf('Invitation sent to {email}. The link works for 7 days.', { email: form.email.trim() }));
      setForm((current) => ({ ...current, email: '', name: '' }));
      await offices.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <form className={card} onSubmit={submit} data-testid="invite-people">
    <b className="text-[14px]">{t('Invite a government reviewer or a team member')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground" data-testid={emailOn ? undefined : 'invite-email-off'}>{emailOn ? t('Each person gets an email to set a password.') : t("Email isn't set up, so nothing can be sent. You get a one-time link to pass on yourself. Reviewers and ORKIVA staff also confirm each sign-in with an emailed code, so set up email before they start.")}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label><span className={label}>{t('Who')}</span><select className={field} value={form.kind} onChange={(e) => set({ kind: e.target.value as 'regulator' | 'team' })}><option value="regulator">{t('Government reviewer')}</option><option value="team">{t('ORKIVA team member')}</option></select></label>
      {reviewer && <label><span className={label}>{t('Government office')}</span><select className={field} value={form.officeId} onChange={(e) => set({ officeId: e.target.value })} data-testid="invite-office">
        <option value="">{t('A new office')}</option>
        {(offices.data ?? []).map((office) => <option key={office.organizationId} value={office.organizationId}>{office.name}</option>)}
      </select></label>}
      {newOffice && <label className="sm:col-span-2"><span className={label}>{t("The new office's name")}</span><input className={field} required minLength={2} placeholder={t('e.g. Dubai Municipality')} value={form.organizationName} onChange={(e) => set({ organizationName: e.target.value })} data-testid="invite-office-name" /></label>}
      {newOffice && <div className="sm:col-span-2"><span className={label}>{t('Reviews ads for')}</span><div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px]" data-testid="invite-countries">{COUNTRIES.map((c) => <label key={c.code} className="flex min-h-[44px] cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={form.countries.includes(c.code)}
        onChange={() => set({ countries: form.countries.includes(c.code) ? form.countries.filter((x) => x !== c.code) : [...form.countries, c.code] })} />{t(c.name)}</label>)}</div></div>}
      {reviewer && form.officeId && <p className="text-[14px] text-muted-foreground sm:col-span-2">{tf('They join this office and review the same countries: {countries}.', { countries: placeList((offices.data?.find((o) => o.organizationId === form.officeId)?.countries ?? []).map((c) => t(countryName(c)))) })}</p>}
      <label><span className={label}>{t('Full name')}</span><input className={field} required minLength={2} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label><span className={label}>{t('Email')}</span><input className={field} required type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></label>
    </div>
    <Problem text={problem} />
    {message && <p role="status" className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    {link && <InviteLink link={link} />}
    <button className={`${primary} mt-3`} disabled={busy || (newOffice && !form.countries.length)}>{busy ? t('One moment…') : emailOn ? t('Send invitation') : t('Make an invitation link')}</button>
  </form>;
}

/**
 * The ORKIVA team's admin, one page per part instead of everything on one
 * screen. Each part has its own address and sits in the admin menu
 * (components/admin-sections.ts): the dashboard at /admin-overview, then
 * /admin/money, /admin/commission, /admin/company-checks, /admin/settings, /admin/people and /admin/partners.
 * Every panel is the same as before; only where it is shown changed.
 */
export type AdminPart = 'dashboard' | 'money' | 'commission' | 'pricing' | 'checks' | 'settings' | 'people' | 'partners';
const ADMIN_PARTS: Record<AdminPart, { title: string; intro: string; testId: string }> = {
  dashboard: { title: 'Admin dashboard', intro: 'Screens, bookings, money and people.', testId: 'admin-overview' },
  money: { title: 'Payouts and invoices', intro: 'Payouts to send, unpaid invoices and money back to brands.', testId: 'admin-money' },
  commission: { title: 'Commission', intro: 'What ORKIVA keeps from owners and adds for brands, and companies with their own rate.', testId: 'admin-commission' },
  pricing: { title: 'Pricing page and custom deals', intro: 'What visitors see on the pricing page, and requests for a custom deal.', testId: 'admin-pricing' },
  checks: { title: 'Company checks', intro: 'Trade licences and commercial registrations sent by companies.', testId: 'admin-company-checks' },
  settings: { title: 'Who reviews', intro: 'Who approves ads and permits, and in which countries.', testId: 'admin-settings' },
  people: { title: 'People', intro: 'Invite reviewers and team members, and see or suspend any account.', testId: 'admin-people' },
  partners: { title: 'Partners and email', intro: 'Access keys for booking partners, and the email ORKIVA sends from.', testId: 'admin-partners' },
};

export function AdminOverviewPage({ part = 'dashboard' }: { part?: AdminPart }) {
  const needsData = part === 'dashboard' || part === 'money' || part === 'commission' || part === 'pricing';
  const [, navigate] = useLocation();
  const data = useLoad(() => (needsData ? adminOverview() : Promise.resolve(null)), [needsData]);
  const [problem, setProblem] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  // What a money action did, said at the top of the list it changed.
  const [done, setDone] = useState('');
  const run = async (id: string, action: () => Promise<unknown>, after: string | ((result: unknown) => string)) => {
    setBusy(id); setProblem(''); setDone('');
    try { const result = await action(); setDone(typeof after === 'function' ? after(result) : after); await data.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const note = (id: string) => notes[id] ?? '';
  const setNoteFor = (id: string, value: string) => setNotes((all) => ({ ...all, [id]: value }));
  // Payouts whose bank account finance has checked with the owner, when it changed lately.
  const [checkedAccounts, setChecked] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const shown = ADMIN_PARTS[part];
  // The dashboard's tiles: company checks waiting and the customer list's own counts.
  const checks = useLoad(() => (part === 'dashboard' ? listCompanyChecks().catch(() => null) : Promise.resolve(null)), [part]);
  const customers = useLoad(() => (part === 'dashboard' ? crmDashboard().catch(() => null) : Promise.resolve(null)), [part]);
  const checksWaiting = checks.data ? checks.data.checks.filter((row) => row.status === 'waiting').length : null;
  const crm = customers.data && customers.data.level !== 'none' ? customers.data.totals : null;

  if (part === 'checks') return <Page testId={shown.testId} title={t(shown.title)} intro={t(shown.intro)}><CompanyChecksPanel /></Page>;
  if (part === 'settings') return <Page testId={shown.testId} title={t(shown.title)} intro={t(shown.intro)}>
    <ApprovalAuthoritySetting />
    <RegulatorCountriesPanel />
    <CountriesLinkCard />
  </Page>;
  if (part === 'people') return <Page testId={shown.testId} title={t(shown.title)} intro={t(shown.intro)}>
    <InvitePeople />
    <AccountsPanel />
    <DeletionRequestsPanel />
  </Page>;
  if (part === 'partners') return <Page testId={shown.testId} title={t(shown.title)} intro={t(shown.intro)}>
    <PartnersPanel />
    <EmailSettings />
  </Page>;

  return <Page testId={shown.testId} title={t(shown.title)} intro={t(shown.intro)}>
    <Problem text={data.error || problem} onRetry={data.error ? data.refresh : undefined} />
    {!data.data ? (data.error ? null : <Loading />) : (() => {
      const tot = data.data.totals;
      const waiting = data.data.payouts.filter((p) => p.status === 'requested');
      const unpaid = data.data.invoices.filter((i) => i.status === 'due');
      if (part === 'commission') return <CommissionPanel organizations={data.data.organizations} onSaved={data.refresh} prefill={commissionPrefillFromAddress()} />;
      if (part === 'pricing') return <>
        <PricingPageEditor />
        <DealRequestsPanel onSetRate={(row) => {
          // "Set a custom rate" opens the company-rate form on the Commission page, filled in.
          const prefill = dealPrefillFor(row, data.data!.organizations);
          navigate(`/admin/commission?${new URLSearchParams({ deal: prefill.organizationId, note: prefill.note }).toString()}`);
        }} />
      </>;
      if (part === 'money') return <>
        {done && <p role="status" className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 rounded-lg border border-emerald-600/25 bg-emerald-50 px-4 py-3 text-[14px] font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" data-testid="money-done">{done}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-4"><h2 className="text-[17px] font-semibold tracking-[-.02em]">{t('Payouts to send')}</h2>{waiting.length > 0 && <CopyPayouts rows={waiting} />}</div>
        {waiting.length === 0 ? <div className={card}>{t('No payouts waiting.')}</div> : <div className="space-y-3">{waiting.map((p) => <div key={p.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div><b>{p.data.ownerName}</b><div className="text-[14px] text-muted-foreground">{tf('Asked by {name} · {when}', { name: p.data.requestedBy, when: when(p.data.requestedAt) })}</div></div><b className="text-[16px]">{aed(p.data.amountAed, p.data.currency)}</b></div>
          <PayoutBankDetails payoutId={p.id} changed={p.accountChanged} checked={checkedAccounts[p.id]} onChecked={(checked) => setChecked((all) => ({ ...all, [p.id]: checked }))} />
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <input aria-label={t('Note (needed to reject)')} className={field} placeholder={t('Note (needed to reject)')} value={note(p.id)} onChange={(e) => setNoteFor(p.id, e.target.value)} />
            <input aria-label={t('Bank transfer reference, if you paid by transfer')} className={field} placeholder={t('Bank transfer reference, if you paid by transfer')} value={note(`ref-${p.id}`)} onChange={(e) => setNoteFor(`ref-${p.id}`, e.target.value)} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ConfirmStep tone="main" label={t('Send with payment provider')} busy={busy === p.id} disabled={p.accountChanged && !checkedAccounts[p.id]} testId={`payout-send-${p.id}`}
              question={tf("Send {amount} to {name} now? Once it's sent you can't take it back here.", { amount: aed(p.data.amountAed, p.data.currency), name: p.data.ownerName })} yes={tf('Yes, send {amount}', { amount: aed(p.data.amountAed, p.data.currency) })}
              onYes={() => run(p.id, () => decidePayout(p.id, 'send', note(p.id), '', checkedAccounts[p.id]), (result) => { const live = (result as { data?: { decision?: { live?: boolean } } }).data?.decision?.live; return tf(live ? '{amount} was sent to {name}. They were told by email.' : '{amount} to {name} is recorded as sent on the test ledger. No real money moved.', { amount: aed(p.data.amountAed, p.data.currency), name: p.data.ownerName }); })} />
            <ConfirmStep label={t('Mark paid by bank transfer')} busy={busy === p.id} disabled={note(`ref-${p.id}`).trim().length < 4 || (p.accountChanged && !checkedAccounts[p.id])} testId={`payout-paid-${p.id}`}
              question={tf('Mark {amount} to {name} as paid, with reference {ref}? Do this only after the bank shows the transfer.', { amount: aed(p.data.amountAed, p.data.currency), name: p.data.ownerName, ref: note(`ref-${p.id}`).trim() })} yes={t('Yes, mark it paid')}
              onYes={() => run(p.id, () => decidePayout(p.id, 'paid-by-transfer', note(p.id), note(`ref-${p.id}`).trim(), checkedAccounts[p.id]), tf('{amount} to {name} is marked as paid.', { amount: aed(p.data.amountAed, p.data.currency), name: p.data.ownerName }))} />
            <ConfirmStep tone="danger" label={t('Reject')} busy={busy === p.id} disabled={note(p.id).trim().length < 5} testId={`payout-reject-${p.id}`}
              question={tf('Reject the payout of {amount} to {name}? They get your note, and the money stays ready for them to ask again.', { amount: aed(p.data.amountAed, p.data.currency), name: p.data.ownerName })} yes={t('Yes, reject it')}
              onYes={() => run(p.id, () => decidePayout(p.id, 'reject', note(p.id)), tf('The payout to {name} was rejected. They have your note.', { name: p.data.ownerName }))} />
          </div>
        </div>)}</div>}

        <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Unpaid invoices')}</h2>
        {unpaid.length === 0 ? <div className={card}>{t('Every invoice is paid.')}</div> : <div className="space-y-3">{unpaid.map((row) => <div key={row.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b>{row.data.brandName}</b> · {row.data.title}<div className="text-[14px] text-muted-foreground">{tf('Invoice {number}', { number: invoiceNumber(row) })} · {aed(row.data.totalAed, row.data.currency)}</div></div><InvoiceState row={row} /></div>
          <InvoiceReference id={row.id} />
          <div className="mt-3 flex flex-wrap gap-2">
            <input aria-label={t('Bank transfer reference')} className={`${field} sm:max-w-[260px]`} data-testid={`invoice-ref-${row.id}`} placeholder={t('Bank transfer reference')} value={note(row.id)} onChange={(e) => setNoteFor(row.id, e.target.value)} />
            <ConfirmStep label={t('Mark paid by bank transfer')} busy={busy === row.id} disabled={note(row.id).trim().length < 4} testId={`button-mark-paid-${row.id}`}
              question={tf('Mark {amount} from {name} as paid, with reference {ref}? Their ad can then play. Do this only after the money is in the bank.', { amount: aed(row.data.totalAed, row.data.currency), name: row.data.brandName, ref: note(row.id).trim() })} yes={t('Yes, mark it paid')}
              onYes={() => run(row.id, () => markInvoicePaid(row.id, note(row.id)), tf('The bill of {amount} for {name} is marked as paid.', { amount: aed(row.data.totalAed, row.data.currency), name: row.data.brandName }))} />
          </div>
          {row.data.submissionId && <CancelUnpaid title={row.data.title} busy={busy === row.id} onCancel={() => run(row.id, () => cancelAd(row.data.submissionId!), t('The ad and its bill are cancelled, and the slots are free again.'))} id={row.id} />}
        </div>)}</div>}

        <RefundRequestsPanel />

        <CreditNotesPanel />
      </>;
      return <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat name={t('Screens online')} value={tf('{online} of {screens}', { online: tot.online, screens: tot.screens })} tone={tot.online < tot.screens ? 'warn' : 'good'} />
          <Stat name={t('Listed for booking')} value={`${tot.listed}${tot.paused ? tf(' ({n} paused)', { n: tot.paused }) : ''}`} hint={tot.waitingPermit ? (tot.waitingPermit === 1 ? t('1 more once its permit is checked') : tf('{n} more once their permits are checked', { n: tot.waitingPermit })) : undefined} />
          <Stat name={t('Bookings')} value={tf('{booked} booked, {held} waiting', { booked: tot.bookingsConfirmed, held: tot.bookingsHeld })} />
          <Stat name={t('Ads waiting for approval')} value={tot.adsWaiting} tone={tot.adsWaiting ? 'warn' : undefined} />
        </div>
        {(() => {
          // Money is kept per currency. Show AED, or the currency with bookings when there are no AED ones.
          const others = data.data.otherCurrencies ?? {};
          const codes = ['AED', ...Object.keys(others)];
          const aedQuiet = !tot.paidAed && !tot.dueAed;
          const cur = picked && codes.includes(picked) ? picked : aedQuiet && codes.length > 1 ? codes[1]! : 'AED';
          const o = others[cur];
          return <>
            {codes.length > 1 && <div className="flex flex-wrap items-center gap-2 text-[14px]" data-testid="admin-currency">
              <span className="text-muted-foreground">{t('Money in')}</span>
              {codes.map((c) => <button key={c} type="button" className={c === cur ? primary : quiet} onClick={() => setPicked(c)} data-testid={`admin-currency-${c}`}>{c}</button>)}
            </div>}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="admin-money">
              {cur === 'AED' || !o ? <>
                <Stat name={t('Owed by brands')} value={aed(tot.dueAed)} tone={tot.invoicesOverdue ? 'bad' : undefined} />
                <Stat name={t('Paid by brands')} value={aed(tot.paidAed)} hint={tot.refundedAed ? tf('After {amount} given back', { amount: aed(tot.refundedAed) }) : undefined} />
                <Stat name={t('Platform fees')} value={aed(tot.feesAed)} hint={tf('{owners} from owners ({ownerPercent}%), {brands} from brands ({brandPercent}%)', { owners: aed(tot.ownerFeesAed), ownerPercent: tot.ownerPercent, brands: aed(tot.brandFeesAed), brandPercent: tot.brandPercent })} tone="good" />
                <Stat name={t('Government share')} value={aed(tot.governmentShareAed ?? 0)} hint={tf('{n}% of UAE fees goes to the regulator. ORKIVA keeps {amount}.', { n: tot.governmentPercent?.AE ?? 0, amount: aed(tot.orkivaNetAed ?? tot.feesAed) })} />
              </> : <>
                <Stat name={t('Owed by brands')} value={aed(o.due, cur)} />
                <Stat name={t('Paid by brands')} value={aed(o.paid, cur)} hint={o.refunded ? tf('After {amount} given back', { amount: aed(o.refunded, cur) }) : undefined} />
                <Stat name={t('Platform fees')} value={aed(o.fees, cur)} hint={tf('Owners {owner}%, brands {brand}%', { owner: tot.ownerPercent, brand: tot.brandPercent })} tone="good" />
                <Stat name={t('Government share')} value={aed(o.government ?? 0, cur)} hint={tf('ORKIVA keeps {amount}.', { amount: aed(o.net ?? Math.round(((o.fees ?? 0) - (o.government ?? 0)) * 100) / 100, cur) })} />
              </>}
            </div>
          </>;
        })()}
        <div className="flex flex-wrap gap-2 text-[14px]">
          <Link href="/approvals-queue" className={quiet}>{t('Ads to approve')}</Link>
          <Link href="/support-inbox" className={quiet}>{tf('Support ({n} open)', { n: tot.openTickets })}</Link>
          <Link href="/screen-health" className={quiet}>{t('Screen health')}</Link>
          <Link href="/listings" className={quiet}>{t('Prices and slots')}</Link>
        </div>

        {/* What waits on the team, each opening its own page in the admin menu. */}
        <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Waiting on the team')}</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="admin-waiting">
          <AdminShortcut id="payouts" href="/admin/money" name={t('Payouts to send')} value={waiting.length} hint={tot.payoutsRequested ? aed(tot.payoutsRequestedAed) : undefined} tone={waiting.length ? 'warn' : undefined} />
          <AdminShortcut id="invoices" href="/admin/money" name={t('Unpaid invoices')} value={unpaid.length} tone={tot.invoicesOverdue ? 'bad' : unpaid.length ? 'warn' : undefined} />
          <AdminShortcut id="checks" href="/admin/company-checks" name={t('Company checks waiting')} value={checksWaiting ?? '—'} tone={checksWaiting ? 'warn' : undefined} />
          <AdminShortcut id="customers" href="/admin/customers" name={t('Customers needing attention')} value={crm ? tf('{n} of {total}', { n: crm.needingAttention, total: crm.customers }) : '—'} tone={crm?.needingAttention ? 'warn' : undefined} />
        </div>
      </>;
    })()}
  </Page>;
}

/** Finance: drops an approved ad whose bill was never paid. The slots go back on sale and the brand is emailed. */
function CancelUnpaid({ id, title, busy, onCancel }: { id: string; title: string; busy: boolean; onCancel: () => unknown }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={`${quiet} mt-2 min-h-[44px]`} disabled={busy} onClick={() => setAsking(true)} data-testid={`button-cancel-unpaid-${id}`}>{t('Cancel this bill and its ad')}</button>;
  return <div className="mt-2 text-[14px]">
    <p>{tf('Cancel "{title}"?', { title })} {t("The brand pays nothing, the screens are released and the brand is emailed. This can't be undone.")}</p>
    <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={`${primary} min-h-[44px] bg-destructive`} disabled={busy} onClick={() => void onCancel()} data-testid={`button-confirm-cancel-unpaid-${id}`}>{busy ? t('Cancelling…') : t('Yes, cancel it')}</button><button type="button" className={`${quiet} min-h-[44px]`} disabled={busy} onClick={() => setAsking(false)}>{t('Keep it')}</button></div>
  </div>;
}

/** One tile on the admin dashboard that opens the page behind it. */
function AdminShortcut({ id, href, name, value, tone, hint }: { id: string; href: string; name: string; value: ReactNode; tone?: 'bad' | 'warn'; hint?: string }) {
  const color = tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : '';
  // Two to a row on a phone, with the same height and the count on the same line, so the tiles read as one set.
  return <Link href={href} className={`${card} flex h-full flex-col p-4 transition hover:bg-muted/50`} data-testid={`admin-shortcut-${id}`}>
    <div className="text-[13px] leading-5 text-muted-foreground">{name}</div>
    <div className={`mt-auto pt-2 text-[22px] font-semibold tracking-[-.02em] tabular-nums ${color}`}>{value}</div>
    {hint && <div className="text-[13px] text-muted-foreground">{hint}</div>}
  </Link>;
}

const creditedOn = (row: InvoiceRow) => Math.round((row.data.credits ?? []).reduce((sum, c) => sum + c.totalAed, 0) * 100) / 100;

/**
 * The team gives money back on paid invoices. Each refund gets a credit note: a paused screen's
 * unused days with one press, or any other amount with a reason that goes on the credit note.
 */
function CreditNotesPanel() {
  const invoices = useLoad(() => listInvoices().then((r) => r.invoices));
  const notes = useLoad(() => listCreditNotes().then((r) => r.creditNotes));
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const paid = (invoices.data ?? []).filter((row) => row.status === 'paid' && row.data.einvoice);
  const waiting = paid.flatMap((row) => Object.entries(row.data.paused ?? {})
    .filter(([screenId, pause]) => pause.refundAed > 0 && !pause.refunded && !pause.refundRequestId && !(row.data.credits ?? []).some((c) => c.screenId === screenId))
    .map(([screenId, pause]) => ({ row, screenId, pause, screen: row.data.lines.find((line) => line.screenId === screenId)?.screenName ?? screenId })).map((item) => ({ ...item, screen: placeName(item.screen, item.row.data.lines.find((line) => line.screenId === item.screenId)?.screenNameAr) })));
  const open = paid.filter((row) => row.data.totalAed - creditedOn(row) > 0.004);
  const picked = open.find((row) => row.id === invoiceId);
  const issue = async (key: string, id: string, input: { screenId: string } | { totalAed: number; reason: string }) => {
    setBusy(key); setProblem(''); setDone('');
    try {
      const note = await issueCreditNote(id, input);
      setDone(tf('Credit note {number} issued for {amount}. The brand was emailed. Send the money back the way they paid.', { number: note.data.einvoice?.number ?? note.id, amount: aed(note.data.totalAed, note.data.currency) }));
      setAmount(''); setReason('');
      await Promise.all([invoices.refresh(), notes.refresh()]);
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <section className="space-y-3" data-testid="credit-notes">
    <h2 className="pt-4 text-[17px] font-semibold tracking-[-.02em]">{t('Money back to brands')}</h2>
    <Problem text={invoices.error || notes.error || problem} onRetry={invoices.error || notes.error ? () => { void invoices.refresh(); void notes.refresh(); } : undefined} />
    {done && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{done}</p>}
    {waiting.length > 0 && <div className="space-y-3">{waiting.map(({ row, screenId, pause, screen }) => <div key={`${row.id}-${screenId}`} className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><b>{row.data.brandName}</b> · {row.data.title}<div className="text-[14px] text-muted-foreground">{tf('{screen} paused {date} · {n} unused days · invoice {number}', { screen, date: day(pause.at), n: pause.unusedDays, number: row.data.einvoice?.number ?? '' })}</div></div>
        <b className="text-[16px]">{aed(pause.refundAed, row.data.currency)}</b>
      </div>
      <div className="mt-3 flex flex-wrap"><ConfirmStep tone="main" label={t('Issue credit note')} busy={busy !== ''} testId={`button-credit-paused-${row.id}-${screenId}`}
        question={tf("Issue a credit note of {amount} to {name}? It's a tax document, so it can't be deleted afterwards.", { amount: aed(pause.refundAed, row.data.currency), name: row.data.brandName })} yes={t('Yes, issue it')}
        onYes={() => issue(`${row.id}-${screenId}`, row.id, { screenId })} /></div>
    </div>)}</div>}
    <div className={`${card} space-y-3`}>
      <b className="text-[15px]">{t('Give back another amount')}</b>
      {open.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No paid invoices with money left to give back.')}</p> : <>
        <label className="block"><span className={label}>{t('Paid invoice')}</span>
          <select className={field} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} data-testid="select-credit-invoice">
            <option value="">{t('Pick an invoice')}</option>
            {open.map((row) => <option key={row.id} value={row.id}>{tf('{number} · {brand} · {amount} left', { number: invoiceNumber(row), brand: row.data.brandName, amount: aed(Math.round((row.data.totalAed - creditedOn(row)) * 100) / 100, row.data.currency) })}</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <label className="block"><span className={label}>{picked ? tf('Amount with VAT ({currency})', { currency: picked.data.currency ?? 'AED' }) : t('Amount with VAT')}</span><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-credit-amount" /></label>
          <label className="block"><span className={label}>{t('Reason, shown on the credit note')}</span><input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={t('e.g. Screen was off for a day')} data-testid="input-credit-reason" /></label>
        </div>
        <div className="flex flex-wrap"><ConfirmStep label={t('Issue credit note')} busy={busy !== ''} disabled={!picked || !(Number(amount) > 0) || reason.trim().length < 4} testId="button-credit-other"
          question={tf("Issue a credit note of {amount} to {name}? It's a tax document, so it can't be deleted afterwards.", { amount: aed(Number(amount) || 0, picked?.data.currency), name: picked?.data.brandName ?? '' })} yes={t('Yes, issue it')}
          onYes={() => (picked ? issue('other', picked.id, { totalAed: Number(amount), reason }) : undefined)} /></div>
      </>}
    </div>
    {(notes.data ?? []).length > 0 && <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table w-full min-w-[560px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Credit note')}</th><th className="p-3">{t('Brand')}</th><th className="p-3">{t('Reason')}</th><th className="p-3 text-end">{t('Amount')}</th></tr></thead><tbody>
      {notes.data!.slice(0, 20).map((note) => <tr key={note.id} className="border-t border-border"><td className="p-3 font-semibold">{note.data.einvoice?.number}<div className="font-normal text-muted-foreground">{tf('For invoice {number}', { number: note.data.credit.invoiceNumber })}</div></td><td data-label={t('Brand')} className="p-3">{note.data.brandName}</td><td data-label={t('Reason')} className="p-3">{note.data.credit.reason}</td><td data-label={t('Amount')} className="whitespace-nowrap p-3 text-end">{aed(note.data.totalAed, note.data.currency)}</td></tr>)}
    </tbody></table></div>}
  </section>;
}

/** A prefill for the company-rate form from /admin/commission?deal=…&note=…, sent by "Set a custom rate" on the Pricing page. */
function commissionPrefillFromAddress(): DealPrefill | null {
  if (typeof window === 'undefined') return null;
  const query = new URLSearchParams(window.location.search);
  if (!query.has('deal') && !query.has('note')) return null;
  return { organizationId: (query.get('deal') ?? '').slice(0, 80), note: (query.get('note') ?? '').slice(0, 200), at: 0 };
}

/** The team sets what ORKIVA keeps from owners and adds for brands, and gives one company its own rate. */
function CommissionPanel({ organizations, onSaved, prefill }: { organizations: AdminOverview['organizations']; onSaved: () => Promise<unknown> | void; prefill?: DealPrefill | null }) {
  const settings = useLoad(() => commissionSettings());
  const [rates, setRates] = useState<{ owner: string; brand: string; AE: string; SA: string; QA: string } | null>(null);
  const [deal, setDeal] = useState({ organizationId: '', percent: '', note: '' });
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const current = settings.data;
  // The server says who may change the rates and company deals (a Super Admin or an ORKIVA finance admin); everyone else reads them.
  const canChange = current?.canChange === true;
  const gov = current?.governmentPercent ?? {};
  const shown = rates ?? (current ? { owner: String(current.ownerPercent), brand: String(current.brandPercent), AE: String(gov.AE ?? 0), SA: String(gov.SA ?? 0), QA: String(gov.QA ?? 0) } : { owner: '', brand: '', AE: '', SA: '', QA: '' });
  const picked = organizations.find((o) => o.id === deal.organizationId);
  // "Set a custom rate" on a custom deal request fills in the company form below.
  useEffect(() => {
    if (!prefill) return;
    setDeal({ organizationId: prefill.organizationId, percent: '', note: prefill.note });
    setMessage(prefill.organizationId ? '' : t('Pick the company this rate is for. It needs an ORKIVA account first.'));
    document.getElementById('commission-deal-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // The prefill is rebuilt on every render from the address, so only its values count.
  }, [prefill?.organizationId, prefill?.note, prefill?.at]);

  const run = async (id: string, action: () => Promise<unknown>, done: string) => {
    setBusy(id); setProblem(''); setMessage('');
    try { await action(); await settings.refresh(); await onSaved(); setMessage(done); return true; }
    catch (error) { setProblem(errorText(error)); return false; } finally { setBusy(''); }
  };
  const saveRates = async (event: FormEvent) => {
    event.preventDefault();
    if (await run('rates', () => saveCommission({ ownerPercent: Number(shown.owner), brandPercent: Number(shown.brand), governmentPercent: { AE: Number(shown.AE), SA: Number(shown.SA), QA: Number(shown.QA) } }), t('Saved. New bookings use these rates; bills that already exist keep theirs.'))) setRates(null);
  };
  const saveDeal = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked) { setProblem(t('Pick a company')); return; }
    if (await run('deal', () => saveCommissionDeal(picked.id, { kind: picked.kind, percent: Number(deal.percent), name: picked.name, note: deal.note.trim() }), tf('{name} now has its own rate.', { name: picked.name })))
      setDeal({ organizationId: '', percent: '', note: '' });
  };

  return <div className={card} data-testid="commission-panel">
    <b className="text-[14px]">{t('Commission')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Each booking keeps the rates it was made with.')}</p>
    <Problem text={settings.error || problem} onRetry={settings.error ? settings.refresh : undefined} />
    {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    {!current ? (settings.error ? null : <Loading />) : <>
      {!canChange && <div data-testid="commission-read-only">
        <dl className="mt-3 grid gap-3 text-[14px] sm:grid-cols-2">
          <div className="rounded-lg border border-border px-3 py-2"><dt className="text-[13px] text-muted-foreground">{t('From screen owners (% of their earnings)')}</dt><dd className="mt-0.5 text-[17px] font-semibold" data-testid="read-owner-percent">{percentText(current.ownerPercent / 100)}</dd></div>
          <div className="rounded-lg border border-border px-3 py-2"><dt className="text-[13px] text-muted-foreground">{t('From brands (% added to their bill)')}</dt><dd className="mt-0.5 text-[17px] font-semibold" data-testid="read-brand-percent">{percentText(current.brandPercent / 100)}</dd></div>
          <div className="rounded-lg border border-border px-3 py-2 sm:col-span-2"><dt className="text-[13px] text-muted-foreground">{t("Government share (% of ORKIVA's fees paid to each country's regulator; brands and owners pay nothing extra)")}</dt>
            <dd className="mt-0.5 flex flex-wrap gap-x-5 gap-y-1 font-semibold">{(['AE', 'SA', 'QA'] as const).map((c) => <span key={c}>{c === 'AE' ? t('UAE') : c === 'SA' ? t('Saudi Arabia') : t('Qatar')}: {percentText((gov[c] ?? 0) / 100)}</span>)}</dd></div>
        </dl>
        <p className="mt-2 text-[13px] text-muted-foreground">{t('Only a Super Admin or a finance admin can change these rates.')}</p>
      </div>}
      {canChange && <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={saveRates}>
        <label><span className={label}>{t('From screen owners (% of their earnings)')}</span><input className={field} inputMode="decimal" value={shown.owner} onChange={(e) => setRates({ ...shown, owner: e.target.value })} data-testid="input-owner-percent" /></label>
        <label><span className={label}>{t('From brands (% added to their bill)')}</span><input className={field} inputMode="decimal" value={shown.brand} onChange={(e) => setRates({ ...shown, brand: e.target.value })} data-testid="input-brand-percent" /></label>
        <button className={primary} disabled={busy === 'rates'} data-testid="button-save-commission">{busy === 'rates' ? t('Saving…') : t('Save rates')}</button>
        <div className="sm:col-span-3">
          <span className={label}>{t("Government share (% of ORKIVA's fees paid to each country's regulator; brands and owners pay nothing extra)")}</span>
          <div className="grid grid-cols-3 gap-3">
            {(['AE', 'SA', 'QA'] as const).map((c) => <label key={c}><span className="text-[13px] text-muted-foreground">{c === 'AE' ? t('UAE') : c === 'SA' ? t('Saudi Arabia') : t('Qatar')}</span><input className={field} inputMode="decimal" value={shown[c]} onChange={(e) => setRates({ ...shown, [c]: e.target.value })} data-testid={`input-government-${c}`} /></label>)}
          </div>
        </div>
      </form>}
      {current.updatedBy && <p className="mt-2 text-[13px] text-muted-foreground">{tf('Last changed by {name}, {when}', { name: current.updatedBy.name, when: when(current.updatedBy.at) })}</p>}

      <div className="mt-4 text-[13px] font-semibold">{t('Companies with their own rate')}</div>
      {current.deals.length === 0 ? <p className="mt-1 text-[14px] text-muted-foreground">{t('None yet. Everyone pays the rates above.')}</p> : <div className="mt-2 overflow-x-auto"><table className="stack-table w-full min-w-[480px] text-[14px]"><tbody>
        {current.deals.map((d) => <tr key={`${d.kind}-${d.organizationId}`} className="border-t border-border">
          <td className="py-2 font-semibold">{d.name}</td><td data-label={t('Kind')} className="py-2">{d.kind === 'owner' ? t('Screen owner') : t('Brand')}</td>
          <td data-label={t('Rate')} className="py-2 text-end font-semibold">{d.percent}%</td><td data-label={t('Note')} data-empty={d.note ? undefined : 'true'} className="py-2 ps-3 text-muted-foreground">{d.note}</td>
          {canChange && <td className="py-2 text-end"><button type="button" className="text-[13px] font-semibold text-primary" disabled={busy === d.organizationId} onClick={() => void run(d.organizationId, () => removeCommissionDeal(d.kind, d.organizationId), tf('{name} is back on the standard rate.', { name: d.name }))}>{t('Use standard rate')}</button></td>}
        </tr>)}
      </tbody></table></div>}
      {canChange && <form id="commission-deal-form" className="mt-3 grid gap-3 sm:grid-cols-[2fr_minmax(10rem,1fr)_2fr_auto] sm:items-end" onSubmit={saveDeal}>
        <label><span className={label}>{t('Company')}</span><select className={field} value={deal.organizationId} onChange={(e) => setDeal({ ...deal, organizationId: e.target.value })} data-testid="select-deal-company">
          <option value="">{t('Pick a company')}</option>
          {organizations.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.kind === 'owner' ? t('screen owner') : t('brand')})</option>)}
        </select></label>
        <label><span className={label}>{picked?.kind === 'brand' ? t('Brand fee %') : t('Owner commission %')}</span><input className={field} inputMode="decimal" required value={deal.percent} onChange={(e) => setDeal({ ...deal, percent: e.target.value })} data-testid="input-deal-percent" /></label>
        <label><span className={label}>{t('Note (optional)')}</span><input className={field} maxLength={200} placeholder={t('e.g. 12-month launch deal')} value={deal.note} onChange={(e) => setDeal({ ...deal, note: e.target.value })} /></label>
        <button className={quiet} disabled={busy === 'deal'} data-testid="button-save-deal">{busy === 'deal' ? t('Saving…') : t('Set rate')}</button>
      </form>}
      <p className="mt-2 text-[13px] text-muted-foreground">{tf('Example at these rates: a brand books AED 1,000 of screen time. The brand pays {brandPays} with VAT, the owner earns {ownerEarns}, the UAE regulator gets {regulatorGets}, and ORKIVA keeps {orkivaKeeps} before VAT.', { brandPays: aed(1000 * (1 + current.brandPercent / 100) * 1.05), ownerEarns: aed(1000 * (1 - current.ownerPercent / 100)), regulatorGets: aed(1000 * (current.brandPercent + current.ownerPercent) / 100 * (gov.AE ?? 0) / 100), orkivaKeeps: aed(1000 * (current.brandPercent + current.ownerPercent) / 100 * (1 - (gov.AE ?? 0) / 100)) })}</p>
    </>}
  </div>;
}
