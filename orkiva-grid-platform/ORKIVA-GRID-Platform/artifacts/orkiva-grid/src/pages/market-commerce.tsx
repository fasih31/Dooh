import { apiUrl } from '@/lib/api-url';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import {
  adminOverview, aed, moneyTotal, vatLabel, countryName, COUNTRIES, currencyOf, listRegulators, saveRegulatorCountries, type Country, commissionSettings, decidePayout, percentText, removeCommissionDeal, saveCommission, saveCommissionDeal, type AdminOverview, listBookings, listInvoices, listListings, markInvoicePaid, ownerEarnings, payInvoice,
  requestPayout, saveListing, addScreenMedia, removeScreenMedia, when, NEARBY, type NearbyTag, listPartners, createPartner, revokePartner, listStudies, updateStudy, type InvoiceRow, einvoiceQrUrl, einvoiceXmlUrl, saveBlob, getTaxDetails, saveTaxDetails, listCreditNotes, issueCreditNote, creditNoteQrUrl, creditNoteXmlUrl, type EInvoiceStamp, type TaxAddress, type TaxDetailsView, type ListingRow, audienceWords, views, getBrandRules, saveBrandRules, type BrandRulesView, type TopicId,
} from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/pages/market';
import { openPermitFile, readPermit, readPermitUpload, registerScreen, updatePermit, type PermitUpload } from '@/lib/governance-client';
import { invitePerson, listTeam, type TeamMember } from '@/lib/account-client';
import { useWorkspace } from '@/lib/workspace-context';
import { CompanyCheckCard, CompanyChecksPanel } from '@/pages/company-check';
import { BulkUpload, RefundBox, RefundRequestsPanel, ScreenCalendarPanel, useRefunds } from '@/pages/market-extras';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' });
const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : 'Something went wrong');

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
  const download = async () => {
    setProblem('');
    try { const url = await (credit ? creditNoteXmlUrl : einvoiceXmlUrl)(id); saveBlob(url, `${stamp.number}.xml`); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); } catch (error) { setProblem(errorText(error)); }
  };
  const what = credit ? 'credit note' : 'invoice';
  const kind = stamp.profile === 'zatca' ? `Saudi ${stamp.type} tax ${what}` : stamp.profile === 'pint-ae' ? `UAE e-${what}` : credit ? 'Credit note' : 'Invoice';
  const sent = stamp.clearance.status === 'accepted' ? (stamp.profile === 'zatca' ? 'Reported to ZATCA' : 'Sent to the tax system')
    : stamp.clearance.status === 'rejected' ? 'Returned by the tax system, the ORKIVA team is fixing it' : 'Not yet sent to the tax system';
  return <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border border-border p-3" data-testid={`einvoice-${id}`}>
    {qr && <img src={qr} alt={`ZATCA QR code for ${credit ? 'credit note' : 'invoice'} ${stamp.number}`} className="h-24 w-24 rounded bg-white p-1" />}
    <div className="min-w-[12rem] flex-1 text-[14px]">
      <div className="font-semibold">{credit ? 'Credit note' : 'Tax invoice'} {stamp.number}</div>
      <div className="text-muted-foreground">{kind} · {sent}</div>
      {stamp.sampleSeller && <div className="text-muted-foreground">Sample seller VAT number, for testing</div>}
      {problem && <div className="text-destructive">{problem}</div>}
    </div>
    <button type="button" className={quiet} onClick={() => void download()}>Download e-invoice (XML)</button>
  </div>;
}

function InvoiceState({ row }: { row: InvoiceRow }) {
  if (row.status === 'void') return <span className="rounded-full bg-muted px-2 py-0.5 text-[13px] font-medium text-muted-foreground">Cancelled, nothing to pay</span>;
  if (row.status === 'paid') return <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[13px] font-medium text-emerald-600">Paid</span>;
  if (row.overdue) return <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[13px] font-medium text-destructive">Overdue</span>;
  return <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[13px] font-medium text-amber-600">Due {day(row.data.dueOn)}</span>;
}

// ------------------------------------------------------------------ owners and team: prices and slots

const permitWords: Record<string, string> = {
  valid: 'Permit checked',
  unchecked: 'Permit waiting for a government check',
  refused: 'Permit not accepted',
  expired: 'Permit expired',
  missing: 'No permit yet',
};

/** Picks the permit document: a PDF, or a clear photo of it. It goes to the government office with the number. */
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
    <span className={label}>Permit document (PDF or photo)</span>
    <span className={`${field} flex cursor-pointer items-center gap-2 text-muted-foreground focus-within:ring-2 focus-within:ring-primary/30`}>
      <span aria-hidden className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-[11px] font-semibold text-primary">PDF</span>
      <span className="truncate">{value ? value.name : 'Choose a file'}</span>
      <input type="file" className="sr-only" accept="application/pdf,image/png,image/jpeg,image/webp" data-testid={testId}
        onChange={(e) => void picked(e.target.files?.[0])} />
    </span>
    {(reading || note) && <span className="mt-1.5 flex items-start gap-1.5 text-[13px] text-muted-foreground" data-testid={`${testId}-note`}>
      <span aria-hidden className="mt-[3px] h-2 w-2 shrink-0 rounded-full bg-primary" />{reading ? 'Reading the permit…' : note}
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
  return <span><button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => void open()}>{name}</button>{problem && <span className="ml-2 text-destructive">{problem}</span>}</span>;
}

/** Shown until a screen's permit is checked: send a permit number, or a new one after a refusal. */
/** Days until a permit's last day, counted in UAE dates. */
const permitDaysLeft = (expiresOn: string | null) => expiresOn ? Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000) : null;
/** A checked permit that ends within 30 days, which the owner can renew now without stopping bookings. */
const renewSoon = (row: ListingRow) => row.permitStatus === 'valid' && !row.renewalWaiting && (permitDaysLeft(row.permitExpiresOn) ?? 999) <= 30;

function PermitForm({ row, onSaved }: { row: ListingRow; onSaved: () => void }) {
  const fresh = row.permitStatus === 'refused' || row.permitStatus === 'expired' || renewSoon(row) || Boolean(row.renewalRefused);
  const [permitRef, setRef] = useState(fresh ? '' : row.permitRef ?? '');
  const [permitExpiresOn, setExpires] = useState(fresh ? '' : row.permitExpiresOn ?? '');
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const send = async () => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      await updatePermit(row.screenId, { permitRef: permitRef.trim(), permitExpiresOn, ...(file ? { permitFile: file } : {}) });
      setMessage("Sent. We email you when it's checked.");
      onSaved();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  if (row.renewalWaiting) return <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[14px]" data-testid={`permit-renewal-${row.screenId}`}>New permit {row.permitRef}, valid until {row.permitExpiresOn}, is waiting for a government check. Brands can still book this screen up to {row.acceptedUntil} meanwhile, and you'll get an email.</p>;
  if (row.permitStatus === 'unchecked') return <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[14px]">Permit {row.permitRef} is waiting for a government check{row.permitFile ? <>, with <PermitFileLink screenId={row.screenId} name={row.permitFile.name} /> attached</> : ''}. Brands can book this screen once it's accepted, and you'll get an email.</p>;
  return <div className="mt-3 rounded-lg border border-amber-500/30 p-3 text-[14px]">
    {row.permitStatus === 'refused' && <p className="mb-2"><b>The reviewer didn't accept permit {row.permitRef}.</b>{row.permitReviewNote ? ` Their note: “${row.permitReviewNote}”` : ''} Send the right permit below.</p>}
    {row.permitStatus === 'expired' && <p className="mb-2"><b>Permit {row.permitRef} ended on {row.permitExpiresOn}.</b> Send the renewed permit below.</p>}
    {row.renewalRefused && <p className="mb-2" data-testid={`permit-renewal-refused-${row.screenId}`}><b>The reviewer didn't accept the new permit {row.permitRef}.</b>{row.permitReviewNote ? ` Their note: “${row.permitReviewNote}”` : ''} Brands can still book this screen up to {row.acceptedUntil}, when the current permit ends. Send the right permit below.</p>}
    {renewSoon(row) && <p className="mb-2" data-testid={`permit-renew-${row.screenId}`}><b>Permit {row.permitRef} ends on {row.permitExpiresOn}{(() => { const left = permitDaysLeft(row.permitExpiresOn) ?? 0; return left <= 0 ? ', today' : left === 1 ? ', tomorrow' : `, in ${left} days`; })()}.</b> Send the renewed permit now. Brands can keep booking up to that date while the government checks it.</p>}
    {row.permitStatus === 'missing' && <p className="mb-2">Bookable once the permit is checked.</p>}
    <div className="grid gap-3 sm:grid-cols-[1fr_170px_1fr_auto] sm:items-end">
      <label><span className={label}>Permit number</span><input className={field} value={permitRef} onChange={(e) => setRef(e.target.value)} maxLength={80} data-testid={`permit-ref-${row.screenId}`} /></label>
      <label><span className={label}>Valid until</span><input className={field} type="date" value={permitExpiresOn} onChange={(e) => setExpires(e.target.value)} data-testid={`permit-date-${row.screenId}`} /></label>
      <PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => { if (found.permitRef) setRef(found.permitRef); if (found.expiresOn) setExpires(found.expiresOn); }} testId={`permit-file-${row.screenId}`} />
      <button className={primary} disabled={busy || !permitRef.trim() || !permitExpiresOn} onClick={send} data-testid={`permit-send-${row.screenId}`}>{busy ? 'Sending…' : renewSoon(row) ? 'Renew the permit' : 'Send for checking'}</button>
    </div>
    <p className="mt-2 text-[13px] text-muted-foreground">The document goes only to the government office that checks screens in {countryName(row.country ?? 'AE')}.</p>
    <Problem text={problem} />
    {message && <p className="mt-2 text-emerald-600">{message}</p>}
  </div>;
}

function ListingEditor({ row, onSaved }: { row: ListingRow; onSaved: () => void }) {
  const current = row.listing;
  const [dailyAed, setDaily] = useState(String(current?.dailyAed ?? ''));
  const [priceBy, setPriceBy] = useState<'day' | 'views'>(current?.audience?.cpmAed ? 'views' : 'day');
  const [cpm, setCpm] = useState(current?.audience?.cpmAed != null ? String(current.audience.cpmAed) : '');
  const [dailyViews, setViews] = useState(current?.audience?.dailyViews != null ? String(current.audience.dailyViews) : '');
  const [slots, setSlots] = useState(String(current?.slots ?? 6));
  const [country, setCountry] = useState<Country>(current?.country ?? row.country ?? 'AE');
  const money = currencyOf(country);
  const [lat, setLat] = useState(current?.latitude != null ? String(current.latitude) : '');
  const [lng, setLng] = useState(current?.longitude != null ? String(current.longitude) : '');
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');

  const save = async () => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      await saveListing(row.screenId, {
        ...(priceBy === 'views' ? { cpmAed: Number(cpm) } : { dailyAed: Number(dailyAed) }),
        dailyViews: dailyViews.trim() ? Number(dailyViews.replace(/,/g, '')) : null, slots: printed ? 1 : Number(slots), paused, pausedNote: paused ? pausedNote : '',
        country, latitude: lat.trim() ? Number(lat) : null, longitude: lng.trim() ? Number(lng) : null,
        building: details.building.trim(), street: details.street.trim(),
        widthM: details.widthM.trim() ? Number(details.widthM) : null, heightM: details.heightM.trim() ? Number(details.heightM) : null,
        resolution: details.resolution.trim(), orientation: details.orientation === 'landscape' || details.orientation === 'portrait' ? details.orientation : null,
        nearby, format, powerW: details.powerW.trim() ? Number(details.powerW.replace(/,/g, '')) : null,
        ...(printed
          ? { printAed: Number(print.printAed || 0), minDays: Number(print.minDays || 1), leadDays: Number(print.leadDays || 0), lit: print.lit }
          : { openFrom: details.openFrom, openTo: details.openTo, spotSeconds: Number(details.spotSeconds) }),
      });
      setMessage('Saved. Brands see the new price straight away.');
      onSaved();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <div className={card} data-testid={`listing-${row.screenId}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><b className="text-[14px]">{row.name}</b><div className="text-[14px] text-muted-foreground">{row.area} · {row.venue} · {row.owner}</div></div>
      <div className="text-right text-[13px] text-muted-foreground">
        <div className={row.permitStatus === 'valid' ? 'text-emerald-600' : 'font-semibold text-amber-600'}>{permitWords[row.permitStatus] ?? `Permit: ${row.permitStatus}`}</div>
        <div>{row.bookedNow} booked right now</div>
        {!current && <div className="font-semibold text-amber-600">Not listed yet, brands can't book it</div>}
      </div>
    </div>
    <fieldset className="mt-3" data-testid={`format-${row.screenId}`}>
      <legend className={label}>What kind of board</legend>
      <div className="flex flex-wrap gap-2">
        {([['digital', 'Digital screen', 'Plays ads in turn, with a player'], ['printed', 'Printed billboard', 'One poster at a time, put up by you']] as const).map(([value, title, hint]) =>
          <label key={value} className={`flex min-w-[200px] flex-1 cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-[14px] focus-within:ring-2 focus-within:ring-primary/30 ${format === value ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <input type="radio" name={`format-${row.screenId}`} className="mt-1" checked={format === value} onChange={() => setFormat(value)} data-testid={`format-${row.screenId}-${value}`} />
            <span><b className="block">{title}</b><span className="text-[13px] text-muted-foreground">{hint}</span></span>
          </label>)}
      </div>
    </fieldset>
    {printed && <div className="mt-3 grid gap-3 sm:grid-cols-4" data-testid={`printed-${row.screenId}`}>
      <label><span className={label}>Print and put-up charge ({money})</span><input className={field} inputMode="decimal" value={print.printAed} onChange={(e) => setPrint({ ...print, printAed: e.target.value })} data-testid={`input-print-${row.screenId}`} /></label>
      <label><span className={label}>Shortest booking (days)</span><input className={field} inputMode="numeric" value={print.minDays} onChange={(e) => setPrint({ ...print, minDays: e.target.value })} data-testid={`input-min-days-${row.screenId}`} /></label>
      <label><span className={label}>Days to print and put up</span><input className={field} inputMode="numeric" value={print.leadDays} onChange={(e) => setPrint({ ...print, leadDays: e.target.value })} data-testid={`input-lead-${row.screenId}`} /></label>
      <label className="flex items-end gap-2 pb-2 text-[14px]"><input type="checkbox" checked={print.lit} onChange={(e) => setPrint({ ...print, lit: e.target.checked })} /> Lit at night</label>
    </div>}
    {printed && <p className="mt-1 text-[13px] text-muted-foreground">One brand at a time, all day. The charge is added once per booking. Brands must pay before the print date.</p>}
    <div className="mt-3 grid gap-3 sm:grid-cols-4">
      <label><span className={label}>Price by</span><select className={field} value={priceBy} onChange={(e) => setPriceBy(e.target.value as 'day' | 'views')} data-testid={`select-price-by-${row.screenId}`}><option value="day">Day</option><option value="views">1000 views</option></select></label>
      {priceBy === 'day'
        ? <label><span className={label}>Price per day ({money})</span><input className={field} inputMode="decimal" value={dailyAed} onChange={(e) => setDaily(e.target.value)} /></label>
        : <label><span className={label}>Price per 1000 views ({money})</span><input className={field} inputMode="decimal" value={cpm} onChange={(e) => setCpm(e.target.value)} data-testid={`input-cpm-${row.screenId}`} /></label>}
      <label><span className={label}>People who see it a day</span><input className={field} inputMode="numeric" placeholder={`${views(row.reach.dailyViews)} (${audienceWords[row.reach.source]})`} value={dailyViews} onChange={(e) => setViews(e.target.value)} data-testid={`input-views-${row.screenId}`} /></label>
      {!printed && <label><span className={label}>Ads at once (slots)</span><input className={field} inputMode="numeric" value={slots} onChange={(e) => setSlots(e.target.value)} /></label>}
    </div>
    <p className="mt-1 text-[13px] text-muted-foreground">{row.reach.source === 'counter' ? `Counted: ${views(row.reach.dailyViews)} a day over ${row.reach.countedDays} days.` : 'Leave people empty to use our estimate.'}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-4">
      <label><span className={label}>Country</span><select className={field} value={country} onChange={(e) => setCountry(e.target.value as Country)} data-testid={`select-country-${row.screenId}`}>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
      <label><span className={label}>Latitude</span><input className={field} placeholder={row.latitude.toFixed(4)} value={lat} onChange={(e) => setLat(e.target.value)} /></label>
      <label><span className={label}>Longitude</span><input className={field} placeholder={row.longitude.toFixed(4)} value={lng} onChange={(e) => setLng(e.target.value)} /></label>
    </div>
    {country !== 'AE' && <p className="mt-1 text-[13px] text-muted-foreground">Priced in {money}, {country === 'SA' ? '15%' : 'no'} VAT. Local regulator.</p>}
    <details className="mt-3 rounded-lg border border-border p-3" open={!current}>
      <summary className="cursor-pointer text-[14px] font-semibold">Where it is and what it is</summary>
      <p className="mt-1 text-[13px] text-muted-foreground">Skip what you don't know.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label><span className={label}>Building or mall</span><input className={field} maxLength={120} placeholder="e.g. Marina Mall" value={details.building} onChange={(e) => setDetail({ building: e.target.value })} /></label>
        <label><span className={label}>Street</span><input className={field} maxLength={120} placeholder="e.g. Sheikh Zayed Road" value={details.street} onChange={(e) => setDetail({ street: e.target.value })} /></label>
        <label><span className={label}>Width (metres)</span><input className={field} inputMode="decimal" placeholder="e.g. 6" value={details.widthM} onChange={(e) => setDetail({ widthM: e.target.value })} /></label>
        <label><span className={label}>Height (metres)</span><input className={field} inputMode="decimal" placeholder="e.g. 3" value={details.heightM} onChange={(e) => setDetail({ heightM: e.target.value })} /></label>
        {!printed && <><label><span className={label}>Resolution (pixels)</span><input className={field} maxLength={20} placeholder="e.g. 1920x1080" value={details.resolution} onChange={(e) => setDetail({ resolution: e.target.value })} /></label>
        <label><span className={label}>Shape</span><select className={field} value={details.orientation} onChange={(e) => setDetail({ orientation: e.target.value as typeof details.orientation })}><option value="">Work it out from the size</option><option value="landscape">Landscape (wide)</option><option value="portrait">Portrait (tall)</option></select></label>
        <label><span className={label}>On from (local time)</span><input className={field} type="time" value={details.openFrom} onChange={(e) => setDetail({ openFrom: e.target.value })} /></label>
        <label><span className={label}>Off at</span><input className={field} type="time" value={details.openTo} onChange={(e) => setDetail({ openTo: e.target.value })} /></label>
        <label><span className={label}>Each ad shows for</span><select className={field} value={details.spotSeconds} onChange={(e) => setDetail({ spotSeconds: e.target.value })}>{[5, 10, 15, 20, 30, 60].map((n) => <option key={n} value={n}>{n} seconds</option>)}</select></label></>}
        {(!printed || print.lit) && <label><span className={label}>Average power (watts)</span><input className={field} inputMode="numeric" placeholder="From the meter or spec sheet" value={details.powerW} onChange={(e) => setDetail({ powerW: e.target.value })} data-testid={`input-power-${row.screenId}`} /></label>}
      </div>
      {!printed && <p className="mt-2 text-[13px] text-muted-foreground">Empty hours mean on all day.</p>}
      {(!printed || print.lit) && <p className="mt-1 text-[13px] text-muted-foreground">Brands see an estimate of each booking's energy and CO₂. With the average power it uses your figure; without it, we work it out from the size.</p>}
      <fieldset className="mt-3" data-testid={`nearby-${row.screenId}`}>
        <legend className={label}>What's nearby</legend>
        <div className="flex flex-wrap gap-1.5">{NEARBY.map(([id, words]) => <label key={id} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] focus-within:ring-2 focus-within:ring-primary/30 ${nearby.includes(id) ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border'}`}>
          <input type="checkbox" className="sr-only" checked={nearby.includes(id)} onChange={() => setNearby((now) => now.includes(id) ? now.filter((x) => x !== id) : [...now, id])} data-testid={`nearby-${row.screenId}-${id}`} />{words}</label>)}</div>
      </fieldset>
    </details>
    {(row.permitStatus !== 'valid' || row.renewalWaiting || row.renewalRefused || renewSoon(row)) && <PermitForm row={row} onSaved={onSaved} />}
    <CalendarDetails screenId={row.screenId} />
    <ScreenPhotos row={row} onSaved={onSaved} />
    <label className="mt-3 flex items-center gap-2 text-[14px]"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> Stop taking new bookings</label>
    {paused && <input className={`${field} mt-2`} placeholder="Why, for example: maintenance until 20 Dec" value={pausedNote} onChange={(e) => setNote(e.target.value)} />}
    <Problem text={problem} />
    {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button className={primary} disabled={busy || (priceBy === 'day' ? !dailyAed : !cpm)} onClick={save}>{busy ? 'Saving…' : current ? 'Save' : 'List this screen'}</button>
      <Link href="/pricing-ai" className={quiet}>Suggest a price with AI</Link>
    </div>
  </div>;
}

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("Couldn't read that file"));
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
    if (file.size > limit * 1024 * 1024) { setProblem(kind === 'photo' ? 'Each photo must be under 3 MB.' : 'The video must be under 8 MB.'); return; }
    setBusy(kind === 'photo' ? 'Adding the photo…' : 'Adding the video…');
    try { await addScreenMedia(row.screenId, { kind, name: file.name, dataUrl: await readDataUrl(file) }); onSaved(); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const drop = async (url: string) => {
    setProblem(''); setBusy('Removing…');
    try { await removeScreenMedia(row.screenId, url); onSaved(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <details className="mt-3 rounded-lg border border-border px-3 py-2" data-testid={`media-${row.screenId}`}>
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 text-[14px] font-medium">
      <span>Photos and video</span>
      <span className="font-normal text-muted-foreground">{photos.length} of 4 photos{row.videoUrl ? ' · video added' : ''}</span>
    </summary>
    <p className="mt-2 text-[13px] text-muted-foreground">Brands see these on the marketplace. Show the screen in its place, in daylight if you can.</p>
    {(photos.length > 0 || row.videoUrl) && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {photos.map((url, i) => <figure key={url} className="relative overflow-hidden rounded-md bg-muted">
        <img src={apiUrl(url)} alt={`${row.name} photo ${i + 1}`} className="aspect-[16/10] w-full object-cover" loading="lazy" />
        <button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 px-2 py-0.5 text-[12px] text-white" onClick={() => void drop(url)} disabled={Boolean(busy)} aria-label={`Remove photo ${i + 1}`}>Remove</button>
      </figure>)}
      {row.videoUrl && <figure className="relative overflow-hidden rounded-md bg-black">
        <video src={apiUrl(row.videoUrl)} className="aspect-[16/10] w-full object-cover" muted playsInline controls preload="metadata" aria-label={`${row.name} video`} />
        <button type="button" className="absolute right-1 top-1 rounded-full bg-black/60 px-2 py-0.5 text-[12px] text-white" onClick={() => void drop(row.videoUrl!)} disabled={Boolean(busy)} aria-label="Remove the video">Remove</button>
      </figure>}
    </div>}
    <div className="mt-2 flex flex-wrap gap-2">
      {photos.length < 4 && <label className={`${quiet} cursor-pointer`}>Add a photo<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(e) => { void add('photo', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-photo-${row.screenId}`} /></label>}
      <label className={`${quiet} cursor-pointer`}>{row.videoUrl ? 'Replace the video' : 'Add a video'}<input type="file" className="sr-only" accept="video/mp4,video/webm" disabled={Boolean(busy)} onChange={(e) => { void add('video', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-video-${row.screenId}`} /></label>
    </div>
    <p className="mt-1 text-[13px] text-muted-foreground">Photos: JPEG, PNG or WebP, under 3 MB each. Video: MP4 or WebM, under 8 MB.</p>
    {busy && <p className="mt-1 text-[13px] text-muted-foreground" role="status">{busy}</p>}
    <Problem text={problem} />
  </details>;
}

/** Opens the screen's month view only when asked, so a long list of screens loads fast. */
function CalendarDetails({ screenId }: { screenId: string }) {
  const [open, setOpen] = useState(false);
  const { session } = useWorkspace();
  return <details className="mt-3 rounded-lg border border-border p-3" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} data-testid={`calendar-open-${screenId}`}>
    <summary className="cursor-pointer text-[14px] font-medium">Calendar and closed days</summary>
    {open && <ScreenCalendarPanel screenId={screenId} canClose={session?.portal === 'publisher'} />}
  </details>;
}

function AddScreen({ onAdded, open }: { onAdded: () => void; open: boolean }) {
  const [shown, setShown] = useState(open);
  const [form, setForm] = useState({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', country: 'AE' as Country });
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState<{ name: string; deviceKey: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try {
      const result = await registerScreen({
        name: form.name.trim(), area: form.area.trim(), venue: form.venue.trim() || undefined, country: form.country,
        permitRef: form.permitRef.trim() || undefined, permitExpiresOn: form.permitExpiresOn || undefined,
        ...(file ? { permitFile: file } : {}),
      });
      setAdded({ name: result.screen.name, deviceKey: result.deviceKey });
      setForm({ name: '', area: '', venue: '', permitRef: '', permitExpiresOn: '', country: form.country });
      setFile(null);
      onAdded();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  if (added) return <div className={`${card} border-emerald-500/40`} data-testid="screen-added">
    <b className="text-[14px]">{added.name} is added. Set its price below to list it.</b>
    <p className="mt-2 text-[14px] text-muted-foreground">Player key. Paste it on the screen's player page. Shown once.</p>
    <code className="mt-2 block break-all rounded-lg bg-muted px-3 py-2 text-[14px]">{added.deviceKey}</code>
    <div className="mt-3 flex flex-wrap gap-2">
      <button className={quiet} onClick={() => { void navigator.clipboard?.writeText(added.deviceKey).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy key'}</button>
      <Link href="/screen-player" className={quiet}>Open the player page</Link>
      <button className={quiet} onClick={() => { setAdded(null); setCopied(false); setShown(true); }}>Add another screen</button>
    </div>
  </div>;

  if (!shown) return <button className={primary} onClick={() => setShown(true)} data-testid="add-screen-open">Add a screen</button>;

  return <form className={card} onSubmit={submit} data-testid="add-screen">
    <b className="text-[14px]">Add a screen</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Bookable once it has a permit and a price.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label><span className={label}>Screen name</span><input className={field} required minLength={2} placeholder="e.g. Marina Walk north" value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label><span className={label}>Area</span><input className={field} required minLength={2} placeholder="e.g. Dubai Marina" value={form.area} onChange={(e) => set({ area: e.target.value })} /></label>
      <label><span className={label}>Venue (optional)</span><input className={field} placeholder="Mall, roadside, lobby…" value={form.venue} onChange={(e) => set({ venue: e.target.value })} /></label>
      <label><span className={label}>Country</span><select className={field} value={form.country} onChange={(e) => set({ country: e.target.value as Country })} data-testid="add-screen-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
      <div className="sm:col-span-2"><PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => set({ ...(found.permitRef ? { permitRef: found.permitRef } : {}), ...(found.expiresOn ? { permitExpiresOn: found.expiresOn } : {}) })} testId="add-screen-permit-file" /></div>
      <label><span className={label}>Permit number (optional)</span><input className={field} value={form.permitRef} onChange={(e) => set({ permitRef: e.target.value })} data-testid="add-screen-permit" /></label>
      <label><span className={label}>Permit expiry</span><input className={field} type="date" value={form.permitExpiresOn} onChange={(e) => set({ permitExpiresOn: e.target.value })} data-testid="add-screen-permit-date" /></label>
    </div>
    <p className="mt-2 text-[13px] text-muted-foreground">The permit goes to the screen regulator for {countryName(form.country)}, who checks it in their own portal.</p>
    <Problem text={problem} />
    <div className="mt-3 flex flex-wrap gap-2">
      <button className={primary} disabled={busy}>{busy ? 'Adding…' : 'Add screen'}</button>
      <button type="button" className={quiet} onClick={() => setShown(false)}>Cancel</button>
    </div>
  </form>;
}

export function ListingsPage() {
  const data = useLoad(() => listListings().then((r) => r.screens));
  const { session } = useWorkspace();
  const canAdd = session?.portal === 'publisher' || session?.portal === 'compliance';
  return <Page testId="listings" title="Your screens" intro="Add screens, set a price, add the permit.">
    <Problem text={data.error} onRetry={data.refresh} />
    {canAdd && data.data && <div className="flex flex-wrap items-start gap-2 [&>.rounded-xl]:min-w-0 [&>.rounded-xl]:basis-full">
      <AddScreen open={data.data.length === 0} onAdded={() => void data.refresh()} />
      {session?.portal === 'publisher' && <BulkUpload onAdded={() => void data.refresh()} />}
    </div>}
    {session?.portal === 'publisher' && data.data && data.data.length > 0 && <BrandSafety />}
    {!data.data ? (data.error ? null : <Loading />) : data.data.length === 0 ? <div className={card}>You have no screens yet. Add your first one above.</div> : <div className="space-y-3">
      {data.data.map((row) => <ListingEditor key={row.screenId} row={row} onSaved={() => void data.refresh()} />)}
    </div>}
  </Page>;
}

/** What the owner won't show on their screens. Brands see it before they send, and can't send past it. */
function BrandSafety() {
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
      take(view); setSaved('Saved. Brands see these before they send.');
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const count = topics.length + (words.trim() ? words.split(/[\n,]+/).filter((w) => w.trim()).length : 0);
  return <details className={card} data-testid="brand-safety">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[17px] font-semibold tracking-[-.02em]">What your screens won't show</span>
      <span className="text-[14px] text-muted-foreground">{count ? `${count} ${count === 1 ? 'rule' : 'rules'}` : 'No rules yet'}{protectKids ? ' · kids areas protected' : ''}</span>
    </summary>
    <form className="mt-4 space-y-4" onSubmit={(event) => void save(event)}>
      <p className="text-[14px] text-muted-foreground">These apply to all your screens. Every ad is checked against them on ORKIVA's own servers before a brand can send it.</p>
      <fieldset>
        <legend className={label}>Topics you don't show</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">{loaded.data.topics.map((topic) => <label key={topic.id} className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" checked={topics.includes(topic.id)} onChange={() => setTopics(topics.includes(topic.id) ? topics.filter((t) => t !== topic.id) : [...topics, topic.id])} data-testid={`topic-${topic.id}`} /> {topic.label}
        </label>)}</div>
      </fieldset>
      <div>
        <span className={label}>Brands or words you don't accept</span>
        <textarea className={field} rows={3} value={words} onChange={(e) => setWords(e.target.value)} maxLength={2200} placeholder={'One per line, e.g. a tenant\'s competitors'} data-testid="input-brand-words" />
        <p className="mt-1 text-[13px] text-muted-foreground">Up to 50. Whole words only, so "Centre" doesn't stop "Centrepoint".</p>
      </div>
      <label className="flex items-start gap-2 text-[14px]"><input type="checkbox" className="mt-1" checked={protectKids} onChange={(e) => setProtectKids(e.target.checked)} data-testid="check-protect-kids" />
        <span>Keep products that can't be advertised to children off screens near schools and kids areas<span className="block text-[13px] text-muted-foreground">Uses the "Nearby" places on each screen. Covers {loaded.data.topics.filter((t) => t.kids).map((t) => t.label.toLowerCase()).join(', ')}.</span></span>
      </label>
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-brand-rules">Save rules</button>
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
      setSaved(Object.keys(next.details.registrations).length ? 'Saved. New invoices will show your VAT number and address.' : 'Saved. Your invoices stay without a VAT number.');
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  return <details className={card} data-testid="tax-details">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[17px] font-semibold tracking-[-.02em]">Your company's tax details</span>
      <span className="text-[14px] text-muted-foreground">{registered.length ? `VAT number for ${registered.map((c) => countryName(c)).join(' and ')}` : 'None yet'}</span>
    </summary>
    <form className="mt-4 space-y-5" onSubmit={(event) => void save(event)}>
      <p className="text-[14px] text-muted-foreground">If your company is registered for VAT, add your number so your invoices are full tax invoices you can claim the VAT back on. It applies to invoices issued after you save. Leave a country empty if you aren't registered there.</p>
      <label className="block"><span className={label}>Registered company name</span>
        <input className={field} value={legalName} onChange={(e) => setLegalName(e.target.value)} maxLength={120} placeholder="As it is on your VAT certificate" autoComplete="organization" data-testid="input-legal-name" />
      </label>
      {view.countries.map((info) => {
        const row = rows[info.country] ?? emptyTaxRow();
        const saudi = info.country === 'SA';
        return <fieldset key={info.country} className="space-y-3 border-t border-border pt-4" data-testid={`tax-${info.country}`}>
          <legend className="text-[15px] font-semibold">{info.name}</legend>
          <label className="block"><span className={label}>VAT number</span>
            <input className={field} inputMode="numeric" value={row.vatNumber} onChange={(e) => change(info.country, 'vatNumber', e.target.value)} maxLength={20} placeholder={info.vatNumber} data-testid={`input-vat-${info.country}`} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {saudi && <label className="block"><span className={label}>Building number</span><input className={field} inputMode="numeric" value={row.building} onChange={(e) => change(info.country, 'building', e.target.value)} maxLength={4} placeholder="4 digits" data-testid={`input-building-${info.country}`} /></label>}
            <label className={`block ${saudi ? '' : 'sm:col-span-2'}`}><span className={label}>Street</span><input className={field} value={row.street} onChange={(e) => change(info.country, 'street', e.target.value)} maxLength={120} autoComplete="address-line1" data-testid={`input-street-${info.country}`} /></label>
            {saudi && <label className="block"><span className={label}>District</span><input className={field} value={row.district} onChange={(e) => change(info.country, 'district', e.target.value)} maxLength={60} data-testid={`input-district-${info.country}`} /></label>}
            <label className="block"><span className={label}>City</span><input className={field} value={row.city} onChange={(e) => change(info.country, 'city', e.target.value)} maxLength={60} autoComplete="address-level2" data-testid={`input-city-${info.country}`} /></label>
            <label className="block"><span className={label}>{saudi ? 'Postal code' : 'Postal code or PO box'}</span><input className={field} value={row.postalCode} onChange={(e) => change(info.country, 'postalCode', e.target.value)} maxLength={12} placeholder={saudi ? '5 digits' : ''} autoComplete="postal-code" data-testid={`input-postal-${info.country}`} /></label>
          </div>
        </fieldset>;
      })}
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-tax-details">{saving ? 'Saving…' : 'Save tax details'}</button>
    </form>
  </details>;
}

export function BillingPage() {
  const invoices = useLoad(() => listInvoices().then((r) => r.invoices));
  const credits = useLoad(() => listCreditNotes().then((r) => r.creditNotes));
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const refunds = useRefunds();
  const [paying, setPaying] = useState('');
  const [problem, setProblem] = useState('');

  const pay = async (id: string) => {
    setPaying(id); setProblem('');
    try { await payInvoice(id); await invoices.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setPaying(''); }
  };
  const due = (invoices.data ?? []).filter((i) => i.status === 'due');

  return <Page testId="billing" title="Bills" intro="Pay each invoice before the ad starts.">
    <Problem text={invoices.error || bookings.error || problem} />
    <CompanyCheckCard />
    <TaxDetailsForm />
    {!invoices.data ? (invoices.error ? null : <Loading />) : <>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <Stat name="To pay" value={moneyTotal(due.map((i) => ({ amount: i.data.totalAed, currency: i.data.currency })))} tone={due.some((i) => i.overdue) ? 'bad' : undefined} />
        <Stat name="Overdue" value={due.filter((i) => i.overdue).length} tone={due.some((i) => i.overdue) ? 'bad' : 'good'} />
        <Stat name="Paid so far" value={moneyTotal(invoices.data.filter((i) => i.status === 'paid').map((i) => ({ amount: i.data.totalAed, currency: i.data.currency })))} />
      </div>
      <div className="space-y-3">
        {invoices.data.length === 0 && <div className={card}>No invoices yet.</div>}
        {invoices.data.map((row) => <div key={row.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><b className="text-[14px]">{row.data.title}</b><div className="text-[14px] text-muted-foreground">{row.id} · {day(row.data.from)} to {day(row.data.to)}</div></div>
            <InvoiceState row={row} />
          </div>
          <table className="mt-3 w-full text-[14px]"><tbody>
            {row.data.lines.map((line) => <tr key={line.screenId} className="border-t border-border"><td className="py-1.5">{line.screenName}<span className="text-muted-foreground"> · {line.area}</span></td><td className="whitespace-nowrap py-1.5 pl-2 text-right">{line.days} days × {aed(line.dailyAed, row.data.currency)}</td><td className="whitespace-nowrap py-1.5 pl-2 text-right font-semibold">{aed(line.amountAed, row.data.currency)}</td></tr>)}
            {(row.data.serviceFeeAed ?? 0) > 0 && <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-right text-muted-foreground">ORKIVA service fee{row.data.brandFeeRate !== undefined ? ` ${percentText(row.data.brandFeeRate)}` : ''}</td><td className="py-1.5 text-right">{aed(row.data.serviceFeeAed ?? 0, row.data.currency)}</td></tr>}
            <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-right text-muted-foreground">{vatLabel(row.data.vatRate)}{row.data.country && row.data.country !== 'AE' ? ` (${countryName(row.data.country)})` : ''}</td><td className="py-1.5 text-right">{aed(row.data.vatAed, row.data.currency)}</td></tr>
            <tr className="border-t border-border"><td colSpan={2} className="py-1.5 text-right font-semibold">Total</td><td className="py-1.5 text-right text-[14px] font-semibold">{aed(row.data.totalAed, row.data.currency)}</td></tr>
          </tbody></table>
          <EInvoiceBox id={row.id} stamp={row.data.einvoice} />
          {row.data.buyerVatNumber && <p className="mt-2 text-[14px] text-muted-foreground" data-testid={`invoice-buyer-${row.id}`}>Billed to {row.data.buyerLegalName ?? row.data.brandName} · VAT number {row.data.buyerVatNumber}</p>}
          {(credits.data ?? []).filter((note) => note.data.invoiceId === row.id).map((note) => <div key={note.id} className="mt-3 rounded-xl bg-emerald-500/5 p-3 text-[14px]" data-testid={`credit-note-${note.id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{aed(note.data.totalAed, note.data.currency)} back to you</b><span className="text-muted-foreground">{day(note.data.issuedAt)}</span></div>
            <div className="text-muted-foreground">{note.data.credit.reason}</div>
            <EInvoiceBox id={note.id} stamp={note.data.einvoice} credit />
          </div>)}
          {row.status === 'paid' && row.data.payment && <p className="mt-2 text-[14px] text-muted-foreground">Paid {when(row.data.payment.at)} · reference {row.data.payment.reference}{row.data.payment.live ? '' : ' (test ledger, no real money moved)'}</p>}
          {row.status === 'paid' && <RefundBox row={row} requests={refunds.data ?? []} onChanged={() => { void refunds.refresh(); void credits.refresh(); void invoices.refresh(); }} />}
          {row.status === 'due' && <button className={`${primary} mt-3`} disabled={paying === row.id} onClick={() => pay(row.id)}>{paying === row.id ? 'Paying…' : `Pay ${aed(row.data.totalAed, row.data.currency)}`}</button>}
        </div>)}
      </div>
      <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Your bookings</h2>
      {!bookings.data ? (bookings.error ? null : <Loading />) : bookings.data.length === 0 ? <div className={card}>No bookings yet. <Link href="/market-map" className="font-semibold text-primary">Pick screens on the map</Link>.</div> :
        <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Ad</th><th className="p-3">Dates</th><th className="p-3">Screens</th><th className="p-3">State</th><th className="p-3 text-right">Before VAT</th></tr></thead><tbody>
          {bookings.data.map((b) => <tr key={b.id} className="border-t border-border"><td className="p-3 font-semibold">{b.data.title}</td><td className="p-3">{day(b.data.from)} to {day(b.data.to)}</td><td className="p-3">{b.data.lines.map((l) => l.screenName).join(', ')}</td>
            <td className="p-3">{b.status === 'held' ? 'Waiting for approval' : b.status === 'confirmed' ? 'Booked' : 'Released, not running'}</td><td className="p-3 text-right">{aed(b.data.subtotalAed, b.data.currency)}</td></tr>)}
        </tbody></table></div>}
    </>}
  </Page>;
}

// ------------------------------------------------------------------ owners: earnings and payouts

export function EarningsPage() {
  const data = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const [amount, setAmount] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  // Screens in more than one country earn in more than one currency; each is paid out on its own.
  const currencies = data.data ? Object.entries(data.data.byCurrency ?? {}).filter(([c, t]) => c === (data.data!.currency ?? 'AED') || t.earnedAed > 0 || t.paidOutAed > 0).map(([c]) => c) : [];
  const currency = picked && currencies.includes(picked) ? picked : data.data?.currency ?? 'AED';
  const totals = data.data ? data.data.byCurrency?.[currency] ?? data.data.totals : null;

  const ask = async () => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      const payout = await requestPayout(amount.trim() ? Number(amount) : undefined, currency);
      setMessage(`Asked for ${aed(payout.data.amountAed, payout.data.currency)}. The ORKIVA team sends it to your bank.`);
      setAmount(''); await data.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <Page testId="earnings" title="Bookings and earnings" intro="Bookings, earnings and payouts.">
    <Problem text={data.error || bookings.error || problem} />
    <CompanyCheckCard />
    {!data.data || !totals ? (data.error ? null : <Loading />) : <>
      {currencies.length > 1 && <div className="flex flex-wrap gap-1.5" data-testid="earnings-currency">{currencies.map((c) => <button key={c} type="button" onClick={() => setPicked(c)}
        className={`rounded-full border px-3 py-1 text-[14px] font-medium ${c === currency ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>{c}</button>)}</div>}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat name="Paid by brands" value={aed(totals.grossAed, currency)} />
        <Stat name={`ORKIVA fee (${data.data.feePercent}%)`} value={aed(totals.feeAed, currency)} />
        <Stat name="Paid out to you" value={aed(totals.paidOutAed, currency)} />
        <Stat name="Ready to pay out" value={aed(totals.availableAed, currency)} tone={totals.availableAed > 0 ? 'good' : undefined} />
      </div>
      <div className={card}>
        <b className="text-[14px]">Ask for a payout</b>
        <p className="mt-1 text-[14px] text-muted-foreground">Empty means everything ready.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${field} sm:max-w-[220px]`} inputMode="decimal" placeholder={`${currency} ${totals.availableAed}`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button className={primary} disabled={busy || totals.availableAed <= 0} onClick={ask}>{busy ? 'Sending…' : 'Ask for payout'}</button>
        </div>
        {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
      </div>
      {data.data.payouts.length > 0 && <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Asked</th><th className="p-3">Amount</th><th className="p-3">State</th><th className="p-3">Note</th></tr></thead><tbody>
        {data.data.payouts.map((p) => <tr key={p.id} className="border-t border-border"><td className="p-3">{when(p.data.requestedAt)}</td><td className="p-3 font-semibold">{aed(p.data.amountAed, p.data.currency)}</td>
          <td className="p-3">{p.status === 'paid' ? 'Sent' : p.status === 'rejected' ? 'Not sent' : 'Waiting for ORKIVA'}</td><td className="p-3 text-muted-foreground">{p.data.decision?.note || (p.data.decision?.reference ? `Reference ${p.data.decision.reference}` : '')}</td></tr>)}
      </tbody></table></div>}
      <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Earned from paid invoices</h2>
      {data.data.earnings.length === 0 ? <div className={card}>Nothing yet.</div> :
        <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Ad</th><th className="p-3">Screen</th><th className="p-3">Paid</th><th className="p-3 text-right">Brand paid</th><th className="p-3 text-right">You get</th></tr></thead><tbody>
          {data.data.earnings.map((e) => <tr key={`${e.invoiceId}-${e.screenName}`} className="border-t border-border"><td className="p-3">{e.title}<div className="text-muted-foreground">{e.brandName}</div></td><td className="p-3">{e.screenName}</td><td className="p-3">{day(e.paidAt)}</td><td className="p-3 text-right">{aed(e.grossAed, e.currency)}</td><td className="p-3 text-right font-semibold">{aed(e.netAed, e.currency)}</td></tr>)}
        </tbody></table></div>}
      <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Bookings on your screens</h2>
      {!bookings.data ? (bookings.error ? null : <Loading />) : bookings.data.length === 0 ? <div className={card}>No bookings yet. <Link href="/listings" className="font-semibold text-primary">Check your prices and slots</Link>.</div> :
        <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Brand</th><th className="p-3">Ad</th><th className="p-3">Dates</th><th className="p-3">Screens</th><th className="p-3">State</th></tr></thead><tbody>
          {bookings.data.map((b) => <tr key={b.id} className="border-t border-border"><td className="p-3">{b.data.brandName}</td><td className="p-3">{b.data.title}</td><td className="p-3">{day(b.data.from)} to {day(b.data.to)}</td><td className="p-3">{b.data.lines.map((l) => l.screenName).join(', ')}</td>
            <td className="p-3">{b.status === 'held' ? 'Waiting for approval' : b.status === 'confirmed' ? 'Booked' : 'Released, not running'}</td></tr>)}
        </tbody></table></div>}
    </>}
  </Page>;
}

// ------------------------------------------------------------------ brands and owners: their own team

export function TeamPage() {
  const { session } = useWorkspace();
  const team = useLoad(() => listTeam());
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const owner = (team.data ?? []).some((m: TeamMember) => m.role === 'Owner' && m.email === session?.email);
  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage('');
    try {
      await invitePerson({ name: name.trim(), email: email.trim(), kind: 'colleague' });
      setMessage(`Invitation sent to ${email.trim()}. The link works for 7 days.`);
      setName(''); setEmail(''); await team.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <Page testId="team" title="Your team" intro="People who can sign in. Only the owner invites.">
    <Problem text={team.error} onRetry={team.refresh} />
    {!team.data ? (team.error ? null : <Loading />) : <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[480px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">State</th></tr></thead><tbody>
      {team.data.map((m) => <tr key={m.email} className="border-t border-border"><td className="p-3 font-semibold">{m.name}</td><td className="p-3">{m.email}</td><td className="p-3">{m.role}</td><td className="p-3">{m.status === 'active' ? 'Can sign in' : 'Invited, not joined yet'}</td></tr>)}
    </tbody></table></div>}
    {owner && <form className={card} onSubmit={invite}>
      <b className="text-[14px]">Invite a colleague</b>
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label><span className={label}>Full name</span><input className={field} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span className={label}>Work email</span><input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className={primary} disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button>
      </div>
      <Problem text={problem} />
      {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    </form>}
  </Page>;
}

// ------------------------------------------------------------------ ORKIVA team: admin

/** Programmatic partners: the team gives an exchange or DSP a key to read screens and send orders. */
function RegulatorCountriesPanel() {
  const offices = useLoad(() => listRegulators());
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const toggle = async (organizationId: string, current: Country[], code: Country) => {
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    if (!next.length) { setProblem('Each office reviews at least one country.'); return; }
    setBusy(organizationId); setProblem('');
    try { await saveRegulatorCountries(organizationId, next); await offices.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <section className={card} data-testid="regulator-countries">
    <b className="text-[14px]">Countries and regulators</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Each office reviews only its own countries.</p>
    {offices.data && <p className="mt-2 text-[14px]">{offices.data.countries.map((c) => `${c.name}: ${c.currency}, VAT ${c.vatPercent}%`).join(' · ')}</p>}
    <Problem text={offices.error || problem} />
    {offices.data && (offices.data.offices.length === 0
      ? <p className="mt-2 text-[14px] text-muted-foreground">No office yet. Invite one below.</p>
      : <div className="mt-3 space-y-2">{offices.data.offices.map((o) => <div key={o.organizationId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-[14px]" data-testid={`office-${o.organizationId}`}>
          <b>{o.name}</b>
          <div className="flex flex-wrap gap-3">{COUNTRIES.map((c) => <label key={c.code} className="flex items-center gap-1.5"><input type="checkbox" disabled={busy === o.organizationId} checked={o.countries.includes(c.code)} onChange={() => void toggle(o.organizationId, o.countries, c.code)} />{c.name}</label>)}</div>
        </div>)}</div>)}
  </section>;
}

function PartnersPanel() {
  const partners = useLoad(() => listPartners());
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
  const revoke = async (id: string) => {
    setBusy(true); setProblem('');
    try { await revokePartner(id); await partners.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <section className={card} data-testid="partners-panel">
    <b className="text-[14px]">Programmatic partners</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Partners book through the API. Their ads still get checked.</p>
    <Problem text={partners.error} onRetry={partners.refresh} />
    {(partners.data ?? []).length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="py-2">Partner</th><th>Key starts</th><th>Last used</th><th /></tr></thead><tbody>
      {partners.data!.map((p) => <tr key={p.id} className="border-t border-border"><td className="py-2"><b>{p.name}</b><span className="block text-muted-foreground">{p.contactEmail}</span></td><td className="">{p.keyPrefix}…</td><td>{p.lastUsedAt ? when(p.lastUsedAt) : 'Not yet'}</td>
        <td className="text-right">{p.status === 'active' ? <button className={quiet} disabled={busy} onClick={() => void revoke(p.id)}>Turn off key</button> : <span className="text-muted-foreground">Turned off</span>}</td></tr>)}
    </tbody></table></div>}
    <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={submit}>
      <label><span className={label}>Partner name</span><input className={field} required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-partner-name" /></label>
      <label><span className={label}>Contact email</span><input className={field} required type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} data-testid="input-partner-email" /></label>
      <button className={primary} disabled={busy} data-testid="button-add-partner">Add partner</button>
    </form>
    <Problem text={problem} />
    {key && <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[14px]" data-testid="partner-key">
      <b>Copy this key now. It won't be shown again.</b>
      <code className="mt-1 block break-all">{key}</code>
      <span className="mt-1 block text-muted-foreground">The partner sends it as "Authorization: Partner &lt;key&gt;" to /api/partner/inventory and /api/partner/orders.</span>
    </div>}
  </section>;
}

/** Footfall studies brands asked for: the team arranges them with a data partner and enters the result. */
function StudiesPanel() {
  const studies = useLoad(() => listStudies());
  const [open, setOpen] = useState('');
  const [form, setForm] = useState({ summary: '', visitsExposed: '', visitsControl: '', provider: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const save = async (id: string, status: 'running' | 'done' | 'declined') => {
    setBusy(true); setProblem('');
    try {
      await updateStudy(id, status === 'done' ? { status, summary: form.summary, provider: form.provider, visitsExposed: form.visitsExposed ? Number(form.visitsExposed) : null, visitsControl: form.visitsControl ? Number(form.visitsControl) : null } : { status });
      setOpen(''); setForm({ summary: '', visitsExposed: '', visitsControl: '', provider: '' });
      await studies.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  if (!studies.data?.length && !studies.error) return null;
  return <section className={card} data-testid="studies-panel">
    <b className="text-[14px]">Footfall studies</b>
    <Problem text={studies.error} onRetry={studies.refresh} />
    <div className="mt-2 space-y-2 text-[14px]">{(studies.data ?? []).map((row) => <div key={row.id} className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap justify-between gap-2"><span><b>{row.data.requestedBy.organization}</b> · "{row.data.title}" · {row.data.places}</span><span className="font-semibold">{row.status}</span></div>
      {row.data.result && <p className="mt-1 text-muted-foreground">{row.data.result.summary}{row.data.result.liftPercent !== null ? ` Lift ${row.data.result.liftPercent}%.` : ''}</p>}
      {row.status !== 'done' && row.status !== 'declined' && (open !== row.id ? <div className="mt-2 flex flex-wrap gap-2">
        {row.status === 'requested' && <button className={quiet} disabled={busy} onClick={() => void save(row.id, 'running')}>Mark running</button>}
        <button className={quiet} onClick={() => setOpen(row.id)}>Enter result</button>
        <button className={quiet} disabled={busy} onClick={() => void save(row.id, 'declined')}>Decline</button>
      </div> : <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <textarea className={`${field} sm:col-span-3`} rows={2} placeholder="What the study found" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
        <input className={field} inputMode="numeric" placeholder="Visits, people who passed" value={form.visitsExposed} onChange={(e) => setForm({ ...form, visitsExposed: e.target.value })} />
        <input className={field} inputMode="numeric" placeholder="Visits, same-size group who didn't" value={form.visitsControl} onChange={(e) => setForm({ ...form, visitsControl: e.target.value })} />
        <input className={field} placeholder="Data partner" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} />
        <div className="flex gap-2 sm:col-span-3"><button className={primary} disabled={busy} onClick={() => void save(row.id, 'done')}>Save result</button><button className={quiet} onClick={() => setOpen('')}>Close</button></div>
      </div>)}
    </div>)}</div>
    <Problem text={problem} />
  </section>;
}

function InvitePeople() {
  const { session } = useWorkspace();
  const [form, setForm] = useState({ email: '', name: '', kind: 'regulator' as 'regulator' | 'team', organizationName: '', countries: ['AE'] as Country[] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  if (session?.role !== 'Super Admin') return null;
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage('');
    try {
      await invitePerson({ email: form.email.trim(), name: form.name.trim(), kind: form.kind, organizationName: form.kind === 'regulator' ? form.organizationName.trim() || undefined : undefined, ...(form.kind === 'regulator' ? { countries: form.countries } : {}) });
      setMessage(`Invitation sent to ${form.email.trim()}. The link works for 7 days.`);
      setForm((current) => ({ ...current, email: '', name: '' }));
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <form className={card} onSubmit={submit} data-testid="invite-people">
    <b className="text-[14px]">Invite a government reviewer or a team member</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Each person gets an email to set a password.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label><span className={label}>Who</span><select className={field} value={form.kind} onChange={(e) => set({ kind: e.target.value as 'regulator' | 'team' })}><option value="regulator">Government reviewer</option><option value="team">ORKIVA team member</option></select></label>
      {form.kind === 'regulator' && <label><span className={label}>Government office</span><input className={field} placeholder="e.g. Dubai Municipality" value={form.organizationName} onChange={(e) => set({ organizationName: e.target.value })} /></label>}
      {form.kind === 'regulator' && <div className="sm:col-span-2"><span className={label}>Reviews ads for</span><div className="flex flex-wrap gap-3 text-[14px]" data-testid="invite-countries">{COUNTRIES.map((c) => <label key={c.code} className="flex items-center gap-1.5"><input type="checkbox" checked={form.countries.includes(c.code)}
        onChange={() => set({ countries: form.countries.includes(c.code) ? form.countries.filter((x) => x !== c.code) : [...form.countries, c.code] })} />{c.name}</label>)}</div></div>}
      <label><span className={label}>Full name</span><input className={field} required minLength={2} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label><span className={label}>Email</span><input className={field} required type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} /></label>
    </div>
    <Problem text={problem} />
    {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    <button className={`${primary} mt-3`} disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button>
  </form>;
}

export function AdminOverviewPage() {
  const data = useLoad(() => adminOverview());
  const [problem, setProblem] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id); setProblem('');
    try { await action(); await data.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const note = (id: string) => notes[id] ?? '';
  const setNoteFor = (id: string, value: string) => setNotes((all) => ({ ...all, [id]: value }));
  const [picked, setPicked] = useState<string | null>(null);

  return <Page testId="admin-overview" title="Admin" intro="Screens, bookings, money and people.">
    <Problem text={data.error || problem} />
    {!data.data ? (data.error ? null : <Loading />) : (() => {
      const t = data.data.totals;
      const waiting = data.data.payouts.filter((p) => p.status === 'requested');
      const unpaid = data.data.invoices.filter((i) => i.status === 'due');
      return <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat name="Screens online" value={`${t.online} of ${t.screens}`} tone={t.online < t.screens ? 'warn' : 'good'} />
          <Stat name="Listed for booking" value={`${t.listed}${t.paused ? ` (${t.paused} paused)` : ''}`} />
          <Stat name="Bookings" value={`${t.bookingsConfirmed} booked, ${t.bookingsHeld} waiting`} />
          <Stat name="Ads waiting for approval" value={t.adsWaiting} tone={t.adsWaiting ? 'warn' : undefined} />
        </div>
        {(() => {
          // Money is kept per currency. Show AED, or the currency with bookings when there are no AED ones.
          const others = data.data.otherCurrencies ?? {};
          const codes = ['AED', ...Object.keys(others)];
          const aedQuiet = !t.paidAed && !t.dueAed;
          const cur = picked && codes.includes(picked) ? picked : aedQuiet && codes.length > 1 ? codes[1]! : 'AED';
          const o = others[cur];
          return <>
            {codes.length > 1 && <div className="flex flex-wrap items-center gap-2 text-[14px]" data-testid="admin-currency">
              <span className="text-muted-foreground">Money in</span>
              {codes.map((c) => <button key={c} type="button" className={c === cur ? primary : quiet} onClick={() => setPicked(c)} data-testid={`admin-currency-${c}`}>{c}</button>)}
            </div>}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="admin-money">
              {cur === 'AED' || !o ? <>
                <Stat name="Owed by brands" value={aed(t.dueAed)} tone={t.invoicesOverdue ? 'bad' : undefined} />
                <Stat name="Paid by brands" value={aed(t.paidAed)} />
                <Stat name="Platform fees" value={aed(t.feesAed)} hint={`${aed(t.ownerFeesAed)} from owners (${t.ownerPercent}%), ${aed(t.brandFeesAed)} from brands (${t.brandPercent}%)`} tone="good" />
                <Stat name="Government share" value={aed(t.governmentShareAed ?? 0)} hint={`${t.governmentPercent?.AE ?? 0}% of UAE fees goes to the regulator. ORKIVA keeps ${aed(t.orkivaNetAed ?? t.feesAed)}.`} />
                <Stat name="Payouts to send" value={`${t.payoutsRequested} · ${aed(t.payoutsRequestedAed)}`} tone={t.payoutsRequested ? 'warn' : undefined} />
              </> : <>
                <Stat name="Owed by brands" value={aed(o.due, cur)} />
                <Stat name="Paid by brands" value={aed(o.paid, cur)} />
                <Stat name="Platform fees" value={aed(o.fees, cur)} hint={`Owners ${t.ownerPercent}%, brands ${t.brandPercent}%`} tone="good" />
                <Stat name="Government share" value={aed(o.government ?? 0, cur)} hint={`ORKIVA keeps ${aed(Math.round(((o.fees ?? 0) - (o.government ?? 0)) * 100) / 100, cur)}.`} />
              </>}
            </div>
          </>;
        })()}
        <div className="flex flex-wrap gap-2 text-[14px]">
          <Link href="/approvals-queue" className={quiet}>Ads to approve</Link>
          <Link href="/support-inbox" className={quiet}>Support ({t.openTickets} open)</Link>
          <Link href="/screen-health" className={quiet}>Screen health</Link>
          <Link href="/listings" className={quiet}>Prices and slots</Link>
        </div>

        <CompanyChecksPanel />

        <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Payouts to send</h2>
        {waiting.length === 0 ? <div className={card}>No payouts waiting.</div> : <div className="space-y-3">{waiting.map((p) => <div key={p.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div><b>{p.data.ownerName}</b><div className="text-[14px] text-muted-foreground">Asked by {p.data.requestedBy} · {when(p.data.requestedAt)}</div></div><b className="text-[16px]">{aed(p.data.amountAed, p.data.currency)}</b></div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <input className={field} placeholder="Note (needed to reject)" value={note(p.id)} onChange={(e) => setNoteFor(p.id, e.target.value)} />
            <input className={field} placeholder="Bank transfer reference, if you paid by transfer" value={note(`ref-${p.id}`)} onChange={(e) => setNoteFor(`ref-${p.id}`, e.target.value)} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={primary} disabled={busy === p.id} onClick={() => run(p.id, () => decidePayout(p.id, 'send', note(p.id)))}>Send with payment provider</button>
            <button className={quiet} disabled={busy === p.id || note(`ref-${p.id}`).trim().length < 4} onClick={() => run(p.id, () => decidePayout(p.id, 'paid-by-transfer', note(p.id), note(`ref-${p.id}`).trim()))}>Mark paid by bank transfer</button>
            <button className={quiet} disabled={busy === p.id || note(p.id).trim().length < 5} onClick={() => run(p.id, () => decidePayout(p.id, 'reject', note(p.id)))}>Reject</button>
          </div>
        </div>)}</div>}

        <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Unpaid invoices</h2>
        {unpaid.length === 0 ? <div className={card}>Every invoice is paid.</div> : <div className="space-y-3">{unpaid.map((row) => <div key={row.id} className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div><b>{row.data.brandName}</b> · {row.data.title}<div className="text-[14px] text-muted-foreground">{row.id} · {aed(row.data.totalAed, row.data.currency)}</div></div><InvoiceState row={row} /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            <input className={`${field} sm:max-w-[260px]`} data-testid={`invoice-ref-${row.id}`} placeholder="Bank transfer reference" value={note(row.id)} onChange={(e) => setNoteFor(row.id, e.target.value)} />
            <button className={quiet} data-testid={`button-mark-paid-${row.id}`} disabled={busy === row.id || note(row.id).trim().length < 4} onClick={() => run(row.id, () => markInvoicePaid(row.id, note(row.id)))}>Mark paid by bank transfer</button>
          </div>
        </div>)}</div>}

        <RefundRequestsPanel />

        <CreditNotesPanel />

        <CommissionPanel organizations={data.data.organizations} onSaved={data.refresh} />

        <PartnersPanel />

        <StudiesPanel />

        <RegulatorCountriesPanel />

        <InvitePeople />

        <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Companies</h2>
        <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Name</th><th className="p-3">Type</th><th className="p-3 text-right">Screens</th><th className="p-3 text-right">Bookings</th><th className="p-3 text-right">Paid</th></tr></thead><tbody>
          {data.data.organizations.map((o) => <tr key={o.id} className="border-t border-border"><td className="p-3 font-semibold">{o.name}</td><td className="p-3">{o.kind === 'owner' ? 'Screen owner' : 'Brand'}</td><td className="p-3 text-right">{o.screens}</td><td className="p-3 text-right">{o.bookings}</td><td className="p-3 text-right">{aed(o.spentAed)}</td></tr>)}
        </tbody></table></div>
      </>;
    })()}
  </Page>;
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
    .filter(([screenId, pause]) => pause.refundAed > 0 && !(row.data.credits ?? []).some((c) => c.screenId === screenId))
    .map(([screenId, pause]) => ({ row, screenId, pause, screen: row.data.lines.find((line) => line.screenId === screenId)?.screenName ?? screenId })));
  const open = paid.filter((row) => row.data.totalAed - creditedOn(row) > 0.004);
  const picked = open.find((row) => row.id === invoiceId);
  const issue = async (key: string, id: string, input: { screenId: string } | { totalAed: number; reason: string }) => {
    setBusy(key); setProblem(''); setDone('');
    try {
      const note = await issueCreditNote(id, input);
      setDone(`Credit note ${note.data.einvoice?.number ?? note.id} issued for ${aed(note.data.totalAed, note.data.currency)}. The brand was emailed. Send the money back the way they paid.`);
      setAmount(''); setReason('');
      await Promise.all([invoices.refresh(), notes.refresh()]);
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (picked) void issue('other', picked.id, { totalAed: Number(amount), reason });
  };
  return <section className="space-y-3" data-testid="credit-notes">
    <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Money back to brands</h2>
    <Problem text={invoices.error || notes.error || problem} />
    {done && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{done}</p>}
    {waiting.length > 0 && <div className="space-y-3">{waiting.map(({ row, screenId, pause, screen }) => <div key={`${row.id}-${screenId}`} className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><b>{row.data.brandName}</b> · {row.data.title}<div className="text-[14px] text-muted-foreground">{screen} paused {day(pause.at)} · {pause.unusedDays} unused days · invoice {row.data.einvoice?.number}</div></div>
        <b className="text-[16px]">{aed(pause.refundAed, row.data.currency)}</b>
      </div>
      <button className={`${primary} mt-3`} disabled={busy !== ''} onClick={() => void issue(`${row.id}-${screenId}`, row.id, { screenId })} data-testid={`button-credit-paused-${row.id}-${screenId}`}>{busy === `${row.id}-${screenId}` ? 'Issuing…' : 'Issue credit note'}</button>
    </div>)}</div>}
    <form className={`${card} space-y-3`} onSubmit={submit}>
      <b className="text-[15px]">Give back another amount</b>
      {open.length === 0 ? <p className="text-[14px] text-muted-foreground">No paid invoices with money left to give back.</p> : <>
        <label className="block"><span className={label}>Paid invoice</span>
          <select className={field} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} data-testid="select-credit-invoice">
            <option value="">Pick an invoice</option>
            {open.map((row) => <option key={row.id} value={row.id}>{row.data.einvoice?.number} · {row.data.brandName} · {aed(Math.round((row.data.totalAed - creditedOn(row)) * 100) / 100, row.data.currency)} left</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <label className="block"><span className={label}>Amount with VAT{picked ? ` (${picked.data.currency ?? 'AED'})` : ''}</span><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-credit-amount" /></label>
          <label className="block"><span className={label}>Reason, shown on the credit note</span><input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Screen was off for a day" data-testid="input-credit-reason" /></label>
        </div>
        <button className={quiet} disabled={busy !== '' || !picked || !(Number(amount) > 0) || reason.trim().length < 4} data-testid="button-credit-other">{busy === 'other' ? 'Issuing…' : 'Issue credit note'}</button>
      </>}
    </form>
    {(notes.data ?? []).length > 0 && <div className={`${card} overflow-x-auto p-0`}><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="text-left text-muted-foreground"><th className="p-3">Credit note</th><th className="p-3">Brand</th><th className="p-3">Reason</th><th className="p-3 text-right">Amount</th></tr></thead><tbody>
      {notes.data!.slice(0, 20).map((note) => <tr key={note.id} className="border-t border-border"><td className="p-3 font-semibold">{note.data.einvoice?.number}<div className="font-normal text-muted-foreground">on {note.data.credit.invoiceNumber}</div></td><td className="p-3">{note.data.brandName}</td><td className="p-3">{note.data.credit.reason}</td><td className="whitespace-nowrap p-3 text-right">{aed(note.data.totalAed, note.data.currency)}</td></tr>)}
    </tbody></table></div>}
  </section>;
}

/** The team sets what ORKIVA keeps from owners and adds for brands, and gives one company its own rate. */
function CommissionPanel({ organizations, onSaved }: { organizations: AdminOverview['organizations']; onSaved: () => Promise<unknown> | void }) {
  const settings = useLoad(() => commissionSettings());
  const [rates, setRates] = useState<{ owner: string; brand: string; AE: string; SA: string; QA: string } | null>(null);
  const [deal, setDeal] = useState({ organizationId: '', percent: '', note: '' });
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const current = settings.data;
  const gov = current?.governmentPercent ?? {};
  const shown = rates ?? (current ? { owner: String(current.ownerPercent), brand: String(current.brandPercent), AE: String(gov.AE ?? 0), SA: String(gov.SA ?? 0), QA: String(gov.QA ?? 0) } : { owner: '', brand: '', AE: '', SA: '', QA: '' });
  const picked = organizations.find((o) => o.id === deal.organizationId);

  const run = async (id: string, action: () => Promise<unknown>, done: string) => {
    setBusy(id); setProblem(''); setMessage('');
    try { await action(); await settings.refresh(); await onSaved(); setMessage(done); return true; }
    catch (error) { setProblem(errorText(error)); return false; } finally { setBusy(''); }
  };
  const saveRates = async (event: FormEvent) => {
    event.preventDefault();
    if (await run('rates', () => saveCommission({ ownerPercent: Number(shown.owner), brandPercent: Number(shown.brand), governmentPercent: { AE: Number(shown.AE), SA: Number(shown.SA), QA: Number(shown.QA) } }), 'Saved. New bookings use these rates; bills that already exist keep theirs.')) setRates(null);
  };
  const saveDeal = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked) { setProblem('Pick a company'); return; }
    if (await run('deal', () => saveCommissionDeal(picked.id, { kind: picked.kind, percent: Number(deal.percent), name: picked.name, note: deal.note.trim() }), `${picked.name} now has its own rate.`))
      setDeal({ organizationId: '', percent: '', note: '' });
  };

  return <div className={card} data-testid="commission-panel">
    <b className="text-[14px]">Commission</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Each booking keeps the rates it was made with.</p>
    <Problem text={settings.error || problem} />
    {message && <p className="mt-2 text-[14px] text-emerald-600">{message}</p>}
    {!current ? (settings.error ? null : <Loading />) : <>
      <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={saveRates}>
        <label><span className={label}>From screen owners (% of their earnings)</span><input className={field} inputMode="decimal" value={shown.owner} onChange={(e) => setRates({ ...shown, owner: e.target.value })} data-testid="input-owner-percent" /></label>
        <label><span className={label}>From brands (% added to their bill)</span><input className={field} inputMode="decimal" value={shown.brand} onChange={(e) => setRates({ ...shown, brand: e.target.value })} data-testid="input-brand-percent" /></label>
        <button className={primary} disabled={busy === 'rates'} data-testid="button-save-commission">{busy === 'rates' ? 'Saving…' : 'Save rates'}</button>
        <div className="sm:col-span-3">
          <span className={label}>Government share (% of ORKIVA's fees paid to each country's regulator; brands and owners pay nothing extra)</span>
          <div className="grid grid-cols-3 gap-3">
            {(['AE', 'SA', 'QA'] as const).map((c) => <label key={c}><span className="text-[13px] text-muted-foreground">{c === 'AE' ? 'UAE' : c === 'SA' ? 'Saudi Arabia' : 'Qatar'}</span><input className={field} inputMode="decimal" value={shown[c]} onChange={(e) => setRates({ ...shown, [c]: e.target.value })} data-testid={`input-government-${c}`} /></label>)}
          </div>
        </div>
      </form>
      {current.updatedBy && <p className="mt-2 text-[13px] text-muted-foreground">Last changed by {current.updatedBy.name}, {when(current.updatedBy.at)}</p>}

      <div className="mt-4 text-[13px] font-semibold">Companies with their own rate</div>
      {current.deals.length === 0 ? <p className="mt-1 text-[14px] text-muted-foreground">None yet. Everyone pays the rates above.</p> : <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[480px] text-[14px]"><tbody>
        {current.deals.map((d) => <tr key={`${d.kind}-${d.organizationId}`} className="border-t border-border">
          <td className="py-2 font-semibold">{d.name}</td><td className="py-2">{d.kind === 'owner' ? 'Screen owner' : 'Brand'}</td>
          <td className="py-2 text-right font-semibold">{d.percent}%</td><td className="py-2 pl-3 text-muted-foreground">{d.note}</td>
          <td className="py-2 text-right"><button type="button" className="text-[13px] font-semibold text-primary" disabled={busy === d.organizationId} onClick={() => void run(d.organizationId, () => removeCommissionDeal(d.kind, d.organizationId), `${d.name} is back on the standard rate.`)}>Use standard rate</button></td>
        </tr>)}
      </tbody></table></div>}
      <form className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr_2fr_auto] sm:items-end" onSubmit={saveDeal}>
        <label><span className={label}>Company</span><select className={field} value={deal.organizationId} onChange={(e) => setDeal({ ...deal, organizationId: e.target.value })} data-testid="select-deal-company">
          <option value="">Pick a company</option>
          {organizations.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.kind === 'owner' ? 'screen owner' : 'brand'})</option>)}
        </select></label>
        <label><span className={label}>{picked?.kind === 'brand' ? 'Brand fee %' : 'Owner commission %'}</span><input className={field} inputMode="decimal" required value={deal.percent} onChange={(e) => setDeal({ ...deal, percent: e.target.value })} data-testid="input-deal-percent" /></label>
        <label><span className={label}>Note (optional)</span><input className={field} maxLength={200} placeholder="e.g. 12-month launch deal" value={deal.note} onChange={(e) => setDeal({ ...deal, note: e.target.value })} /></label>
        <button className={quiet} disabled={busy === 'deal'} data-testid="button-save-deal">{busy === 'deal' ? 'Saving…' : 'Set rate'}</button>
      </form>
      <p className="mt-2 text-[13px] text-muted-foreground">Example at these rates: a brand books AED 1,000 of screen time. The brand pays {aed(1000 * (1 + current.brandPercent / 100) * 1.05)} with VAT, the owner earns {aed(1000 * (1 - current.ownerPercent / 100))}, the UAE regulator gets {aed(1000 * (current.brandPercent + current.ownerPercent) / 100 * (gov.AE ?? 0) / 100)}, and ORKIVA keeps {aed(1000 * (current.brandPercent + current.ownerPercent) / 100 * (1 - (gov.AE ?? 0) / 100))} before VAT.</p>
    </>}
  </div>;
}
