import { useEffect, useState, type FormEvent } from 'react';
import { getPrivacy } from '@/lib/account-client';
import { getPayoutAccount, payoutAccountFor, savePayoutAccount, when, type FullPayoutAccount } from '@/lib/market-client';
import { card, field, label, primary, Problem, quiet, useLoad } from '@/components/app-ui';
import { t, tf } from '@/lib/site-lang';

const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));

/** Loads the owner's payout account once, for the card and for the payout button beside it. */
export const usePayoutAccount = () => useLoad(() => getPayoutAccount());

/** An owner's bank account for payouts: shown with most of the IBAN hidden, and changed only by typing it again in full. */
export function PayoutAccountCard({ account, urgent }: { account: ReturnType<typeof usePayoutAccount>; /** Money is waiting for an account, so adding one is the page's main step. */ urgent?: boolean }) {
  const view = account.data;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ accountName: '', bankName: '', iban: '' });
  const [password, setPassword] = useState('');
  // The demo's sample people have no password, and an account that signs in with Microsoft or UAE PASS has none either.
  const [signIn, setSignIn] = useState<'password' | 'sample' | 'other'>('password');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  const canChange = view?.canChange !== false;
  const open = Boolean(view?.ready) && canChange && editing;
  useEffect(() => {
    if (!open) return;
    let here = true;
    void getPrivacy().then((r) => { if (here) setSignIn(r.sample === true ? 'sample' : r.settings?.hasPassword === false ? 'other' : 'password'); }).catch(() => undefined);
    return () => { here = false; };
  }, [open]);
  if (!view) return account.error ? <Problem text={account.error} onRetry={account.refresh} /> : null;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setSaved(false);
    try {
      await savePayoutAccount({ ...form, ...(signIn === 'password' ? { password } : {}) });
      setPassword('');
      // The full number leaves the page as soon as it is stored.
      setForm({ accountName: '', bankName: '', iban: '' });
      setEditing(false); setSaved(true);
      await account.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const input = (key: keyof typeof form, name: string, extra: { placeholder?: string; hint?: string; ltr?: boolean } = {}) => <label className="block">
    <span className={label}>{name}</span>
    <input className={field} value={form[key]} onChange={(e) => setForm((all) => ({ ...all, [key]: e.target.value }))} placeholder={extra.placeholder} maxLength={120} autoComplete="off" spellCheck={false} {...(extra.ltr ? { dir: 'ltr' as const } : {})} data-testid={`input-payout-${key}`} />
    {extra.hint && <span className="mt-1 block text-[13px] text-muted-foreground">{extra.hint}</span>}
  </label>;
  const stop = () => { setEditing(false); setProblem(''); setForm({ accountName: '', bankName: '', iban: '' }); setPassword(''); };
  const edit = () => { setEditing(true); setSaved(false); };
  if (!view.ready) return <p className="text-[15px] text-muted-foreground" data-testid="payout-account-not-ready">{t("Payouts can't be set up yet. ORKIVA has to finish setting up how bank accounts are kept safe.")}</p>;
  return <div className={`${card} text-[15px]`} data-testid="payout-account">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-[16px] font-semibold">{t('Bank account')}</h3>
        {view.account
          ? <p className="break-words text-muted-foreground" title={tf('Saved by {name}, {when}', { name: view.account.updatedBy, when: when(view.account.updatedAt) })}>{view.account.accountName} · {view.account.bankName} · <bdi dir="ltr" data-testid="payout-iban-masked">{view.account.iban}</bdi></p>
          : <p className="text-muted-foreground">{t('ORKIVA sends your payouts here.')}</p>}
        {!canChange && <p className="mt-1 text-[13px] text-muted-foreground" data-testid="payout-account-owner-only">{t("Only your company's owner or administrators can change the bank account.")}</p>}
      </div>
      {canChange && !editing && (view.account
        ? <button type="button" className={quiet} onClick={edit} data-testid="button-change-payout-account">{t('Change')}</button>
        : <button type="button" className={urgent ? primary : quiet} onClick={edit} data-testid="button-add-payout-account">{t('Add bank account')}</button>)}
    </div>
    {saved && !editing && <p className="mt-2 text-emerald-700 dark:text-emerald-400" role="status">{t('Saved. Your payouts go to this account.')}</p>}
    {open && <form className="mt-4 space-y-3 border-t border-border pt-4" onSubmit={(event) => void save(event)}>
        <p className="text-muted-foreground">{t('Only the ORKIVA finance team can open it in full.')}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {input('accountName', t('Account name'), { placeholder: t('As it is at the bank') })}
          {input('bankName', t('Bank'))}
        </div>
        {input('iban', 'IBAN', { placeholder: 'AE00 0000 0000 0000 0000 000', hint: t('It is on your bank statement and in your banking app.'), ltr: true })}
        {signIn === 'password' && <label className="block">
          <span className={label}>{t('Your password')}</span>
          <input className={field} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-payout-password" />
          <span className="mt-1 block text-[13px] text-muted-foreground">{t('This is where your money goes, so enter your password again.')}</span>
        </label>}
        {signIn === 'other' && <p className="text-[15px] text-muted-foreground">{t('This is where your money goes, so it can be changed only within 10 minutes of signing in.')}</p>}
        <Problem text={problem} />
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy || !form.accountName.trim() || !form.bankName.trim() || form.iban.trim().length < 10 || (signIn === 'password' && !password)} data-testid="button-save-payout-account">{busy ? t('Saving…') : t('Save account')}</button>
          <button type="button" className={quiet} disabled={busy} onClick={stop}>{t('Cancel')}</button>
        </div>
      </form>}
  </div>;
}

/** Finance: the full bank account behind one payout, opened on a press. Each look is written to the activity log. */
export function PayoutBankDetails({ payoutId, changed, checked, onChecked }: { payoutId: string; changed?: boolean; checked?: boolean; onChecked?: (checked: boolean) => void }) {
  const [full, setFull] = useState<FullPayoutAccount | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const show = async () => {
    setBusy(true); setProblem('');
    try { setFull(await payoutAccountFor(payoutId)); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <div className="text-[15px]" data-testid={`payout-bank-${payoutId}`}>
    {(changed || full?.changedSinceAsked) && <div className="mb-2 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-400" data-testid={`payout-bank-changed-${payoutId}`}>
      <p>{t('The bank account was changed lately. Call the owner on a number you already have, and check the account with them before you send the money.')}</p>
      {onChecked && <label className="flex min-h-[44px] cursor-pointer items-center gap-2 font-medium text-foreground"><input type="checkbox" className="h-5 w-5 shrink-0" checked={checked === true} onChange={(e) => onChecked(e.target.checked)} data-testid={`payout-checked-${payoutId}`} />{t('I checked the account with the owner by phone')}</label>}
    </div>}
    {full ? <dl className="rounded-lg bg-muted/50 px-4 py-3">
      <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted-foreground">{t('Account name')}</dt><dd className="break-words font-medium">{full.accountName}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted-foreground">{t('Bank')}</dt><dd className="break-words font-medium">{full.bankName}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted-foreground">IBAN</dt><dd className="select-all break-all font-medium"><bdi dir="ltr">{full.iban}</bdi></dd></div>
      <button type="button" className={`${quiet} mt-2`} onClick={() => setFull(null)}>{t('Hide')}</button>
    </dl> : <button type="button" className={quiet} disabled={busy} onClick={() => void show()} data-testid={`button-payout-bank-${payoutId}`}>{busy ? t('Opening…') : t('Show bank account')}</button>}
    {!full && <span className="ms-2 text-[13px] text-muted-foreground">{t('Each look is logged.')}</span>}
    <Problem text={problem} />
  </div>;
}
