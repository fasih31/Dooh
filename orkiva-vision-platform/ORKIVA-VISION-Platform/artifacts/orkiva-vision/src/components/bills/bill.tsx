import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { Printer } from 'lucide-react';
import {
  aed, countryName, creditNoteQrUrl, creditNoteXmlUrl, einvoiceQrUrl, einvoiceXmlUrl, invoiceNumber, percentText, saveBlob, vatLabel, when,
  type CreditNote, type EInvoiceStamp, type InvoiceRow, type Stored,
} from '@/lib/market-client';
import { Problem, quiet } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { GetHelpLink } from '@/components/get-help';
import { SidePanel } from '@/components/side-panel';
import { countText } from '@/lib/site-count';
import { fmtDate } from '@/lib/dates';
import { placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';
import './bill-print.css';

/** One bill: as it opens from the Bills list, and as it prints. Bills show on Bills (brands) and Money (the team). */

export const billDay = (iso: string) => fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));
/** A plain bill, made while ORKIVA's tax details aren't set up: never called a tax invoice. */
const plainBill = (stamp?: EInvoiceStamp) => stamp?.taxDocument === false;
export const billName = (row: InvoiceRow) => tf(plainBill(row.data.einvoice) ? 'Bill {number}' : 'Invoice {number}', { number: invoiceNumber(row) });
const billDates = (row: InvoiceRow) => `${billDay(row.data.from)} – ${billDay(row.data.to)}`;

const pill = 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[13px] font-medium';
export function InvoiceState({ row }: { row: InvoiceRow }) {
  if (row.status === 'void') return <span className={`${pill} bg-muted text-muted-foreground`}>{t('Cancelled')}</span>;
  if (row.status === 'paid') return <span className={`${pill} bg-emerald-500/10 text-emerald-600 dark:text-emerald-400`}>{t('Paid')}</span>;
  if (row.status === 'pending') return <span className={`${pill} bg-amber-500/10 text-amber-600 dark:text-amber-400`}>{t('Payment being checked')}</span>;
  if (row.overdue) return <span className={`${pill} bg-destructive/10 text-destructive`}>{t('Overdue')}</span>;
  return <span className={`${pill} bg-amber-500/10 text-amber-600 dark:text-amber-400`}>{tf('Due on {date}', { date: billDay(row.data.dueOn) })}</span>;
}

/** The ZATCA QR of a Saudi bill or credit note, read with the person's own session. */
function useQr(id: string, stamp?: EInvoiceStamp, credit?: boolean) {
  const [qr, setQr] = useState('');
  useEffect(() => {
    if (!stamp?.qr) return undefined;
    let url = '';
    let live = true;
    (credit ? creditNoteQrUrl : einvoiceQrUrl)(id).then((made) => { url = made; if (live) setQr(made); else URL.revokeObjectURL(made); }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [id, stamp?.qr, credit]);
  return qr;
}
const qrWords = (stamp: EInvoiceStamp, credit?: boolean) => (credit ? tf('ZATCA QR code for credit note {number}', { number: stamp.number }) : tf('ZATCA QR code for invoice {number}', { number: stamp.number }));
const sampleWords = () => t("Sample only, for this demo. The seller's VAT number and address are made up.");
const notTaxWords = (credit?: boolean) => (credit ? t("Not a tax credit note. ORKIVA's tax details aren't set up yet.") : t("Not a tax invoice. ORKIVA's tax details aren't set up yet."));

/** The e-invoice part of a bill or credit note: what kind it is, the QR in Saudi Arabia, and the XML file. */
function EInvoice({ id, stamp, credit }: { id: string; stamp?: EInvoiceStamp; credit?: boolean }) {
  const qr = useQr(id, stamp, credit);
  const [problem, setProblem] = useState('');
  if (!stamp) return null;
  if (plainBill(stamp)) return <p className="text-muted-foreground" data-testid={`einvoice-${id}`}>{notTaxWords(credit)}</p>;
  const download = async () => {
    setProblem('');
    try { const url = await (credit ? creditNoteXmlUrl : einvoiceXmlUrl)(id); saveBlob(url, `${stamp.number}.xml`); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); } catch (error) { setProblem(errorText(error)); }
  };
  const kind = stamp.profile === 'zatca'
    ? (stamp.type === 'standard' ? (credit ? t('Saudi standard tax credit note') : t('Saudi standard tax invoice')) : (credit ? t('Saudi simplified tax credit note') : t('Saudi simplified tax invoice')))
    : stamp.profile === 'pint-ae' ? (credit ? t('UAE e-credit note') : t('UAE e-invoice')) : credit ? t('Credit note') : t('Invoice');
  const sent = stamp.clearance.status === 'accepted' ? (stamp.profile === 'zatca' ? t('Reported to ZATCA') : t('Sent to the tax system'))
    : stamp.clearance.status === 'rejected' ? t('Returned by the tax system, the ORKIVA team is fixing it') : t('Not yet sent to the tax system');
  return <div className="space-y-2" data-testid={`einvoice-${id}`}>
    <p>{kind} {stamp.number}<span className="block text-muted-foreground">{sent}</span></p>
    {stamp.sampleSeller && <p className="text-muted-foreground">{sampleWords()}</p>}
    {qr && <img src={qr} alt={qrWords(stamp, credit)} className="h-24 w-24 rounded bg-white p-1" />}
    <button type="button" className={quiet} onClick={() => void download()}>{t('Download e-invoice (XML)')}</button>
    <Problem text={problem} />
  </div>;
}

/** The internal id, folded away: support asks for it, people read the invoice number. */
export function InvoiceReference({ id }: { id: string }) {
  return <details className="text-[15px] text-muted-foreground" data-testid={`invoice-reference-${id}`}>
    <summary className="cursor-pointer py-[11px] leading-[22px] sm:py-1">{t('Reference for support')}</summary>
    <code className="block select-all break-all pb-1 text-[13px]"><bdi dir="ltr">{id}</bdi></code>
  </details>;
}

/** What the fee, VAT and total rows say, the same on the page and on paper. */
function sums(row: InvoiceRow): Array<[string, string]> {
  const d = row.data;
  return [
    ...((d.serviceFeeAed ?? 0) > 0 ? [[d.brandFeeRate !== undefined ? tf('ORKIVA service fee {rate}', { rate: percentText(d.brandFeeRate) }) : t('ORKIVA service fee'), aed(d.serviceFeeAed ?? 0, d.currency)] as [string, string]] : []),
    [`${t(vatLabel(d.vatRate))}${d.country && d.country !== 'AE' ? ` (${t(countryName(d.country))})` : ''}`, aed(d.vatAed, d.currency)],
  ];
}

function Lines({ row }: { row: InvoiceRow }) {
  const money = row.data.currency;
  return <table className="w-full text-[16px]"><thead className="sr-only"><tr><th scope="col">{t('Screen')}</th><th scope="col">{t('Amount')}</th></tr></thead><tbody>
    {row.data.lines.map((line) => <tr key={line.screenId} className="border-b border-border"><td className="py-3 pe-4">{placeName(line.screenName, line.screenNameAr)}<span className="block text-[14px] text-muted-foreground">{placeName(line.area, line.areaAr)} · {countText(line.days, 'day')} × {aed(line.dailyAed, money)}</span></td><td className="whitespace-nowrap py-3 text-end align-top tabular-nums">{aed(line.amountAed, money)}</td></tr>)}
    {sums(row).map(([name, amount]) => <tr key={name}><td className="pt-3 pe-4 text-muted-foreground">{name}</td><td className="whitespace-nowrap pt-3 text-end tabular-nums">{amount}</td></tr>)}
    <tr><td className="pt-3 pe-4 font-semibold">{t('Total')}</td><td className="whitespace-nowrap pt-3 text-end text-[18px] font-semibold tabular-nums">{aed(row.data.totalAed, money)}</td></tr>
  </tbody></table>;
}

/** How to pay this bill by bank transfer. */
export function BankTransfer({ row, bank, payOnline }: { row: InvoiceRow; bank: string[] | null; payOnline: boolean }) {
  return <div className="rounded-lg bg-muted/50 p-4 text-[15px]" data-testid={`bank-details-${row.id}`}>
    <p>{payOnline ? t('You can also pay by bank transfer.') : t('Pay this bill by bank transfer.')} {t('The ORKIVA team marks it paid when the money arrives.')}</p>
    {bank ? <>
      <p className="mt-2 select-text whitespace-pre-line break-words font-medium"><bdi dir="ltr" className="whitespace-pre-line" data-no-translate>{bank.join('\n')}</bdi></p>
      <p className="mt-2 text-muted-foreground">{tf('Write {number} as the transfer reference.', { number: invoiceNumber(row) })}</p>
    </> : <p className="mt-1 text-muted-foreground">{t("We'll send you the bank details. Ask from Help if you don't have them yet.")} <Link href="/help" className="inline-flex min-h-[44px] items-center font-semibold text-accent sm:min-h-0">{t('Open Help')}</Link></p>}
  </div>;
}

export type PayResult = { id: string; problem?: string; paid?: boolean };
/** What happened to a payment, said beside the bill it was for. */
export function PayAnswer({ row, result }: { row: InvoiceRow; result: PayResult | null }) {
  if (result?.id !== row.id) return null;
  if (result.problem) return <div className="space-y-1" data-testid={`pay-problem-${row.id}`}><Problem text={`${t("The payment didn't go through.")} ${t(result.problem)}`} /><GetHelpLink topic="payment" refId={row.id} /></div>;
  return <p role="status" className="rounded-lg bg-emerald-500/10 px-4 py-3 text-[15px] font-medium text-emerald-800 dark:text-emerald-300" data-testid={`pay-done-${row.id}`}>{!result.paid ? t('Your payment is being confirmed. This bill changes to paid when it arrives.') : Date.parse(row.data.from) > Date.now() ? tf('Paid. Your ad plays from {date}.', { date: billDay(row.data.from) }) : t('Paid. Your ad can play now.')}</p>;
}

/** The full bill, beside the list. */
export function BillPanel({ row, credits, bank, payOnline, paying, result, onPay, onClose, children }: {
  row: InvoiceRow; credits: Array<Stored<CreditNote>>; bank: string[] | null; payOnline: boolean; paying: boolean; result: PayResult | null; onPay: () => void; onClose: () => void;
  /** Asking for a refund, on a paid bill. */
  children?: ReactNode;
}) {
  const d = row.data;
  const canPay = row.status === 'due' && payOnline;
  return <SidePanel testId="bill-panel" title={d.title} subtitle={<span data-testid={`invoice-number-${row.id}`}>{billName(row)}</span>} onClose={onClose}
    footer={<div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      {canPay && <button type="button" className={mainButton} disabled={paying} onClick={onPay} data-testid={`bill-pay-${row.id}`}>{paying ? t('Paying…') : tf('Pay {amount} now', { amount: aed(d.totalAed, d.currency) })}</button>}
      <button type="button" className={quiet} onClick={() => window.print()} data-testid="button-print-bill"><Printer size={15} aria-hidden />{t('Print or save as PDF')}</button>
    </div>}>
    <div className="space-y-6">
      <PayAnswer row={row} result={result} />
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-[15px]"><span className="text-muted-foreground">{billDates(row)}</span><InvoiceState row={row} /></div>
        <Lines row={row} />
      </div>
      {row.status === 'pending' && <p className="rounded-lg bg-amber-500/10 p-4 text-[15px]" role="status" data-testid={`bill-pending-${row.id}`}>{t("The payment company hasn't told us yet whether this payment went through. Please don't pay again: the ORKIVA team is checking, and this page will show the answer.")}</p>}
      {d.replacedBy && <p className="text-[15px] text-muted-foreground" data-testid={`bill-replaced-${row.id}`}>{tf('Replaced by {number}, for the days that are left. Pay that one.', { number: d.replacedBy.number })}</p>}
      {d.replaces && <p className="text-[15px] text-muted-foreground" data-testid={`bill-replaces-${row.id}`}>{tf('Takes the place of {number}. You pay only for the days that are left.', { number: d.replaces.number })}</p>}
      {row.status === 'due' && (!payOnline || bank) && <BankTransfer row={row} bank={bank} payOnline={payOnline} />}
      {credits.map((note) => <div key={note.id} className="rounded-lg bg-emerald-500/10 p-4 text-[15px]" data-testid={`credit-note-${note.id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{tf('{amount} back to you', { amount: aed(note.data.totalAed, note.data.currency) })}</b><span className="text-muted-foreground">{billDay(note.data.issuedAt)}</span></div>
        <p className="text-muted-foreground">{note.data.credit.reason}</p>
        {note.data.einvoice && <details className="mt-1"><summary className="cursor-pointer text-muted-foreground">{t('Credit note')} {note.data.einvoice.number}</summary><div className="pt-2"><EInvoice id={note.id} stamp={note.data.einvoice} credit /></div></details>}
      </div>)}
      {children}
      <details className="border-t border-border pt-4 text-[15px]" data-testid={`bill-details-${row.id}`}>
        <summary className="cursor-pointer font-medium">{t('Details')}</summary>
        <div className="space-y-4 pt-3">
          {d.buyerVatNumber && <p className="text-muted-foreground" data-testid={`invoice-buyer-${row.id}`}>{tf('Billed to {name} · VAT number {vat}', { name: d.buyerLegalName ?? d.brandName, vat: d.buyerVatNumber })}</p>}
          <EInvoice id={row.id} stamp={d.einvoice} />
          {row.status === 'paid' && d.payment && <p className="break-words text-muted-foreground">{tf('Paid {when} · reference {ref}', { when: when(d.payment.at), ref: d.payment.reference })}{d.payment.live ? '' : t(' (test ledger, no real money moved)')}</p>}
          <p className="text-muted-foreground" data-testid={`invoice-reference-${row.id}`}>{t('Reference for support')} <code className="block select-all break-all text-[13px]"><bdi dir="ltr">{row.id}</bdi></code></p>
        </div>
      </details>
      <GetHelpLink topic="payment" refId={row.id} />
    </div>
    <BillPrint row={row} credits={credits} />
  </SidePanel>;
}

/** The bill as it prints. It waits beside the page, unseen, while the bill is open, so Ctrl+P prints the bill too. */
function BillPrint({ row, credits }: { row: InvoiceRow; credits: Array<Stored<CreditNote>> }) {
  const d = row.data;
  const stamp = d.einvoice;
  const qr = useQr(row.id, stamp);
  const seller = stamp?.seller;
  const number = invoiceNumber(row);
  useEffect(() => {
    document.body.classList.add('has-bill');
    // The name a browser offers for the PDF is the page's title.
    let title = '';
    const before = () => { title = document.title; document.title = `ORKIVA ${number}`; };
    const after = () => { if (title) document.title = title; title = ''; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { document.body.classList.remove('has-bill'); window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); after(); };
  }, [number]);
  const kind = plainBill(stamp) ? t('Bill') : !stamp ? t('Invoice') : stamp.sampleSeller ? t('Sample tax invoice') : t('Tax invoice');
  const address = seller && [seller.street, seller.city, seller.postalCode].filter(Boolean).join(', ');
  return createPortal(<article className="bill-print" data-testid="bill-print">
    <header>
      <div><h1>{kind}</h1><p><bdi dir="ltr">{number}</bdi></p></div>
      <div className="is-end"><p><b>{(siteLang() === 'ar' ? seller?.nameAr : seller?.name) || 'ORKIVA VISION'}</b></p>
        {address && <p className="is-quiet"><bdi>{address}</bdi></p>}
        {seller?.vatNumber && <p className="is-quiet">{t('VAT number')} <bdi dir="ltr">{seller.vatNumber}</bdi></p>}</div>
    </header>
    <section className="bill-parties">
      <div><p className="is-quiet">{t('Billed to')}</p><p><b><bdi>{d.buyerLegalName ?? d.brandName}</bdi></b></p>{d.buyerVatNumber && <p>{t('VAT number')} <bdi dir="ltr">{d.buyerVatNumber}</bdi></p>}</div>
      <div><p>{tf('Issued on {date}', { date: billDay(d.issuedAt) })}</p>
        <p>{row.status === 'paid' ? (d.payment ? tf('Paid on {date}', { date: billDay(d.payment.at) }) : t('Paid')) : row.status === 'void' ? t('Cancelled, nothing to pay') : row.status === 'pending' ? t('Payment being checked') : tf('Due on {date}', { date: billDay(d.dueOn) })}</p></div>
    </section>
    <table>
      <thead><tr><th>{d.title} · {billDates(row)}</th><th>{t('Amount')}</th></tr></thead>
      <tbody>{d.lines.map((line) => <tr key={line.screenId}><td>{placeName(line.screenName, line.screenNameAr)}<br /><span className="is-quiet">{placeName(line.area, line.areaAr)} · {countText(line.days, 'day')} × {aed(line.dailyAed, d.currency)}</span></td><td>{aed(line.amountAed, d.currency)}</td></tr>)}</tbody>
      <tfoot>
        {sums(row).map(([name, amount]) => <tr key={name}><td>{name}</td><td>{amount}</td></tr>)}
        <tr className="bill-total"><td>{t('Total')}</td><td>{aed(d.totalAed, d.currency)}</td></tr>
        {credits.map((note) => <tr key={note.id}><td>{tf('Given back on credit note {number}', { number: note.data.einvoice?.number ?? note.id })}</td><td>{aed(note.data.totalAed, note.data.currency)}</td></tr>)}
      </tfoot>
    </table>
    <div className="bill-end">
      <div className="is-quiet">
        {plainBill(stamp) && <p>{notTaxWords()}</p>}
        {stamp?.sampleSeller && <p>{sampleWords()}</p>}
        {d.payment && !d.payment.live && <p>{t('Paid on the test ledger. No real money moved.')}</p>}
      </div>
      {qr && stamp && <img src={qr} alt={qrWords(stamp)} />}
    </div>
  </article>, document.body);
}
