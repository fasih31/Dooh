/**
 * The dates and times a person types for a booking are Dubai time, whatever the device's own clock says, and every
 * page shows them in Dubai time again. Someone abroad then books the same hours as someone in Dubai.
 */
const DUBAI_OFFSET_MS = 4 * 3_600_000; // No summer time in the UAE.

/** An instant as a date and time box holds it: "2027-01-05T18:00". */
export const dubaiInput = (date: Date): string => new Date(date.getTime() + DUBAI_OFFSET_MS).toISOString().slice(0, 16);
/** What a date and time box holds, as an instant. Invalid when the box is empty or half filled. */
export const fromDubai = (local: string): Date => new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? `${local}:00+04:00` : local || NaN);
