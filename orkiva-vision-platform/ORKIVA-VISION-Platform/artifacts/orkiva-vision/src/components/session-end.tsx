import { useEffect, useState } from 'react';
import { AppDialog } from '@/components/app-dialog';
import { quiet } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { apiUrl } from '@/lib/api-url';
import { loadDraft } from '@/lib/drafts';
import { t, tf } from '@/lib/site-lang';
import { ENDED_EVENT } from '@/lib/wake-retry';
import { getStoredSessionToken, useWorkspace } from '@/lib/workspace-context';

/** How long before the end the person is told: time enough to finish a sentence and send. */
const WARN_MS = 2 * 60_000;

/** Asks the server itself, so a clock that runs fast on this device never tells anyone their session has ended. */
async function reallyEnded(): Promise<boolean> {
  const token = getStoredSessionToken();
  if (!token) return true;
  try { return (await fetch(apiUrl('/api/auth/session'), { headers: { authorization: `Bearer ${token}` } })).status === 401; } catch { return false; }
}

/**
 * Two minutes before the session ends, a window says so, with the time left and a way to sign in again and come back
 * to the same page. The same window opens when the server turns a request away because the session is over.
 */
export function SessionEnd() {
  const { session, signInAgain } = useWorkspace();
  const [left, setLeft] = useState<number | null>(null);
  const [ended, setEnded] = useState(false);
  const [later, setLater] = useState(false);
  const exp = session ? session.exp * 1000 : 0;

  useEffect(() => {
    setLeft(null); setEnded(false); setLater(false);
    // Already past on a session the server has just accepted: this device's clock is ahead, so it can't be used here.
    if (!exp || exp <= Date.now()) return;
    let live = true;
    let timer = 0;
    const tick = () => {
      const ms = exp - Date.now();
      if (ms <= 0) { setLeft(0); void reallyEnded().then((yes) => { if (live && yes) setEnded(true); }); return; }
      if (ms <= WARN_MS) setLeft(ms);
      // Long waits are cut up, since a laptop that slept would otherwise wake with an old timer.
      timer = window.setTimeout(tick, ms <= WARN_MS ? 1_000 : Math.min(ms - WARN_MS, 30_000));
    };
    tick();
    return () => { live = false; window.clearTimeout(timer); };
  }, [exp]);

  useEffect(() => {
    let live = true;
    const onEnded = () => { void reallyEnded().then((yes) => { if (live && yes) setEnded(true); }); };
    window.addEventListener(ENDED_EVENT, onEnded);
    return () => { live = false; window.removeEventListener(ENDED_EVENT, onEnded); };
  }, []);

  const warn = left !== null && left > 0 && !later;
  if (!session || (!ended && !warn)) return null;
  const draft = Boolean(loadDraft('booking', session.sub));
  const seconds = Math.max(0, Math.ceil((left ?? 0) / 1000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <AppDialog alert testId="session-end" onClose={ended ? undefined : () => setLater(true)}
    title={ended ? t('Your session has ended') : t('Your session ends soon')}
    line={ended ? t('Sign in again to carry on from this page.') : t('Finish what you are doing, or sign in again now and come back to this page.')}>
    {/* The time changes every second, so it isn't read out each time: the window says "two minutes" once. */}
    {!ended && <p className="mt-4 text-[16px]"><span className="sr-only">{t('About two minutes left.')}</span><span aria-hidden="true">{tf('Time left: {time}', { time: clock })}</span></p>}
    {draft && <p className="mt-4 rounded-lg bg-muted/60 p-3 text-[15px] leading-6">{t('What you typed in the booking form is kept. A chosen file has to be added again.')}</p>}
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <button type="button" className={mainButton} onClick={signInAgain} data-testid="button-sign-in-again">{t('Sign in again')}</button>
      {!ended && <button type="button" className={quiet} onClick={() => setLater(true)}>{t('Keep working')}</button>}
    </div>
  </AppDialog>;
}
