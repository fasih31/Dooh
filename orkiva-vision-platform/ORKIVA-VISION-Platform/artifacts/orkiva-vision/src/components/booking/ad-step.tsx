import { useId, useState } from 'react';
import { ChevronDown, Upload } from 'lucide-react';
import { Link } from 'wouter';
import { field, h2Class, label, Problem, quiet, Segmented } from '@/components/app-ui';
import { listSep } from '@/components/booking/words';
import type { FitMode, MadeVersion, ShapeGroup } from '@/lib/ad-resize';
import { shapeWord } from '@/lib/ad-resize';
import { isSandboxBuild } from '@/lib/demo-link';
import { placeList, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

export type AdFile = { name: string; dataUrl: string };
export type Media = { kind: 'image' | 'video'; width: number; height: number; seconds?: number };
/** What is wrong with this step, each tied to its own field. */
export type AdProblems = { file?: string; title?: string };

/** Ad files are sent as base64 and stored whole, so the API takes up to 8 MB (see the API's MAX_MEDIA_BYTES). */
const MAX_FILE = 8 * 1024 * 1024;
const megabytes = (bytes: number) => (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1);
const PICTURES = ['image/png', 'image/jpeg', 'image/webp'];
const VIDEOS = ['video/mp4', 'video/webm'];

/** Why a file can't be used, or '' when it can. A phone's file picker can offer any file; only what the screens play is taken. */
export function fileProblem(input: File, printed: boolean): string {
  if (!(printed ? PICTURES : [...PICTURES, ...VIDEOS]).includes(input.type)) {
    return printed ? t('This file type can\'t be used. Printed billboards need a PNG, JPEG or WebP picture.') : t('This file type can\'t be used. Use a PNG, JPEG or WebP picture, or an MP4 or WebM video.');
  }
  if (input.size <= MAX_FILE) return '';
  return input.type.startsWith('video/')
    ? tf("This video is {mb} MB and ad files can be up to 8 MB. Export it again as an H.264 MP4 at the screen's size, at about 4 Mbps for a 15 second ad or 2 Mbps for 30 seconds, and remove the sound, which screens don't play.", { mb: megabytes(input.size) })
    : tf("This picture is {mb} MB and ad files can be up to 8 MB. Save it as a JPEG or WebP at the screen's size.", { mb: megabytes(input.size) });
}

/** Reads the picture's or video's size in the browser, so the check doesn't need the file sent twice. */
export function measureMedia(dataUrl: string, mime: string): Promise<Media | null> {
  return new Promise((resolve) => {
    const done = window.setTimeout(() => resolve(null), 4000);
    if (mime.startsWith('image/')) {
      const img = new Image();
      img.onload = () => { window.clearTimeout(done); resolve(img.naturalWidth ? { kind: 'image', width: img.naturalWidth, height: img.naturalHeight } : null); };
      img.onerror = () => { window.clearTimeout(done); resolve(null); };
      img.src = dataUrl;
    } else if (mime.startsWith('video/')) {
      const video = document.createElement('video');
      video.preload = 'metadata'; video.muted = true;
      video.onloadedmetadata = () => { window.clearTimeout(done); resolve(video.videoWidth ? { kind: 'video', width: video.videoWidth, height: video.videoHeight, seconds: Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : undefined } : null); };
      video.onerror = () => { window.clearTimeout(done); resolve(null); };
      video.src = dataUrl;
    } else { window.clearTimeout(done); resolve(null); }
  });
}

/** Step 3, the ad: its file, a name, and what helps the check and the results. */
export function AdStep({ file, media, onFile, onSample, draftFile, keepsFile, title, onTitle, copy, onCopy, landingUrl, onLandingUrl, qrOnScreen, onQrOnScreen, anyPrinted, anyDigital, slots, problems, fit }: {
  file: AdFile | null; media: Media | null; onFile: (file: File | undefined) => void; onSample: () => void;
  /** The file's name from a booking picked up again: files aren't kept. */ draftFile: string;
  /** Fixing a refused ad: its own file stays unless a new one is added. */ keepsFile: boolean;
  title: string; onTitle: (title: string) => void; copy: string; onCopy: (copy: string) => void; landingUrl: string; onLandingUrl: (url: string) => void; qrOnScreen: boolean; onQrOnScreen: (on: boolean) => void;
  anyPrinted: boolean; anyDigital: boolean; /** The ad slot's seconds on each picked digital screen. */ slots: number[]; problems: AdProblems;
  fit: { groups: ShapeGroup[]; made: MadeVersion[]; fits: Record<string, FitMode>; onChange: (key: string, mode: FitMode) => void; problem: string };
}) {
  const uid = useId();
  const [over, setOver] = useState(false);
  const [more, setMore] = useState(Boolean(copy.trim() || landingUrl.trim()));
  const shortest = slots.length ? Math.min(...slots) : null;
  const differ = slots.some((n) => n !== shortest);
  return <section className="max-w-[680px] space-y-6">
    <h2 className={h2Class}>{t('Add your ad')}</h2>
    <div className="space-y-3">
      {/* The picked file shows as itself, so it's clear the right one was added. */}
      {file && <div className="flex flex-col gap-3 sm:flex-row sm:items-center" data-testid="ad-file-preview">
        {file.dataUrl.startsWith('data:video/')
          ? <video src={file.dataUrl} muted playsInline controls className="h-44 w-full rounded-lg bg-black object-contain sm:w-72" />
          : <img src={file.dataUrl} alt={t('Your ad')} className="h-44 w-full rounded-lg bg-black object-contain sm:w-72" />}
        <div className="min-w-0 flex-1 text-[15px]">
          <div className="break-words font-semibold"><bdi>{file.name}</bdi></div>
          {media && <div className="text-muted-foreground"><bdi>{`${media.width}×${media.height}`}</bdi>{media.seconds ? `, ${tf('{n} sec', { n: media.seconds })}` : ''}</div>}
        </div>
      </div>}
      <label className={`flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-center text-[15px] text-muted-foreground transition-colors focus-within:border-solid focus-within:border-ring focus-within:ring-2 focus-within:ring-ring hover:border-primary hover:bg-muted/50 ${problems.file ? 'border-destructive' : over ? 'border-solid border-primary bg-muted' : 'border-foreground/40'} ${file ? 'p-3' : 'px-4 py-8'}`}
        onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => { event.preventDefault(); setOver(false); onFile(event.dataTransfer.files?.[0]); }}>
        <span className="inline-flex items-center gap-2 text-[16px] font-semibold text-foreground"><Upload size={20} aria-hidden="true" />{file ? t('Choose a different file') : anyPrinted ? t('Choose a picture') : t('Choose a picture or video')}</span>
        {file ? null : draftFile && !keepsFile ? <span data-testid="draft-file-again">{tf('Add the file again: {name}. Files aren\'t kept while you book.', { name: draftFile })}</span> : keepsFile ? <span data-testid="fix-keeps-file">{t("Keeping the refused ad's file. Add a new file to replace it.")}</span> : <span>{anyPrinted ? t('PNG, JPEG or WebP picture, up to 8 MB. Printed billboards need a picture.') : t('PNG, JPEG or WebP picture, or MP4 or WebM video, up to 8 MB')}</span>}
        <input type="file" id={`${uid}-file`} accept={(anyPrinted ? PICTURES : [...PICTURES, ...VIDEOS]).join(',')} className="sr-only" aria-invalid={problems.file ? true : undefined} aria-describedby={problems.file ? `${uid}-file-problem` : undefined}
          onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = ''; }} data-testid="input-ad-file" />
      </label>
      <Problem id={`${uid}-file-problem`} text={problems.file ?? ''} />
      {!file && !keepsFile && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {isSandboxBuild && <button type="button" className={quiet} onClick={onSample} data-testid="button-sample-ad">{t('No file ready? Use a sample ad')}</button>}
        <Link href="/studio" className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent underline-offset-4 hover:underline" data-testid="link-ad-maker">{t('Make one in the Ad maker')}</Link>
      </div>}
      {anyDigital && !anyPrinted && <details className="group text-[14px] text-muted-foreground" data-testid="video-requirements">
        <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-[15px] font-medium text-foreground [&::-webkit-details-marker]:hidden">{t('What videos can I use?')} <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden /></summary>
        <div className="space-y-1">
          <p>{shortest === null
            ? t("Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and no longer than each screen's slot. Screens play them without sound.")
            : differ
            ? tf("Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and no longer than each screen's slot, {n} seconds on the shortest. Screens play them without sound.", { n: shortest })
            : tf('Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and {n} seconds or shorter, the slot on these screens. Screens play them without sound.', { n: shortest })}</p>
          <p>{t('A 15 second 1080p H.264 video at about 4 Mbps is under 8 MB.')}</p>
        </div>
      </details>}
    </div>
    {fit.groups.length > 0 && <FitToScreens {...fit} />}
    {media?.kind === 'video' && anyDigital && <p className="text-[14px] text-muted-foreground" data-testid="resize-video-note">{t('Videos are sent as they are. Automatic resizing works on pictures.')}</p>}
    <div className="grid gap-4">
      <div><label htmlFor={`${uid}-name`} className={label}>{t('Name')}</label>
        <input id={`${uid}-name`} className={`${field} ${problems.title ? 'border-destructive' : ''}`} value={title} onChange={(e) => onTitle(e.target.value)} maxLength={120} aria-invalid={problems.title ? true : undefined} aria-describedby={problems.title ? `${uid}-name-problem` : undefined} data-testid="input-ad-title" />
        {problems.title && <p id={`${uid}-name-problem`} role="alert" className="mt-1.5 text-[15px] text-destructive">{problems.title}</p>}</div>
    </div>
    {/* Neither is needed to go on, so they wait behind one row that says what they bring. */}
    <details className="group border-y border-border" open={more} onToggle={(event) => setMore(event.currentTarget.open)} data-testid="ad-extras">
      <summary className="flex min-h-[68px] cursor-pointer list-none items-center justify-between gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0"><span className="block text-[16px] font-semibold">{t('Words and website (optional)')}</span><span className="block text-[15px] leading-6 text-muted-foreground">{t('The words help the check. A website gives each screen its own QR code.')}</span></span>
        <ChevronDown size={18} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="grid gap-4 pb-4 pt-1">
      <div><label htmlFor={`${uid}-words`} className={label}>{t('Words on the ad (helps the check)')}</label>
        <textarea id={`${uid}-words`} className={field} rows={2} value={copy} onChange={(e) => onCopy(e.target.value)} maxLength={600} placeholder={t('e.g. Winter sale, 30% off at Northstar')} aria-describedby={`${uid}-words-hint`} />
        <p id={`${uid}-words-hint`} className="mt-1 text-[14px] text-muted-foreground">{t('Ads here usually need Arabic text too.')}</p></div>
      <div data-testid="landing-url">
        <label htmlFor={`${uid}-landing-url`} className={label}>{t('Your website (optional)')}</label>
        <input id={`${uid}-landing-url`} className={field} inputMode="url" value={landingUrl} onChange={(e) => onLandingUrl(e.target.value)} maxLength={500} placeholder={t('e.g. https://northstar.example/winter')} aria-describedby={`${uid}-landing-hint`} data-testid="input-landing-url" />
        <p id={`${uid}-landing-hint`} className="mt-1 text-[14px] text-muted-foreground">{t('Each screen gets its own QR code and short link to this page, so you can see which screens bring visits.')}{anyPrinted ? ` ${t('Owners print it on your poster.')}` : ''}</p>
        {landingUrl.trim() && anyDigital && <label className="mt-2 flex min-h-[44px] items-center gap-2 text-[15px]"><input type="checkbox" className="h-5 w-5 shrink-0" checked={qrOnScreen} onChange={(e) => onQrOnScreen(e.target.checked)} data-testid="check-qr-on-screen" /> {t('Show the QR code in the corner of digital screens')}</label>}
      </div>
      </div>
    </details>
  </section>;
}

const FIT_MODES = [['fill', 'Fit'], ['crop', 'Crop'], ['off', 'Off']] as const;

/** One row per screen shape the picture doesn't fit, with a preview of the version made for it. */
function FitToScreens({ groups, made, fits, onChange, problem }: { groups: ShapeGroup[]; made: MadeVersion[]; fits: Record<string, FitMode>; onChange: (key: string, mode: FitMode) => void; problem: string }) {
  return <div className="space-y-3 border-t border-border pt-4" data-testid="fit-to-screens">
    <div>
      <h3 className="text-[15px] font-semibold">{t('Fit to each screen')}</h3>
      <p className="mt-0.5 text-[15px] text-muted-foreground">{t('Some screens have another shape. Fit keeps your whole ad on a soft background, Crop fills the screen and trims the edges.')}</p>
    </div>
    <ul className="divide-y divide-border">
      {groups.map((group) => {
        const mode = fits[group.key] ?? 'fill';
        const version = made.find((v) => v.key === group.key);
        const box = group.width >= group.height ? { width: 168, height: Math.round(168 * group.height / group.width) } : { width: Math.round(120 * group.width / group.height), height: 120 };
        const shape = t(shapeWord(group));
        return <li key={group.key} className="flex flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:gap-4" data-testid={`fit-group-${group.key}`}>
          <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted" style={{ width: box.width, height: box.height }}>
            {mode !== 'off' && version ? <img src={version.dataUrl} alt={tf('Your ad shaped for {shape} screens', { shape: shape.toLowerCase() })} className="h-full w-full object-contain" /> : <span className="px-2 text-center text-[14px] text-muted-foreground">{mode === 'off' ? t('Sent as it is') : '…'}</span>}
          </div>
          <div className="w-full min-w-0 flex-1 text-[15px]">
            <div className="font-semibold">{shape}{listSep()}<bdi>{version && mode !== 'off' ? `${version.width}×${version.height}` : `${group.width}×${group.height}`}</bdi></div>
            <div className="text-muted-foreground">{placeList(group.screens.slice(0, 3).map((s) => placeName(s.name, (s as { nameAr?: string | null }).nameAr)))}{group.screens.length > 3 ? ` ${tf('and {n} more', { n: group.screens.length - 3 })}` : ''}</div>
            <div className="mt-2"><Segmented wide name={tf('How to fit {shape} screens', { shape: shape.toLowerCase() })} value={mode} options={FIT_MODES.map(([value, text]) => [value, t(text)] as const)} onChange={(next) => onChange(group.key, next)} testId={`fit-${group.key}`} /></div>
          </div>
        </li>;
      })}
    </ul>
    <Problem text={problem} />
  </div>;
}
