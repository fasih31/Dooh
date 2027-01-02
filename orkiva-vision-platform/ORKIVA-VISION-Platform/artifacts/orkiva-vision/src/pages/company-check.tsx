import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileText, XCircle } from 'lucide-react';
import {
  COUNTRIES, spaceOf, companyCheckFileUrl, countryName, decideCompanyCheck, listCompanyChecks, myCompanyCheck, readCompanyDocument, saveCompanyCheckSettings, sendCompanyCheck,
  type CompanyCheck, type CompanyCheckStatus, type Country, type MyCompanyCheck,
} from '@/lib/market-client';
import { button, card, danger, field, label, Loading, primary, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { Row, Rows, SearchBox, Tile } from '@/components/rows';
import { SidePanel } from '@/components/side-panel';
import { THINGS } from '@/lib/kinds';
import { counted } from '@/lib/counted';
import { useWorkspace } from '@/lib/workspace-context';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';

/** A yyyy-mm-dd day as people read it: 31 Dec 2027. */
const dayText = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? fmtDate(`${iso}T12:00:00Z`, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') : iso);

/**
 * Company checks: a brand's or owner's trade licence (UAE, Qatar) or
 * commercial registration (Saudi Arabia), checked once by the ORKIVA team
 * before the first ad or the first payout.
 */

const errorText = (error: unknown) => (error instanceof Error ? error.message : t('Something went wrong'));
const statusWords: Record<CompanyCheckStatus, string> = {
  missing: 'Not sent yet', waiting: 'Being checked', verified: 'Verified', refused: 'Not accepted', expired: 'Expired',
};
const tone = (status: CompanyCheckStatus) => status === 'verified' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
  : status === 'waiting' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-destructive/10 text-destructive';

function StatusPill({ status }: { status: CompanyCheckStatus }) {
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${tone(status)}`}>{t(statusWords[status])}</span>;
}

function readFile(file: File): Promise<{ name: string; mimeType: string; dataBase64: string }> {
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return Promise.reject(new Error(t('Send the document as a PDF or a photo')));
  if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error(t('The document can be up to 8 MB')));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, mimeType: file.type, dataBase64: String(reader.result).replace(/^data:[^,]*,/, '') });
    reader.onerror = () => reject(new Error(t('The file could not be read')));
    reader.readAsDataURL(file);
  });
}

function Checks({ check }: { check: CompanyCheck }) {
  return <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
    {check.checks.map((c) => <li key={c.name} className="flex gap-2 text-[15px]">
      {c.passed ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" /> : c.blocking ? <XCircle size={15} className="mt-0.5 shrink-0 text-destructive" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />}
      <span><span className="font-medium">{c.name}</span><span className="block text-[13px] text-muted-foreground">{c.detail}</span></span>
    </li>)}
  </ul>;
}

/** On Bills for brands and Earnings for owners: send the document, and see where the check stands. */
export function CompanyCheckCard({ onChanged }: { /** Told after a document is sent, so the page can update what waits on the check. */ onChanged?: () => unknown } = {}) {
  const { session } = useWorkspace();
  const space = session ? spaceOf(session) : null;
  return space === 'brands' || space === 'owners' ? <MyCompanyCheckCard onChanged={onChanged} /> : null;
}

function MyCompanyCheckCard({ onChanged }: { onChanged?: () => unknown }) {
  const loaded = useLoad(() => myCompanyCheck());
  const [editing, setEditing] = useState(false);
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const view = loaded.data;
  const verified = view.status === 'verified';
  const waiting = view.status === 'waiting' && view.check;
  if (!editing) {
    // One calm row until someone has something to send.
    const row = (text: string, action: string, strong?: boolean, more?: ReactNode) => <section className={`${card} text-[15px]`} data-testid="company-check">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[220px]"><div className="flex flex-wrap items-center gap-2"><h3 className="text-[16px] font-semibold">{t('Company check')}</h3><StatusPill status={view.status} /></div>{text && <p className="mt-1 text-muted-foreground">{text}</p>}</div>
        <button type="button" className={strong ? primary : quiet} onClick={() => setEditing(true)} data-testid="button-company-renew">{action}</button>
      </div>{more}
    </section>;
    if (verified) return row(tf('{number} until {date}', { number: view.check?.number ?? '', date: view.check?.expiresOn ? dayText(view.check.expiresOn) : '' }), t('Send a renewed document'));
    if (waiting) return row(`${t("You get an email when it's done.")}${view.required ? ` ${view.kind === 'brand' ? t("You can send ads once it's verified.") : t("You can take payouts once it's verified.")}` : ''}`, t('Send it again'), false,
      <details className="mt-2"><summary className="cursor-pointer text-muted-foreground">{t('What we found')}</summary><Checks check={waiting} /></details>);
    const bad = view.status === 'refused' || view.status === 'expired';
    return row(view.status === 'refused' ? `${t("The team couldn't accept it.")} ${view.check?.decision?.note ?? ''}` : view.status === 'expired' ? tf('Your document ended on {date}.', { date: view.check?.expiresOn ? dayText(view.check.expiresOn) : '' })
      : view.required ? (view.kind === 'brand' ? t('Needed once before you send ads.') : t('Needed once before you take payouts.')) : '', view.status === 'refused' ? t('Send it again') : view.status === 'expired' ? t('Send a renewed document') : t('Verify your company'), view.required || bad);
  }
  return <CompanyCheckForm view={view} onDone={async () => { setEditing(false); await loaded.refresh(); await onChanged?.(); }} onCancel={() => setEditing(false)} />;
}

function CompanyCheckForm({ view, onDone, onCancel }: { view: MyCompanyCheck; onDone: () => Promise<unknown>; onCancel?: () => void }) {
  const previous = view.check;
  const [country, setCountry] = useState<Country>(previous?.country ?? 'AE');
  // The company name on the account is the usual starting point; the document read below corrects it.
  const accountName = useWorkspace().session?.organizationName ?? '';
  const [legalName, setLegalName] = useState(previous?.legalName ?? accountName);
  const [number, setNumber] = useState(view.status === 'refused' || view.status === 'verified' ? '' : previous?.number ?? '');
  // A country onboarded after this page loaded asks for its commercial registration.
  const docs = view.documents[country] ?? { document: 'Commercial registration', numberHint: 'The registration number, as printed on it', authorities: [] };
  const [taxNumber, setTaxNumber] = useState(previous?.taxNumber ?? '');
  const [authority, setAuthority] = useState(previous?.authority ?? docs.authorities[0] ?? '');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<{ name: string; mimeType: string; dataBase64: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState('');
  useEffect(() => { if (!docs.authorities.includes(authority)) setAuthority(docs.authorities[0] ?? ''); }, [country]); // eslint-disable-line react-hooks/exhaustive-deps

  // The platform reads the picked document (OCR for photos and scans) and fills what it finds; the company checks each field.
  const picked = async (chosen: File | undefined) => {
    setProblem(''); setReadNote('');
    if (!chosen) { setFile(null); return; }
    let upload: { name: string; mimeType: string; dataBase64: string };
    try { upload = await readFile(chosen); setFile(upload); } catch (error) { setFile(null); setProblem(errorText(error)); return; }
    setReading(true);
    try {
      const found = await readCompanyDocument({ country, file: upload });
      if (found.number) setNumber(found.number);
      if (found.expiresOn) setExpiresOn(found.expiresOn);
      if (found.legalName) setLegalName(found.legalName);
      if (found.authority && docs.authorities.includes(found.authority)) setAuthority(found.authority);
      setReadNote(found.note);
    } catch { setReadNote(''); } finally { setReading(false); }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!file) { setProblem(tf('Add a copy of the {document}', { document: t(docs.document).toLowerCase() })); return; }
    setBusy(true); setProblem('');
    try { await sendCompanyCheck({ country, legalName: legalName.trim(), number: number.trim(), ...(taxNumber.trim() ? { taxNumber: taxNumber.trim() } : {}), authority, expiresOn, file }); await onDone(); }
    catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };

  return <form className={card} onSubmit={send} data-testid="company-check-form">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[18px] font-semibold tracking-[-.015em]">{t('Verify your company')}</h3><StatusPill status={view.status} /></div>
    {view.status === 'refused' && previous?.decision && <p className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-[15px]"><b>{t("The team couldn't accept it.")}</b> {previous.decision.note}</p>}
    {view.status === 'expired' && <p className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-[15px]"><b>{tf('Your document ended on {date}.', { date: previous?.expiresOn ? dayText(previous.expiresOn) : '' })}</b> {t('Send the renewed one.')}</p>}
    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 [&>label]:min-w-0">
      <label><span className={label}>{t('Issued in')}</span>
        <select className={field} value={country} onChange={(e) => setCountry(e.target.value as Country)} data-testid="company-country">
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}
        </select></label>
      <label><span className={label}>{tf('Copy of the {document}', { document: t(docs.document).toLowerCase() })}</span>
        {/* The browser's own file button reads "Choose File" in English on Arabic pages, so the words here are ours. */}
        <span className={`${field} flex min-h-[48px] cursor-pointer items-center gap-2 focus-within:ring-2 focus-within:ring-primary/30`}><FileText size={16} className="shrink-0 text-muted-foreground" aria-hidden />
          <span className={`min-w-0 truncate ${file ? '' : 'text-muted-foreground'}`}>{file ? file.name : t('Choose a file')}</span>
          <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only"
            onChange={(e) => void picked(e.target.files?.[0])} data-testid="company-file" />
        </span>
        {(reading || readNote) && <span className="mt-1.5 flex items-start gap-1.5 text-[13px] text-muted-foreground" data-testid="company-file-note">
          <span aria-hidden className="mt-[3px] h-2 w-2 shrink-0 rounded-full bg-primary" />{reading ? t('Reading the document…') : readNote}
        </span>}
        {!file && !reading && !readNote && <span className="mt-1.5 block text-[13px] text-muted-foreground" data-testid="company-file-hint">{t('Add it first. We read it and fill in what we can.')}</span>}</label>
      {/* The rest opens once the document is there, with what could be read already filled in. */}
      {file && !reading && <>
      <label><span className={label}>{t('Registered company name')}</span><input className={field} value={legalName} onChange={(e) => setLegalName(e.target.value)} maxLength={120} required autoComplete="organization" data-testid="company-legal-name" /></label>
      <label><span className={label}>{tf('{document} number', { document: t(docs.document) })}</span><input className={field} value={number} onChange={(e) => setNumber(e.target.value)} maxLength={30} required placeholder={t(docs.numberHint)} inputMode={country === 'SA' ? 'numeric' : 'text'} data-testid="company-number" /></label>
      <label><span className={label}>{t('Issued by')}</span>
        {docs.authorities.length ? <select className={field} value={authority} onChange={(e) => setAuthority(e.target.value)} data-testid="company-authority">
          {docs.authorities.map((a) => <option key={a} value={a}>{t(a)}</option>)}
        </select> : <input className={field} value={authority} onChange={(e) => setAuthority(e.target.value)} maxLength={100} required data-testid="company-authority" />}</label>
      {/* The tax number is checked against the rule set for the country under Admin settings, Countries. */}
      <label><span className={label}>{tf('{label} (optional)', { label: t(docs.taxIdLabel ?? 'Tax number') })}</span><input className={field} value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} maxLength={30} inputMode="numeric" placeholder={docs.taxIdHint ? t(docs.taxIdHint) : undefined} data-testid="company-tax-number" /></label>
      <label><span className={label}>{t('Valid until')}</span><input className={field} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} required data-testid="company-expires" /></label>
      </>}
    </div>
    <p className="mt-2 text-[13px] text-muted-foreground">{tf('PDF or photo, up to 8 MB. Only the ORKIVA team sees it. Issued in {country}.', { country: t(countryName(country)) })}</p>
    <Problem text={problem} />
    <div className="mt-4 flex flex-wrap gap-2">
      <button className={primary} disabled={busy || !file || reading} data-testid="button-company-send">{busy ? t('Sending…') : t('Send for checking')}</button>
      {onCancel && <button type="button" className={quiet} disabled={busy} onClick={onCancel}>{t('Not now')}</button>}
    </div>
  </form>;
}

const FIRST_DECIDED = 5;
/** For the ORKIVA team on the admin page: who waits, one row each. A row opens the document beside its checks, to verify or refuse it. */
export function CompanyChecksPanel() {
  const loaded = useLoad(() => listCompanyChecks());
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [openId, setOpenId] = useState('');
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  // Refusing asks for a note and once more before it goes, like the other review queues.
  const [needNote, setNeedNote] = useState('');
  const [confirmRefuse, setConfirmRefuse] = useState('');
  const [preview, setPreview] = useState<{ id: string; url: string; mime: string } | null>(null);
  const [done, setDone] = useState('');
  // Who needs a check is a rule for every company, so a tap asks first and then says that it was saved.
  const [askRule, setAskRule] = useState<{ key: 'brandsBeforeAd' | 'ownersBeforePayout'; on: boolean } | null>(null);
  const [ruleSaved, setRuleSaved] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  // Only the document asked for last is shown, so a slow one never appears under the next company's name.
  const asked = useRef('');
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : <Loading />;
  const { checks, settings, off } = loaded.data;
  // The server says who may switch the checks on or off (a Super Admin); everyone else sees the settings read-only.
  const canChangeSettings = loaded.data.canChangeSettings === true;
  const waiting = checks.filter((c) => c.status === 'waiting');
  const decidedOnes = checks.filter((c) => c.status !== 'waiting');
  const wanted = search.trim().toLowerCase();
  const found = wanted ? decidedOnes.filter(({ check }) => [check.organizationName, check.legalName, check.number].some((text) => text.toLowerCase().includes(wanted))) : decidedOnes;
  const shown = all || wanted ? found : decidedOnes.slice(0, FIRST_DECIDED);
  const opened = checks.find((c) => c.organizationId === openId);

  const act = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id); setProblem('');
    try { await work(); await loaded.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const open = async (id: string, mime: string) => {
    if (preview?.id === id) { asked.current = ''; setPreview(null); return; }
    asked.current = id;
    try { const url = await companyCheckFileUrl(id); if (asked.current === id) setPreview({ id, url, mime }); else URL.revokeObjectURL(url); } catch (error) { if (asked.current === id) setProblem(errorText(error)); }
  };
  /** Opens one company with its document already showing. */
  const show = (row: (typeof checks)[number]) => {
    setProblem(''); setNeedNote(''); setConfirmRefuse(''); setOpenId(row.organizationId);
    if (row.check.file.size > 0) void open(row.organizationId, row.check.file.mimeType);
  };
  const close = () => { asked.current = ''; setOpenId(''); setPreview(null); setProblem(''); setNeedNote(''); setConfirmRefuse(''); };
  // After a decision the next company opens with its document, so the team never goes back to the list.
  const decided = async (id: string, decision: 'verify' | 'refuse') => {
    const next = waiting[waiting.findIndex((c) => c.organizationId === id) + 1] ?? waiting.find((c) => c.organizationId !== id);
    const name = waiting.find((c) => c.organizationId === id)?.check.organizationName ?? '';
    setDone(''); setBusy(id); setProblem('');
    try { await decideCompanyCheck(id, decision, notes[id] ?? ''); await loaded.refresh(); }
    catch (error) { setProblem(errorText(error)); return; } finally { setBusy(''); }
    const left = waiting.length - 1;
    setDone(`${name}: ${decision === 'verify' ? t('Verified.') : t('Refused.')} ${left <= 0 ? t('Nothing else is waiting.') : counted(left, { one: '1 company left.', two: '2 companies left.', few: '{n} companies left, 3 to 10', many: '{n} companies left.' })}`);
    if (next) { show(next); window.setTimeout(() => body.current?.scrollIntoView({ block: 'start' }), 0); }
  };
  const said = done && <p className="rounded-lg bg-emerald-500/10 px-4 py-3 text-[15px] font-medium text-emerald-800 dark:text-emerald-300" role="status" data-testid="company-check-done">{done}</p>;
  const row = (c: (typeof checks)[number]) => <Row key={c.organizationId} lead={<Tile kind={THINGS.company} />} title={c.check.organizationName} line={`${c.check.kind === 'brand' ? t('Brand') : t('Screen owner')} · ${t(countryName(c.check.country))}`}
    end={c.status === 'waiting' ? undefined : <StatusPill status={c.status} />} onClick={() => { setDone(''); show(c); }} opens="dialog" testId={`company-check-${c.organizationId}`} />;

  return <div className="space-y-6 sm:space-y-8" data-testid="company-checks">
    <Section title={tf('Waiting for a decision ({n})', { n: waiting.length })}>
      {!opened && said}
      {!opened && <Problem text={problem} />}
      {waiting.length === 0 ? <p className="text-[15px] text-muted-foreground">{t('Nothing waiting.')}</p> : <Rows>{waiting.map(row)}</Rows>}
    </Section>
    {decidedOnes.length > 0 && <Section title={t('Decided')} testId="company-checks-decided">
      {decidedOnes.length > 20 && <SearchBox label={t('Find a company')} value={search} onChange={setSearch} found={tf('Companies found: {n}', { n: found.length })} testId="company-checks-search" />}
      {found.length === 0 ? <p className="text-[15px] text-muted-foreground">{t('Nothing matches. Try a shorter word.')}</p> : <Rows>{shown.map(row)}</Rows>}
      {!wanted && decidedOnes.length > FIRST_DECIDED && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Show fewer') : tf('Show all {n}', { n: decidedOnes.length })}</button>}
    </Section>}
    {opened && (() => {
      const { organizationId: id, status, check } = opened;
      const blocked = check.checks.some((c) => c.blocking && !c.passed);
      return <SidePanel testId="company-check-panel" title={check.organizationName} subtitle={`${check.kind === 'brand' ? t('Brand') : t('Screen owner')} · ${t(countryName(check.country))}`} onClose={close}
        footer={status !== 'waiting' ? undefined : confirmRefuse === id ? <div className="flex flex-wrap items-center gap-2" role="alertdialog" aria-label={t('Refuse this company check?')}>
          <span className="basis-full text-[15px] leading-6">{t('Refuse this company check? The company gets your note by email and can send it again.')}</span>
          <button type="button" className={`${button} bg-destructive text-destructive-foreground`} disabled={busy === id} onClick={() => { setConfirmRefuse(''); void decided(id, 'refuse'); }} data-testid={`company-refuse-yes-${id}`}>{t('Refuse the check')}</button>
          <button type="button" autoFocus className={quiet} onClick={() => setConfirmRefuse('')}>{t('Cancel')}</button>
        </div> : <div className="space-y-3">
          <input aria-label={t('Note for the company (needed to refuse)')} className={field} placeholder={t('Note for the company (needed to refuse)')} value={notes[id] ?? ''} onChange={(e) => { setNotes({ ...notes, [id]: e.target.value }); if (needNote === id) setNeedNote(''); }} maxLength={500} aria-invalid={needNote === id || undefined} data-testid={`company-note-${id}`} />
          {needNote === id && <p className="text-[14px] font-semibold text-destructive" role="alert">{t('Say why it is refused, so the company can send the right document')}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${primary} flex-1 sm:flex-none sm:min-w-[160px]`} disabled={busy === id || blocked} onClick={() => void decided(id, 'verify')} data-testid={`company-verify-${id}`}>{t('Verify')}</button>
            <button type="button" className={danger} disabled={busy === id} onClick={() => { if (!(notes[id] ?? '').trim()) { setNeedNote(id); return; } setNeedNote(''); setConfirmRefuse(id); }} data-testid={`company-refuse-${id}`}>{t('Refuse')}</button>
          </div>
        </div>}>
        <div ref={body} className="space-y-5">
          {said}
          <Problem text={problem} />
          <dl className="divide-y divide-border text-[16px]">{([
            [t('Registered company name'), check.legalName], [check.country === 'AE' ? t('Trade licence') : t('Commercial registration'), <bdi key="n">{check.number}</bdi>], [t('Issued by'), check.authority],
            [t('Valid until'), dayText(check.expiresOn)], [t('Sent by'), check.sentBy.name],
          ] as Array<[string, ReactNode]>).map(([name, value]) => <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5"><dt className="text-[15px] text-muted-foreground">{name}</dt><dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
          {status !== 'waiting' && <p className="text-[15px]"><StatusPill status={status} />{check.decision ? <span className="ms-2 text-muted-foreground">{status === 'verified' ? tf('Verified by {name}', { name: check.decision.by }) : tf('Refused by {name}', { name: check.decision.by })}{check.decision.note ? `: ${check.decision.note}` : ''}</span> : null}</p>}
          <Checks check={check} />
          {status === 'waiting' && blocked && <p className="text-[14px] text-muted-foreground">{t('Verify opens once every check marked with a red cross passes. Ask the company to send a corrected document.')}</p>}
          {check.file.size > 0 && <div className="space-y-3">
            <button type="button" className={quiet} onClick={() => void open(id, check.file.mimeType)} data-testid={`company-open-${id}`}><FileText size={16} aria-hidden /> {preview?.id === id ? t('Hide document') : t('Open document')}</button>
            {preview?.id === id && (preview.mime === 'application/pdf'
              ? <iframe title={tf('{name} document', { name: check.organizationName })} src={preview.url} className="h-[480px] w-full rounded-lg bg-white" />
              : <img src={preview.url} alt={tf('{name} document', { name: check.organizationName })} className="max-h-[480px] w-auto max-w-full rounded-lg" />)}
            {preview?.id === id && <a href={preview.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent hover:underline">{t('Open full size in a new tab')}</a>}
          </div>}
        </div>
      </SidePanel>;
    })()}
    {/* The work comes first; the rule for every company is changed rarely. */}
    <Section title={t('Who needs a company check')}>
    {canChangeSettings ? <div className={`${card} flex flex-wrap gap-x-6 gap-y-2 text-[15px]`}>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-[32px]"><input type="checkbox" className="h-4 w-4 shrink-0" checked={settings.brandsBeforeAd} disabled={busy === 'settings'} onChange={(e) => setAskRule({ key: 'brandsBeforeAd', on: e.target.checked })} data-testid="toggle-brands-check" /> {t('Brands need it before their first ad')}</label>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-[32px]"><input type="checkbox" className="h-4 w-4 shrink-0" checked={settings.ownersBeforePayout} disabled={busy === 'settings'} onChange={(e) => setAskRule({ key: 'ownersBeforePayout', on: e.target.checked })} data-testid="toggle-owners-check" /> {t('Owners need it before their first payout')}</label>
      {askRule && <div className="w-full rounded-lg bg-muted/50 p-4" role="alertdialog" aria-label={t('Change this rule?')} data-testid="check-rule-confirm">
        <p>{askRule.key === 'brandsBeforeAd'
          ? (askRule.on ? t('Ask every brand for a company check before its first ad?') : t('Let brands send ads with no company check?'))
          : (askRule.on ? t('Ask every owner for a company check before the first payout?') : t('Let owners be paid with no company check?'))} {t('It applies to every company at once.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={busy === 'settings'} data-testid="button-check-rule-confirm" onClick={() => { const { key, on } = askRule; setAskRule(null); void act('settings', () => saveCompanyCheckSettings({ [key]: on })).then(() => setRuleSaved(true)); }}>{t('Yes, change it')}</button>
          <button type="button" className={quiet} onClick={() => setAskRule(null)}>{t('Keep it as it is')}</button>
        </div>
      </div>}
      {ruleSaved && !askRule && !problem && <p role="status" className="w-full text-emerald-700 dark:text-emerald-400">{t('Saved.')}</p>}
    </div> : <div className={card} data-testid="check-settings-read-only">
      <ul className="space-y-1.5 text-[15px]">
        {([['brandsBeforeAd', 'Brands need it before their first ad'], ['ownersBeforePayout', 'Owners need it before their first payout']] as const).map(([key, text]) => <li key={key} className="flex items-start gap-2">
          {settings[key] ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden /> : <XCircle size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />}
          <span>{t(text)}: <b>{settings[key] ? t('Yes') : t('No')}</b></span>
        </li>)}
      </ul>
      <p className="mt-1.5 text-[13px] text-muted-foreground">{t('Only a Super Admin can change this.')}</p>
    </div>}
    {off && <p className="text-[13px] text-amber-600">{t('Checks are switched off on this server, so nothing is held.')}</p>}
    </Section>
  </div>;
}
