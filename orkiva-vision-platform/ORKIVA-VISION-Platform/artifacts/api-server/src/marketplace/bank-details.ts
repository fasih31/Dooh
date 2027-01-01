import type { Country } from "./countries";

/**
 * ORKIVA's own bank account for each country, for brands that pay by transfer. Plain text lines from
 * the server's settings, never in the code: BANK_TRANSFER_DETAILS_AE, _SA and _QA. Separate lines with
 * a line break or with \n, for example "Account name: ...\nBank: ...\nIBAN: ...".
 */
export function transferDetailsFor(country: Country): string[] | null {
  const raw = process.env[`BANK_TRANSFER_DETAILS_${country}`];
  const lines = String(raw ?? "").split(/\r?\n|\\n/u).map((line) => line.replace(/[\u0000-\u001f\u007f]/gu, " ").trim().slice(0, 200)).filter(Boolean).slice(0, 12);
  return lines.length ? lines : null;
}
