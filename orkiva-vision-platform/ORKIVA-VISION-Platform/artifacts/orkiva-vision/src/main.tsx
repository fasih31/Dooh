import '@fontsource-variable/inter';
import './index.css';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { ErrorBoundary } from '@/components/error-boundary';
import { initializePwa } from '@/lib/pwa';
import { installWakeRetry, warmApi } from '@/lib/wake-retry';
import { WakeNotice } from '@/components/wake-notice';
import { appLang, isArabicPath, loadAppArabic, loadSiteArabic, setAppLang, siteLang } from '@/lib/site-lang';

const storedTheme = window.localStorage.getItem('orkiva-theme');
document.documentElement.classList.toggle('dark', storedTheme === 'dark');
installWakeRetry();
initializePwa();

// After a new version goes out, a page left open can ask for a part that no longer exists: load the new version once.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(window.sessionStorage.getItem('orkiva-reloaded') ?? 0);
    if (Date.now() - last < 60_000) return;
    window.sessionStorage.setItem('orkiva-reloaded', String(Date.now()));
  } catch { return; /* private mode: the page says it didn't open instead */ }
  event.preventDefault();
  window.location.reload();
});

function draw(page: ReactNode) {
  createRoot(document.getElementById('root')!, {
    // Keeps caught errors off reportError(), which would raise the dev overlay.
    onCaughtError: (error, errorInfo) => {
      console.error(error, errorInfo.componentStack);
    },
  }).render(
    <ErrorBoundary>
      {page}
      <WakeNotice />
    </ErrorBoundary>,
  );
}

/** A screen on a wall downloads only its player, never the website or the app. */
async function startPlayer() {
  // /ar/screen-player opens it in Arabic, and a screen with no choice yet follows its own language.
  if (window.location.pathname.startsWith('/ar/')) {
    setAppLang('ar');
    window.history.replaceState(null, '', `/screen-player${window.location.search}`);
  } else if (!window.localStorage.getItem('orkiva-language') && /^ar\b/i.test(navigator.language)) {
    setAppLang('ar');
  }
  const [{ ScreenPlayer }] = await Promise.all([import('@/pages/screen-player'), siteLang() === 'ar' ? loadAppArabic().catch(() => undefined) : undefined]);
  const arabic = siteLang() === 'ar';
  document.documentElement.lang = arabic ? 'ar' : 'en';
  document.documentElement.dir = arabic ? 'rtl' : 'ltr';
  document.title = 'ORKIVA VISION';
  draw(<ScreenPlayer />);
}

async function startSite() {
  // Starts the server early, unless the saved session is about to be checked, which does the same.
  if (!window.sessionStorage.getItem('orkiva-session-token')) warmApi();
  // Countries, cities and areas as the ORKIVA Super Admin set them; the built-in ones are used until they arrive.
  void import('@/lib/countries').then((m) => m.loadCountries()).catch(() => undefined);
  // Someone who picked Arabic inside the app gets it from the first paint. That holds on an English public
  // address too: a signed-in brand sent on from /marketplace lands in the app in Arabic.
  const arabicApp = (siteLang() === 'ar' && !isArabicPath(window.location.pathname)) || appLang() === 'ar';
  const arabicSite = siteLang() === 'ar';
  if (arabicSite) { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }
  const words = (arabicApp ? loadAppArabic() : arabicSite ? loadSiteArabic() : Promise.resolve()).catch(() => undefined);
  // The page's own code starts from the address, while the rest loads. Until a public page can be drawn whole,
  // the version written at build time stays on screen.
  const app = await import('./App');
  await Promise.all([words, app.preloadPage(window.location.pathname)]);
  const App = app.default;
  draw(<App />);
}

void (/^(\/ar)?\/screen-player\/?$/.test(window.location.pathname) ? startPlayer() : startSite());
