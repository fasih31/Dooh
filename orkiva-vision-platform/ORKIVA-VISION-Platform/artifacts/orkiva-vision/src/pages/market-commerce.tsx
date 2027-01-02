import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { ChevronRight } from 'lucide-react';
import {
  adminOverview, aed, cancelAd, currentBookings, moneyTotal, countryName, COUNTRIES, listRegulators, saveRegulatorCountries, type Country, commissionSettings, decidePayout, percentText, removeCommissionDeal, saveCommission, saveCommissionDeal, type AdminOverview, listBookings, listCompanyChecks, listInvoices, markInvoicePaid, settlePayment, ownerEarnings, payInvoice,
  myCompanyCheck, requestPayout, when, listPartners, createPartner, revokePartner, type InvoiceRow, invoiceNumber, getTaxDetails, saveTaxDetails, listCreditNotes, issueCreditNote, type TaxAddress, type TaxDetailsView,
} from '@/lib/market-client';
import { button, card, danger, field, label, Loading, Page, primary, Problem, quiet, Section, Segmented, Stat, useLoad } from '@/components/app-ui';
import { counted } from '@/lib/counted';
import { authOptions, invitePerson, listTeam, removeTeamMember, type TeamMember } from '@/lib/account-client';
import { useWorkspace } from '@/lib/workspace-context';
import { ApprovalAuthoritySetting } from '@/components/approval-authority-setting';
import { CountriesLinkCard } from '@/pages/countries-admin';
import { PayoutAccountCard, PayoutBankDetails, usePayoutAccount } from '@/components/payout-account';
import { ConfirmStep } from '@/components/confirm-step';
import { CompanyCheckCard, CompanyChecksPanel } from '@/pages/company-check';
import { crmDashboard } from '@/lib/crm-client';
import { RefundBox, RefundRequestsPanel, useRefunds } from '@/pages/market-extras';
import { t, tf } from '@/lib/site-lang';
import { track } from '@/lib/analytics';
import { csvCell } from '@/lib/csv';
import { placeList, placeName } from '@/lib/place-names';
import { EmailSettings } from '@/components/email-admin';
import { AccountsPanel, DeletionRequestsPanel } from '@/components/account-access';
import { PageHelp } from '@/components/page-help';
import { SidePanel } from '@/components/side-panel';
import { billDay as day, billName, BillPanel, InvoiceReference, InvoiceState, PayAnswer, type PayResult } from '@/components/bills/bill';
import { DemoNextStep } from '@/components/demo-role-bar';
import { DealRequestsPanel, PricingPageEditor, dealPrefillFor, type DealPrefill } from '@/pages/pricing-admin';

export { ListingsPage } from '@/components/listings/listings-page';

/** A list: one card, a line between its rows. */
const rowsCard = 'divide-y divide-border rounded-xl border border-card-border bg-card';
const quietLine = 'text-[14px] text-muted-foreground';
/** A booking's state in words. A confirmed booking whose last day has passed reads as finished, not booked. */
const bookingState = (b: { status: string; unpaid?: boolean; data: { to: string; pulled?: { reason: string } } }) => (b.data.pulled ? tf('Taken off by the reviewer: {reason}', { reason: b.data.pulled.reason }) : b.status === 'held' ? t('Waiting for approval') : b.status === 'confirmed' && b.unpaid ? t('Approved, waiting for payment') : b.status === 'confirmed' ? (Date.parse(b.data.to) < Date.now() ? t('Finished') : t('Booked')) : t('Released, not running'));
/**
 * Current and coming bookings first; finished and released ones after, folded away so the list stays short.
 * "Current" is the same rule as the Bookings figure on the home page (currentBookings), so the two always agree.
 */
const splitBookings = <B extends { status: string; data: { from: string; to: string } }>(list: B[]) => {
  const current = new Set(currentBookings(list));
  return {
    now: list.filter((b) => current.has(b)).sort((a, b) => Date.parse(a.data.from) - Date.parse(b.data.from)),
    past: list.filter((b) => !current.has(b)).sort((a, b) => Date.parse(b.data.to) - Date.parse(a.data.to)),
  };
};
const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));

// ------------------------------------------------------------------ brands: invoices and bookings

type TaxRow = { vatNumber: string } & Required<TaxAddress>;
const emptyTaxRow = (): TaxRow => ({ vatNumber: '', building: '', street: '', district: '', city: '', postalCode: '' });

/** A business brand's VAT numbers and registered addresses, which go on invoices issued after saving. */
function TaxDetailsForm() {
  const loaded = useLoad(() => getTaxDetails());
  const [legalName, setLegalName] = useState('');
  const [rows, setRows] = useState<Partial<Record<Country, TaxRow>>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const take = (view: TaxDetailsView) => {
    setLegalName(view.details.legalName);
    setRows(Object.fromEntries(view.countries.map(({ country }) => {
      const found = view.details.registrations[country];
      return [country, found ? { ...emptyTaxRow(), ...found.address, vatNumber: found.vatNumber } : emptyTaxRow()];
    })));
  };
  useEffect(() => { if (loaded.data) take(loaded.data); }, [loaded.data]);
  if (!loaded.data) return loaded.error ? <Problem text={loaded.error} onRetry={loaded.refresh} /> : null;
  const view = loaded.data;
  const registered = Object.keys(view.details.registrations) as Country[];
  const change = (country: Country, key: keyof TaxRow, value: string) => setRows((all) => ({ ...all, [country]: { ...(all[country] ?? emptyTaxRow()), [key]: value } }));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setProblem(''); setSaved('');
    try {
      const registrations = Object.fromEntries(Object.entries(rows).map(([country, row]) => {
        const { vatNumber, ...address } = row!;
        return [country, { vatNumber, address }];
      }));
      const next = await saveTaxDetails({ legalName, registrations });
      take(next);
      setSaved(Object.keys(next.details.registrations).length ? t('Saved. New invoices will show your VAT number and address.') : t('Saved. Your invoices stay without a VAT number.'));
    } catch (error) { setProblem(errorText(error)); } finally { setSaving(false); }
  };
  return <details className={card} data-testid="tax-details">
    <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
      <span className="text-[14px] font-semibold">{t("Your company's tax details")}</span>
      <span className="text-[14px] text-muted-foreground">{registered.length ? tf('VAT number for {countries}', { countries: registered.map((c) => t(countryName(c))).join(t(' and ')) }) : t('None yet')}</span>
    </summary>
    <form className="mt-4 space-y-5" onSubmit={(event) => void save(event)}>
      {view.countries.some((info) => info.taxInvoices === false) && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[14px] text-amber-700 dark:text-amber-400" data-testid="tax-not-ready">{tf("ORKIVA's own tax details aren't set up yet for {countries}, so bills there aren't tax invoices and can't be used to claim VAT back.", { countries: view.countries.filter((info) => info.taxInvoices === false).map((info) => t(info.name)).join(t(' and ')) })}</p>}
      <p className="text-[14px] text-muted-foreground">{t("Add your VAT number so you can claim the VAT back. It goes on invoices issued after you save. Leave a country empty if you aren't registered there.")}</p>
      <label className="block"><span className={label}>{t('Registered company name')}</span>
        <input className={field} value={legalName} onChange={(e) => setLegalName(e.target.value)} maxLength={120} placeholder={t('As it is on your VAT certificate')} autoComplete="organization" data-testid="input-legal-name" />
      </label>
      {view.countries.map((info) => {
        const row = rows[info.country] ?? emptyTaxRow();
        const saudi = info.country === 'SA';
        return <fieldset key={info.country} className="space-y-3 border-t border-border pt-4" data-testid={`tax-${info.country}`}>
          <legend className="text-[15px] font-semibold">{t(info.name)}</legend>
          <label className="block"><span className={label}>{t('VAT number')}</span>
            <input className={field} inputMode="numeric" value={row.vatNumber} onChange={(e) => change(info.country, 'vatNumber', e.target.value)} maxLength={20} placeholder={info.vatNumber} data-testid={`input-vat-${info.country}`} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {saudi && <label className="block"><span className={label}>{t('Building number')}</span><input className={field} inputMode="numeric" value={row.building} onChange={(e) => change(info.country, 'building', e.target.value)} maxLength={4} placeholder={t('4 digits')} data-testid={`input-building-${info.country}`} /></label>}
            <label className={`block ${saudi ? '' : 'sm:col-span-2'}`}><span className={label}>{t('Street')}</span><input className={field} value={row.street} onChange={(e) => change(info.country, 'street', e.target.value)} maxLength={120} autoComplete="address-line1" data-testid={`input-street-${info.country}`} /></label>
            {saudi && <label className="block"><span className={label}>{t('District')}</span><input className={field} value={row.district} onChange={(e) => change(info.country, 'district', e.target.value)} maxLength={60} data-testid={`input-district-${info.country}`} /></label>}
            <label className="block"><span className={label}>{t('City')}</span><input className={field} value={row.city} onChange={(e) => change(info.country, 'city', e.target.value)} maxLength={60} autoComplete="address-level2" data-testid={`input-city-${info.country}`} /></label>
            <label className="block"><span className={label}>{saudi ? t('Postal code') : t('Postal code or PO box')}</span><input className={field} value={row.postalCode} onChange={(e) => change(info.country, 'postalCode', e.target.value)} maxLength={12} placeholder={saudi ? t('5 digits') : ''} autoComplete="postal-code" data-testid={`input-postal-${info.country}`} /></label>
          </div>
        </fieldset>;
      })}
      <Problem text={problem} />
      {saved && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{saved}</p>}
      <button className={primary} disabled={saving} data-testid="button-save-tax-details">{saving ? t('Saving…') : t('Save tax details')}</button>
    </form>
  </details>;
}

/** Bills to pay first (overdue at the top), then the rest as they came. */
function billsInOrder<B extends { status: string; overdue?: boolean }>(rows: B[]): B[] {
  const rank = (row: B) => (row.status === 'due' ? (row.overdue ? 0 : 1) : 2);
  return rows.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row) - rank(b.row) || a.index - b.index).map(({ row }) => row);
}
const FIRST_PAID = 10;
export function BillingPage() {
  const invoiceData = useLoad(() => listInvoices());
  const invoices = { ...invoiceData, data: invoiceData.data?.invoices ?? null };
  // Online card payment isn't set up everywhere; then the bill is paid by bank transfer.
  const payOnline = invoiceData.data?.paymentReady !== false;
  const bankFor = (row: InvoiceRow) => invoiceData.data?.bankDetails?.[row.data.country ?? 'AE'] ?? null;
  const credits = useLoad(() => listCreditNotes().then((r) => r.creditNotes));
  const refunds = useRefunds();
  const [paying, setPaying] = useState('');
  const [justPaid, setJustPaid] = useState(false);
  // What happened to a payment, shown on the bill it was for.
  const [result, setResult] = useState<PayResult | null>(null);
  const [openId, setOpenId] = useState('');
  const [all, setAll] = useState(false);

  const pay = async (id: string) => {
    setPaying(id); setResult(null);
    // Only the amount and currency go to analytics, never the invoice or the company.
    const invoice = invoices.data?.find((row) => row.id === id);
    const money = invoice ? { value: invoice.data.totalAed, currency: invoice.data.currency ?? 'AED' } : {};
    track('begin_checkout', money);
    try {
      const paid = await payInvoice(id);
      const settled = paid.status === 'paid';
      if (settled) { track('purchase', money); setJustPaid(true); }
      setResult({ id, paid: settled });
      await invoices.refresh();
      // A paid bill moves to the other list: what it says stays in view.
      window.setTimeout(() => document.getElementById('pay-answer')?.scrollIntoView({ block: 'center' }), 60);
    } catch (error) { setResult({ id, problem: errorText(error) }); } finally { setPaying(''); }
  };
  const loaded = Boolean(invoices.data);
  // "Pay now" on Home and on an ad's page opens /billing#invoice-<id>: that bill opens once the list is in.
  useEffect(() => {
    const asked = /^#invoice-([\w-]+)$/.exec(window.location.hash)?.[1];
    if (!loaded || !asked) return;
    setOpenId(asked);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [loaded]);

  const ordered = billsInOrder(invoices.data ?? []);
  const due = ordered.filter((row) => row.status === 'due');
  const checking = ordered.filter((row) => row.status === 'pending');
  const past = ordered.filter((row) => row.status !== 'due' && row.status !== 'pending');
  const shownPast = all ? past : past.slice(0, FIRST_PAID);
  const open = ordered.find((row) => row.id === openId);
  const answered = result && !open ? ordered.find((row) => row.id === result.id) : undefined;
  const total = (rows: InvoiceRow[]) => moneyTotal(rows.map((row) => ({ amount: row.data.totalAed, currency: row.data.currency })), rows[0]?.data.currency);

  return <Page testId="billing" title={t('Bills')} actions={<><Link href="/campaigns" className="inline-flex min-h-[44px] items-center px-1 text-[14px] font-medium text-primary hover:underline sm:min-h-[38px]" data-testid="link-your-ads">{t('Your ads')}</Link><PageHelp topic="payment" /></>}>
    <Problem text={invoices.error} onRetry={invoices.refresh} />
    {justPaid && <DemoNextStep role="publisher" text={t('Paid. Next in this demo: open the screen owner, go to Screen health and get a player key to see the ad play.')} action={t('Open the screen owner')} />}
    {answered && answered.status !== 'due' && <div id="pay-answer"><PayAnswer row={answered} result={result} /></div>}
    {!invoices.data ? (invoices.error ? null : <Loading />) : <>
      <Section title={t('To pay')} action={due.length > 1 ? <b className="text-[17px] tabular-nums">{total(due)}</b> : undefined}>
        {due.length === 0 ? <p className={quietLine}>{ordered.length ? t('Nothing to pay.') : t('No bills yet. One is made when an ad is approved.')}</p> : <ul className={rowsCard}>{due.map((row, index) => <li key={row.id} id={`invoice-${row.id}`} className="scroll-mt-24 space-y-3 p-4 sm:px-5" data-testid={`invoice-${row.id}`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1 basis-[180px]"><h3 className="break-words text-[14px] font-semibold">{row.data.title}</h3><div className="mt-1"><InvoiceState row={row} /></div></div>
            <b className="text-[17px] font-semibold tabular-nums">{aed(row.data.totalAed, row.data.currency)}</b>
            <div className="flex gap-2">
              {payOnline && <button type="button" className={index === 0 ? primary : quiet} disabled={paying === row.id} onClick={() => void pay(row.id)} aria-label={tf('Pay {amount} for {title}', { amount: aed(row.data.totalAed, row.data.currency), title: row.data.title })} data-testid={`pay-${row.id}`}>{paying === row.id ? t('Paying…') : t('Pay')}</button>}
              <button type="button" className={!payOnline && index === 0 ? primary : quiet} onClick={() => setOpenId(row.id)} aria-label={tf('Open the bill for {title}', { title: row.data.title })} data-testid={`bill-open-${row.id}`}>{payOnline ? t('See the bill') : t('How to pay')}</button>
            </div>
          </div>
          <PayAnswer row={row} result={open ? null : result} />
        </li>)}</ul>}
      </Section>
      {checking.length > 0 && <Section title={t('Payments being checked')}>
        <ul className={rowsCard}>{checking.map((row) => <li key={row.id} id={`invoice-${row.id}`} className="flex scroll-mt-24 flex-wrap items-center gap-x-4 gap-y-3 p-4 text-[14px] sm:px-5" data-testid={`invoice-${row.id}`}>
          <div className="min-w-0 flex-1 basis-[180px]"><h3 className="break-words font-semibold">{row.data.title}</h3><p className="text-muted-foreground">{t("Please don't pay again. We'll show the answer here.")}</p></div>
          <b className="text-[17px] font-semibold tabular-nums">{aed(row.data.totalAed, row.data.currency)}</b>
          <button type="button" className={quiet} onClick={() => setOpenId(row.id)} data-testid={`bill-open-${row.id}`}>{t('See the bill')}</button>
        </li>)}</ul>
      </Section>}
      {past.length > 0 && <Section title={t('Paid')}>
        <ul className={rowsCard}>{shownPast.map((row) => <li key={row.id} id={`invoice-${row.id}`} className="scroll-mt-24" data-testid={`invoice-${row.id}`}>
          <button type="button" className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-start transition-colors first:rounded-t-xl hover:bg-muted/50 sm:px-5" onClick={() => setOpenId(row.id)} data-testid={`bill-open-${row.id}`}>
            <span className="min-w-0 flex-1"><span className="block break-words text-[14px] font-medium">{row.data.title}</span><span className="block text-[13px] text-muted-foreground">{day(row.data.payment?.at ?? row.data.issuedAt)}</span></span>
            <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4"><span className="text-[14px] tabular-nums">{aed(row.data.totalAed, row.data.currency)}</span><InvoiceState row={row} /></span>
            <ChevronRight size={16} className="shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
          </button>
        </li>)}</ul>
        {past.length > FIRST_PAID && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-bills">{all ? t('Show fewer') : tf('Show all {n}', { n: past.length })}</button>}
      </Section>}
      <Section title={t('Your company')}><CompanyCheckCard /><TaxDetailsForm /></Section>
    </>}
    {open && <BillPanel key={open.id} row={open} credits={(credits.data ?? []).filter((note) => note.data.invoiceId === open.id)} bank={bankFor(open)} payOnline={payOnline} paying={paying === open.id} result={result} onPay={() => void pay(open.id)} onClose={() => setOpenId('')}>
      {open.status === 'paid' && <RefundBox row={open} requests={refunds.data ?? []} onChanged={() => { void refunds.refresh(); void credits.refresh(); void invoices.refresh(); }} />}
    </BillPanel>}
  </Page>;
}

/** Current and coming bookings in view; finished ones behind one tap. */
const FIRST_BOOKINGS = 8;
function BookingGroups<B extends { id: string; status: string; data: { from: string; to: string } }>({ list, render }: { list: B[]; render: (rows: B[]) => ReactNode }) {
  const { now, past } = splitBookings(list);
  // A long list shows the next few first; the rest are one press away, so the page doesn't run for screens.
  const [all, setAll] = useState(false);
  const shown = all ? now : now.slice(0, FIRST_BOOKINGS);
  return <div className="space-y-3">
    {now.length > 0 && <p className={quietLine} data-testid="current-bookings-count">{tf('Running now or coming up ({n})', { n: now.length })}</p>}
    {now.length ? render(shown) : <p className={quietLine}>{t('Nothing booked right now or coming up.')}</p>}
    {now.length > FIRST_BOOKINGS && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-bookings">{all ? t('Show fewer') : tf('Show all {n}', { n: now.length })}</button>}
    {past.length > 0 && <details className="group" data-testid="past-bookings">
      <summary className={`${quiet} cursor-pointer list-none`}>{past.some((b) => b.status === 'released') ? tf('Finished or released bookings ({n})', { n: past.length }) : tf('Finished bookings ({n})', { n: past.length })}</summary>
      <div className="mt-3">{render(past)}</div>
    </details>}
  </div>;
}

// ------------------------------------------------------------------ owners: earnings and payouts

const FIRST_EARNED = 8;
export function EarningsPage() {
  const uid = useId();
  const data = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  // Payouts wait for the company check when ORKIVA asks for one, so the page says so instead of failing on a press.
  const companyCheck = useLoad(() => myCompanyCheck().catch(() => null));
  const payoutBlocked = Boolean(companyCheck.data?.required && companyCheck.data.status !== 'verified');
  const account = usePayoutAccount();
  const noAccount = Boolean(account.data && !account.data.account);
  const [amount, setAmount] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [all, setAll] = useState(false);
  // Screens in more than one country earn in more than one currency; each is paid out on its own.
  const currencies = data.data ? Object.entries(data.data.byCurrency ?? {}).filter(([c, sum]) => c === (data.data!.currency ?? 'AED') || sum.earnedAed > 0 || sum.paidOutAed > 0 || sum.paidAheadAed > 0).map(([c]) => c) : [];
  const currency = picked && currencies.includes(picked) ? picked : data.data?.currency ?? 'AED';
  const totals = data.data ? data.data.byCurrency?.[currency] ?? data.data.totals : null;
  const ready = (totals?.availableAed ?? 0) > 0;

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage('');
    try {
      const payout = await requestPayout(amount.trim() ? Number(amount.replace(/,/g, '')) : undefined, currency);
      setMessage(tf('Asked for {amount}. The ORKIVA team sends it to your bank.', { amount: aed(payout.data.amountAed, payout.data.currency) }));
      setAmount(''); await data.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const fold = (name: string, value: string, strong?: boolean) => <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'border-t border-border font-semibold' : ''}`}><dt className={strong ? '' : 'text-muted-foreground'}>{name}</dt><dd className="whitespace-nowrap tabular-nums">{value}</dd></div>;
  const earned = data.data?.earnings ?? [];

  return <Page testId="earnings" title={t('Bookings and earnings')} actions={<PageHelp topic="payout" />}>
    <Problem text={data.error || bookings.error} onRetry={() => Promise.all([data.refresh(), bookings.refresh()])} />
    {!data.data || !totals ? (data.error ? null : <Loading />) : <>
      {currencies.length > 1 && <Segmented name={t('Currency')} value={currency} options={currencies.map((c): [string, string] => [c, c])} onChange={(next: string) => setPicked(next)} testId="earnings-currency" />}
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 sm:gap-8">
          <Stat name={t('Ready to pay out')} value={aed(totals.availableAed, currency)} tone={ready ? 'good' : undefined} />
          <Stat name={t('On the way')} value={aed(totals.onTheWayAed, currency)} hint={totals.onTheWayAed > 0 ? t('Gets ready as each booked day runs') : undefined} />
        </div>
        {totals.paidAheadAed > 0 && <p className="rounded-lg bg-amber-500/10 px-4 py-3 text-[14px] text-amber-700 dark:text-amber-400" data-testid="earnings-paid-ahead">{tf('You were paid {amount} ahead for days that were later refunded. It comes off your next bookings.', { amount: aed(totals.paidAheadAed, currency) })}</p>}
        <details className="text-[14px]" data-testid="earnings-how">
          <summary className="cursor-pointer font-medium text-muted-foreground">{t('How this adds up')}</summary>
          <dl className="mt-1 max-w-md">
            {fold(t('Paid by brands'), aed(totals.grossAed, currency))}
            {fold(tf('ORKIVA fee ({n}%)', { n: data.data.feePercent }), totals.feeAed > 0 ? `− ${aed(totals.feeAed, currency)}` : aed(0, currency))}
            {fold(t('Your share'), aed(totals.earnedAed, currency), true)}
            {fold(t('Paid out to you'), aed(totals.paidOutAed, currency))}
          </dl>
        </details>
      </div>
      <Section title={t('Payouts')}>
        {/* The form is here only while there is money to send. What a payout still needs is said in its place. */}
        {ready && (payoutBlocked ? <p className={quietLine} data-testid="payout-needs-check">{companyCheck.data?.status === 'waiting' ? t('Payouts open once the ORKIVA team has checked your company.') : t('Verify your company first. Payouts open once the ORKIVA team has checked it.')}</p>
          : account.data?.account ? <form className={card} onSubmit={(event) => void ask(event)}>
            <label className={label} htmlFor={`${uid}-payout`}>{tf('Amount ({currency})', { currency })}</label>
            <div className="flex flex-wrap gap-2">
              <input id={`${uid}-payout`} aria-describedby={`${uid}-all`} className={`${field} sm:!w-[220px]`} inputMode="decimal" placeholder={String(totals.availableAed)} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-payout-amount" />
              <button className={primary} disabled={busy} data-testid="button-ask-payout">{busy ? t('Sending…') : t('Ask for payout')}</button>
            </div>
            <p id={`${uid}-all`} className="mt-1.5 text-[13px] text-muted-foreground">{t('Leave it empty to ask for everything that is ready.')}</p>
            {problem && <div className="mt-3"><Problem text={problem} /></div>}
          </form> : null)}
        {message && <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{message}</p>}
        <PayoutAccountCard account={account} urgent={ready && noAccount && !payoutBlocked} />
        <CompanyCheckCard onChanged={companyCheck.refresh} />
        {data.data.payouts.length > 0 && <ul className={rowsCard} data-testid="payout-list">{data.data.payouts.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-[14px] sm:px-5">
          <div className="min-w-0"><b className="font-semibold tabular-nums">{aed(p.data.amountAed, p.data.currency)}</b><p className="text-[13px] text-muted-foreground">{tf('Asked {when}', { when: when(p.data.requestedAt) })}{p.data.decision?.note || p.data.decision?.reference ? ` · ${p.data.decision.note || tf('Payment reference {ref}', { ref: p.data.decision.reference ?? '' })}` : ''}</p></div>
          <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${p.status === 'paid' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : p.status === 'rejected' ? 'bg-destructive/10 text-destructive' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>{p.status === 'paid' ? t('Sent') : p.status === 'rejected' ? t('Not sent') : p.status === 'pending' ? t('Being checked with the bank') : t('Waiting for ORKIVA')}</span>
        </li>)}</ul>}
      </Section>
      <Section title={t('Earned from paid invoices')}>
        {earned.length === 0 ? <p className={quietLine}>{t('Nothing yet.')}</p> : <>
          <ul className={rowsCard}>{(all ? earned : earned.slice(0, FIRST_EARNED)).map((e) => <li key={`${e.invoiceId}-${e.screenName}`} className="flex items-start justify-between gap-4 px-4 py-3 text-[14px] sm:px-5">
            <div className="min-w-0"><b className="break-words font-medium">{e.title}</b><p className="text-[13px] text-muted-foreground">{e.brandName} · {placeName(e.screenName, e.screenNameAr)} · {day(e.paidAt)}</p></div>
            <div className="shrink-0 text-end"><b className="font-semibold tabular-nums">{aed(e.netAed, e.currency)}</b><p className="text-[13px] text-muted-foreground">{e.onTheWayAed <= 0 ? tf('of {amount}', { amount: aed(e.grossAed, e.currency) }) : e.onTheWayAed >= e.netAed ? t('On the way') : tf('{amount} on the way', { amount: aed(e.onTheWayAed, e.currency) })}</p></div>
          </li>)}</ul>
          {earned.length > FIRST_EARNED && <button type="button" className={quiet} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-earned">{all ? t('Show fewer') : tf('Show all {n}', { n: earned.length })}</button>}
        </>}
      </Section>
      <Section title={t('Bookings on your screens')}>
        {!bookings.data ? (bookings.error ? null : <Loading />) : bookings.data.length === 0 ? <p className={quietLine}>{t('No bookings yet.')} <Link href="/listings" className="font-medium text-primary hover:underline">{t('Check your prices and slots')}</Link></p> :
          <BookingGroups list={bookings.data} render={(rows) => <ul className={rowsCard}>{rows.map((b) => <li key={b.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3 text-[14px] sm:px-5">
            <div className="min-w-0"><b className="break-words font-medium">{b.data.title}</b><p className="text-[13px] text-muted-foreground">{b.data.brandName} · {placeList(b.data.lines.map((l) => placeName(l.screenName, l.screenNameAr)))}</p></div>
            <div className="sm:text-end"><p className="whitespace-nowrap">{`${day(b.data.from)} – ${day(b.data.to)}`}</p><p className="text-[13px] text-muted-foreground">{bookingState(b)}</p></div>
          </li>)}</ul>} />}
      </Section>
    </>}
  </Page>;
}

// ------------------------------------------------------------------ brands and owners: their own team

/** Whether ORKIVA can send email now. Taken as on until read, so nothing flashes; the server decides in any case. */
function useEmailOn(): boolean {
  const options = useLoad(() => authOptions().catch(() => null));
  return options.data?.email?.configured !== false;
}

/** Shown once, when email is off: the one-time link, for the inviter to pass on. */
function InviteLink({ link, onCopied }: { link: { url: string; name: string }; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  return <div className="mt-3 rounded-lg bg-amber-500/10 p-4 text-[14px]" data-testid="invite-link">
    <b>{tf('Send this link to {name} yourself. Nothing was emailed.', { name: link.name })}</b>
    <code dir="ltr" className="mt-2 block break-all rounded-lg bg-background px-3 py-2 text-[13px]">{link.url}</code>
    <p className="mt-2 text-muted-foreground">{t('It works once, for 7 days, and it is shown only now. Anyone who has it can join in their name, so send it only to them.')}</p>
    <button type="button" className={`${quiet} mt-2`} onClick={() => { void navigator.clipboard?.writeText(link.url).then(() => { setCopied(true); onCopied?.(); }); }}>{copied ? t('Copied') : t('Copy the link')}</button>
  </div>;
}

export function TeamPage() {
  const { session } = useWorkspace();
  const team = useLoad(() => listTeam());
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const emailOn = useEmailOn();
  const [removing, setRemoving] = useState('');
  const [removeProblem, setRemoveProblem] = useState('');
  const [removed, setRemoved] = useState('');
  const owner = (team.data ?? []).some((m: TeamMember) => m.role === 'Owner' && m.email === session?.email);
  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage('');
    try {
      const invited = await invitePerson({ name: name.trim(), email: email.trim(), kind: 'colleague' });
      setLink(invited.link ? { url: invited.link, name: name.trim() } : null);
      setMessage(invited.link ? '' : tf('Invitation sent to {email}. The link works for 7 days.', { email: email.trim() }));
      setName(''); setEmail(''); await team.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const remove = async (member: TeamMember) => {
    setRemoving(member.id); setRemoveProblem(''); setRemoved('');
    try { await removeTeamMember(member.id); setRemoved(tf('{name} was removed and signed out.', { name: member.name })); await team.refresh(); } catch (error) { setRemoveProblem(errorText(error)); } finally { setRemoving(''); }
  };
  return <Page testId="team" title={t('Your team')}>
    <Problem text={team.error || removeProblem} onRetry={team.error ? team.refresh : undefined} />
    {removed && <p role="status" className="text-[14px] text-emerald-600" data-testid="team-removed">{removed}</p>}
    {!team.data ? (team.error ? null : <Loading />) : <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[480px] text-[14px]"><thead><tr className="text-start text-muted-foreground"><th className="p-3">{t('Name')}</th><th className="p-3">{t('Email')}</th><th className="p-3">{t('Role')}</th><th className="p-3">{t('State')}</th>{owner && <th className="p-3"><span className="sr-only">{t('Remove')}</span></th>}</tr></thead><tbody>
      {team.data.map((m) => <tr key={m.email} className="border-t border-border"><td className="p-3 font-semibold">{m.name}</td><td data-label={t('Email')} className="break-all p-3">{m.email}</td><td data-label={t('Role')} className="p-3">{t(m.role)}</td><td data-label={t('State')} className="p-3">{m.status === 'active' ? t('Can sign in') : t('Invited, not joined yet')}</td>{owner && <td className="p-3 text-end max-lg:text-start">{m.role !== 'Owner' && <ConfirmStep tone="danger" label={t('Remove')} busy={removing === m.id} testId={`team-remove-${m.id}`}
        question={tf("Remove {name}? They are signed out at once and can't come back unless you invite them again. Their work stays.", { name: m.name })} yes={t('Yes, remove')} onYes={() => remove(m)} />}</td>}</tr>)}
      {team.data.length === 0 && session && <tr className="border-t border-border"><td className="p-3 font-semibold">{session.name}</td><td data-label={t('Email')} className="break-all p-3">{session.email}</td><td data-label={t('Role')} className="p-3">{t('You')}</td><td data-label={t('State')} className="p-3">{t('Can sign in')}</td></tr>}
    </tbody></table></div>}
    {team.data && !owner && <p className="text-[14px] text-muted-foreground">{t('To add someone, ask the owner of your company\'s account.')}</p>}
    {owner && <Section title={t('Invite a colleague')}><form className={card} onSubmit={invite}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label><span className={label}>{t('Full name')}</span><input className={field} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span className={label}>{t('Work email')}</span><input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className={primary} disabled={busy}>{busy ? t('One moment…') : emailOn ? t('Send invitation') : t('Make an invitation link')}</button>
      </div>
      {!emailOn && <p className="mt-2 text-[14px] text-muted-foreground" data-testid="invite-email-off">{t("ORKIVA can't send email right now, so you get a link to send them yourself.")}</p>}
      <Problem text={problem} />
      {message && <p role="status" className="mt-2 text-[14px] text-emerald-600">{message}</p>}
      {link && <InviteLink link={link} />}
    </form></Section>}
  </Page>;
}

// ------------------------------------------------------------------ ORKIVA team: admin

/** Which government office reviews which country. */
function RegulatorCountriesPanel() {
  const offices = useLoad(() => listRegulators());
  // The server says who may change which office reviews which country (a Super Admin); everyone else sees it read-only.
  const canChangeOffices = offices.data?.canChange === true;
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const toggle = async (organizationId: string, current: Country[], code: Country) => {
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    if (!next.length) { setProblem(t('Each office reviews at least one country.')); return; }
    setBusy(organizationId); setProblem('');
    try { await saveRegulatorCountries(organizationId, next); await offices.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <Section title={t('Countries and regulators')} hint={t('Each office reviews only its own countries.')} testId="regulator-countries">
    <Problem text={offices.error || problem} onRetry={offices.error ? offices.refresh : undefined} />
    {!offices.data ? (offices.error ? null : <Loading />) : <>
      {offices.data.offices.length === 0
        ? <p className={quietLine}>{canChangeOffices ? t('No office yet. Invite its first reviewer under People.') : t('No office yet.')}</p>
        : <ul className={rowsCard}>{offices.data.offices.map((o) => <li key={o.organizationId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-[14px] sm:px-5" data-testid={`office-${o.organizationId}`}>
          <b className="min-w-0 break-words font-semibold">{o.name}</b>
          {canChangeOffices
            ? <div role="group" aria-label={o.name} className="flex flex-wrap gap-x-4 gap-y-1">{COUNTRIES.map((c) => <label key={c.code} className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-[32px]"><input type="checkbox" className="h-4 w-4" disabled={busy === o.organizationId} checked={o.countries.includes(c.code)} onChange={() => void toggle(o.organizationId, o.countries, c.code)} />{t(c.name)}</label>)}</div>
            : <span className="text-muted-foreground" data-testid={`office-countries-${o.organizationId}`}>{placeList(COUNTRIES.filter((c) => o.countries.includes(c.code)).map((c) => t(c.name)))}</span>}
        </li>)}</ul>}
      <p className="text-[13px] text-muted-foreground">{offices.data.countries.map((c) => tf('{country}: {currency}, VAT {n}%', { country: t(c.name), currency: c.currency, n: c.vatPercent })).join(' · ')}</p>
      {!canChangeOffices && <p className="text-[13px] text-muted-foreground" data-testid="regulator-countries-read-only">{t('Only a Super Admin can change this.')}</p>}
    </>}
  </Section>;
}

/** Programmatic partners: the team gives an exchange or DSP a key to read screens and send orders. */
function PartnersPanel() {
  const loaded = useLoad(() => listPartners());
  const partners = { data: loaded.data?.partners, error: loaded.error, refresh: loaded.refresh };
  // Only a Super Admin issues a key (the server's rule); any team member may still turn one off.
  const canCreate = loaded.data?.canCreate === true;
  const [form, setForm] = useState({ name: '', contactEmail: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [key, setKey] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setKey('');
    try {
      const made = await createPartner({ name: form.name.trim(), contactEmail: form.contactEmail.trim() });
      setKey(made.key);
      setForm({ name: '', contactEmail: '' });
      await partners.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const [done, setDone] = useState('');
  const revoke = async (id: string, name: string) => {
    setBusy(true); setProblem(''); setDone('');
    try { await revokePartner(id); setDone(tf("{name}'s key is off.", { name })); await partners.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const rows = partners.data ?? [];
  return <Section title={t('Programmatic partners')} hint={t('Partners book through the API. Their ads still get checked.')} testId="partners-panel">
    <Problem text={partners.error} onRetry={partners.refresh} />
    {!loaded.data ? (loaded.error ? null : <Loading />) : rows.length === 0 ? <p className={quietLine}>{t('No partners yet.')}</p> : <ul className={rowsCard}>{rows.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-[14px] sm:px-5">
      <div className="min-w-0"><b className="break-words font-semibold">{p.name}</b><p className="break-all text-[13px] text-muted-foreground">{p.contactEmail}</p>
        <p className="text-[13px] text-muted-foreground">{t('Key starts')} <bdi dir="ltr">{p.keyPrefix}…</bdi> · {t('Last used')} {p.lastUsedAt ? when(p.lastUsedAt) : t('Not yet')}</p></div>
      {p.status === 'active' ? <ConfirmStep tone="danger" label={t('Turn off key')} question={tf("Turn off {name}'s key? It stops working at once and can't be turned on again. They would need a new key.", { name: p.name })} yes={t('Yes, turn it off')} busy={busy} onYes={() => revoke(p.id, p.name)} testId={`partner-off-${p.id}`} /> : <span className="text-muted-foreground">{t('Turned off')}</span>}
    </li>)}</ul>}
    {done && <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{done}</p>}
    {key && <div className="rounded-lg bg-amber-500/10 p-4 text-[14px]" data-testid="partner-key">
      <b>{t("Copy this key now. It won't be shown again.")}</b>
      <code dir="ltr" className="mt-1 block select-all break-all text-start">{key}</code>
      <p className="mt-1 text-muted-foreground">{t('The partner sends it as "Authorization: Partner <key>" to /api/partner/inventory and /api/partner/orders.')}</p>
    </div>}
    <Problem text={problem} />
    {loaded.data && (canCreate ? <form className={`${card} grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end`} onSubmit={submit}>
      <label><span className={label}>{t('Partner name')}</span><input className={field} required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-partner-name" /></label>
      <label><span className={label}>{t('Contact email')}</span><input className={field} required type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} data-testid="input-partner-email" /></label>
      <button className={primary} disabled={busy} data-testid="button-add-partner">{t('Add partner')}</button>
    </form> : <p className="text-[13px] text-muted-foreground" data-testid="partners-read-only">{t('Only a Super Admin can add a partner. Any team member can turn off a key.')}</p>)}
  </Section>;
}

/** Invites a government reviewer or a team member, beside the list of people. Super Admins only. */
function InvitePanel({ onInvited, onClose }: { onInvited: () => void; onClose: () => void }) {
  const offices = useLoad(() => listRegulators().then((r) => r.offices));
  const emailOn = useEmailOn();
  // officeId: an office already here, or '' for a new one.
  const [form, setForm] = useState({ email: '', name: '', kind: 'regulator' as 'regulator' | 'team', officeId: '', organizationName: '', countries: ['AE'] as Country[] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (patch: Partial<typeof form>) => { setMessage(''); setForm((current) => ({ ...current, ...patch })); };
  const reviewer = form.kind === 'regulator';
  const newOffice = reviewer && !form.officeId;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setMessage(''); setLink(null); setCopied(false);
    try {
      const invited = await invitePerson({ email: form.email.trim(), name: form.name.trim(), kind: form.kind,
        ...(reviewer && form.officeId ? { organizationId: form.officeId } : {}), ...(newOffice ? { organizationName: form.organizationName.trim() || undefined, countries: form.countries } : {}) });
      setLink(invited.link ? { url: invited.link, name: form.name.trim() } : null);
      setForm((current) => ({ ...current, email: '', name: '' }));
      setMessage(invited.link ? '' : tf('Invitation sent to {email}. The link works for 7 days.', { email: form.email.trim() }));
      onInvited();
      await offices.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <SidePanel testId="invite-panel" title={t('Invite someone')} onClose={onClose}
    unsaved={link && !copied ? t('The link is shown only now. Copy it before you close.') : form.email || form.name || form.organizationName && newOffice ? t("This invitation isn't sent yet.") : ''}
    footer={<button type="submit" form="invite-people" className={`${primary} max-sm:w-full`} disabled={busy || (newOffice && !form.countries.length)} data-testid="invite-send">{busy ? t('One moment…') : emailOn ? t('Send invitation') : t('Make an invitation link')}</button>}>
    <form id="invite-people" className="space-y-4" onSubmit={submit} data-testid="invite-people">
      {!emailOn && <p className="rounded-lg bg-amber-500/10 px-4 py-3 text-[14px]" data-testid="invite-email-off">{t("Email isn't set up, so you get a one-time link to pass on yourself. Reviewers and ORKIVA staff also need an emailed code at each sign-in, so set up email before they start.")}</p>}
      <label className="block"><span className={label}>{t('Who')}</span><select className={field} value={form.kind} onChange={(e) => set({ kind: e.target.value as 'regulator' | 'team' })} data-testid="invite-kind"><option value="regulator">{t('Government reviewer')}</option><option value="team">{t('ORKIVA team member')}</option></select></label>
      {reviewer && <label className="block"><span className={label}>{t('Government office')}</span><select className={field} value={form.officeId} onChange={(e) => set({ officeId: e.target.value })} data-testid="invite-office">
        <option value="">{t('A new office')}</option>
        {(offices.data ?? []).map((office) => <option key={office.organizationId} value={office.organizationId}>{office.name}</option>)}
      </select></label>}
      {newOffice && <label className="block"><span className={label}>{t("The new office's name")}</span><input className={field} required minLength={2} placeholder={t('e.g. Dubai Municipality')} value={form.organizationName} onChange={(e) => set({ organizationName: e.target.value })} data-testid="invite-office-name" /></label>}
      {newOffice && <fieldset><legend className={label}>{t('Reviews ads for')}</legend><div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px]" data-testid="invite-countries">{COUNTRIES.map((c) => <label key={c.code} className="flex min-h-[44px] cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={form.countries.includes(c.code)}
        onChange={() => set({ countries: form.countries.includes(c.code) ? form.countries.filter((x) => x !== c.code) : [...form.countries, c.code] })} />{t(c.name)}</label>)}</div></fieldset>}
      {reviewer && form.officeId && <p className={quietLine}>{tf('They join this office and review the same countries: {countries}.', { countries: placeList((offices.data?.find((o) => o.organizationId === form.officeId)?.countries ?? []).map((c) => t(countryName(c)))) })}</p>}
      <label className="block"><span className={label}>{t('Full name')}</span><input className={field} required minLength={2} value={form.name} onChange={(e) => set({ name: e.target.value })} data-testid="invite-name" /></label>
      <label className="block"><span className={label}>{t('Email')}</span><input className={field} required type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} data-testid="invite-email" /></label>
      <Problem text={problem} />
      {message && <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{message}</p>}
      {link && <InviteLink link={link} onCopied={() => setCopied(true)} />}
    </form>
  </SidePanel>;
}

function PeopleAdmin() {
  const { session } = useWorkspace();
  const canInvite = session?.role === 'Super Admin';
  const [inviting, setInviting] = useState(false);
  const [round, setRound] = useState(0);
  return <Page testId={ADMIN_PARTS.people.testId} title={t(ADMIN_PARTS.people.title)} actions={canInvite ? <button type="button" className={primary} onClick={() => setInviting(true)} data-testid="button-invite">{t('Invite')}</button> : undefined}>
    {!canInvite && <p className={quietLine}>{t('Only a Super Admin can see and invite people.')}</p>}
    <AccountsPanel round={round} />
    <DeletionRequestsPanel />
    {inviting && <InvitePanel onInvited={() => setRound((n) => n + 1)} onClose={() => setInviting(false)} />}
  </Page>;
}

/**
 * The ORKIVA team's admin, one page per part instead of everything on one
 * screen. Each part has its own address and sits in the admin menu
 * (components/admin-sections.ts): the dashboard at /admin-overview, then
 * /admin/money, /admin/commission, /admin/company-checks, /admin/settings, /admin/people and /admin/partners.
 * Every panel is the same as before; only where it is shown changed.
 */
export type AdminPart = 'dashboard' | 'money' | 'commission' | 'pricing' | 'checks' | 'settings' | 'people' | 'partners';
const ADMIN_PARTS: Record<AdminPart, { title: string; intro?: string; testId: string }> = {
  dashboard: { title: 'Admin dashboard', testId: 'admin-overview' },
  money: { title: 'Payouts and invoices', testId: 'admin-money' },
  commission: { title: 'Commission', intro: 'What ORKIVA keeps from owners and adds for brands, and companies with their own rate.', testId: 'admin-commission' },
  pricing: { title: 'Pricing page and custom deals', testId: 'admin-pricing' },
  checks: { title: 'Company checks', testId: 'admin-company-checks' },
  settings: { title: 'Who reviews', testId: 'admin-settings' },
  people: { title: 'People', testId: 'admin-people' },
  partners: { title: 'Partners and email', testId: 'admin-partners' },
};

export function AdminOverviewPage({ part = 'dashboard' }: { part?: AdminPart }) {
  const needsData = part === 'dashboard' || part === 'money' || part === 'commission' || part === 'pricing';
  const [, navigate] = useLocation();
  const data = useLoad(() => (needsData ? adminOverview() : Promise.resolve(null)), [needsData]);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = ADMIN_PARTS[part];
  // The dashboard's own counts: company checks waiting and the customer list's.
  const checks = useLoad(() => (part === 'dashboard' ? listCompanyChecks().catch(() => null) : Promise.resolve(null)), [part]);
  const customers = useLoad(() => (part === 'dashboard' ? crmDashboard().catch(() => null) : Promise.resolve(null)), [part]);
  const checksWaiting = checks.data ? checks.data.checks.filter((row) => row.status === 'waiting').length : null;
  const crm = customers.data && customers.data.level !== 'none' ? customers.data.totals : null;

  if (part === 'people') return <PeopleAdmin />;
  const page = (children: ReactNode) => <Page testId={shown.testId} title={t(shown.title)} intro={shown.intro ? t(shown.intro) : undefined}>{children}</Page>;
  if (part === 'checks') return page(<CompanyChecksPanel />);
  if (part === 'settings') return page(<><ApprovalAuthoritySetting /><RegulatorCountriesPanel /><CountriesLinkCard /></>);
  if (part === 'partners') return page(<><PartnersPanel /><EmailSettings /></>);

  return page(<>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : (() => {
      if (part === 'commission') return <CommissionPanel organizations={data.data.organizations} onSaved={data.refresh} prefill={commissionPrefillFromAddress()} />;
      if (part === 'pricing') return <>
        <PricingPageEditor />
        <DealRequestsPanel onSetRate={(row) => {
          // "Set a custom rate" opens the company-rate form on the Commission page, filled in.
          const prefill = dealPrefillFor(row, data.data!.organizations);
          navigate(`/admin/commission?${new URLSearchParams({ deal: prefill.organizationId, note: prefill.note }).toString()}`);
        }} />
      </>;
      if (part === 'money') return <MoneyPanels data={data.data} onChanged={data.refresh} />;
      const tot = data.data.totals;
      const payouts = data.data.payouts.filter((p) => p.status === 'requested').length;
      const unpaid = data.data.invoices.filter((i) => i.status === 'due').length;
      // Money is kept per currency. Show AED, or the currency with bookings when there are no AED ones.
      const others = data.data.otherCurrencies ?? {};
      const codes = ['AED', ...Object.keys(others)];
      const aedQuiet = !tot.paidAed && !tot.dueAed;
      const cur = picked && codes.includes(picked) ? picked : aedQuiet && codes.length > 1 ? codes[1]! : 'AED';
      const o = others[cur];
      return <>
        <Section title={t('Waiting on the team')}>
          <WaitingList rows={[
            { id: 'ads', href: '/approvals-queue', name: t('Ads waiting for approval'), value: tot.adsWaiting },
            ...(tot.paymentsPending || tot.payoutsPending ? [{ id: 'pending', href: '/admin/money', name: t('Payments to check'), value: (tot.paymentsPending ?? 0) + (tot.payoutsPending ?? 0), tone: 'bad' as const }] : []),
            { id: 'payouts', href: '/admin/money', name: t('Payouts to send'), value: payouts, hint: payouts ? aed(tot.payoutsRequestedAed) : undefined },
            { id: 'invoices', href: '/admin/money', name: t('Unpaid invoices'), value: unpaid, tone: tot.invoicesOverdue ? 'bad' : 'warn' },
            { id: 'checks', href: '/admin/company-checks', name: t('Company checks waiting'), value: checksWaiting },
            { id: 'support', href: '/support-inbox', name: t('Open support requests'), value: tot.openTickets },
            { id: 'customers', href: '/admin/customers', name: t('Customers needing attention'), value: crm ? crm.needingAttention : null },
          ]} />
        </Section>
        <Section title={t('Screens and bookings')}>
          <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
            <Stat name={t('Screens online')} value={tf('{online} of {screens}', { online: tot.online, screens: tot.screens })} tone={tot.online < tot.screens ? 'warn' : undefined} />
            <Stat name={t('Listed for booking')} value={`${tot.listed}${tot.paused ? tf(' ({n} paused)', { n: tot.paused }) : ''}`} hint={tot.waitingPermit ? (tot.waitingPermit === 1 ? t('1 more once its permit is checked') : tf('{n} more once their permits are checked', { n: tot.waitingPermit })) : undefined} />
            <Stat name={t('Bookings')} value={tf('{booked} booked, {held} waiting', { booked: tot.bookingsConfirmed, held: tot.bookingsHeld })} />
          </div>
        </Section>
        <Section title={t('Money')} action={codes.length > 1 ? <Segmented name={t('Money in')} value={cur} options={codes.map((c): [string, string] => [c, c])} onChange={(next: string) => setPicked(next)} testId="admin-currency" /> : undefined}>
          <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4" data-testid="admin-money">
            {cur === 'AED' || !o ? <>
              <Stat name={t('Owed by brands')} value={aed(tot.dueAed)} tone={tot.invoicesOverdue ? 'bad' : undefined} />
              <Stat name={t('Paid by brands')} value={aed(tot.paidAed)} hint={tot.refundedAed ? tf('After {amount} given back', { amount: aed(tot.refundedAed) }) : undefined} />
              <Stat name={t('Platform fees')} value={aed(tot.feesAed)} hint={tf('{owners} from owners ({ownerPercent}%), {brands} from brands ({brandPercent}%)', { owners: aed(tot.ownerFeesAed), ownerPercent: tot.ownerPercent, brands: aed(tot.brandFeesAed), brandPercent: tot.brandPercent })} />
              <Stat name={t('Government share')} value={aed(tot.governmentShareAed ?? 0)} hint={tf('{n}% of UAE fees goes to the regulator. ORKIVA keeps {amount}.', { n: tot.governmentPercent?.AE ?? 0, amount: aed(tot.orkivaNetAed ?? tot.feesAed) })} />
            </> : <>
              <Stat name={t('Owed by brands')} value={aed(o.due, cur)} />
              <Stat name={t('Paid by brands')} value={aed(o.paid, cur)} hint={o.refunded ? tf('After {amount} given back', { amount: aed(o.refunded, cur) }) : undefined} />
              <Stat name={t('Platform fees')} value={aed(o.fees, cur)} hint={tf('Owners {owner}%, brands {brand}%', { owner: tot.ownerPercent, brand: tot.brandPercent })} />
              <Stat name={t('Government share')} value={aed(o.government ?? 0, cur)} hint={tf('ORKIVA keeps {amount}.', { amount: aed(o.net ?? Math.round(((o.fees ?? 0) - (o.government ?? 0)) * 100) / 100, cur) })} />
            </>}
          </div>
        </Section>
        <p className="flex flex-wrap gap-x-6 text-[14px]">{([['/screen-health', t('Screen health')], ['/listings', t('Prices and slots')]] as const).map(([href, name]) => <Link key={href} href={href} className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">{name}</Link>)}</p>
      </>;
    })()}
  </>);
}

// ------------------------------------------------------------------ ORKIVA team: money

/** Payouts to send, bills not paid yet, refund requests and credit notes. */
function MoneyPanels({ data, onChanged }: { data: AdminOverview; onChanged: () => Promise<unknown> | void }) {
  const [problem, setProblem] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  // What a money action did, said at the top of the page.
  const [done, setDone] = useState('');
  // Payouts whose bank account finance has checked with the owner, when it changed lately.
  const [checkedAccounts, setChecked] = useState<Record<string, boolean>>({});
  const run = async (id: string, action: () => Promise<unknown>, after: string | ((result: unknown) => string)) => {
    setBusy(id); setProblem(''); setDone('');
    try { const result = await action(); setDone(typeof after === 'function' ? after(result) : after); await onChanged(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const note = (id: string) => notes[id] ?? '';
  const setNoteFor = (id: string, value: string) => setNotes((all) => ({ ...all, [id]: value }));
  const waiting = data.payouts.filter((p) => p.status === 'requested');
  const unpaid = data.invoices.filter((i) => i.status === 'due');
  const fold = 'inline-flex min-h-[44px] cursor-pointer items-center text-[14px] font-medium text-muted-foreground hover:text-foreground sm:min-h-[32px]';
  return <>
    {(done || problem) && <div className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 rounded-lg bg-card">
      {done && <p role="status" className="rounded-lg border border-emerald-600/25 bg-emerald-50 px-4 py-3 text-[14px] font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" data-testid="money-done">{done}</p>}
      <Problem text={problem} />
    </div>}
    <PaymentsToCheck data={data} busy={busy} onSettle={(id, action, after) => run(id, action, after)} />
    <Section title={t('Payouts to send')} action={waiting.length > 0 ? <CopyPayouts rows={waiting} /> : undefined}>
      {waiting.length === 0 ? <p className={quietLine}>{t('No payouts waiting.')}</p> : <ul className={rowsCard}>{waiting.map((p, index) => {
        const amount = aed(p.data.amountAed, p.data.currency);
        const name = p.data.ownerName;
        const unchecked = p.accountChanged && !checkedAccounts[p.id];
        return <li key={p.id} className="space-y-3 p-4 text-[14px] sm:px-5" data-testid={`payout-${p.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="break-words font-semibold">{name}</b><p className="text-[13px] text-muted-foreground">{tf('Asked by {name} · {when}', { name: p.data.requestedBy, when: when(p.data.requestedAt) })}</p></div><b className="text-[17px] font-semibold tabular-nums">{amount}</b></div>
          <PayoutBankDetails payoutId={p.id} changed={p.accountChanged} checked={checkedAccounts[p.id]} onChecked={(checked) => setChecked((all) => ({ ...all, [p.id]: checked }))} />
          <div className="flex flex-wrap gap-2">
            <ConfirmStep tone={index === 0 ? 'main' : 'plain'} label={t('Send with payment provider')} busy={busy === p.id} disabled={unchecked} testId={`payout-send-${p.id}`}
              question={tf("Send {amount} to {name} now? Once it's sent you can't take it back here.", { amount, name })} yes={tf('Yes, send {amount}', { amount })}
              onYes={() => run(p.id, () => decidePayout(p.id, 'send', note(p.id), '', checkedAccounts[p.id]), (result) => { const live = (result as { data?: { decision?: { live?: boolean } } }).data?.decision?.live; return tf(live ? '{amount} was sent to {name}. They were told by email.' : '{amount} to {name} is recorded as sent on the test ledger. No real money moved.', { amount, name }); })} />
          </div>
          <details data-testid={`payout-more-${p.id}`}><summary className={fold}>{t('Paid by bank transfer, or reject')}</summary>
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 basis-[220px]"><span className={label}>{t('Bank transfer reference')}</span><input className={field} value={note(`ref-${p.id}`)} onChange={(e) => setNoteFor(`ref-${p.id}`, e.target.value)} data-testid={`payout-ref-${p.id}`} /></label>
                <ConfirmStep label={t('Mark paid by bank transfer')} busy={busy === p.id} disabled={note(`ref-${p.id}`).trim().length < 4 || unchecked} testId={`payout-paid-${p.id}`}
                  question={tf('Mark {amount} to {name} as paid, with reference {ref}? Do this only after the bank shows the transfer.', { amount, name, ref: note(`ref-${p.id}`).trim() })} yes={t('Yes, mark it paid')}
                  onYes={() => run(p.id, () => decidePayout(p.id, 'paid-by-transfer', note(p.id), note(`ref-${p.id}`).trim(), checkedAccounts[p.id]), tf('{amount} to {name} is marked as paid.', { amount, name }))} />
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 basis-[220px]"><span className={label}>{t('Note (needed to reject)')}</span><input className={field} value={note(p.id)} onChange={(e) => setNoteFor(p.id, e.target.value)} data-testid={`payout-note-${p.id}`} /></label>
                <ConfirmStep tone="danger" label={t('Reject')} busy={busy === p.id} disabled={note(p.id).trim().length < 5} testId={`payout-reject-${p.id}`}
                  question={tf('Reject the payout of {amount} to {name}? They get your note, and the money stays ready for them to ask again.', { amount, name })} yes={t('Yes, reject it')}
                  onYes={() => run(p.id, () => decidePayout(p.id, 'reject', note(p.id)), tf('The payout to {name} was rejected. They have your note.', { name }))} />
              </div>
            </div>
          </details>
        </li>;
      })}</ul>}
    </Section>

    <Section title={t('Unpaid invoices')}>
      {unpaid.length === 0 ? <p className={quietLine}>{t('Every invoice is paid.')}</p> : <ul className={rowsCard}>{unpaid.map((row) => {
        const amount = aed(row.data.totalAed, row.data.currency);
        return <li key={row.id} className="p-4 text-[14px] sm:px-5" data-testid={`unpaid-${row.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1"><div className="min-w-0"><b className="break-words font-semibold">{row.data.brandName}</b> · {row.data.title}<p className="text-[13px] text-muted-foreground">{billName(row)}</p></div><span className="flex items-center gap-3"><b className="font-semibold tabular-nums">{amount}</b><InvoiceState row={row} /></span></div>
          <details className="mt-1"><summary className={fold} data-testid={`unpaid-more-${row.id}`}>{t('Mark paid or cancel')}</summary>
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 basis-[220px]"><span className={label}>{t('Bank transfer reference')}</span><input className={field} data-testid={`invoice-ref-${row.id}`} value={note(row.id)} onChange={(e) => setNoteFor(row.id, e.target.value)} /></label>
                <ConfirmStep label={t('Mark paid by bank transfer')} busy={busy === row.id} disabled={note(row.id).trim().length < 4} testId={`button-mark-paid-${row.id}`}
                  question={tf('Mark {amount} from {name} as paid, with reference {ref}? Their ad can then play. Do this only after the money is in the bank.', { amount, name: row.data.brandName, ref: note(row.id).trim() })} yes={t('Yes, mark it paid')}
                  onYes={() => run(row.id, () => markInvoicePaid(row.id, note(row.id)), tf('The bill of {amount} for {name} is marked as paid.', { amount, name: row.data.brandName }))} />
              </div>
              {row.data.submissionId && <CancelUnpaid title={row.data.title} busy={busy === row.id} onCancel={() => run(row.id, () => cancelAd(row.data.submissionId!), t('The ad and its bill are cancelled, and the slots are free again.'))} id={row.id} />}
              <InvoiceReference id={row.id} />
            </div>
          </details>
        </li>;
      })}</ul>}
    </Section>

    <RefundRequestsPanel />
    <CreditNotesPanel />
  </>;
}

/** Payments and payouts the payment company never answered about. Finance looks each one up there, then says what happened. */
function PaymentsToCheck({ data, busy, onSettle }: { data: AdminOverview; busy: string; onSettle: (id: string, action: () => Promise<unknown>, after: string) => void }) {
  const [words, setWords] = useState<Record<string, { reason?: string; reference?: string }>>({});
  const rows = [
    ...data.invoices.filter((row) => row.status === 'pending').map((row) => ({ kind: 'invoices' as const, id: row.id, name: row.data.brandName, what: tf('Payment for {title}', { title: row.data.title }), amount: aed(row.data.totalAed, row.data.currency), at: row.data.paymentTry?.at ?? row.updatedAt })),
    ...data.payouts.filter((row) => row.status === 'pending').map((row) => ({ kind: 'payouts' as const, id: row.id, name: row.data.ownerName, what: t('Payout'), amount: aed(row.data.amountAed, row.data.currency), at: row.data.paymentTry?.at ?? row.updatedAt })),
  ];
  if (!rows.length) return null;
  return <Section title={t('Payments to check')}>
    <p className={quietLine}>{t("The payment company didn't say whether these went through. Look each one up there by its reference below, then say what you found. Nothing can be paid or sent twice until you do.")}</p>
    <ul className={rowsCard}>{rows.map((row) => {
      const typed = words[row.id] ?? {};
      const put = (part: { reason?: string; reference?: string }) => setWords((all) => ({ ...all, [row.id]: { ...all[row.id], ...part } }));
      const reason = (typed.reason ?? '').trim();
      const reference = (typed.reference ?? '').trim();
      return <li key={row.id} className="space-y-3 p-4 text-[14px] sm:px-5" data-testid={`pending-${row.id}`}>
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="break-words font-semibold">{row.name}</b><p className="text-[13px] text-muted-foreground">{row.what} · {when(row.at)}</p></div><b className="text-[17px] font-semibold tabular-nums">{row.amount}</b></div>
        <InvoiceReference id={row.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className={label}>{t('How you checked')}</span><input className={field} maxLength={300} value={typed.reason ?? ''} onChange={(e) => put({ reason: e.target.value })} data-testid={`pending-reason-${row.id}`} /></label>
          <label><span className={label}>{t("The payment company's reference, if it went through")}</span><input className={field} maxLength={80} value={typed.reference ?? ''} onChange={(e) => put({ reference: e.target.value })} data-testid={`pending-ref-${row.id}`} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <ConfirmStep label={t('It went through')} busy={busy === row.id} disabled={reason.length < 5 || reference.length < 4} testId={`pending-moved-${row.id}`}
            question={tf('Record that {amount} went through for {name}?', { amount: row.amount, name: row.name })} yes={t('Yes, it went through')}
            onYes={() => onSettle(row.id, () => settlePayment(row.kind, row.id, { moved: true, reason, reference }), tf('{amount} for {name} is recorded as paid.', { amount: row.amount, name: row.name }))} />
          <ConfirmStep label={t('No money moved')} busy={busy === row.id} disabled={reason.length < 5} testId={`pending-not-moved-${row.id}`}
            question={tf('Record that no money moved for {name}? It can then be paid or sent again.', { name: row.name })} yes={t('Yes, no money moved')}
            onYes={() => onSettle(row.id, () => settlePayment(row.kind, row.id, { moved: false, reason }), tf('Recorded: no money moved for {name}.', { name: row.name }))} />
        </div>
      </li>;
    })}</ul>
  </Section>;
}

/**
 * The waiting payouts as plain lines, one per owner, with a total per currency, for finance or the bank's
 * batch transfer. Nothing is paid by copying: each payout is still marked here once it's sent.
 */
function CopyPayouts({ rows }: { rows: Array<{ id: string; data: { ownerName: string; amountAed: number; currency?: string; requestedAt: string } }> }) {
  const [copied, setCopied] = useState(false);
  // Names are the owners' own text: one cell each, never a formula and never a second column or row when pasted.
  const cell = (value: string) => csvCell(value.replace(/\s+/g, ' ').trim());
  const text = () => {
    const lines = rows.map((p) => [p.data.ownerName, aed(p.data.amountAed, p.data.currency), tf('asked {date}', { date: when(p.data.requestedAt) }), p.id].map(cell).join('\t'));
    const totals = new Map<string, number>();
    for (const p of rows) totals.set(p.data.currency ?? 'AED', (totals.get(p.data.currency ?? 'AED') ?? 0) + p.data.amountAed);
    return [...lines, '', ...[...totals].map(([currency, amount]) => tf('Total {amount}', { amount: aed(amount, currency) }))].join('\n');
  };
  return <button type="button" className={quiet} onClick={() => { void navigator.clipboard?.writeText(text()).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2500); }); }} data-testid="button-copy-payouts">
    {copied ? t('Copied') : counted(rows.length, { one: 'Copy 1 payout for the bank', two: 'Copy 2 payouts for the bank', few: 'Copy {n} payouts for the bank, 3 to 10', many: 'Copy {n} payouts for the bank' })}
  </button>;
}

/** Finance: drops an approved ad whose bill was never paid. The slots go back on sale and the brand is emailed. */
function CancelUnpaid({ id, title, busy, onCancel }: { id: string; title: string; busy: boolean; onCancel: () => unknown }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={danger} disabled={busy} onClick={() => setAsking(true)} data-testid={`button-cancel-unpaid-${id}`}>{t('Cancel this bill and its ad')}</button>;
  return <div role="alertdialog" aria-label={t('Cancel this bill and its ad')} className="rounded-lg bg-destructive/10 p-3 text-[14px]">
    <p>{tf('Cancel "{title}"?', { title })} {t("The brand pays nothing, the screens are released and the brand is emailed. This can't be undone.")}</p>
    <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={() => void onCancel()} data-testid={`button-confirm-cancel-unpaid-${id}`}>{busy ? t('Cancelling…') : t('Yes, cancel it')}</button><button type="button" autoFocus className={quiet} disabled={busy} onClick={() => setAsking(false)}>{t('Keep it')}</button></div>
  </div>;
}

/** One thing waiting on the team, as a row that opens the page behind it. A zero stays quiet. */
type Waiting = { id: string; href: string; name: string; value: number | null; tone?: 'bad' | 'warn'; hint?: string };
function WaitingList({ rows }: { rows: Waiting[] }) {
  // What needs someone comes first; the order within each half stays the same from day to day.
  const sorted = [...rows.filter((row) => row.value), ...rows.filter((row) => !row.value)];
  return <ul className={rowsCard} data-testid="admin-waiting">{sorted.map((row) => <li key={row.id}>
    <Link href={row.href} className="flex min-h-[52px] items-center gap-3 px-4 py-2 text-[14px] transition-colors hover:bg-muted/50 sm:px-5" data-testid={`admin-shortcut-${row.id}`}>
      <span className={`min-w-0 flex-1 ${row.value ? 'font-medium' : 'text-muted-foreground'}`}>{row.name}{row.hint && <span className="block text-[13px] font-normal text-muted-foreground">{row.hint}</span>}</span>
      <span className={`text-[17px] tabular-nums ${!row.value ? 'text-muted-foreground' : `font-semibold ${row.tone === 'bad' ? 'text-destructive' : 'text-amber-600 dark:text-amber-400'}`}`}>{row.value ?? '—'}</span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
    </Link>
  </li>)}</ul>;
}

const creditedOn = (row: InvoiceRow) => Math.round((row.data.credits ?? []).reduce((sum, c) => sum + c.totalAed, 0) * 100) / 100;

/**
 * The team gives money back on paid invoices. Each refund gets a credit note: a paused screen's
 * unused days with one press, or any other amount with a reason that goes on the credit note.
 */
function CreditNotesPanel() {
  const invoices = useLoad(() => listInvoices().then((r) => r.invoices));
  const notes = useLoad(() => listCreditNotes().then((r) => r.creditNotes));
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const paid = (invoices.data ?? []).filter((row) => row.status === 'paid' && row.data.einvoice);
  const waiting = paid.flatMap((row) => Object.entries(row.data.paused ?? {})
    .filter(([screenId, pause]) => pause.refundAed > 0 && !pause.refunded && !pause.refundRequestId && !(row.data.credits ?? []).some((c) => c.screenId === screenId))
    .map(([screenId, pause]) => ({ row, screenId, pause, screen: row.data.lines.find((line) => line.screenId === screenId)?.screenName ?? screenId })).map((item) => ({ ...item, screen: placeName(item.screen, item.row.data.lines.find((line) => line.screenId === item.screenId)?.screenNameAr) })));
  const open = paid.filter((row) => row.data.totalAed - creditedOn(row) > 0.004);
  const picked = open.find((row) => row.id === invoiceId);
  const issue = async (key: string, id: string, input: { screenId: string } | { totalAed: number; reason: string }) => {
    setBusy(key); setProblem(''); setDone('');
    try {
      const note = await issueCreditNote(id, input);
      setDone(tf('Credit note {number} issued for {amount}. The brand was emailed. Send the money back the way they paid.', { number: note.data.einvoice?.number ?? note.id, amount: aed(note.data.totalAed, note.data.currency) }));
      setAmount(''); setReason('');
      await Promise.all([invoices.refresh(), notes.refresh()]);
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const ready = invoices.data && notes.data;
  return <Section title={t('Money back to brands')} testId="credit-notes">
    <Problem text={invoices.error || notes.error || problem} onRetry={invoices.error || notes.error ? () => Promise.all([invoices.refresh(), notes.refresh()]) : undefined} />
    {done && <p className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status">{done}</p>}
    {!ready ? (invoices.error || notes.error ? null : <Loading />) : <>
      {waiting.length > 0 && <ul className={rowsCard}>{waiting.map(({ row, screenId, pause, screen }) => <li key={`${row.id}-${screenId}`} className="space-y-3 p-4 text-[14px] sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><b className="break-words font-semibold">{row.data.brandName}</b> · {row.data.title}<p className="text-[13px] text-muted-foreground">{tf('{screen} paused {date} · {n} unused days · invoice {number}', { screen, date: day(pause.at), n: pause.unusedDays, number: row.data.einvoice?.number ?? '' })}</p></div>
          <b className="text-[17px] font-semibold tabular-nums">{aed(pause.refundAed, row.data.currency)}</b>
        </div>
        <div className="flex flex-wrap"><ConfirmStep label={t('Issue credit note')} busy={busy !== ''} testId={`button-credit-paused-${row.id}-${screenId}`}
          question={tf("Issue a credit note of {amount} to {name}? It's a tax document, so it can't be deleted afterwards.", { amount: aed(pause.refundAed, row.data.currency), name: row.data.brandName })} yes={t('Yes, issue it')}
          onYes={() => issue(`${row.id}-${screenId}`, row.id, { screenId })} /></div>
      </li>)}</ul>}
      {open.length === 0 ? <p className={quietLine}>{t('No paid invoices with money left to give back.')}</p> : <details className={card} data-testid="credit-other">
        <summary className="cursor-pointer text-[14px] font-medium">{t('Give back another amount')}</summary>
        <div className="space-y-3 pt-4">
          <label className="block"><span className={label}>{t('Paid invoice')}</span>
            <select className={field} value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} data-testid="select-credit-invoice">
              <option value="">{t('Pick an invoice')}</option>
              {open.map((row) => <option key={row.id} value={row.id}>{tf('{number} · {brand} · {amount} left', { number: invoiceNumber(row), brand: row.data.brandName, amount: aed(Math.round((row.data.totalAed - creditedOn(row)) * 100) / 100, row.data.currency) })}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_1fr]">
            <label className="block"><span className={label}>{picked ? tf('Amount with VAT ({currency})', { currency: picked.data.currency ?? 'AED' }) : t('Amount with VAT')}</span><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-credit-amount" /></label>
            <label className="block"><span className={label}>{t('Reason, shown on the credit note')}</span><input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={t('e.g. Screen was off for a day')} data-testid="input-credit-reason" /></label>
          </div>
          <div className="flex flex-wrap"><ConfirmStep label={t('Issue credit note')} busy={busy !== ''} disabled={!picked || !(Number(amount) > 0) || reason.trim().length < 4} testId="button-credit-other"
            question={tf("Issue a credit note of {amount} to {name}? It's a tax document, so it can't be deleted afterwards.", { amount: aed(Number(amount) || 0, picked?.data.currency), name: picked?.data.brandName ?? '' })} yes={t('Yes, issue it')}
            onYes={() => (picked ? issue('other', picked.id, { totalAed: Number(amount), reason }) : undefined)} /></div>
        </div>
      </details>}
      {notes.data!.length > 0 && <ul className={rowsCard} data-testid="credit-notes-list">{notes.data!.slice(0, 20).map((note) => <li key={note.id} className="flex items-start justify-between gap-4 px-4 py-3 text-[14px] sm:px-5">
        <div className="min-w-0"><b className="break-words font-medium">{note.data.brandName}</b><p className="break-words text-[13px] text-muted-foreground">{note.data.einvoice?.number} · {tf('For invoice {number}', { number: note.data.credit.invoiceNumber })} · {note.data.credit.reason}</p></div>
        <b className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{aed(note.data.totalAed, note.data.currency)}</b>
      </li>)}</ul>}
    </>}
  </Section>;
}

/** A prefill for the company-rate form from /admin/commission?deal=…&note=…, sent by "Set a custom rate" on the Pricing page. */
function commissionPrefillFromAddress(): DealPrefill | null {
  if (typeof window === 'undefined') return null;
  const query = new URLSearchParams(window.location.search);
  if (!query.has('deal') && !query.has('note')) return null;
  return { organizationId: (query.get('deal') ?? '').slice(0, 80), note: (query.get('note') ?? '').slice(0, 200), at: 0 };
}

const PLACES = [['AE', 'UAE'], ['SA', 'Saudi Arabia'], ['QA', 'Qatar']] as const;
/** The team sets what ORKIVA keeps from owners and adds for brands, and gives one company its own rate. */
function CommissionPanel({ organizations, onSaved, prefill }: { organizations: AdminOverview['organizations']; onSaved: () => Promise<unknown> | void; prefill?: DealPrefill | null }) {
  const uid = useId();
  const settings = useLoad(() => commissionSettings());
  const [rates, setRates] = useState<{ owner: string; brand: string; AE: string; SA: string; QA: string } | null>(null);
  const [deal, setDeal] = useState({ organizationId: '', percent: '', note: '' });
  const [busy, setBusy] = useState('');
  // What went right or wrong is said in the part it happened in.
  const [answer, setAnswer] = useState<{ part: 'rates' | 'deal'; problem?: string; done?: string } | null>(null);
  const current = settings.data;
  // The server says who may change the rates and company deals (a Super Admin or an ORKIVA finance admin); everyone else reads them.
  const canChange = current?.canChange === true;
  const gov = current?.governmentPercent ?? {};
  const shown = rates ?? (current ? { owner: String(current.ownerPercent), brand: String(current.brandPercent), AE: String(gov.AE ?? 0), SA: String(gov.SA ?? 0), QA: String(gov.QA ?? 0) } : { owner: '', brand: '', AE: '', SA: '', QA: '' });
  const picked = organizations.find((o) => o.id === deal.organizationId);
  // "Set a custom rate" on a custom deal request fills in the company form below.
  const ready = Boolean(current);
  useEffect(() => {
    if (!prefill || !ready) return;
    setDeal({ organizationId: prefill.organizationId, percent: '', note: prefill.note });
    setAnswer(prefill.organizationId ? null : { part: 'deal', done: t('Pick the company this rate is for. It needs an ORKIVA account first.') });
    window.setTimeout(() => document.getElementById('commission-deal-form')?.scrollIntoView({ block: 'center' }), 60);
    // The prefill is rebuilt on every render from the address, so only its values count.
  }, [prefill?.organizationId, prefill?.note, prefill?.at, ready]);

  const run = async (part: 'rates' | 'deal', id: string, action: () => Promise<unknown>, done: string) => {
    setBusy(id); setAnswer(null);
    try { await action(); await settings.refresh(); await onSaved(); setAnswer({ part, done }); return true; }
    catch (error) { setAnswer({ part, problem: errorText(error) }); return false; } finally { setBusy(''); }
  };
  const saveRates = async (event: FormEvent) => {
    event.preventDefault();
    if (await run('rates', 'rates', () => saveCommission({ ownerPercent: Number(shown.owner), brandPercent: Number(shown.brand), governmentPercent: { AE: Number(shown.AE), SA: Number(shown.SA), QA: Number(shown.QA) } }), t('Saved. New bookings use these rates; bills that already exist keep theirs.'))) setRates(null);
  };
  const saveDeal = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked) { setAnswer({ part: 'deal', problem: t('Pick a company') }); return; }
    if (await run('deal', 'deal', () => saveCommissionDeal(picked.id, { kind: picked.kind, percent: Number(deal.percent), name: picked.name, note: deal.note.trim() }), tf('{name} now has its own rate.', { name: picked.name })))
      setDeal({ organizationId: '', percent: '', note: '' });
  };
  const said = (part: 'rates' | 'deal') => (answer?.part !== part ? null : answer.problem ? <Problem text={answer.problem} /> : <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{answer.done}</p>);

  if (!current) return settings.error ? <Problem text={settings.error} onRetry={settings.refresh} /> : <Loading />;
  const both = current.brandPercent + current.ownerPercent;
  return <div className="space-y-6 sm:space-y-8" data-testid="commission-panel">
    <Section title={t('Standard rates')} hint={t('Each booking keeps the rates it was made with.')}>
      {!canChange ? <div className={card} data-testid="commission-read-only">
        <dl className="grid grid-cols-1 gap-4 text-[14px] sm:grid-cols-2">
          <div><dt className="text-[13px] text-muted-foreground">{t('From screen owners (% of their earnings)')}</dt><dd className="mt-0.5 text-[17px] font-semibold" data-testid="read-owner-percent">{percentText(current.ownerPercent / 100)}</dd></div>
          <div><dt className="text-[13px] text-muted-foreground">{t('From brands (% added to their bill)')}</dt><dd className="mt-0.5 text-[17px] font-semibold" data-testid="read-brand-percent">{percentText(current.brandPercent / 100)}</dd></div>
          <div className="sm:col-span-2"><dt className="text-[13px] text-muted-foreground">{t("Government share (% of ORKIVA's fees)")}</dt>
            <dd className="mt-0.5 flex flex-wrap gap-x-6 gap-y-1 font-semibold">{PLACES.map(([code, name]) => <span key={code}>{t(name)}: {percentText((gov[code] ?? 0) / 100)}</span>)}</dd></div>
        </dl>
        <p className="mt-4 text-[13px] text-muted-foreground">{t('Only a Super Admin or a finance admin can change these rates.')}</p>
      </div> : <form className={`${card} space-y-4`} onSubmit={saveRates}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label><span className={label}>{t('From screen owners (% of their earnings)')}</span><input className={field} inputMode="decimal" value={shown.owner} onChange={(e) => setRates({ ...shown, owner: e.target.value })} data-testid="input-owner-percent" /></label>
          <label><span className={label}>{t('From brands (% added to their bill)')}</span><input className={field} inputMode="decimal" value={shown.brand} onChange={(e) => setRates({ ...shown, brand: e.target.value })} data-testid="input-brand-percent" /></label>
        </div>
        <fieldset aria-describedby={`${uid}-gov`}>
          <legend className={label}>{t("Government share (% of ORKIVA's fees)")}</legend>
          <div className="grid grid-cols-3 gap-3">
            {PLACES.map(([code, name]) => <label key={code} className="flex min-w-0 flex-col justify-end"><span className="mb-1 text-[13px] text-muted-foreground">{t(name)}</span><input className={field} inputMode="decimal" value={shown[code]} onChange={(e) => setRates({ ...shown, [code]: e.target.value })} data-testid={`input-government-${code}`} /></label>)}
          </div>
          <p id={`${uid}-gov`} className="mt-1.5 text-[13px] text-muted-foreground">{t("It comes out of ORKIVA's fees. Brands and owners pay nothing extra.")}</p>
        </fieldset>
        {said('rates')}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button className={primary} disabled={busy === 'rates'} data-testid="button-save-commission">{busy === 'rates' ? t('Saving…') : t('Save rates')}</button>
          {current.updatedBy && <span className="text-[13px] text-muted-foreground">{tf('Last changed by {name}, {when}', { name: current.updatedBy.name, when: when(current.updatedBy.at) })}</span>}
        </div>
      </form>}
      <details className="text-[14px]"><summary className="cursor-pointer font-medium text-muted-foreground">{t('An example at these rates')}</summary>
        <p className="mt-1 max-w-2xl leading-6 text-muted-foreground">{tf('Example at these rates: a brand books AED 1,000 of screen time. The brand pays {brandPays} with VAT, the owner earns {ownerEarns}, the UAE regulator gets {regulatorGets}, and ORKIVA keeps {orkivaKeeps} before VAT.', { brandPays: aed(1000 * (1 + current.brandPercent / 100) * 1.05), ownerEarns: aed(1000 * (1 - current.ownerPercent / 100)), regulatorGets: aed(1000 * both / 100 * (gov.AE ?? 0) / 100), orkivaKeeps: aed(1000 * both / 100 * (1 - (gov.AE ?? 0) / 100)) })}</p>
      </details>
    </Section>

    <Section title={t('Companies with their own rate')}>
      {current.deals.length === 0 ? <p className={quietLine}>{t('None yet. Everyone pays the rates above.')}</p> : <ul className={rowsCard}>{current.deals.map((d) => <li key={`${d.kind}-${d.organizationId}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[14px] sm:px-5">
        <div className="min-w-0 flex-1 basis-[160px]"><b className="break-words font-semibold">{d.name}</b><p className="text-[13px] text-muted-foreground">{d.kind === 'owner' ? t('Screen owner') : t('Brand')}{d.note ? ` · ${d.note}` : ''}</p></div>
        <b className="text-[17px] font-semibold tabular-nums">{d.percent}%</b>
        {canChange && <ConfirmStep label={t('Use standard rate')} question={tf('Put {name} back on the standard rate? New bookings use it from now on.', { name: d.name })} yes={t('Yes, change it')} busy={busy === d.organizationId} onYes={() => run('deal', d.organizationId, () => removeCommissionDeal(d.kind, d.organizationId), tf('{name} is back on the standard rate.', { name: d.name }))} testId={`deal-remove-${d.organizationId}`} />}
      </li>)}</ul>}
      {canChange && <form id="commission-deal-form" className={`${card} scroll-mt-24 space-y-4`} onSubmit={saveDeal}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_minmax(10rem,1fr)_2fr]">
          <label className="min-w-0"><span className={label}>{t('Company')}</span><select className={field} value={deal.organizationId} onChange={(e) => setDeal({ ...deal, organizationId: e.target.value })} data-testid="select-deal-company">
            <option value="">{t('Pick a company')}</option>
            {organizations.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.kind === 'owner' ? t('screen owner') : t('brand')})</option>)}
          </select></label>
          <label className="min-w-0"><span className={label}>{picked?.kind === 'brand' ? t('Brand fee %') : t('Owner commission %')}</span><input className={field} inputMode="decimal" required value={deal.percent} onChange={(e) => setDeal({ ...deal, percent: e.target.value })} data-testid="input-deal-percent" /></label>
          <label className="min-w-0"><span className={label}>{t('Note (optional)')}</span><input className={field} maxLength={200} placeholder={t('e.g. 12-month launch deal')} value={deal.note} onChange={(e) => setDeal({ ...deal, note: e.target.value })} /></label>
        </div>
        {said('deal')}
        <button className={quiet} disabled={busy === 'deal'} data-testid="button-save-deal">{busy === 'deal' ? t('Saving…') : t('Set rate')}</button>
      </form>}
    </Section>
  </div>;
}
