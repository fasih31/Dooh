import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import { replacePlayerKey } from '@/lib/governance-client';
import { getPrivacy } from '@/lib/account-client';
import type { SessionIdentity } from '@/lib/workspace-context';
import { PlayElsewhereNote, PlayHereButton } from '@/components/play-here';
import { t } from '@/lib/site-lang';
import { field, label, primary, Problem, quiet } from '@/components/app-ui';

/**
 * "Get a new player key": for an owner who lost a screen's key. The old key stops working at once,
 * so the dialog says that first and asks for the password again (the server checks both). The new
 * key is shown once, with the same steps as when the screen was added.
 */

const ORKIVA_ADMIN_ROLES = ['Super Admin', 'ORKIVA Platform Administrator', 'Internal ORKIVA Admin', 'ORKIVA Admin'];
const OWNER_ADMIN_ROLES = ['Publisher Administrator', 'Publisher / Media Owner'];

/** The screen owner's company owner and administrators, and the ORKIVA administrators. The server checks again. */
export function canGetPlayerKey(session: Pick<SessionIdentity, 'role' | 'portal' | 'profile' | 'organizationId'> | null | undefined): boolean {
  if (!session) return false;
  if (session.organizationId === 'org-orkiva' && ORKIVA_ADMIN_ROLES.includes(session.role)) return true;
  return session.portal === 'publisher' && (OWNER_ADMIN_ROLES.includes(session.role) || session.profile === 'Owner' || session.profile === 'Administrator');
}

export function PlayerKeyButton({ screenId, screenName, testId }: { screenId: string; screenName: string; testId?: string }) {
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);
  // The demo's sample people have no password, so none is asked for.
  const [sample, setSample] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [issued, setIssued] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const id = testId ?? `player-key-${screenId}`;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => { if (issued) copyButton.current?.focus(); }, [issued]);

  const start = () => {
    setPassword(''); setProblem(''); setIssued(null); setCopied(false); setOpen(true);
    // An account that signs in only with Microsoft or UAE PASS has no password: a recent sign-in stands in for it.
    void getPrivacy().then((r) => { setSample(r.sample === true); setHasPassword(r.sample !== true && r.settings?.hasPassword !== false); }).catch(() => setHasPassword(true));
  };
  const close = () => { if (busy) return; setOpen(false); setPassword(''); setIssued(null); setProblem(''); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (hasPassword && !password) { setProblem(t('Enter your password.')); return; }
    setBusy(true); setProblem('');
    try {
      const result = await replacePlayerKey(screenId, password);
      setIssued(result.deviceKey);
      setPassword('');
    } catch (error) { setProblem(error instanceof Error ? error.message : t('Something went wrong')); } finally { setBusy(false); }
  };
  const copy = () => { if (issued) void navigator.clipboard?.writeText(issued).then(() => setCopied(true)).catch(() => undefined); };

  return <>
    <button type="button" className={quiet} onClick={start} data-testid={id}><KeyRound size={16} aria-hidden="true" />{t('Get a new player key')}</button>
    <dialog ref={dialog} aria-labelledby={`${uid}-title`} aria-describedby={`${uid}-text`} data-testid={`${id}-dialog`}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-xl border border-card-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/55">
      {open && (issued
        ? <div className="space-y-3 p-5 sm:p-6" data-testid={`${id}-issued`}>
          <div><h2 id={`${uid}-title`} className="text-[18px] font-semibold leading-snug">{t('New player key')}</h2><ScreenLine name={screenName} /></div>
          <p id={`${uid}-text`} className="text-[14px] leading-6 text-muted-foreground">{t('The old key no longer works. This new key is shown once, so copy it now.')}</p>
          <code dir="ltr" className="block select-all break-all rounded-lg bg-muted px-3 py-2 text-start font-mono text-[14px]" data-testid={`${id}-value`}>{issued}</code>
          <PlayElsewhereNote />
          <p className="text-[14px] leading-6 text-muted-foreground">{t('If the screen still uses the old key, choose Unpair on it first, then paste the new key.')}</p>
          <div className="flex flex-wrap gap-2">
            <PlayHereButton deviceKey={issued} testId={`${id}-play-here`} />
            <button ref={copyButton} type="button" className={quiet} onClick={copy} data-testid={`${id}-copy`}>{copied ? t('Copied') : t('Copy key')}</button>
            <button type="button" className={`${quiet} ms-auto`} onClick={close} data-testid={`${id}-done`}>{t("I've saved it")}</button>
          </div>
        </div>
        : <form className="space-y-3 p-5 sm:p-6" onSubmit={(event) => void submit(event)}>
          <div><h2 id={`${uid}-title`} className="text-[18px] font-semibold leading-snug">{t('Get a new player key?')}</h2><ScreenLine name={screenName} /></div>
          <p id={`${uid}-text`} className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14px] leading-6">{t('The old key stops working at once. The screen stops playing ads until you connect it again with the new key.')}</p>
          <p className="text-[14px] leading-6 text-muted-foreground">{t("Use this if the key is lost, or if someone who shouldn't have it may have it. Your company's administrators get an email about it.")}</p>
          {sample ? null : hasPassword
            ? <label className="block"><span className={label}>{t('Your password')}</span>
              <input className={field} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} data-testid={`${id}-password`} />
              <span className="mt-1 block text-[13px] text-muted-foreground">{t('To keep screens safe, enter your password again.')}</span></label>
            : <p className="text-[14px] leading-6 text-muted-foreground">{t('To keep screens safe, this works only within 10 minutes of signing in.')}</p>}
          <Problem text={problem} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={quiet} onClick={close} disabled={busy} data-testid={`${id}-cancel`}>{t('Cancel')}</button>
            <button type="submit" className={primary} disabled={busy} data-testid={`${id}-confirm`}>{busy ? t('Getting the key…') : t('Get the new key')}</button>
          </div>
        </form>)}
    </dialog>
  </>;
}

/** The screen's name on its own line under the title, so a name in another script never splits the sentence. */
function ScreenLine({ name }: { name: string }) {
  return <p className="mt-0.5 break-words text-[15px] font-medium text-muted-foreground"><bdi>{name}</bdi></p>;
}
