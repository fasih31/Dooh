import { useEffect, useState } from 'react';
import { countryName, type ListingRow } from '@/lib/market-client';
import { openPermitFile, readPermit, readPermitUpload, type PermitUpload } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { field, label, Problem } from '@/components/app-ui';
import { fmtDate } from '@/lib/dates';
import { t, tf } from '@/lib/site-lang';
import { errorText, withNode } from '@/components/listings/parts';

/** A screen's permit: the number, its last day and the document, sent to whoever checks permits. */

/** A yyyy-mm-dd day (a permit's last day) as people read it: 31 Dec 2027. */
export const ymd = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fmtDate(`${value}T12:00:00Z`, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') : value ?? '');

/** Picks the permit document: a PDF, or a clear photo of it. It goes to the reviewer with the number. */
export function PermitFilePicker({ value, onChange, onProblem, onRead, testId }: { value: PermitUpload | null; onChange: (file: PermitUpload | null) => void; onProblem: (text: string) => void; onRead: (found: { permitRef: string | null; expiresOn: string | null }) => void; testId: string }) {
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
export function PermitFileLink({ screenId, name }: { screenId: string; name: string }) {
  const [problem, setProblem] = useState('');
  const open = async () => {
    setProblem('');
    try { const { url } = await openPermitFile(screenId); window.open(url, '_blank', 'noopener'); } catch (error) { setProblem(errorText(error)); }
  };
  return <span><button type="button" className="-my-3 inline-block py-3 text-primary underline underline-offset-2" onClick={() => void open()}>{name}</button>{problem && <span className="ms-2 text-destructive">{problem}</span>}</span>;
}

/** Days until a permit's last day, counted in UAE dates. */
const permitDaysLeft = (expiresOn: string | null) => expiresOn ? Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000) : null;
/** A checked permit that ends within 30 days, which the owner can renew now without stopping bookings. */
export const renewSoon = (row: ListingRow) => row.permitStatus === 'valid' && !row.renewalWaiting && (permitDaysLeft(row.permitExpiresOn) ?? 999) <= 30;

export type PermitDraft = { permitRef: string; permitExpiresOn: string; permitFile?: PermitUpload };
/** Whether the permit needs something: everything but a checked permit that isn't about to end. */
export const permitNeedsWork = (row: ListingRow) => row.permitStatus !== 'valid' || Boolean(row.renewalWaiting || row.renewalRefused) || renewSoon(row);

/** Shown until a screen's permit is checked: a permit number, or a new one after a refusal. The screen's own Save sends it. */
export function PermitForm({ row, onDraft }: {
  row: ListingRow;
  /** What is typed so far, and whether it differs from what was there, so the page can warn before it's lost. */
  onDraft: (draft: PermitDraft | null, changed: boolean) => void;
}) {
  const { mode } = useReviewRights();
  const [start] = useState(() => {
    const fresh = row.permitStatus === 'refused' || row.permitStatus === 'expired' || renewSoon(row) || Boolean(row.renewalRefused);
    return { permitRef: fresh ? '' : row.permitRef ?? '', permitExpiresOn: fresh ? '' : row.permitExpiresOn ?? '' };
  });
  const [permitRef, setRef] = useState(start.permitRef);
  const [permitExpiresOn, setExpires] = useState(start.permitExpiresOn);
  const [file, setFile] = useState<PermitUpload | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    onDraft(permitRef.trim() || permitExpiresOn || file ? { permitRef: permitRef.trim(), permitExpiresOn, ...(file ? { permitFile: file } : {}) } : null,
      permitRef !== start.permitRef || permitExpiresOn !== start.permitExpiresOn || Boolean(file));
  }, [permitRef, permitExpiresOn, file]); // eslint-disable-line react-hooks/exhaustive-deps
  const ref = row.permitRef ?? '';
  const told = row.permitReviewNote ? tf(' Their note: “{note}”', { note: row.permitReviewNote }) : '';
  const waiting = 'rounded-lg bg-amber-500/10 px-4 py-3 text-[14px]';
  if (row.renewalWaiting) return <p className={waiting} data-testid={`permit-renewal-${row.screenId}`}>{tf("New permit {ref}, valid until {until}, is waiting to be checked. Brands can still book this screen up to {accepted} meanwhile, and you'll get an email.", { ref, until: ymd(row.permitExpiresOn), accepted: ymd(row.acceptedUntil) })}</p>;
  if (row.permitStatus === 'unchecked') return <p className={waiting}>{row.permitFile ? withNode(tf('Permit {ref} is waiting to be checked, with {slot} attached.', { ref, slot: '{slot}' }), <PermitFileLink screenId={row.screenId} name={row.permitFile.name} />) : tf('Permit {ref} is waiting to be checked.', { ref })} {t("Brands can book this screen once it's accepted, and you'll get an email.")}</p>;
  return <div className="space-y-3 text-[14px]">
    {row.permitStatus === 'refused' && <p><b>{tf("The reviewer didn't accept permit {ref}.", { ref })}</b>{told} {t('Send the right permit below.')}</p>}
    {row.permitStatus === 'expired' && <p><b>{tf('Permit {ref} ended on {date}.', { ref, date: ymd(row.permitExpiresOn) })}</b> {t('Send the renewed permit below.')}</p>}
    {row.renewalRefused && <p data-testid={`permit-renewal-refused-${row.screenId}`}><b>{tf("The reviewer didn't accept the new permit {ref}.", { ref })}</b>{told} {tf('Brands can still book this screen up to {date}, when the current permit ends.', { date: ymd(row.acceptedUntil) })} {t('Send the right permit below.')}</p>}
    {renewSoon(row) && <p data-testid={`permit-renew-${row.screenId}`}><b>{(() => { const left = permitDaysLeft(row.permitExpiresOn) ?? 0; const values = { ref, date: ymd(row.permitExpiresOn), n: left }; return left <= 0 ? tf('Permit {ref} ends on {date}, today.', values) : left === 1 ? tf('Permit {ref} ends on {date}, tomorrow.', values) : tf('Permit {ref} ends on {date}, in {n} days.', values); })()}</b> {t('Send the renewed permit now. Brands can keep booking up to that date while it is checked.')}</p>}
    {row.permitStatus === 'missing' && <p className="text-muted-foreground">{t('Bookable once the permit is checked.')}</p>}
    <PermitFilePicker value={file} onChange={setFile} onProblem={setProblem} onRead={(found) => { if (found.permitRef) setRef(found.permitRef); if (found.expiresOn) setExpires(found.expiresOn); }} testId={`permit-file-${row.screenId}`} />
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="min-w-0"><span className={label}>{t('Permit number')}</span><input className={field} value={permitRef} onChange={(e) => setRef(e.target.value)} maxLength={80} data-testid={`permit-ref-${row.screenId}`} /></label>
      <label className="min-w-0"><span className={label}>{t('Valid until')}</span><input className={field} type="date" value={permitExpiresOn} onChange={(e) => setExpires(e.target.value)} data-testid={`permit-date-${row.screenId}`} /></label>
    </div>
    <p className="text-[13px] text-muted-foreground">{mode === 'orkiva' ? t('The document goes only to ORKIVA Verification.') : tf('The document goes only to the government reviewer for {country}.', { country: t(countryName(row.country ?? 'AE')) })}</p>
    <Problem text={problem} />
  </div>;
}
