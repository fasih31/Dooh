import { useId, useState } from 'react';
import { LocateFixed, MapPin, X } from 'lucide-react';
import { readPin } from '@/lib/map-pin';
import { field, label, quiet } from '@/components/app-ui';
import { t } from '@/lib/site-lang';

export type Pin = { latitude: number; longitude: number };

/** The screen's place on the map: one press when standing at it, or a pasted Google Maps link or coordinates. */
export function PinField({ value, onChange, needed, testId }: { value: Pin | null; onChange: (pin: Pin | null) => void; /** Outside the UAE a screen can't be listed without one. */ needed?: boolean; testId: string }) {
  const uid = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const take = (pasted: string) => {
    setText(pasted); setProblem('');
    const read = readPin(pasted);
    if (read.ok) { onChange({ latitude: read.latitude, longitude: read.longitude }); setText(''); }
    else if (read.why === 'short') setProblem(t("A short link can't be read here. Open it, then copy the long address from your browser, or paste the coordinates."));
    else if (read.why === 'unreadable' && pasted.length > 12) setProblem(t('No place found in that. Paste a Google Maps link, or coordinates such as 25.0805, 55.1403.'));
  };
  const here = () => {
    setProblem('');
    if (!('geolocation' in navigator)) { setProblem(t("This device can't share its location. Paste a Google Maps link instead.")); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => { setBusy(false); onChange({ latitude: Math.round(position.coords.latitude * 1e6) / 1e6, longitude: Math.round(position.coords.longitude * 1e6) / 1e6 }); },
      () => { setBusy(false); setProblem(t('Your location could not be read. Allow it in the browser, or paste a Google Maps link.')); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };
  return <div data-testid={testId}>
    <label className={label} htmlFor={`${uid}-pin`}>{needed ? t('Where it is on the map') : t('Where it is on the map (optional)')}</label>
    {value ? <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 text-[15px]">
      <span className="inline-flex items-center gap-2"><MapPin size={15} className="text-emerald-600" aria-hidden /> {t('Pin set:')} <a href={`https://www.google.com/maps/search/?api=1&query=${value.latitude},${value.longitude}`} target="_blank" rel="noopener noreferrer" dir="ltr" className="font-medium text-primary underline-offset-2 hover:underline" title={t('Check it on Google Maps')}>{value.latitude}, {value.longitude}</a></span>
      <button type="button" className="inline-flex min-h-[44px] items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => onChange(null)} aria-label={t('Clear the pin')}><X size={14} /> {t('Change')}</button>
    </div> : <div className="flex flex-col gap-2 sm:flex-row">
      <input id={`${uid}-pin`} className={field} dir="auto" value={text} placeholder={t('Paste a Google Maps link or coordinates')} onChange={(e) => take(e.target.value)} data-testid={`${testId}-input`} />
      <button type="button" className={`${quiet} shrink-0`} disabled={busy} onClick={here} data-testid={`${testId}-here`}><LocateFixed size={15} /> {busy ? t('Finding you…') : t('Use my location')}</button>
    </div>}
    {!value && <p className="mt-1 text-[14px] text-muted-foreground">{t('Use my location works when you are standing at the screen.')}</p>}
    {problem && <p role="alert" className="mt-1 text-[15px] text-destructive">{problem}</p>}
  </div>;
}
