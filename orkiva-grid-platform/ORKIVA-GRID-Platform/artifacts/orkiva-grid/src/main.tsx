import '@fontsource-variable/inter';
import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { initializePwa } from '@/lib/pwa';
import { apiOrigin } from '@/lib/api-url';
import { setBaseUrl } from '@workspace/api-client-react';
import { installWakeRetry, warmApi } from '@/lib/wake-retry';
import { WakeNotice } from '@/components/wake-notice';
import { isArabicPath, loadAppArabic, siteLang } from '@/lib/site-lang';

import './index.css';

const storedTheme = window.localStorage.getItem('orkiva-theme');
document.documentElement.classList.toggle('dark', storedTheme === 'dark');
setBaseUrl(apiOrigin || null);
installWakeRetry();
warmApi();
initializePwa();

// Someone who picked Arabic inside the app gets it from the first paint.
const arabicApp = siteLang() === 'ar' && !isArabicPath(window.location.pathname);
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
