import { useEffect, useState } from 'react';
import { Camera, Download, MapPin, QrCode } from 'lucide-react';
import {
  advanceInstall, artworkUrl, installStepWords, linkResults, linkResultsCsvUrl, listInstalls, proofPhotoUrl, qrSvgUrl, saveBlob, views,
  type InstallRow, type InstallStatus,
} from '@/lib/market-client';
import { card, field, Loading, Page, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { Empty, mainButton, Row, Rows, Tile } from '@/components/rows';
import { daysText } from '@/lib/range-text';
import { THINGS } from '@/lib/kinds';
import { useWorkspace } from '@/lib/workspace-context';
import { spaceOf } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';
import { placeLine, placeName } from '@/lib/place-names';

const day = (iso: string) => fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' }, 'en-GB');
const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));

const tone: Record<InstallStatus, string> = {
  awaiting_payment: 'bg-muted text-muted-foreground', to_print: 'bg-amber-500/10 text-amber-700 dark:text-amber-400', printed: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  up: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', down: 'bg-muted text-muted-foreground', cancelled: 'bg-muted text-muted-foreground',
};
export function InstallBadge({ status }: { status: InstallStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${tone[status]}`}>{t(installStepWords[status])}</span>;
}

/**
 * A phone photo, re-drawn at up to 2400 px as JPEG. That keeps uploads small
 * and drops the photo's hidden details (camera, GPS) before it leaves the phone.
 */
async function shrinkPhoto(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|heic|heif)$/.test(file.type)) throw new Error(t('Choose a photo (JPEG, PNG or WebP).'));
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(t("That photo can't be opened here. Try a JPEG.")); });
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

function whereAmI(): Promise<{ latitude: number; longitude: number } | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
    () => resolve(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
  ));
}

function ProofPhoto({ photoId, alt }: { photoId: string; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let made = '';
    proofPhotoUrl(photoId).then((u) => { made = u; setUrl(u); }).catch(() => setUrl(''));
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [photoId]);
  return url ? <a href={url} target="_blank" rel="noopener"><img src={url} alt={alt} className="h-28 w-40 rounded-lg object-cover" /></a>
    : <div className="flex h-28 w-40 items-center justify-center rounded-lg border border-dashed border-border text-[13px] text-muted-foreground">{t('Photo')}</div>;
}

/** The photos a job has so far, with when and how close to the board each was taken. */
export function JobPhotos({ job }: { job: InstallRow }) {
  const shots = job.data.steps.filter((s) => s.photoId);
  if (!shots.length) return null;
  return <div className="flex flex-wrap gap-3">{shots.map((s) => <figure key={s.photoId} className="space-y-1">
    <ProofPhoto photoId={s.photoId!} alt={`${placeName(job.data.screenName, job.data.screenNameAr)}: ${t(installStepWords[s.step])}`} />
    <figcaption className="text-[13px] text-muted-foreground">{t(installStepWords[s.step])}, {day(s.at)}{s.distanceM != null ? ` · ${tf('{distance} from the pin', { distance: s.distanceM < 1000 ? tf('{n} m', { n: s.distanceM }) : tf('{n} km', { n: (s.distanceM / 1000).toFixed(1) }) })}` : ''}</figcaption>
  </figure>)}</div>;
}

function JobCard({ job, owner, main, onChanged }: { job: InstallRow; owner: boolean; /** The first job to do carries the page's one main button. */ main: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [warning, setWarning] = useState('');
  const [shareWhere, setShareWhere] = useState(true);
  const next: 'printed' | 'up' | 'down' | null = job.pulled ? (job.status === 'up' ? 'down' : null) : job.status === 'to_print' ? 'printed' : job.status === 'printed' ? 'up' : job.status === 'up' && job.canTakeDown ? 'down' : null;

  const run = async (step: 'printed' | 'up' | 'down', file?: File) => {
    setBusy(true); setProblem(''); setWarning('');
    try {
      const photo = file ? await shrinkPhoto(file) : undefined;
      const where = file && shareWhere ? await whereAmI() : null;
      const done = await advanceInstall(job.id, { step, note: note.trim() || undefined, photo, ...(where ?? {}) });
      if (done.far) setWarning(t("This photo was taken more than 300 m from the board's pin. The brand can see the distance."));
      setNote('');
      onChanged();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const download = async (make: () => Promise<string>, name: string) => {
    setProblem('');
    try { saveBlob(await make(), name); } catch (error) { setProblem(errorText(error)); }
  };
  const paid = job.status !== 'awaiting_payment' && job.status !== 'cancelled' && !job.pulled;

  const step = `${main ? mainButton : quiet} cursor-pointer focus-within:ring-2 focus-within:ring-ring`;
  const more = (owner && job.status !== 'down' && job.status !== 'cancelled') || Boolean(job.pulled) || job.data.steps.some((s) => s.photoId) || Boolean(warning || problem);
  const below = <div className="space-y-3">
    {owner && paid && <div className="flex flex-wrap gap-2">
      <button type="button" className={quiet} onClick={() => void download(() => artworkUrl(job.id), `artwork-${job.data.screenName}.${job.data.mime.split('/')[1] ?? 'png'}`)} data-testid={`artwork-${job.id}`}><Download size={15} aria-hidden /> {t('Artwork to print')}</button>
      {job.data.link && <button type="button" className={quiet} onClick={() => void download(() => qrSvgUrl(job.data.link!.code), `qr-${job.data.link!.code}.svg`)}><QrCode size={15} aria-hidden /> {t('QR code to add')}</button>}
    </div>}
    {owner && job.status === 'awaiting_payment' && <p className="text-[15px] text-muted-foreground">{t("The brand hasn't paid yet. The artwork opens here once they do, and we'll email you.")}</p>}
    {job.pulled && job.status !== 'down' && job.status !== 'cancelled' && <p className="text-[15px] font-medium text-destructive">{job.status === 'up' ? t('The approval for this ad was withdrawn. Take the poster down now and add a photo.') : t("The approval for this ad was withdrawn. Don't print it or put it up.")}</p>}
    <JobPhotos job={job} />
    {owner && next && <div className="space-y-3">
      {next !== 'printed' && <label className="flex min-h-[44px] items-center gap-2 text-[15px]"><input type="checkbox" className="h-5 w-5 shrink-0" checked={shareWhere} onChange={(e) => setShareWhere(e.target.checked)} /><MapPin size={16} className="shrink-0" aria-hidden /> {t("Add where I'm standing, so the brand sees it was taken at the board")}</label>}
      <input aria-label={t('Note for the brand (optional)')} className={field} maxLength={300} placeholder={t('Note for the brand (optional)')} value={note} onChange={(e) => setNote(e.target.value)} />
      {next === 'printed'
        ? <div className="flex flex-wrap gap-2"><button type="button" className={main ? mainButton : quiet} disabled={busy} onClick={() => void run('printed')} data-testid={`printed-${job.id}`}>{busy ? t('Saving…') : t('Mark as printed')}</button>
          <label className={`${quiet} cursor-pointer`}><Camera size={15} aria-hidden /> {t("It's already up: add the photo")}<input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run('up', f); }} /></label></div>
        : <label className={step} data-testid={`photo-${next}-${job.id}`}><Camera size={15} aria-hidden /> {busy ? t('Sending…') : next === 'up' ? t('Poster is up: add a photo') : t('Poster is down: add a photo')}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(next, f); }} /></label>}
    </div>}
    {owner && job.status === 'up' && !job.canTakeDown && !job.pulled && <p className="text-[15px] text-muted-foreground">{tf('Leave it up until {date}. You can add the take-down photo from the day before.', { date: day(job.data.to) })}</p>}
    {warning && <p role="status" className="text-[15px] font-medium text-amber-700 dark:text-amber-400">{warning}</p>}
    <Problem text={problem} />
  </div>;
  return <Row testId={`job-${job.id}`} lead={<Tile kind={THINGS.print} />} title={job.data.title} below={more ? below : undefined}
    line={<>{placeLine([job.data.screenName, job.data.screenNameAr], [job.data.area, job.data.areaAr])} · {tf('for {name}', { name: owner ? job.data.brandName : job.data.ownerName })}
      <span className="block">{tf('On display {days}', { days: daysText(job.data.from, job.data.to) })}{job.status === 'to_print' || job.status === 'printed' ? ` · ${tf('put up by {date}', { date: day(job.data.from) })}` : ''}</span>
      {job.daysOnDisplay > 0 && <span className="block">{tf('{n} days on display', { n: job.daysOnDisplay })}</span>}</>}
    end={<><InstallBadge status={job.status} />{job.data.late && <span className="text-[13px] font-medium text-amber-700 dark:text-amber-400">{t('Went up late')}</span>}</>} />;
}

const FIRST_DONE = 5;
/** Owners: posters to print and put up. Team and government see every job they may. */
export function PrintJobsPage() {
  const { session } = useWorkspace();
  const owner = session ? spaceOf(session) === 'owners' : false;
  const data = useLoad(() => listInstalls(), [], { key: 'installs' });
  const jobs = data.data ?? [];
  const [all, setAll] = useState(false);
  const open = jobs.filter((j) => ((j.status === 'to_print' || j.status === 'printed') && !j.pulled) || (j.status === 'up' && (j.canTakeDown || Boolean(j.pulled)))).sort((a, b) => Number(Boolean(b.pulled)) - Number(Boolean(a.pulled)) || a.data.from.localeCompare(b.data.from));
  const rest = jobs.filter((j) => !open.includes(j)).sort((a, b) => b.data.from.localeCompare(a.data.from));
  const up = rest.filter((j) => j.status === 'up');
  const unpaid = rest.filter((j) => j.status === 'awaiting_payment' && !j.pulled);
  const done = rest.filter((j) => !up.includes(j) && !unpaid.includes(j));
  const groups: Array<[string, InstallRow[], number?]> = [[owner ? t('To do now') : t('In hand'), open], [t('Up now'), up], [t('Waiting for payment'), unpaid], [t('Finished or stopped'), all ? done : done.slice(0, FIRST_DONE), done.length]];
  return <Page testId="print-jobs" title={t('Print jobs')}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : jobs.length === 0
      ? <Empty kind={THINGS.print} title={t('No print jobs yet')} line={t('When a brand books one of your printed billboards and the ad is approved, the job appears here.')} />
      : <>
        {open.length === 0 && owner && <Rows><Row lead={<Tile kind={THINGS.print} />} title={t('Nothing to print or put up now.')} /></Rows>}
        {groups.filter(([, list]) => list.length > 0).map(([title, list, count]) => <Section key={title} title={`${title} (${count ?? list.length})`}>
          <Rows>{list.map((job) => <JobCard key={job.id} job={job} owner={owner} main={job === open[0]} onChanged={() => void data.refresh()} />)}</Rows>
        </Section>)}
        {done.length > FIRST_DONE && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Show fewer') : tf('Show all {n}', { n: done.length })}</button>}
      </>}
  </Page>;
}

/** Brands: progress and photos for the posters in one ad. */
export function PosterProgress({ submissionId }: { submissionId: string }) {
  const data = useLoad(() => listInstalls(submissionId), [submissionId]);
  if (!data.data?.length) return null;
  return <section className={card} data-testid={`posters-${submissionId}`}>
    <h2 className="text-[15px] font-semibold">{t('Printed billboards')}</h2>
    <div className="divide-y divide-border">{data.data.map((job) => <div key={job.id} className="py-3 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[15px]"><span>{placeLine([job.data.screenName, job.data.screenNameAr], [job.data.area, job.data.areaAr])}</span><InstallBadge status={job.status} /></div>
      {job.status === 'awaiting_payment' && <p className="mt-1 text-[13px] text-muted-foreground">{t('Pay the bill by its due date so the owner has time to print.')}</p>}
      {job.data.late && <p className="mt-1 text-[13px] text-amber-700 dark:text-amber-400">{t('The poster went up after the start date.')}</p>}
      <div className="mt-3 empty:hidden"><JobPhotos job={job} /></div>
    </div>)}</div>
  </section>;
}

/** Brands: scans of each screen's QR code for one ad. */
export function ScanResults({ submissionId }: { submissionId: string }) {
  const data = useLoad(() => linkResults(submissionId), [submissionId]);
  const [problem, setProblem] = useState('');
  const results = data.data;
  if (!results || !results.screens.length) return null;
  const saveQr = async (code: string) => { setProblem(''); try { saveBlob(await qrSvgUrl(code), `qr-${code}.svg`); } catch (error) { setProblem(errorText(error)); } };
  const saveCsv = async () => { setProblem(''); try { saveBlob(await linkResultsCsvUrl(submissionId), `scans-${submissionId}.csv`); } catch (error) { setProblem(errorText(error)); } };
  return <section className={`${card} space-y-2`} data-testid={`scans-${submissionId}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-[15px] font-semibold">{tf('QR scans: {n}', { n: views(results.totalScans) })}{results.totalViews ? ` ${tf('from about {n} views', { n: views(results.totalViews) })}` : ''}</h2>
      <button type="button" className={quiet} onClick={() => void saveCsv()}><Download size={15} aria-hidden /> {t('Scans as CSV')}</button>
    </div>
    {!results.live && <p className="text-[13px] text-muted-foreground">{t('The links start working once the ad is approved.')}</p>}
    <div className="overflow-x-auto"><table className="stack-table stack-until-lg w-full min-w-[480px] text-[15px]">
      <thead><tr className="text-start text-[13px] text-muted-foreground"><th className="py-1.5 font-medium">{t('Screen')}</th><th className="font-medium">{t('Scans')}</th><th className="font-medium">{t('Per 1000 views')}</th><th className="font-medium"><span className="sr-only">{t('QR code')}</span></th></tr></thead>
      <tbody>{results.screens.map((row) => <tr key={row.code} className="border-t border-border">
        <td className="py-2"><span className="block">{placeName(row.screenName, row.screenNameAr)}<span className="block break-all text-[13px] text-muted-foreground">{placeName(row.area, row.areaAr)} · {row.link.replace(/^https:\/\//, '')}</span></span></td>
        <td data-label={t('Scans')} className="tabular-nums">{views(row.scans)}</td>
        <td data-label={t('Per 1000 views')} className="tabular-nums">{row.perThousandViews ?? t('Not yet')}</td>
        <td className="text-end"><button type="button" className="min-h-[44px] rounded-md px-2 py-1 text-[15px] font-medium text-accent hover:bg-muted" onClick={() => void saveQr(row.code)}>{t('QR code')}</button></td>
      </tr>)}</tbody>
    </table></div>
    <p className="text-[13px] text-muted-foreground">{tf("Each phone counts once every 30 minutes. Link previews and bots aren't counted. Visits carry utm_source=orkiva and utm_campaign={campaign} for your own analytics.", { campaign: results.utm.campaign })}</p>
    <Problem text={problem} />
  </section>;
}
