import { Bookmark } from 'lucide-react';
import { toggleSaved, useSavedScreens } from '@/lib/saved-screens';
import { t, tf } from '@/lib/site-lang';

/** The bookmark on a screen's card. What it marks stays in this browser. */
export function SaveScreen({ id, name }: { id: string; name: string }) {
  const on = useSavedScreens().includes(id);
  return <button type="button" className="sfc-save" aria-pressed={on} aria-label={tf('Save {name} on this device', { name })} title={on ? t('Saved on this device') : t('Save on this device')}
    onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleSaved(id); }} data-testid={`save-${id}`}>
    <Bookmark size={20} fill={on ? 'currentColor' : 'none'} aria-hidden />
  </button>;
}

/** Shows only the saved screens. Away until something is saved; it stays while it is on, so it can be switched off again. */
export function SavedToggle({ count, on, onChange }: { count: number; on: boolean; onChange: (on: boolean) => void }) {
  if (!count && !on) return null;
  return <button type="button" className="sf-chip" aria-pressed={on} onClick={() => onChange(!on)} title={t('Saved on this device')} data-testid="toggle-saved">
    <Bookmark size={16} fill={on ? 'currentColor' : 'none'} aria-hidden /> {t('Saved screens')} <small>{count}</small>
  </button>;
}
