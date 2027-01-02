import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { Loading, primary, Problem, quiet } from '@/components/app-ui';
import { Row, Rows, Sheet, Tile } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { changeApprovalAuthority, getApprovalAuthority, type ApprovalAuthorityAdmin, type ApprovalMode } from '@/lib/approval-authority';
import { t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';

/**
 * The ORKIVA team's switch for who reviews ads, permits and emergency messages:
 * the government's reviewers, or ORKIVA Verification (the ORKIVA team) while no
 * government has signed on. Only a Super Admin changes it, after a confirmation.
 * For the admin settings page: one row that says who reviews now, and opens the switch.
 */
export function ApprovalAuthoritySetting() {
  const [state, setState] = useState<ApprovalAuthorityAdmin | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<ApprovalMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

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

  const now = mode === 'orkiva' ? t('ORKIVA Verification') : t('Government review');
  return <div data-testid="approval-authority-setting">
    <Rows><Row opens="dialog" onClick={() => { setAsking(null); setOpen(true); }} testId="approval-authority-row" lead={<Tile kind={mode === 'orkiva' ? { icon: ShieldCheck, color: '#6941d9' } : THINGS.government} />} title={t('Who reviews ads')} line={state ? now : error || undefined} /></Rows>
    {open && <Sheet title={t('Who reviews ads')} onClose={() => setOpen(false)} testId="approval-authority-sheet">
      <p className="text-[16px] leading-6 text-muted-foreground">{t('Ads, screen permits and emergency messages are reviewed by the government reviewer, or by ORKIVA Verification until a government signs on.')}</p>
      <Problem text={error} />
      {!state ? (error ? null : <Loading />) : <>
        <div className="rounded-xl bg-muted/50 p-4 text-[16px] leading-6" data-testid="approval-authority-current">
          <div><span className="text-muted-foreground">{t('Now:')}</span> <b>{now}</b></div>
          <p className="mt-1 text-[15px] text-muted-foreground">{mode === 'orkiva'
            ? t('ORKIVA administrators and compliance staff approve ads, check permits and send emergency messages for every country. Government reviewers cannot sign in. No government share is charged on new invoices.')
            : t('Each government office reviews its own countries. The ORKIVA team sees the queues but cannot approve or refuse.')}</p>
          {state.updatedBy && <p className="mt-1 text-[14px] text-muted-foreground">{tf('Last changed by {name} on {date}', { name: state.updatedBy.name, date: fmtDateTime(state.updatedBy.at) })}</p>}
        </div>
        {!state.canChange ? <p className="text-[15px] text-muted-foreground">{t('Only a Super Admin can change this.')}</p>
          : asking ? <div className="space-y-3 rounded-xl bg-amber-500/10 p-4 text-[16px] leading-6" data-testid="approval-authority-confirm">
            <p>{asking === 'orkiva'
              ? t('Switch to ORKIVA Verification? Government reviewers are refused until you switch back. Ads waiting for review move to the ORKIVA team, and new invoices carry no government share.')
              : t('Switch back to government review? Government reviewers can sign in again and decide ads for their countries. The ORKIVA team keeps a read-only view.')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} disabled={busy} onClick={() => void change(asking)} data-testid="approval-authority-yes">{busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null} {asking === 'orkiva' ? t('Yes, switch to ORKIVA Verification') : t('Yes, switch to government review')}</button>
              <button type="button" className={quiet} disabled={busy} onClick={() => setAsking(null)}>{t('Cancel')}</button>
            </div>
          </div>
          : <button type="button" className={`${quiet} w-full`} onClick={() => setAsking(other)} data-testid="approval-authority-change">{other === 'orkiva' ? t('Switch to ORKIVA Verification') : t('Switch to government review')}</button>}
      </>}
    </Sheet>}
  </div>;
}
