/**
 * Sending e-invoices to the tax authority.
 *
 * Saudi Arabia: ZATCA Phase 2 needs a cryptographic stamp (a CSID, issued by ZATCA to the
 * business after onboarding) to sign each invoice, then clearance (standard invoices) or
 * reporting (simplified invoices) through ZATCA's Fatoora API.
 * UAE: invoices go through an accredited service provider (ASP) on the Peppol network.
 *
 * Both need credentials that only the business can obtain, so this connector stays off until
 * they are set. Invoices are still issued, numbered, chained and kept; they are marked
 * "not_sent" and can be sent once a provider is connected.
 *
 * Settings:
 *   EINVOICE_PROVIDER_URL      https address of ZATCA's gateway or of the UAE service provider
 *   EINVOICE_PROVIDER_API_KEY  the provider's key (for ZATCA: the CSID and its secret, joined as id:secret)
 *   EINVOICE_PROVIDER_NAME     shown on the invoice record, optional
 */
export type EInvoiceSubmission = {
  country: string;
  number: string;
  uuid: string;
  hash: string;
  type: "simplified" | "standard";
  xml: string;
};

export type EInvoiceResult = { provider: string; status: "accepted" | "rejected"; reference: string; messages: string[] };

export function einvoiceProviderConfigured() {
  return Boolean(process.env.EINVOICE_PROVIDER_URL?.trim() && process.env.EINVOICE_PROVIDER_API_KEY?.trim());
}

export async function submitEInvoice(input: EInvoiceSubmission): Promise<EInvoiceResult> {
  const url = process.env.EINVOICE_PROVIDER_URL?.trim().replace(/\/$/u, "");
  const apiKey = process.env.EINVOICE_PROVIDER_API_KEY?.trim();
  if (!url || !apiKey) {
    const error = new Error("No e-invoicing provider is connected yet") as Error & { code?: string };
    error.code = "EINVOICE_PROVIDER_NOT_CONFIGURED";
    throw error;
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("EINVOICE_PROVIDER_URL must use HTTPS");
  const response = await fetch(`${url}/invoices`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, "idempotency-key": input.uuid },
    body: JSON.stringify({ ...input, xml: Buffer.from(input.xml, "utf8").toString("base64") }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => ({}))) as { status?: string; reference?: string; messages?: unknown };
  // A busy or broken provider is not the tax authority saying no: nothing is recorded, and it can be sent again.
  if (!response.ok && body.status !== "rejected" && (response.status >= 500 || response.status === 429 || response.status === 408)) {
    throw new Error(`E-invoicing provider answered ${response.status}`);
  }
  return {
    provider: process.env.EINVOICE_PROVIDER_NAME?.trim() || parsed.hostname,
    status: response.ok && body.status !== "rejected" ? "accepted" : "rejected",
    reference: String(body.reference ?? ""),
    messages: Array.isArray(body.messages) ? body.messages.map(String).slice(0, 20) : [],
  };
}
