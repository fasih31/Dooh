import { useEffect, useState } from 'react';
import { Landmark, Loader2, ShieldCheck } from 'lucide-react';
import { changeApprovalAuthority, getApprovalAuthority, type ApprovalAuthorityAdmin, type ApprovalMode } from '@/lib/approval-authority';
import { t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';

const card = 'rounded-xl border border-card-border bg-card p-5 sm:p-6';
const button = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[38px]';
const primary = `${button} bg-primary text-primary-foreground hover:opacity-90`;
const quiet = `${button} border border-border bg-card text-foreground hover:bg-muted`;

/**
 * The ORKIVA team's switch for who reviews ads, permits and emergency messages:
 * the government's reviewers, or ORKIVA Verification (the ORKIVA team) while no
 * government has signed on. Only a Super Admin changes it, after a confirmation.
 * For the admin settings page.
 */
export function ApprovalAuthoritySetting() {
  const [state, setState] = useState<ApprovalAuthorityAdmin | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<ApprovalMode | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getApprovalAuthority().then(setState, (problem) => setError(problem instanceof Error ? problem.message : t('That did not work')));
  }, []);

  const change = async (mode: ApprovalMode) => {
    setBusy(true); setError('');
    try { setState(await changeApprovalAuthority(mode)); setAsking(null); }
    catch (problem) { setError(problem instanceof Error ? t(problem.message) : t('That did not work')); }
    finally { setBusy(false); }
  };

  const mode = state?.mode;
  const other: ApprovalMode = mode === 'orkiva' ? 'government' : 'orkiva';

  return <section className={card} data-testid="approval-authority-setting">
    <div className="flex items-start gap-3">
      {mode === 'orkiva' ? <ShieldCheck size={20} className="mt-0.5 shrink-0 text-primary" /> : <Landmark size={20} className="mt-0.5 shrink-0 text-primary" />}
      <div className="min-w-0 flex-1">
        <h2 className="text-[17px] font-semibold tracking-[-.02em]">{t('Who reviews ads')}</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">{t('Ads, screen permits and emergency messages are reviewed by the government reviewer, or by ORKIVA Verification until a government signs on.')}</p>
      </div>
    </div>

    {error && <p className="mt-3 text-[14px] text-destructive" role="alert">{error}</p>}
    {!state ? (error ? null : <div className="mt-3 grid h-16 place-items-center text-muted-foreground"><Loader2 size={18} className="animate-spin" /></div>) : <>
      <div className="mt-4 rounded-lg border border-border p-3 text-[14px]" data-testid="approval-authority-current">
        <div><span className="text-muted-foreground">{t('Now:')}</span> <b>{mode === 'orkiva' ? t('ORKIVA Verification') : t('Government review')}</b></div>
        <p className="mt-1 text-muted-foreground">{mode === 'orkiva'
          ? t('ORKIVA administrators and compliance staff approve ads, check permits and send emergency messages for every country. Government reviewers cannot sign in. No government share is charged on new invoices.')
          : t('Each government office reviews its own countries. The ORKIVA team sees the queues but cannot approve or refuse.')}</p>
        {state.updatedBy && <p className="mt-1 text-[13px] text-muted-foreground">{tf('Last changed by {name} on {date}', { name: state.updatedBy.name, date: fmtDateTime(state.updatedBy.at) })}</p>}
      </div>

      {!state.canChange ? <p className="mt-3 text-[13px] text-muted-foreground">{t('Only a Super Admin can change this.')}</p>
        : asking ? <div className="mt-3 space-y-3 rounded-lg bg-amber-500/10 p-3 text-[14px]" data-testid="approval-authority-confirm">
          <p>{asking === 'orkiva'
            ? t('Switch to ORKIVA Verification? Government reviewers are refused until you switch back. Ads waiting for review move to the ORKIVA team, and new invoices carry no government share.')
            : t('Switch back to government review? Government reviewers can sign in again and decide ads for their countries. The ORKIVA team keeps a read-only view.')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={busy} onClick={() => void change(asking)} data-testid="approval-authority-yes">{busy ? <Loader2 size={14} className="animate-spin" /> : null} {asking === 'orkiva' ? t('Yes, switch to ORKIVA Verification') : t('Yes, switch to government review')}</button>
            <button type="button" className={quiet} disabled={busy} onClick={() => setAsking(null)}>{t('Cancel')}</button>
          </div>
        </div>
        : <div className="mt-3"><button type="button" className={quiet} onClick={() => setAsking(other)} data-testid="approval-authority-change">{other === 'orkiva' ? t('Switch to ORKIVA Verification') : t('Switch to government review')}</button></div>}
    </>}
  </section>;
}
