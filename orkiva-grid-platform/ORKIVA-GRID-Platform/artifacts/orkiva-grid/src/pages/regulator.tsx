import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, Monitor, ShieldCheck, ShieldX, Upload } from 'lucide-react';
import {
  getLedger, getOverview, issueApproval, listCreatives, pullApproval, registerScreen, uploadCreative, verifyLedger,
  type ApprovalView, type ChainCheck, type CreativeSummary, type LedgerEntry, type Overview, type ScreenView,
} from '@/lib/governance-client';

/**
 * Screen governance console. The regulator approves ads for screens, signs
 * each approval, can pull an ad off every screen at once, and sees what each
 * screen actually played. Screen owners register their screens here and see
 * their own. ORKIVA staff can watch but cannot approve or pull.
 */

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const card = 'rounded-xl border border-card-border bg-card p-5 shadow-sm';
const button = 'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[11px] font-bold disabled:opacity-50';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short' }) : '—');
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function RegulatorConsole() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [next, record] = await Promise.all([getOverview(), getLedger()]);
      setOverview(next);
      setLedger(record.entries);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The console could not load');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const titles = useMemo(() => new Map((overview?.approvals ?? []).map((a) => [a.tid, a.claims.title])), [overview]);
  const screenNames = useMemo(() => new Map((overview?.screens ?? []).map((s) => [s.id, s.name])), [overview]);

  if (!overview) return <div className="mx-auto max-w-[1180px] p-6 text-[12px] text-muted-foreground">{error || 'Loading…'}</div>;
  const { viewer } = overview;
  const canRegister = viewer.canApprove || viewer.role.includes('Publisher') || viewer.role.includes('Media Owner') || viewer.role.includes('Venue');

  return <div className="mx-auto max-w-[1180px] space-y-5" data-testid="regulator-console">
    <header>
      <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">Screen governance / {viewer.organizationName}</div>
      <h1 className="mt-2 text-[clamp(30px,4vw,44px)] font-extrabold tracking-[-.06em]">Every ad on every screen, approved and on record.</h1>
      <p className="mt-3 max-w-3xl text-[12px] leading-5 text-muted-foreground">
        {viewer.canApprove
          ? 'You approve each ad for named screens, dates and hours. Your approval is signed, each screen checks the signature before it plays anything, and every play is added to a record that shows any later change. Pull an approval and connected screens stop the ad at once.'
          : viewer.seesAllScreens
            ? 'You can see every screen, approval and play. Only the regulator can approve or pull an ad.'
            : 'Register your screens here and see what they played. Only the regulator can approve or pull an ad.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-[10px]">
        <span className="rounded-full border border-border px-2.5 py-1">Signed in as {viewer.role}</span>
        <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1"><KeyRound size={11} />Signing key {overview.signingKey.kid}</span>
        {overview.signingKey.temporary && <span className="rounded-full border border-amber-500/50 px-2.5 py-1 text-amber-700 dark:text-amber-300">Temporary key: approvals stop verifying when the server restarts</span>}
      </div>
    </header>
    {error && <p className="text-[11px] text-destructive">{error}</p>}

    <ScreensPanel screens={overview.screens} titles={titles} />
    {canRegister && <RegisterScreen asRegulator={viewer.canApprove} onDone={refresh} />}
    {viewer.canApprove && <ApprovePanel screens={overview.screens} onDone={refresh} />}
    <ApprovalsPanel approvals={overview.approvals} screenNames={screenNames} canPull={viewer.canApprove} onDone={refresh} />
    <LedgerPanel entries={ledger} titles={titles} screenNames={screenNames} canVerify={viewer.seesAllScreens} />
  </div>;
}

function ScreensPanel({ screens, titles }: { screens: ScreenView[]; titles: Map<string, string> }) {
  return <section className={card}>
    <div className="flex items-center gap-2 text-[13px] font-extrabold"><Monitor size={15} className="text-primary" />Screens ({screens.length})</div>
    {screens.length === 0 ? <p className="mt-3 text-[11px] text-muted-foreground">No screens registered yet.</p> : <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-[11px]">
        <thead className="text-[10px] text-muted-foreground"><tr><th className="py-1.5 pr-3">Screen</th><th className="pr-3">Owner</th><th className="pr-3">Permit</th><th className="pr-3">Status</th><th className="pr-3">Approved ads</th><th>Playing now</th></tr></thead>
        <tbody>{screens.map((screen) => <tr key={screen.id} className="border-t border-border" data-testid={`screen-row-${screen.id}`}>
          <td className="py-2 pr-3"><div className="font-bold">{screen.name}</div><div className="text-[10px] text-muted-foreground">{screen.area} · {screen.venue} · {screen.id}</div></td>
          <td className="pr-3">{screen.ownerOrganizationName}</td>
          <td className="pr-3">{screen.permitStatus === 'valid' ? <span>{screen.permitRef}<br /><span className="text-[10px] text-muted-foreground">to {screen.permitExpiresOn}</span></span> : <span className="font-bold text-destructive">{screen.permitStatus === 'expired' ? 'Expired' : 'None'}</span>}</td>
          <td className="pr-3">{screen.liveConnection ? <span className="text-emerald-600">● Live link</span> : screen.online ? <span className="text-emerald-600">● Online</span> : <span className="text-muted-foreground">○ {screen.lastSeenAt ? `Last seen ${when(screen.lastSeenAt)}` : 'Never connected'}</span>}
            {screen.lastReport?.canVerify === false && <div className="text-[10px] font-bold text-destructive">Cannot check approvals</div>}</td>
          <td className="pr-3">{screen.activeApprovals}</td>
          <td>{screen.online && screen.lastReport?.playingTid ? titles.get(screen.lastReport.playingTid) ?? screen.lastReport.playingTid : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function RegisterScreen({ asRegulator, onDone }: { asRegulator: boolean; onDone: () => Promise<void> }) {
  const [form, setForm] = useState({ name: '', area: '', venue: 'Outdoor', permitRef: '', permitExpiresOn: '', ownerOrganizationName: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState<{ name: string; key: string } | null>(null);
  const set = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [field]: event.target.value });

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const result = await registerScreen({ ...form, permitRef: form.permitRef || undefined, permitExpiresOn: form.permitExpiresOn || undefined, ownerOrganizationName: asRegulator ? form.ownerOrganizationName || undefined : undefined });
      setIssued({ name: result.screen.name, key: result.deviceKey });
      setForm({ name: '', area: '', venue: 'Outdoor', permitRef: '', permitExpiresOn: '', ownerOrganizationName: '' });
      await onDone();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'The screen could not be registered'); }
    finally { setBusy(false); }
  };

  return <section className={card}>
    <div className="text-[13px] font-extrabold">Register a screen</div>
    <div className="mt-3 grid gap-2 sm:grid-cols-3">
      <input className="field" placeholder="Screen name" value={form.name} onChange={set('name')} data-testid="input-screen-name" />
      <input className="field" placeholder="Area, e.g. Dubai Marina" value={form.area} onChange={set('area')} data-testid="input-screen-area" />
      <input className="field" placeholder="Venue type" value={form.venue} onChange={set('venue')} />
      <input className="field" placeholder="Permit number" value={form.permitRef} onChange={set('permitRef')} data-testid="input-permit-ref" />
      <label className="text-[10px] text-muted-foreground">Permit expires<input type="date" className="field mt-1" value={form.permitExpiresOn} onChange={set('permitExpiresOn')} data-testid="input-permit-expiry" /></label>
      {asRegulator && <input className="field" placeholder="Owner company (if not you)" value={form.ownerOrganizationName} onChange={set('ownerOrganizationName')} />}
    </div>
    {error && <p className="mt-2 text-[11px] text-destructive">{error}</p>}
    <div className="mt-3 flex justify-end"><button onClick={() => void submit()} disabled={busy || !form.name || !form.area} className={`${button} bg-primary text-primary-foreground`} data-testid="button-register-screen">{busy && <Loader2 size={13} className="animate-spin" />}Register</button></div>
    {issued && <div className="mt-4 rounded-lg border border-amber-500/50 bg-amber-500/5 p-3 text-[11px]" data-testid="device-key-panel">
      <div className="font-bold">Screen key for {issued.name}</div>
      <p className="mt-1 text-muted-foreground">This key is shown only once. Open <span className="font-mono">/screen-player</span> on the screen and paste it there. Anyone with the key can report plays as this screen, so keep it on the device.</p>
      <div className="mt-2 flex gap-2"><code className="flex-1 break-all rounded bg-secondary px-2 py-1.5 font-mono text-[10px]" data-testid="device-key">{issued.key}</code>
        <button onClick={() => void navigator.clipboard?.writeText(issued.key)} className={`${button} border border-border`}>Copy</button></div>
      <div className="mt-2 flex justify-end"><button onClick={() => setIssued(null)} className="text-[10px] text-muted-foreground underline">I've saved it</button></div>
    </div>}
  </section>;
}

function ApprovePanel({ screens, onDone }: { screens: ScreenView[]; onDone: () => Promise<void> }) {
  const [creatives, setCreatives] = useState<CreativeSummary[]>([]);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [creativeId, setCreativeId] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [from, setFrom] = useState(() => localInput(new Date()));
  const [to, setTo] = useState(() => localInput(new Date(Date.now() + 14 * 86_400_000)));
  const [hours, setHours] = useState({ on: false, start: '07:00', end: '23:00' });
  const [permitRef, setPermitRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const eligible = screens.filter((screen) => screen.permitStatus === 'valid');

  useEffect(() => { void listCreatives().then((result) => setCreatives(result.creatives)).catch(() => undefined); }, []);

  const upload = async () => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError('The file must be 8 MB or smaller');
    setBusy(true); setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('The file could not be read')); reader.readAsDataURL(file); });
      const created = await uploadCreative({ title: title || file.name, dataUrl });
      setCreatives([created, ...creatives]);
      setCreativeId(created.id);
      setFile(null); setTitle('');
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'The file could not be uploaded'); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const approval = await issueApproval({ creativeId, screens: chosen, validFrom: new Date(from).toISOString(), validTo: new Date(to).toISOString(), dailyHours: hours.on ? { start: hours.start, end: hours.end } : undefined, permitRef: permitRef || undefined });
      setDone(`Approved "${approval.claims.title}" for ${approval.claims.screens.length} screen${approval.claims.screens.length === 1 ? '' : 's'}. Connected screens have been told.`);
      setChosen([]);
      await onDone();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'The approval could not be issued'); }
    finally { setBusy(false); }
  };

  return <section className={card}>
    <div className="flex items-center gap-2 text-[13px] font-extrabold"><ShieldCheck size={15} className="text-primary" />Approve an ad</div>
    <div className="mt-3 grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <div className="text-[11px] font-bold">1. The exact file</div>
        <div className="flex flex-wrap gap-2">
          <input className="field flex-1" placeholder="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
          <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="text-[10px]" data-testid="input-creative-file" />
          <button onClick={() => void upload()} disabled={!file || busy} className={`${button} border border-border`} data-testid="button-upload-creative"><Upload size={13} />Upload</button>
        </div>
        <select className="field" value={creativeId} onChange={(event) => setCreativeId(event.target.value)} data-testid="select-creative">
          <option value="">Choose an uploaded file…</option>
          {creatives.map((creative) => <option key={creative.id} value={creative.id}>{creative.title} · {creative.mime} · {creative.sha256.slice(0, 10)}</option>)}
        </select>
        <p className="text-[10px] text-muted-foreground">The approval names this file's fingerprint, so a screen refuses any other file, even one with the same name.</p>
      </div>
      <div className="space-y-2">
        <div className="text-[11px] font-bold">2. Screens, dates and hours</div>
        {eligible.length === 0 ? <p className="text-[11px] text-muted-foreground">No screen has a valid permit yet.</p> :
          <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-border p-2">{eligible.map((screen) => <label key={screen.id} className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" checked={chosen.includes(screen.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, screen.id] : chosen.filter((id) => id !== screen.id))} data-testid={`check-screen-${screen.id}`} />{screen.name} <span className="text-muted-foreground">· {screen.area}</span></label>)}</div>}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[10px] text-muted-foreground">From<input type="datetime-local" className="field mt-1" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="text-[10px] text-muted-foreground">Until<input type="datetime-local" className="field mt-1" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={hours.on} onChange={(event) => setHours({ ...hours, on: event.target.checked })} />Only between
          <input type="time" className="field w-24" value={hours.start} disabled={!hours.on} onChange={(event) => setHours({ ...hours, start: event.target.value })} />and
          <input type="time" className="field w-24" value={hours.end} disabled={!hours.on} onChange={(event) => setHours({ ...hours, end: event.target.value })} />UAE time</label>
        <input className="field" placeholder="Advertising permit number (optional)" value={permitRef} onChange={(event) => setPermitRef(event.target.value)} />
      </div>
    </div>
    {error && <p className="mt-2 text-[11px] text-destructive">{error}</p>}
    {done && <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-300">{done}</p>}
    <div className="mt-3 flex justify-end"><button onClick={() => void approve()} disabled={busy || !creativeId || chosen.length === 0} className={`${button} bg-primary text-primary-foreground`} data-testid="button-issue-approval">{busy && <Loader2 size={13} className="animate-spin" />}Sign and approve</button></div>
  </section>;
}

function ApprovalsPanel({ approvals, screenNames, canPull, onDone }: { approvals: ApprovalView[]; screenNames: Map<string, string>; canPull: boolean; onDone: () => Promise<void> }) {
  const [pulling, setPulling] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const sorted = [...approvals].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  const pull = async (tid: string) => {
    setBusy(true); setMessage('');
    try {
      const result = await pullApproval(tid, reason);
      setMessage(`Pulled. ${result.screensNotifiedNow} connected screen${result.screensNotifiedNow === 1 ? '' : 's'} told at once; the rest stop within 30 seconds of their next check.`);
      setPulling(null); setReason('');
      await onDone();
    } catch (problem) { setMessage(problem instanceof Error ? problem.message : 'The approval could not be pulled'); }
    finally { setBusy(false); }
  };

  return <section className={card}>
    <div className="text-[13px] font-extrabold">Approvals ({approvals.length})</div>
    {message && <p className="mt-2 text-[11px]" data-testid="pull-message">{message}</p>}
    {sorted.length === 0 ? <p className="mt-3 text-[11px] text-muted-foreground">No approvals yet.</p> : <div className="mt-3 space-y-2">{sorted.map((approval) => {
      const ended = Date.parse(approval.claims.validTo) <= Date.now();
      return <div key={approval.tid} className="rounded-lg border border-border p-3 text-[11px]" data-testid={`approval-${approval.tid}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="font-bold">{approval.claims.title} <span className={`ml-1 rounded-full px-2 py-0.5 text-[9px] ${approval.status === 'pulled' ? 'bg-destructive/10 text-destructive' : ended ? 'bg-secondary text-muted-foreground' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>{approval.status === 'pulled' ? 'Pulled' : ended ? 'Ended' : 'Active'}</span></div>
            <div className="mt-1 text-[10px] text-muted-foreground">{when(approval.claims.validFrom)} to {when(approval.claims.validTo)}{approval.claims.dailyHours ? ` · ${approval.claims.dailyHours.start} to ${approval.claims.dailyHours.end} daily` : ''} · {approval.claims.screens.map((id) => screenNames.get(id) ?? id).join(', ')}</div>
            <div className="mt-1 font-mono text-[9px] text-muted-foreground">{approval.tid} · file {approval.claims.creativeSha256.slice(0, 16)}… · signed by {approval.claims.issuedBy.name}, {approval.claims.issuedBy.organization}</div>
            {approval.status === 'pulled' && <div className="mt-1 text-[10px] text-destructive">Pulled {when(approval.pulledAt)}: {approval.pullReason}</div>}
          </div>
          {canPull && approval.status === 'active' && !ended && pulling !== approval.tid && <button onClick={() => { setPulling(approval.tid); setReason(''); }} className={`${button} border border-destructive/50 text-destructive`} data-testid={`button-pull-${approval.tid}`}><ShieldX size={13} />Pull</button>}
        </div>
        {pulling === approval.tid && <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          <input className="field flex-1" placeholder="Reason, kept on the record" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} data-testid="input-pull-reason" />
          <button onClick={() => void pull(approval.tid)} disabled={busy || reason.trim().length < 5} className={`${button} bg-destructive text-destructive-foreground`} data-testid="button-confirm-pull">Pull from every screen</button>
          <button onClick={() => setPulling(null)} className={`${button} border border-border`}>Cancel</button>
        </div>}
      </div>;
    })}</div>}
  </section>;
}

function LedgerPanel({ entries, titles, screenNames, canVerify }: { entries: LedgerEntry[]; titles: Map<string, string>; screenNames: Map<string, string>; canVerify: boolean }) {
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const violations = entries.filter((entry) => entry.outcome === 'violation').length;

  const run = async () => {
    setBusy(true);
    try { setCheck(await verifyLedger()); } catch { setCheck(null); } finally { setBusy(false); }
  };

  return <section className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="text-[13px] font-extrabold">Play record <span className="font-normal text-muted-foreground">· latest {entries.length}{violations ? `, ${violations} not allowed` : ''}</span></div>
      {canVerify && <button onClick={() => void run()} disabled={busy} className={`${button} border border-border`} data-testid="button-verify-ledger">{busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}Check the whole record</button>}
    </div>
    {check && <div className={`mt-3 flex items-start gap-2 rounded-lg p-3 text-[11px] ${check.ok ? 'bg-emerald-500/10' : 'bg-destructive/10'}`} data-testid="ledger-check">
      {check.ok ? <CheckCircle2 size={14} className="mt-0.5 text-emerald-600" /> : <AlertTriangle size={14} className="mt-0.5 text-destructive" />}
      {check.ok ? <span>All {check.checked} entries are intact. Latest fingerprint <span className="font-mono">{check.head.slice(0, 16)}…</span></span> : <span>The record was changed at entry {check.brokenAtSeq}: {check.problem}.</span>}
    </div>}
    <p className="mt-2 text-[10px] text-muted-foreground">Each entry carries the fingerprint of the one before it, so any change to an old entry breaks every entry after it. The database also refuses edits and deletions.</p>
    {entries.length === 0 ? <p className="mt-3 text-[11px] text-muted-foreground">No plays recorded yet.</p> : <div className="mt-3 max-h-96 overflow-auto">
      <table className="w-full text-left text-[11px]">
        <thead className="sticky top-0 bg-card text-[10px] text-muted-foreground"><tr><th className="py-1.5 pr-3">#</th><th className="pr-3">Played</th><th className="pr-3">Screen</th><th className="pr-3">Ad</th><th className="pr-3">Length</th><th>Result</th></tr></thead>
        <tbody>{entries.map((entry) => <tr key={entry.seq} className="border-t border-border">
          <td className="py-1.5 pr-3 font-mono text-[10px]">{entry.seq}</td>
          <td className="pr-3">{when(entry.playedAt)}</td>
          <td className="pr-3">{screenNames.get(entry.screenId) ?? entry.screenId}</td>
          <td className="pr-3">{entry.tid ? titles.get(entry.tid) ?? entry.tid : <span className="text-muted-foreground">no approval</span>}</td>
          <td className="pr-3">{Math.round(entry.durationMs / 1000)} s</td>
          <td>{entry.outcome === 'played' ? <span className="text-emerald-700 dark:text-emerald-300">Allowed</span> : <span className="font-bold text-destructive" title={entry.reason ?? ''}>Not allowed: {entry.reason}</span>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
