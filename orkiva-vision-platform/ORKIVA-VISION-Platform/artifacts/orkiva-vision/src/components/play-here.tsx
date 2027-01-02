import { Play } from 'lucide-react';
import { handPlayerKey } from '@/lib/player-handoff';
import { t, tf } from '@/lib/site-lang';
import { primary } from '@/components/app-ui';

/** Play on this device, or the address to open on a screen somewhere else. See lib/player-handoff. */
export function PlayHereButton({ deviceKey, testId = 'play-here' }: { deviceKey: string; testId?: string }) {
  // The player is a page of its own, with its own start (main.tsx), so it is opened as a new page and not inside the app.
  return <button type="button" className={primary} onClick={() => { handPlayerKey(deviceKey); window.location.assign('/screen-player'); }} data-testid={testId}>
    <Play size={16} aria-hidden="true" />{t('Play on this device')}</button>;
}

/** Where to type the key when the screen is another device. */
export function PlayElsewhereNote() {
  const address = typeof window === 'undefined' ? '/screen-player' : `${window.location.host}/screen-player`;
  return <p className="text-[14px] leading-6 text-muted-foreground" data-testid="play-elsewhere">{tf('Is the screen somewhere else? Copy the key, open {address} on it and paste the key there.', { address })}</p>;
}
