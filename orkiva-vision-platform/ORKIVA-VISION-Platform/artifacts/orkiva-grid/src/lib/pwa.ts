export type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> };

let installPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

export function initializePwa() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(error => console.warn('ORKIVA service worker registration failed', error)));
  window.addEventListener('beforeinstallprompt', event => {
    // Let the browser show its native install UI when no custom install
    // control is mounted. Authenticated/mobile surfaces subscribe and take
    // over the prompt deliberately.
    if (listeners.size > 0) event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    listeners.forEach(listener => listener());
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; listeners.forEach(listener => listener()); });
}

export function canInstallPwa() { return Boolean(installPrompt); }
export function isStandalonePwa() { return window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone)); }
export function subscribePwa(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); }
export async function installPwa() {
  if (!installPrompt) return 'unavailable' as const;
  await installPrompt.prompt();
  const choice = await installPrompt.userChoice;
  if (choice.outcome === 'accepted') installPrompt = null;
  listeners.forEach(listener => listener());
  return choice.outcome;
}
