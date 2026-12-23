/**
 * When a deletion request runs by itself. The Privacy Notice promises deletion within 30 days, so the
 * job carries a request out ORKIVA_ERASURE_AFTER_DAYS after it was made (25 unless set otherwise,
 * 0 to 30), leaving a few days for the job to catch up after a restart. A Super Admin can approve a
 * request to run it at once.
 */
export const ERASURE_PROMISE_DAYS = 30;
const DEFAULT_DAYS = 25;

export function erasureDays(): number {
  const raw = process.env["ORKIVA_ERASURE_AFTER_DAYS"]?.trim();
  if (!raw) return DEFAULT_DAYS;
  const days = Number(raw);
  return Number.isInteger(days) && days >= 0 && days <= ERASURE_PROMISE_DAYS ? days : DEFAULT_DAYS;
}

/** The day a request made at requestedAt runs by itself. */
export function erasureDueAt(requestedAt: string): string {
  return new Date(Date.parse(requestedAt) + erasureDays() * 86_400_000).toISOString();
}
