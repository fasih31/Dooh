import { useState, type ReactNode } from 'react';
import { addScreenMedia, removeScreenMedia, type ListingRow } from '@/lib/market-client';
import { apiUrl } from '@/lib/api-url';
import { field, label, Problem, quiet } from '@/components/app-ui';
import { builtInArabic } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/** Small parts the screen editor and "Add a screen" share. */

export const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));
/** A translated sentence with one link or button in it, standing where {slot} is. */
export const withNode = (text: string, node: ReactNode) => { const [before, after = ''] = text.split('{slot}'); return <>{before}{node}{after}</>; };

export type ArabicNamesValue = { nameAr: string; areaAr: string; venueAr: string };
export const emptyArabic = (): ArabicNamesValue => ({ nameAr: '', areaAr: '', venueAr: '' });

/** The three optional Arabic fields an owner fills for a screen. Arabic pages show them instead of the English. */
export function ArabicNameFields({ value, onChange, area, testId }: { value: ArabicNamesValue; onChange: (next: ArabicNamesValue) => void; area: string; testId: string }) {
  const areaHint = builtInArabic(area);
  const set = (patch: Partial<ArabicNamesValue>) => onChange({ ...value, ...patch });
  return <div data-testid={testId}>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label><span className={label}>{t('Arabic name')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} value={value.nameAr} onChange={(e) => set({ nameAr: e.target.value })} data-testid={`${testId}-name`} /></label>
      <label><span className={label}>{t('Arabic area')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} placeholder={areaHint ?? ''} value={value.areaAr} onChange={(e) => set({ areaAr: e.target.value })} data-testid={`${testId}-area`} /></label>
      <label><span className={label}>{t('Arabic address or venue')}</span><input className={field} dir="rtl" lang="ar" maxLength={120} value={value.venueAr} onChange={(e) => set({ venueAr: e.target.value })} data-testid={`${testId}-venue`} /></label>
    </div>
    <p className="mt-1 text-[13px] text-muted-foreground">{t('Optional. Arabic pages show these instead of the English. Leave a field empty to keep the English.')}</p>
    {areaHint && !value.areaAr.trim() && <p className="mt-1 text-[13px] text-muted-foreground">{withNode(t('Empty area uses ours: {slot}'), <span dir="rtl" lang="ar" className="font-medium text-foreground">{areaHint}</span>)}</p>}
  </div>;
}

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error(t("Couldn't read that file")));
  reader.readAsDataURL(file);
});

/** Photos and a short video of the screen. Brands see them on the marketplace before they book. */
export function ScreenPhotos({ row, onSaved }: { row: ListingRow; onSaved: () => void }) {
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
  return <div className="space-y-4" data-testid={`media-${row.screenId}`}>
    <p className="text-[15px] text-muted-foreground">{t('Brands see these on the marketplace. Show the screen in its place, in daylight if you can.')}</p>
    {(photos.length > 0 || row.videoUrl) && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {photos.map((url, i) => <figure key={url} className="overflow-hidden rounded-lg bg-muted/50">
        <img src={apiUrl(url)} alt={tf('Photo {n} of {name}', { name: row.name, n: i + 1 })} className="aspect-[16/10] w-full object-cover" loading="lazy" />
        <button type="button" className="flex min-h-[44px] w-full items-center justify-center text-[15px] text-muted-foreground hover:text-destructive" onClick={() => void drop(url)} disabled={Boolean(busy)} aria-label={tf('Remove photo {n}', { n: i + 1 })}>{t('Remove')}</button>
      </figure>)}
      {row.videoUrl && <figure className="overflow-hidden rounded-lg bg-muted/50">
        <video src={apiUrl(row.videoUrl)} className="aspect-[16/10] w-full object-cover" muted playsInline controls preload="metadata" aria-label={tf('Video of {name}', { name: row.name })} />
        <button type="button" className="flex min-h-[44px] w-full items-center justify-center text-[15px] text-muted-foreground hover:text-destructive" onClick={() => void drop(row.videoUrl!)} disabled={Boolean(busy)} aria-label={t('Remove the video')}>{t('Remove')}</button>
      </figure>}
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      {photos.length < 4 && <label className={`${quiet} cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>{t('Add a photo')}<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(e) => { void add('photo', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-photo-${row.screenId}`} /></label>}
      <label className={`${quiet} cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>{row.videoUrl ? t('Replace the video') : t('Add a video')}<input type="file" className="sr-only" accept="video/mp4,video/webm" disabled={Boolean(busy)} onChange={(e) => { void add('video', e.target.files?.[0]); e.target.value = ''; }} data-testid={`add-video-${row.screenId}`} /></label>
    </div>
    <p className="text-[13px] text-muted-foreground">{tf('{n} of 4 photos', { n: photos.length })}. {t('Photos: JPEG, PNG or WebP, under 3 MB each. Video: MP4 or WebM, under 8 MB.')}</p>
    {busy && <p className="text-[13px] text-muted-foreground" role="status">{busy}</p>}
    <Problem text={problem} />
  </div>;
}
