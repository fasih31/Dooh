import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { deviceFetch, deviceJson, type ApprovalClaims, type Manifest } from '@/lib/governance-client';
import { fillLiveLine, type LiveValues } from '@/lib/live-line';
import { canVerifyHere, importSigningKey, nextPin, withAnyKey, type Pin, msUntilPlayEnds, playBlockedReason, sha256HexOf, verifyAlertToken, verifyToken, type ScreenAlert } from '@/lib/approval-verify';
import { takePlayerKey } from '@/lib/player-handoff';
import { appLang, setAppLang, t, tf } from '@/lib/site-lang';
import { fmtDateTime, fmtTime } from '@/lib/dates';

/** English or Arabic for the player's own words. The page loads again so every text, and the reading direction, change together. */
function PlayerLanguage({ className = '' }: { className?: string }) {
  const arabic = appLang() === 'ar';
  return <button type="button" onClick={() => { setAppLang(arabic ? 'en' : 'ar'); window.location.reload(); }} lang={arabic ? 'en' : 'ar'}
    className={`min-h-[44px] rounded-lg border border-white/20 px-3 text-[14px] font-semibold text-white/80 hover:text-white ${className}`} data-testid="button-player-language">{arabic ? 'English' : 'العربية'}</button>;
}

/**
 * The screen player. It runs on the screen itself, signed in with the
 * screen's device key, and plays only ads whose regulator approval it can
 * verify on the spot: right signature, right screen, right dates and hours,
 * and the exact file that was approved. Every play is reported to the
 * tamper-evident play record. A Pull from the regulator stops an ad at once.
 */

const PLAYER_VERSION = 'web-1';
const KEY_STORE = 'orkiva.player.deviceKey';
const PIN_STORE = 'orkiva.player.signingKey';
const QUEUE_STORE = 'orkiva.player.playQueue';
const IMAGE_SECONDS = 10;
const VIDEO_MAX_SECONDS = 60;
const SLOT_MIN = 1;
const SLOT_MAX = 300;

/**
 * How long this screen shows the ad, from the signed approval: the slot it was booked for.
 * A picture stays up for the slot and a video is cut at it. Older approvals carry no slot:
 * pictures then show for 10 seconds and videos run up to 60. Mirrors playSecondsFor on the server.
 */
function playSecondsFor(claims: ApprovalClaims, screenId: string, isVideo: boolean): number {
  const slots = (claims as ApprovalClaims & { slotSeconds?: unknown }).slotSeconds;
  const value = slots && typeof slots === 'object' && Object.prototype.hasOwnProperty.call(slots, screenId) ? (slots as Record<string, unknown>)[screenId] : undefined;
  if (typeof value === 'number' && Number.isFinite(value) && value >= SLOT_MIN && value <= SLOT_MAX) return value;
  return isVideo ? VIDEO_MAX_SECONDS : IMAGE_SECONDS;
}

type Playable = { tid: string; title: string; claims: ApprovalClaims; sha256: string; url: string; mime: string; qr?: { link: string; rows: string[] } };

/** Only a well-formed QR code for one of our short links is drawn: square, 21 to 177 modules, ones and zeros. */
function cleanQr(qr: { link: string; rows: string[] } | undefined): Playable['qr'] {
  if (!qr || typeof qr.link !== 'string' || !Array.isArray(qr.rows)) return undefined;
  const size = qr.rows.length;
  if (size < 21 || size > 177 || !/^[\w.-]+(:\d+)?\/go\/[2-9a-km-zA-HJ-NP-Z]{7}$/.test(qr.link)) return undefined;
  return qr.rows.every((row) => typeof row === 'string' && row.length === size && /^[01]+$/.test(row)) ? { link: qr.link, rows: qr.rows } : undefined;
}

/** The ad's QR code in a corner, with its short link under it for people who type. */
function QrCorner({ qr }: { qr: NonNullable<Playable['qr']> }) {
  const size = qr.rows.length + 8;
  const path = qr.rows.flatMap((row, y) => [...row].map((bit, x) => (bit === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return <div className="pointer-events-none absolute right-[2.5vmin] top-[2.5vmin] flex flex-col items-center gap-1 rounded-xl bg-white p-[1vmin] text-black shadow-lg" data-testid="player-qr">
    <svg viewBox={`0 0 ${size} ${size}`} className="h-[18vmin] w-[18vmin]" shapeRendering="crispEdges" role="img" aria-label={tf('QR code for {link}', { link: qr.link })}><rect width={size} height={size} fill="#fff" /><path d={path} fill="#000" /></svg>
    <span className="max-w-[18vmin] truncate font-mono text-[clamp(9px,1.4vmin,16px)] font-semibold">{qr.link}</span>
  </div>;
}
/** How long the state line stays once nobody touches the screen. */
const STATUS_STAYS_MS = 15_000;
/** Someone who tries the player while signed in has this long to go back. Then the sign-in leaves this device, which may hang in public. */
const SIGNED_IN_STAYS_MS = 5 * 60_000;
/** The screen this device belongs to, kept when its key was replaced: only a new key of that same screen is taken. */
const SCREEN_STORE = 'orkiva.player.screen';
const readText = (key: string) => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
type PlayReport = { tid: string; creativeSha256: string; startedAt: string; durationMs: number };

const readJson = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
};

export function ScreenPlayer() {
  const uid = useId();
  const [deviceKey, setDeviceKey] = useState<string | null>(() => localStorage.getItem(KEY_STORE));
  const [pairInput, setPairInput] = useState('');
  const [pairError, setPairError] = useState('');

  const [pairing, setPairing] = useState(false);

  const pair = async (handed?: string) => {
    const key = (handed ?? pairInput).trim();
    setPairError('');
    if (!/^scr-[a-f0-9]{10}\.[A-Za-z0-9_-]{20,}$/.test(key)) return setPairError(t('That does not look like a player key. It starts with scr- and was shown when the screen was added.'));
    const belongs = readText(SCREEN_STORE);
    if (!handed && belongs && key.split('.')[0] !== belongs) return setPairError(t('This key is for another screen. Use the new key of this screen, or sign in on this device and press Play on this device.'));
    setPairing(true);
    try {
      const manifest = await deviceJson<Manifest>(key, '/api/player/manifest');
      localStorage.setItem(KEY_STORE, key);
      localStorage.removeItem(SCREEN_STORE);
      localStorage.setItem(PIN_STORE, JSON.stringify({ kid: manifest.signingKey.kid, x: manifest.signingKey.x } satisfies Pin));
      setDeviceKey(key);
    } catch (problem) {
      setPairError(problem instanceof Error ? t(problem.message) : t('The screen could not be paired'));
    } finally { setPairing(false); }
  };

  // "Play on this device" hands the key over from the page before, so nobody has to copy and paste it.
  // It replaces the key of a screen this device played earlier.
  useEffect(() => {
    const handed = takePlayerKey();
    if (!handed) return;
    setDeviceKey(null);
    setPairInput(handed);
    void pair(handed);
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!deviceKey) {
    return <div className="flex min-h-[100dvh] items-center justify-center bg-black p-5 text-white sm:p-6">
      <div className="w-full max-w-lg space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="text-[13px] font-semibold tracking-[.08em] text-white/60"><span dir="ltr">ORKIVA VISION</span> · {t('Screen player')}</div>
          <PlayerLanguage />
        </div>
        <h1 id={`${uid}-pair`} className="text-[26px] font-extrabold leading-tight">{t('Pair this screen')}</h1>
        <p id={`${uid}-pair-hint`} className="text-[15px] leading-6 text-white/75">{t('Enter the player key you got when the screen was added. The screen keeps it and plays only ads approved for it.')}</p>
        <input aria-labelledby={`${uid}-pair`} aria-describedby={`${uid}-pair-hint`} value={pairInput} onChange={(event) => setPairInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void pair(); }} placeholder={appLang() === 'ar' ? t('Player key') : 'scr-…'} dir="ltr" autoComplete="off" spellCheck={false} data-testid="input-device-key" className="min-h-[48px] w-full rounded-lg border border-white/50 bg-white/5 px-3 py-2.5 font-mono text-[16px] outline-none placeholder:font-sans placeholder:text-white/60 focus:border-white focus-visible:ring-2 focus-visible:ring-white" />
        {pairError && <p role="alert" className="text-[15px] text-red-300">{pairError}</p>}
        <button onClick={() => void pair()} disabled={pairing} data-testid="button-pair" className="min-h-[48px] w-full rounded-lg bg-white px-4 py-2.5 text-[16px] font-bold text-black disabled:opacity-60 sm:w-auto">{pairing ? t('Pairing…') : t('Pair screen')}</button>
      </div>
    </div>;
  }
  return <PairedPlayer key={deviceKey} deviceKey={deviceKey} onUnpair={(replaced) => {
    localStorage.removeItem(KEY_STORE);
    localStorage.removeItem(PIN_STORE);
    if (replaced) localStorage.setItem(SCREEN_STORE, deviceKey.split('.')[0]!);
    setDeviceKey(null);
  }} />;
}

function PairedPlayer({ deviceKey, onUnpair }: { deviceKey: string; onUnpair: (replaced?: boolean) => void }) {
  const [screenName, setScreenName] = useState('');
  const [screenId, setScreenId] = useState(deviceKey.split('.')[0]!);
  const [verifier, setVerifier] = useState<'checking' | 'ok' | 'unsupported'>('checking');
  const [problem, setProblem] = useState('');
  const [playlist, setPlaylist] = useState<Playable[]>([]);
  const [current, setCurrent] = useState<{ item: Playable; run: number } | null>(null);
  const [live, setLive] = useState(false);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [showStatus, setShowStatus] = useState(true);
  // Each touch, mouse move or key starts the wait again.
  const [touched, setTouched] = useState(0);
  // The key was replaced or removed: only a new one helps.
  const [keyRefused, setKeyRefused] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const [typedKey, setTypedKey] = useState('');
  const [wrongKey, setWrongKey] = useState(false);
  const [alerts, setAlerts] = useState<ScreenAlert[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const [liveValues, setLiveValues] = useState<LiveValues | undefined>(undefined);

  const [waiting, setWaiting] = useState<NonNullable<Manifest['waiting']>>({ unpaid: 0, paused: 0 });

  const screenIdRef = useRef(screenId);
  screenIdRef.current = screenId;
  const keyRef = useRef<{ of: string; keys: CryptoKey[] }>({ of: '', keys: [] });
  const pulledRef = useRef(new Set<string>());
  const playlistRef = useRef<Playable[]>([]);
  const currentRef = useRef<{ item: Playable; startedAt: number } | null>(null);
  const indexRef = useRef(0);
  const mediaCache = useRef(new Map<string, { url: string; mime: string }>());
  const timerRef = useRef<number | null>(null);
  const runRef = useRef(0);
  // While an emergency message covers the screen, no ad counts as played.
  const coveredRef = useRef(false);

  // ---------------------------------------------------------------- play reports (kept across restarts until sent)
  const queue = useCallback((report: PlayReport) => {
    const pending = readJson<PlayReport[]>(QUEUE_STORE, []);
    pending.push(report);
    localStorage.setItem(QUEUE_STORE, JSON.stringify(pending.slice(-5_000)));
  }, []);

  const flush = useCallback(async () => {
    const pending = readJson<PlayReport[]>(QUEUE_STORE, []);
    if (!pending.length) return;
    const batch = pending.slice(0, 200);
    const response = await deviceFetch(deviceKey, '/api/player/plays', { method: 'POST', body: JSON.stringify({ plays: batch }) }).catch(() => null);
    // A batch the server refuses as malformed is dropped so it cannot block the queue; anything else is retried.
    if (response && (response.ok || response.status === 422)) {
      const remaining = readJson<PlayReport[]>(QUEUE_STORE, []).slice(batch.length);
      localStorage.setItem(QUEUE_STORE, JSON.stringify(remaining));
    }
  }, [deviceKey]);

  const finishCurrent = useCallback(() => {
    const playing = currentRef.current;
    if (!playing) return;
    currentRef.current = null;
    const durationMs = Date.now() - playing.startedAt;
    if (durationMs >= 500) queue({ tid: playing.item.tid, creativeSha256: playing.item.sha256, startedAt: new Date(playing.startedAt).toISOString(), durationMs });
  }, [queue]);

  // ---------------------------------------------------------------- choose what plays next
  const playNext = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    finishCurrent();
    if (coveredRef.current) {
      setCurrent(null);
      return;
    }
    const now = new Date();
    const items = playlistRef.current.filter((item) => !pulledRef.current.has(item.tid) && !playBlockedReason(item.claims, screenId, now));
    if (!items.length) {
      setCurrent(null);
      timerRef.current = window.setTimeout(() => playNext(), 5_000);
      return;
    }
    const item = items[indexRef.current % items.length]!;
    indexRef.current += 1;
    currentRef.current = { item, startedAt: Date.now() };
    // A new run number makes the same ad start again from the beginning when it is the only one.
    runRef.current += 1;
    setCurrent({ item, run: runRef.current });
    // Stop at the end of the approved slot, hours or dates, even in the middle of the ad.
    const slot = playSecondsFor(item.claims, screenId, item.mime.startsWith('video/')) * 1000;
    timerRef.current = window.setTimeout(() => playNext(), Math.min(slot, msUntilPlayEnds(item.claims, now) + 50));
  }, [finishCurrent, screenId]);

  const stopIfPulled = useCallback((tid: string) => {
    pulledRef.current.add(tid);
    playlistRef.current = playlistRef.current.filter((item) => item.tid !== tid);
    setPlaylist(playlistRef.current);
    if (currentRef.current?.item.tid === tid) {
      setNotice(t("An ad's approval was withdrawn, so it has stopped."));
      playNext();
    }
  }, [playNext]);

  // ---------------------------------------------------------------- emergency messages
  const acceptAlert = useCallback(async (token: string, here: string) => {
    const claims = await withAnyKey(keyRef.current.keys, (key) => verifyAlertToken(token, key));
    if (!claims || !claims.screens.includes(here) || Date.parse(claims.validTo) <= Date.now()) return;
    setAlerts((now) => [...now.filter((alert) => alert.aid !== claims.aid), claims]);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  // ---------------------------------------------------------------- fetch, verify and load the approved ads
  const sync = useCallback(async () => {
    try {
      const manifest = await deviceJson<Manifest>(deviceKey, '/api/player/manifest');
      setScreenName(`${manifest.screen.name} · ${manifest.screen.area}`);
      setScreenId(manifest.screen.id);
      setKeyRefused(false);
      // A new key is accepted only when the one this screen was paired with has signed it.
      const pin = await nextPin(readJson<Pin | null>(PIN_STORE, null), manifest);
      if (!pin) {
        setProblem(t("The signing key for approvals has changed since this screen was paired. Nothing will play until the screen is paired again."));
        playlistRef.current = [];
        setPlaylist([]);
        return;
      }
      const trusted = JSON.stringify(pin);
      if (keyRef.current.of !== trusted) {
        keyRef.current = { of: trusted, keys: await Promise.all([pin, ...(pin.also ?? [])].map((key) => importSigningKey(key.x))) };
        localStorage.setItem(PIN_STORE, trusted);
      }
      if (manifest.screen.permitStatus !== 'valid') setProblem(tf("This screen's permit is {status}, so nothing is approved to play.", { status: t(manifest.screen.permitStatus) }));
      else setProblem('');
      for (const tid of manifest.pulled) pulledRef.current.add(tid);
      setLiveValues(manifest.live);
      setWaiting(manifest.waiting ?? { unpaid: 0, paused: 0 });
      const liveAids = new Set((manifest.alerts ?? []).map((alert) => alert.aid));
      setAlerts((now) => now.filter((alert) => liveAids.has(alert.aid)));
      for (const alert of manifest.alerts ?? []) await acceptAlert(alert.token, manifest.screen.id);
      const next: Playable[] = [];
      for (const item of manifest.items) {
        if (pulledRef.current.has(item.tid)) continue;
        const claims = await withAnyKey(keyRef.current.keys, (key) => verifyToken(item.token, key));
        if (!claims || claims.tid !== item.tid || !claims.screens.includes(manifest.screen.id)) continue;
        // This screen may have its own resized version, approved with the ad.
        const expected = claims.versions?.find((version) => Array.isArray(version.screens) && version.screens.includes(manifest.screen.id))?.sha256 ?? claims.creativeSha256;
        let media = mediaCache.current.get(expected);
        if (!media) {
          const response = await deviceFetch(deviceKey, item.mediaPath).catch(() => null);
          if (!response?.ok) continue;
          const bytes = await response.arrayBuffer();
          // The file must be exactly the one the regulator approved.
          if ((await sha256HexOf(bytes)) !== expected) continue;
          const mime = response.headers.get('content-type') ?? 'application/octet-stream';
          media = { url: URL.createObjectURL(new Blob([bytes], { type: mime })), mime };
          mediaCache.current.set(expected, media);
        }
        next.push({ tid: item.tid, title: claims.title, claims, sha256: expected, url: media.url, mime: media.mime, qr: cleanQr(item.qr) });
      }
      playlistRef.current = next;
      setPlaylist(next);
      setLastSync(new Date().toISOString());
      if (currentRef.current && !next.some((item) => item.tid === currentRef.current?.item.tid)) playNext();
      if (!currentRef.current) playNext();
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 401) { setKeyRefused(true); setProblem(t('This player key no longer works. Get a new one on Your screens, then enter it here.')); }
      // Otherwise keep playing what was already verified; dates and hours are still checked before every play.
    }
  }, [deviceKey, playNext, acceptAlert]);

  // ---------------------------------------------------------------- live channel for Pulls
  useEffect(() => {
    if (verifier !== 'ok') return;
    let stopped = false;
    let controller: AbortController | null = null;
    const connect = async (attempt: number) => {
      if (stopped) return;
      controller = new AbortController();
      try {
        const response = await deviceFetch(deviceKey, '/api/player/events', { signal: controller.signal, headers: { accept: 'text/event-stream' } });
        if (!response.ok || !response.body) throw new Error('no stream');
        setLive(true);
        attempt = 0;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const data = block.split('\n').find((line) => line.startsWith('data: '))?.slice(6);
            if (!data) continue;
            try {
              const event = JSON.parse(data) as { type?: string; tid?: string; aid?: string; token?: string };
              if (event.type === 'pull' && event.tid) stopIfPulled(event.tid);
              // The owner got a new player key: syncing now shows at once that this key is no longer accepted.
              if (event.type === 'manifest' || event.type === 'key-replaced') void sync();
              if (event.type === 'alert' && event.token) void acceptAlert(event.token, screenIdRef.current);
              if (event.type === 'alert-end' && event.aid) setAlerts((now) => now.filter((alert) => alert.aid !== event.aid));
            } catch { /* ignore a malformed event */ }
          }
        }
      } catch { /* reconnect below */ }
      setLive(false);
      if (!stopped) window.setTimeout(() => void connect(attempt + 1), Math.min(30_000, 1_000 * 2 ** attempt));
    };
    void connect(0);
    return () => { stopped = true; controller?.abort(); };
  }, [deviceKey, verifier, stopIfPulled, sync, acceptAlert]);

  // ---------------------------------------------------------------- start up
  useEffect(() => {
    void canVerifyHere().then((ok) => setVerifier(ok ? 'ok' : 'unsupported'));
  }, []);

  useEffect(() => {
    if (verifier === 'checking') return;
    const beat = () => void deviceFetch(deviceKey, '/api/player/heartbeat', { method: 'POST', body: JSON.stringify({ playingTid: currentRef.current?.item.tid ?? null, playerVersion: PLAYER_VERSION, canVerify: verifier === 'ok' }) }).catch(() => undefined);
    beat();
    const beatTimer = window.setInterval(beat, 30_000);
    if (verifier !== 'ok') return () => window.clearInterval(beatTimer);
    void sync();
    const syncTimer = window.setInterval(() => void sync(), 30_000);
    const flushTimer = window.setInterval(() => void flush(), 15_000);
    const onKey = (event: KeyboardEvent) => { if (event.key === 's') setShowStatus((value) => !value); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(beatTimer); window.clearInterval(syncTimer); window.clearInterval(flushTimer);
      window.removeEventListener('keydown', onKey);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      finishCurrent();
      void flush();
    };
  }, [deviceKey, verifier, sync, flush, finishCurrent]);

  // The line with the screen's state is for whoever is setting the screen up, never for the street: it leaves by itself,
  // and comes back when someone touches the screen, moves the mouse or presses a key.
  useEffect(() => {
    let last = 0;
    const wake = () => {
      const now = Date.now();
      if (now - last < 1_000) return;
      last = now;
      setShowStatus(true);
      setTouched((n) => n + 1);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key !== 's') wake(); };
    // A browser also reports a mouse that lies still when the picture under it changes: only a real move counts.
    let at = '';
    const onMove = (event: PointerEvent) => { const now = `${event.screenX},${event.screenY}`; if (at && at !== now) wake(); at = now; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => {
    if (!showStatus) return;
    // An open question waits a little longer, then it leaves too, with anything typed in it.
    const timer = window.setTimeout(() => { setShowStatus(false); setUnpairing(false); setTypedKey(''); setWrongKey(false); }, unpairing ? 4 * STATUS_STAYS_MS : STATUS_STAYS_MS);
    return () => window.clearTimeout(timer);
  }, [showStatus, touched, unpairing]);
  // Screens stand in public. A sign-in used to start one doesn't stay on it: the page opens again without it and plays on.
  useEffect(() => {
    try { if (!window.sessionStorage.getItem('orkiva-session-token')) return; } catch { return; }
    const timer = window.setTimeout(() => {
      try { window.sessionStorage.removeItem('orkiva-session-token'); } catch { return; }
      window.location.replace(window.location.pathname);
    }, SIGNED_IN_STAYS_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // Anyone can touch a screen in the street, so taking it off air needs its key, or the owner's sign-in on this device.
  const unpair = () => {
    if (signedInHere() || typedKey.trim() === deviceKey) onUnpair();
    else setWrongKey(true);
  };

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 8_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const shownAlerts = alerts.filter((alert) => Date.parse(alert.validTo) > clock);
  const alert = shownAlerts.find((a) => a.severity === 'emergency') ?? shownAlerts.find((a) => a.severity === 'warning') ?? shownAlerts[0];
  const covered = Boolean(alert);

  // An alert stops the ad underneath (its time so far is reported) and nothing new
  // starts until the alert ends; then the playlist carries on.
  useEffect(() => {
    if (coveredRef.current === covered) return;
    coveredRef.current = covered;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (covered) { finishCurrent(); setCurrent(null); }
    else playNext();
  }, [covered, finishCurrent, playNext]);

  const pending = readJson<PlayReport[]>(QUEUE_STORE, []).length;

  return <div className={`relative h-[100dvh] w-screen overflow-hidden bg-black text-white ${showStatus ? '' : 'cursor-none'}`} data-testid="screen-player">
    {verifier === 'unsupported' ? <SafeScreen title={t('This device cannot check approvals')} detail={t("Its browser cannot check the signatures on approvals, so it will not play any ads. Use a current version of Chrome, Edge, Firefox or Safari.")} />
      : problem ? <SafeScreen title={t('Nothing is playing')} detail={problem} action={keyRefused ? <button type="button" onClick={() => onUnpair(true)} className="mt-3 min-h-[50px] rounded-lg bg-white px-6 text-[16px] font-bold text-black" data-testid="player-new-key">{t('Enter the new key')}</button> : undefined} />
      : current ? (current.item.mime.startsWith('video/')
        ? <video key={`${current.item.tid}-${current.run}`} src={current.item.url} autoPlay muted playsInline onEnded={() => playNext()} className="h-full w-full object-contain" data-testid="player-video" />
        : <img key={`${current.item.tid}-${current.run}`} src={current.item.url} alt={current.item.title} className="h-full w-full object-contain" data-testid="player-image" />)
      : <SafeScreen title={screenName || t('Screen ready')} detail={t('No approved ads to play right now.')}
        reasons={showStatus && lastSync ? idleReasons(playlist, waiting, screenId, clock) : []} />}

    {current && !problem && !alert && current.item.claims.liveLine && (() => {
      const line = fillLiveLine(current.item.claims.liveLine.template, liveValues, clock);
      return line ? <div className={`pointer-events-none absolute inset-x-0 ${current.item.claims.liveLine.position === 'top' ? 'top-0' : 'bottom-16'} flex justify-center px-6 py-4`} data-testid="player-live-line">
        <span className="rounded-xl bg-black/70 px-5 py-2 text-center text-[clamp(1rem,3.2vw,2.75rem)] font-bold leading-tight text-white shadow-lg">{line}</span>
      </div> : null;
    })()}

    {current && !problem && !alert && current.item.qr && <QrCorner qr={current.item.qr} />}

    {alert && <AlertOverlay alert={alert} />}

    {notice && <div className="absolute inset-x-4 top-6 mx-auto w-fit max-w-[calc(100%-2rem)] rounded-lg bg-red-600/90 px-4 py-2 text-center text-[15px] font-bold" data-testid="player-notice">{notice}</div>}

    {showStatus && <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-black/70 px-3 py-2 text-[13px] text-white/80" data-testid="player-status">
      <span className="font-semibold text-white">{screenName || screenId}</span>
      {!keyRefused && <span className={live ? 'text-emerald-300' : 'text-amber-300'}>{live ? t('Connected') : t('checking every 30 seconds')}</span>}
      {!problem && <span>{playlist.length === 1 ? t('1 approved ad') : tf('{n} approved ads', { n: playlist.length })}</span>}
      {current && <span>{tf('now: {title}', { title: current.item.title })}</span>}
      {pending > 0 && <span>{pending === 1 ? t('1 play waiting to send') : tf('{n} plays waiting to send', { n: pending })}</span>}
      {lastSync && <span>{tf('synced {time}', { time: fmtTime(lastSync) })}</span>}
      <button onClick={() => setShowStatus(false)} className="ms-auto min-h-[44px] rounded border border-white/20 px-3 text-white/70 hover:text-white" data-testid="player-hide">{t('Hide')}</button>
      {signedInHere() && <button onClick={() => window.history.back()} className="min-h-[44px] rounded border border-white/20 px-3 text-white/70 hover:text-white" data-testid="player-back">{t('Back to my screens')}</button>}
      {keyRefused ? null : !unpairing ? <button onClick={() => setUnpairing(true)} className="min-h-[44px] rounded border border-white/20 px-3 text-white/70 hover:text-white" data-testid="player-unpair">{t('Unpair')}</button>
        : <form role="alertdialog" aria-labelledby="unpair-question" onSubmit={(event) => { event.preventDefault(); unpair(); }} className="flex basis-full flex-wrap items-center gap-2 border-t border-white/20 pt-3 text-[14px] text-white" data-testid="player-unpair-confirm">
          <span id="unpair-question" className="basis-full">{t('Unpair this screen? Ads stop here at once, and you need the player key to start again.')}</span>
          {!signedInHere() && <>
            <label className="basis-full"><span className="mb-1 block">{t("This screen's player key")}</span><input type="password" value={typedKey} onChange={(event) => { setTypedKey(event.target.value); setWrongKey(false); }} dir="ltr" autoComplete="off" spellCheck={false} className="min-h-[44px] w-full max-w-md rounded border border-white/40 bg-black px-3 text-[16px] text-white" aria-invalid={wrongKey || undefined} data-testid="player-unpair-key" /></label>
            <span className="basis-full text-white/75">{t('No key? Get a new one on Your screens, and this screen asks for it.')}</span>
            {wrongKey && <span role="alert" className="basis-full text-red-300">{t("That isn't this screen's key.")}</span>}
          </>}
          <button type="submit" className="min-h-[44px] rounded bg-red-700 px-3 font-semibold text-white" data-testid="player-unpair-yes">{t('Yes, unpair')}</button>
          <button type="button" autoFocus onClick={() => { setUnpairing(false); setTypedKey(''); setWrongKey(false); }} className="min-h-[44px] rounded border border-white/40 px-3 text-white">{t('Keep it playing')}</button>
        </form>}
    </div>}
  </div>;
}

const ALERT_STYLE = { emergency: 'bg-red-700', warning: 'bg-amber-600', information: 'bg-blue-700' } as const;
const ALERT_WORD = { emergency: 'Emergency', warning: 'Warning', information: 'Notice' } as const;
const ALERT_WORD_AR = { emergency: 'تنبيه طارئ', warning: 'تحذير', information: 'إشعار' } as const;

/** Covers the ads while a signed emergency message is live. Its words are as large as the screen allows, and always all there. */
function AlertOverlay({ alert }: { alert: ScreenAlert }) {
  const frame = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const box = frame.current;
      const text = words.current;
      if (!box || !text) return;
      const room = getComputedStyle(box);
      const high = box.clientHeight - parseFloat(room.paddingTop) - parseFloat(room.paddingBottom);
      let size = 1;
      text.style.setProperty('--fit', '1');
      while (size > 0.2 && (text.offsetHeight > high || text.scrollWidth > text.clientWidth + 1)) { size -= 0.04; text.style.setProperty('--fit', size.toFixed(2)); }
    };
    fit();
    const watch = new ResizeObserver(fit);
    if (frame.current) watch.observe(frame.current);
    void document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, [alert]);
  const big = 'font-extrabold leading-[1.15] text-[calc(var(--fit)*clamp(36px,min(7vw,13vh),260px))]';
  const small = 'leading-snug text-[calc(var(--fit)*clamp(20px,min(3.2vw,6vh),120px))]';
  return <div ref={frame} className={`absolute inset-0 z-20 flex items-center justify-center overflow-hidden p-[max(16px,3vmin)] text-center ${ALERT_STYLE[alert.severity]}`} data-testid="player-alert" role="alert">
    <div ref={words} className="flex w-full max-w-[92vw] flex-col items-center gap-[calc(var(--fit)*min(24px,2.5vh))] [overflow-wrap:anywhere]" data-testid="player-alert-words">
      <div className="font-mono text-[max(13px,1.6vmin)] uppercase tracking-[.3em] text-white/80"><span dir="ltr">{ALERT_WORD[alert.severity]}</span> · <span dir="rtl">{ALERT_WORD_AR[alert.severity]}</span></div>
      <div className={big}>{alert.headline}</div>
      {alert.headlineAr && <div dir="rtl" className={big}>{alert.headlineAr}</div>}
      <div className={small}>{alert.message}</div>
      {alert.messageAr && <div dir="rtl" className={small}>{alert.messageAr}</div>}
      <div className="font-mono text-[max(13px,1.4vmin)] text-white/80">{alert.issuedBy.organization}</div>
    </div>
  </div>;
}

/** Someone signed in opened the player in this tab to try it, rather than a screen on a wall. */
const signedInHere = () => { try { return Boolean(window.sessionStorage.getItem('orkiva-session-token')) && window.history.length > 1; } catch { return false; } };

/** Why nothing plays now, so whoever set the screen up knows whether to wait or to act. Hidden with the status line. */
function idleReasons(playlist: Playable[], waiting: { unpaid: number; paused: number; moment?: number }, screenId: string, now: number): string[] {
  const reasons: string[] = [];
  const starts = playlist.map((item) => Date.parse(item.claims.validFrom)).filter((time) => time > now);
  const offHours = playlist.find((item) => Date.parse(item.claims.validFrom) <= now && item.claims.dailyHours && playBlockedReason(item.claims, screenId, new Date(now)));
  if (offHours?.claims.dailyHours) reasons.push(tf('The next ad plays between {start} and {end} each day.', { start: offHours.claims.dailyHours.start, end: offHours.claims.dailyHours.end }));
  if (starts.length) reasons.push(tf('The next ad starts on {time}.', { time: fmtDateTime(Math.min(...starts), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }));
  if (waiting.unpaid) reasons.push(waiting.unpaid === 1 ? t('1 approved ad starts once the brand has paid for it.') : tf('{n} approved ads start once the brands have paid for them.', { n: waiting.unpaid }));
  if (waiting.paused) reasons.push(waiting.paused === 1 ? t('1 ad is paused by the brand.') : tf('{n} ads are paused by the brands.', { n: waiting.paused }));
  if (waiting.moment) reasons.push(waiting.moment === 1 ? t('1 ad is waiting for its moment.') : tf('{n} ads are waiting for their moments.', { n: waiting.moment }));
  if (!reasons.length && !playlist.length) reasons.push(t('No ad is booked here yet. Once one is approved and paid for, it starts by itself.'));
  return reasons;
}

function SafeScreen({ title, detail, reasons = [], action }: { title: string; detail: string; reasons?: string[]; action?: ReactNode }) {
  return <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center" data-testid="player-safe-screen">
    <div className="font-mono text-[13px] uppercase tracking-[.25em] text-white/50" dir="ltr">ORKIVA VISION</div>
    <div className="text-2xl font-extrabold">{title}</div>
    <div className="max-w-xl text-[15px] leading-6 text-white/70">{detail}</div>
    {reasons.length > 0 && <ul className="max-w-xl space-y-1 text-[15px] leading-6 text-white/90" data-testid="player-waiting">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
    {action}
  </div>;
}
