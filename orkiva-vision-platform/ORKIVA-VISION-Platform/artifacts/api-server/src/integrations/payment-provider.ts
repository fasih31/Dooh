import { randomUUID } from "node:crypto";

type AuthorizationInput = {
  orderId: string;
  amount: number;
  currency: string;
  organizationId: string;
};

type SettlementInput = {
  settlementId: string;
  amount: number;
  currency: string;
  organizationId: string;
};

export type PaymentResult = {
  provider: string;
  reference: string;
  status: "authorized" | "transferred";
  live: boolean;
};

/** The provider said no in words this code knows: no money moved. */
const SAID_NO = new Set(["declined", "rejected", "refused", "failed", "canceled", "cancelled"]);
/** Answers that leave it open whether the request was carried out: too slow, asked before, asked too often. */
const UNSURE_STATUS = new Set([408, 409, 425, 429]);
/** The connection was never made, so nothing was asked. */
const NEVER_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/**
 * PAYMENT_PROVIDER_REJECTED and PAYMENT_PROVIDER_UNREACHABLE: no money moved.
 * PAYMENT_PROVIDER_OUTCOME_UNKNOWN: it may have. Nothing may be cancelled or tried again until someone has looked.
 */
function providerError(code: "PAYMENT_PROVIDER_REJECTED" | "PAYMENT_PROVIDER_UNREACHABLE" | "PAYMENT_PROVIDER_OUTCOME_UNKNOWN", message: string) {
  return Object.assign(new Error(message), { code });
}

const isReferenceBuild = () => process.env.ORKIVA_REFERENCE_BUILD === "true";

function providerConfiguration() {
  const url = process.env.PAYMENT_PROVIDER_URL?.trim().replace(/\/$/u, "");
  const apiKey = process.env.PAYMENT_PROVIDER_API_KEY?.trim();
  if (!url || !apiKey) return null;
  const parsed = new URL(url);
  if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")
    throw new Error("PAYMENT_PROVIDER_URL must use HTTPS in production");
  return { url, apiKey, provider: process.env.PAYMENT_PROVIDER_NAME?.trim() || parsed.hostname };
}

async function transact(
  operation: "authorizations" | "settlements",
  payload: AuthorizationInput | SettlementInput,
  expectedStatus: PaymentResult["status"],
): Promise<PaymentResult> {
  if (isReferenceBuild())
    return { provider: "ORKIVA reference ledger", reference: `ref-${randomUUID()}`, status: expectedStatus, live: false };
  const configuration = providerConfiguration();
  if (!configuration) {
    const error = new Error("A live payment provider is not commissioned for this environment") as Error & { code?: string };
    error.code = "PAYMENT_PROVIDER_NOT_CONFIGURED";
    throw error;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const what = operation.slice(0, -1);
  const unknown = () => providerError("PAYMENT_PROVIDER_OUTCOME_UNKNOWN", `Payment provider gave no clear answer to the ${what}`);
  try {
    let response: Response;
    try { response = await fetch(`${configuration.url}/${operation}`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${configuration.apiKey}`,
        "content-type": "application/json",
        "idempotency-key": operation === "authorizations" ? (payload as AuthorizationInput).orderId : (payload as SettlementInput).settlementId,
      },
      body: JSON.stringify(payload),
    }); } catch (error) {
      if (NEVER_SENT.has((error as { cause?: { code?: string } }).cause?.code ?? "")) throw providerError("PAYMENT_PROVIDER_UNREACHABLE", "Payment provider could not be reached");
      throw unknown();
    }
    const body = await response.json().catch(() => null) as { id?: unknown; reference?: unknown; status?: unknown } | null;
    const saidNo = typeof body?.status === "string" && SAID_NO.has(body.status.toLowerCase());
    if (saidNo || (response.status >= 400 && response.status < 500 && !UNSURE_STATUS.has(response.status)))
      throw providerError("PAYMENT_PROVIDER_REJECTED", `Payment provider rejected ${what}`);
    if (!response.ok || body?.status !== expectedStatus || (typeof body.id !== "string" && typeof body.reference !== "string")) throw unknown();
    return {
      provider: configuration.provider,
      reference: String(body.reference ?? body.id),
      status: expectedStatus,
      live: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export const authorizePayment = (input: AuthorizationInput) => transact("authorizations", input, "authorized");
export const transferSettlement = (input: SettlementInput) => transact("settlements", input, "transferred");
