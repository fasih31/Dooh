/**
 * The number people see on a bill: its e-invoice number ("AE-2026-000012", given when it was issued,
 * see einvoice.ts). An invoice from before e-invoices has none, so it gets a short, readable form of
 * its internal id ("INV-741C7887"). Nothing new is numbered or stored here.
 */
export function shortInvoiceId(id: string): string {
  const tail = id.replace(/^inv-(\d{4}-)?/i, "").replace(/[^a-z0-9]/gi, "");
  return `INV-${(tail || id).slice(0, 8).toUpperCase()}`;
}

export function invoiceNumberOf(invoice: { id: string; data: { einvoice?: { number?: string } | null } }): string {
  return invoice.data.einvoice?.number || shortInvoiceId(invoice.id);
}
