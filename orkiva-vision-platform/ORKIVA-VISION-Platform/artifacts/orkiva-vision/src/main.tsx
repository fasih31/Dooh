import '@fontsource-variable/inter';
import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { initializePwa } from '@/lib/pwa';
import { apiOrigin } from '@/lib/api-url';
import { setBaseUrl } from '@workspace/api-client-react';
import { installWakeRetry, warmApi } from '@/lib/wake-retry';
import { WakeNotice } from '@/components/wake-notice';
import { appLang, isArabicPath, loadAppArabic, setAppLang, siteLang } from '@/lib/site-lang';
import { loadCountries } from '@/lib/countries';

import './index.css';

const storedTheme = window.localStorage.getItem('orkiva-theme');
document.documentElement.classList.toggle('dark', storedTheme === 'dark');
setBaseUrl(apiOrigin || null);
installWakeRetry();
warmApi();
// Countries, cities and areas as the ORKIVA Super Admin set them; the built-in ones are used until they arrive.
void loadCountries();
initializePwa();

// The screen player: /ar/screen-player opens it in Arabic, and a screen with no choice yet follows its own language.
if (window.location.pathname === '/ar/screen-player') {
  setAppLang('ar');
  window.history.replaceState(null, '', `/screen-player${window.location.search}`);
} else if (window.location.pathname === '/screen-player' && !window.localStorage.getItem('orkiva-language') && /^ar\b/i.test(navigator.language)) {
  setAppLang('ar');
}

// Someone who picked Arabic inside the app gets it from the first paint.
// That holds on an English public address too: a signed-in brand sent on from /marketplace lands in the app in Arabic.
const arabicApp = (siteLang() === 'ar' && !isArabicPath(window.location.pathname)) || appLang() === 'ar';
if (siteLang() === 'ar') { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }
void (arabicApp ? loadAppArabic().catch(() => undefined) : Promise.resolve()).then(() => createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
    <WakeNotice />
  </ErrorBoundary>,
));
