import { useState } from 'react';
import { Camera, Check, Loader2, Sparkles, X } from 'lucide-react';
import { draftScreenPassport, fileToImagePayload, type ImagePayload, type PassportResponse } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from './ai-trace-badge';

export type PassportFields = { name?: string; venue?: string; location?: string; category?: string; orientation?: string; resolution?: string; operatingHours?: string; floor?: number };

const FIELD_LABEL: Record<string, string> = { name: 'Name', venue: 'Venue', location: 'Area', category: 'Type', orientation: 'Orientation', resolution: 'Resolution', operatingHours: 'Hours', widthM: 'Width (m)', heightM: 'Height (m)', viewingDistanceM: 'Viewing distance (m)', dwellSeconds: 'Time people look (s)', footfall: 'Daily footfall', photos: 'Photos' };

/** Feature 4: photos and notes in, a draft Screen Passport, a suggested floor price and packages for unsold hours out. */
export function ScreenPassportAssistant({ onApply }: { onApply: (fields: PassportFields) => void }) {
  const [photos, setPhotos] = useState<ImagePayload[]>([]);
  const [notes, setNotes] = useState('');
  const [footfall, setFootfall] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PassportResponse | null>(null);
  const [applied, setApplied] = useState(false);

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setError('');
    try {
      const next = await Promise.all([...files].slice(0, 4 - photos.length).map((file) => fileToImagePayload(file)));
      setPhotos([...photos, ...next].slice(0, 4));
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'A photo could not be read'); }
  };

  const run = async () => {
    setBusy(true); setError(''); setApplied(false);
    try { setResult(await draftScreenPassport({ photos, notes, footfall: footfall ? Number(footfall.replace(/[^0-9]/g, '')) : undefined })); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The passport could not be drafted'); }
    finally { setBusy(false); }
  };

  const apply = () => {
    if (!result) return;
    const value = (key: string) => (typeof result.passport[key] === 'string' && result.passport[key] ? String(result.passport[key]) : undefined);
    onApply({ name: value('name'), venue: value('venue'), location: value('location'), category: value('category'), orientation: value('orientation'), resolution: value('resolution'), operatingHours: value('operatingHours'), floor: result.floorPrice?.suggestedCpm });
    setApplied(true);
  };

  return <section className="mb-5 rounded-xl border border-primary/25 bg-accent/10 p-5 shadow-sm" data-testid="screen-passport-assistant">
    <div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"><Sparkles size={17} /></div><div><div className="text-[14px] font-extrabold">Start from photos</div><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Add up to four photos of the screen and its surroundings, plus anything you know. ORKIVA drafts the listing and suggests a floor price from similar verified screens. You check every field and set the final price.</p></div></div>
    <div className="mt-4 flex flex-wrap gap-2">
      {photos.map((photo, index) => <div key={index} className="relative h-16 w-24 overflow-hidden rounded-md border border-border"><img src={`data:${photo.mediaType};base64,${photo.data}`} alt={`Screen photo ${index + 1}`} className="h-full w-full object-cover" /><button onClick={() => setPhotos(photos.filter((_, other) => other !== index))} aria-label="Remove photo" className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white"><X size={11} /></button></div>)}
      {photos.length < 4 && <label className="flex h-16 w-24 cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-border text-[9px] text-muted-foreground"><Camera size={15} />Add photo<input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(event) => void addPhotos(event.target.files)} /></label>}
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-[1fr_200px]">
      <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1500} dir="auto" placeholder="For example: 55-inch portrait screen at the main entrance of Circle Mall, JVC, open 10:00 to 22:00." className="field min-h-20" />
      <div><label className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">Daily footfall, if you know it</label><input value={footfall} onChange={(event) => setFootfall(event.target.value)} inputMode="numeric" className="field" /></div>
    </div>
    <div className="mt-3 flex justify-end"><button onClick={() => void run()} disabled={busy || (!photos.length && notes.trim().length < 10)} data-testid="button-draft-passport" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />}Draft the listing</button></div>
    <ErrorNote message={error} />
    {result && <div className="mt-5 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-[12px] font-bold">Listing {result.completeness.percent}% complete</div><AiTraceBadge trace={result.ai} /></div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(FIELD_LABEL).map(([key, text]) => { const value = result.passport[key]; const source = key === 'photos' ? (photos.length ? 'owner' : 'missing') : result.fieldSources[key] ?? 'missing'; return <div key={key} className="rounded-lg border border-border bg-card p-2.5"><div className="flex items-center justify-between font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground"><span>{text}</span><span className={source === 'ai' ? 'text-primary' : source === 'missing' ? 'text-amber-600' : ''}>{source === 'ai' ? 'from photos' : source === 'notes' ? 'from your notes' : source === 'owner' ? 'from you' : 'missing'}</span></div><div className="mt-1 text-[11px] font-bold" dir="auto">{Array.isArray(value) ? `${value.length} added` : value === null || value === '' || value === undefined ? '—' : String(value)}</div></div>; })}</div>
      {result.questionsForOwner.length > 0 && <div className="text-[11px]"><div className="font-bold">Please confirm</div><ul className="mt-1 list-disc pl-5">{result.questionsForOwner.map((question) => <li key={question}>{question}</li>)}</ul></div>}
      {result.observations.length > 0 && <div className="text-[10px] text-muted-foreground">Seen in the photos: {result.observations.join(' ')}</div>}
      {result.floorPrice ? <div className="rounded-lg border border-border bg-card p-4">
        <div className="text-[12px] font-bold">Suggested floor: AED {result.floorPrice.suggestedCpm} CPM <span className="font-normal text-muted-foreground">(similar screens charge AED {result.floorPrice.rangeLow} to {result.floorPrice.rangeHigh})</span></div>
        <div className="mt-1 text-[10px] text-muted-foreground">Compared with {result.floorPrice.comparables.length} verified screens, {result.floorPrice.basis}. {result.floorPrice.adjustments.join(' ')}</div>
        {result.packages.length > 0 && <div className="mt-3 grid gap-2 md:grid-cols-3">{result.packages.map((item) => <div key={item.id} className="rounded-md bg-secondary/50 p-2.5 text-[10px]"><div className="font-bold">{item.label}: AED {item.cpm}</div><div className="text-muted-foreground">{item.days}, {item.hours}. {item.note}</div></div>)}</div>}
      </div> : <p className="text-[10px] text-muted-foreground">Add the type, area and daily footfall to get a floor price suggestion.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-[10px] text-muted-foreground">{result.nextSteps}</p><button onClick={apply} data-testid="button-apply-passport" className="inline-flex items-center gap-2 rounded-lg border border-primary/40 px-3.5 py-2 text-[11px] font-bold text-primary">{applied ? <Check size={13} /> : null}{applied ? 'Copied into the form' : 'Copy into the form below'}</button></div>
    </div>}
  </section>;
}
