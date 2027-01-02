import { useId, useState } from 'react';
import { Send, Upload } from 'lucide-react';
import { sendChanges, when, type Stored, type Submission } from '@/lib/market-client';
import { field, label, Problem } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { t, tf } from '@/lib/site-lang';

const MAX_FILE = 8 * 1024 * 1024;
const KINDS = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'];

/**
 * The reviewer asked for changes: the brand edits the ad here, on the ad's own page, and sends it back
 * with one press. The screens, dates and price stay as booked, so only what the reviewer judges can change.
 */
export function SendChanges({ ad, onDone }: { ad: Stored<Submission>; onDone: () => unknown }) {
  const uid = useId();
  const asked = ad.data.changesAsked;
  const [title, setTitle] = useState(ad.data.title);
  const [copy, setCopy] = useState(ad.data.copy);
  const [landingUrl, setLandingUrl] = useState(ad.data.landingUrl ?? '');
  const [liveText, setLiveText] = useState(ad.data.liveLine?.template ?? '');
  const [adPermit, setAdPermit] = useState(ad.data.adPermit ?? '');
  const wantsPermit = Boolean(ad.data.adPermit) || ad.data.check.findings.some((finding) => finding.permit);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<{ name: string; dataUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const changed = Boolean(file) || title.trim() !== ad.data.title || copy.trim() !== ad.data.copy.trim()
    || (ad.data.landingUrl ?? '') !== landingUrl.trim() || (ad.data.liveLine?.template ?? '') !== liveText.trim() || (ad.data.adPermit ?? '') !== adPermit.trim();

  const choose = (input: File | undefined) => {
    setProblem('');
    if (!input) return;
    if (!KINDS.includes(input.type)) { setProblem(t('This file type can\'t be used. Use a PNG, JPEG or WebP picture, or an MP4 or WebM video.')); return; }
    if (input.size > MAX_FILE) { setProblem(t('Ad files can be up to 8 MB.')); return; }
    const reader = new FileReader();
    reader.onload = () => setFile({ name: input.name, dataUrl: String(reader.result) });
    reader.readAsDataURL(input);
  };

  const send = async () => {
    setBusy(true); setProblem('');
    try {
      await sendChanges(ad.id, {
        ...(title.trim() !== ad.data.title ? { title: title.trim() } : {}),
        ...(copy.trim() !== ad.data.copy.trim() ? { copy: copy.trim() } : {}),
        ...(file ? { dataUrl: file.dataUrl } : {}),
        ...((ad.data.landingUrl ?? '') !== landingUrl.trim() ? { landingUrl: landingUrl.trim() } : {}),
        ...(ad.data.liveLine && ad.data.liveLine.template !== liveText.trim() ? { liveLine: { template: liveText.trim(), position: ad.data.liveLine.position } } : {}),
        ...((ad.data.adPermit ?? '') !== adPermit.trim() ? { adPermit: adPermit.trim() } : {}),
        ...(note.trim() ? { fixNote: note.trim() } : {}),
      });
      setSent(true);
      await onDone();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('That did not work')); } finally { setBusy(false); }
  };

  if (sent) return <div className="rounded-xl bg-emerald-500/10 p-4 text-[16px] leading-6" role="status" data-testid="changes-sent">
    <b>{t('Sent back for review.')}</b> <span className="text-muted-foreground">{t('It went straight back to the same review, with your screens and dates still held.')}</span>
  </div>;
  if (!asked) return null;
  return <section className="space-y-4" data-testid="send-changes">
    {/* What the reviewer said comes first and large: it is what the person needs to answer. */}
    <div className="space-y-1 rounded-xl bg-amber-500/10 p-4 text-[15px] leading-6 sm:p-5">
      <p className="text-muted-foreground">{tf('{name} asked on {date}:', { name: asked.name, date: when(asked.at) })}</p>
      <p className="text-[17px] font-semibold leading-7 [overflow-wrap:anywhere]" dir="auto" data-testid="changes-note">“{asked.note}”</p>
      <p>{t('Your screens and dates stay held and nothing is charged.')}</p>
    </div>
    <label className="flex min-h-[68px] cursor-pointer items-center gap-3 rounded-xl border border-dashed border-input bg-card p-4 text-[15px] leading-5 focus-within:ring-2 focus-within:ring-ring hover:bg-muted/60">
      <Upload size={18} className="shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0">{file ? <b className="break-all">{file.name}</b> : <><b className="block text-[16px] font-semibold">{t('New file (optional)')}</b><span className="text-muted-foreground">{t('Keeps the current picture or video unless you add a new one.')}</span></>}</span>
      <input type="file" accept={KINDS.join(',')} className="sr-only" onChange={(event) => choose(event.target.files?.[0])} data-testid="changes-file" />
    </label>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><span id={`${uid}-name`} className={label}>{t('Name')}</span><input aria-labelledby={`${uid}-name`} className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} data-testid="changes-title" /></div>
      {ad.data.landingUrl ? <div><span id={`${uid}-url`} className={label}>{t('Your website')}</span><input aria-labelledby={`${uid}-url`} className={field} inputMode="url" value={landingUrl} onChange={(e) => setLandingUrl(e.target.value)} maxLength={500} data-testid="changes-url" /></div> : null}
      <div className="sm:col-span-2"><span id={`${uid}-words`} className={label}>{t('Words on the ad')}</span><textarea aria-labelledby={`${uid}-words`} className={field} rows={2} value={copy} onChange={(e) => setCopy(e.target.value)} maxLength={600} dir="auto" data-testid="changes-words" /></div>
      {ad.data.liveLine ? <div className="sm:col-span-2"><span id={`${uid}-live`} className={label}>{t('Live text over the ad')}</span><input aria-labelledby={`${uid}-live`} className={field} value={liveText} onChange={(e) => setLiveText(e.target.value)} maxLength={90} data-testid="changes-live" /></div> : null}
      {wantsPermit ? <div className="sm:col-span-2"><span id={`${uid}-permit`} className={label}>{t('Ad permit number (optional)')}</span><input aria-labelledby={`${uid}-permit`} className={field} value={adPermit} onChange={(e) => setAdPermit(e.target.value)} maxLength={60} dir="ltr" autoComplete="off" data-testid="changes-permit" /></div> : null}
      <div className="sm:col-span-2"><span id={`${uid}-note`} className={label}>{t('What you changed (optional, for the reviewer)')}</span><input aria-labelledby={`${uid}-note`} className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} data-testid="changes-brand-note" /></div>
    </div>
    <Problem text={problem} />
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <button type="button" className={mainButton} disabled={busy || !changed || !title.trim()} onClick={() => void send()} data-testid="button-send-changes"><Send size={18} aria-hidden /> {busy ? t('Sending…') : t('Send the changes')}</button>
      {!changed && <span className="text-[15px] text-muted-foreground" data-testid="changes-why-disabled">{t('Change the file or the words first.')}</span>}
    </div>
  </section>;
}
