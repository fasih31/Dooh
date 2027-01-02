import { siteLang } from "@/lib/site-lang";
import { formatDate, formatDateTime, formatRange, formatRelative, formatTime, type DateValue, type EnglishLocale } from "@/lib/date-text";

/**
 * Dates and times for the page the reader is on: Arabic on Arabic pages (Gulf month
 * names, Western digits, the same 12- or 24-hour clock), and on English pages exactly
 * what Date's toLocale*String gives with the same locale and options. Pass the English
 * locale the text used before ("en-GB", or nothing for the browser's own).
 */
export type { DateValue, EnglishLocale } from "@/lib/date-text";
export { arabicDates } from "@/lib/date-text";

/**
 * An Arabic date starts with a digit. Right after an English name ("Harbor Coffee · 2 يناير") the browser would
 * keep that digit with the English and show the date out of order, so an invisible right-to-left mark leads it.
 */
const inOrder = (text: string) => (/^\d.*[\u0600-\u06FF]/.test(text) ? `\u200F${text}` : text);

/** A date: toLocaleDateString in English. */
export const fmtDate = (value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale) =>
  inOrder(formatDate(siteLang(), value, options, english));
/** A date and time: toLocaleString in English. */
export const fmtDateTime = (value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale) =>
  inOrder(formatDateTime(siteLang(), value, options, english));
/** A time: toLocaleTimeString in English. */
export const fmtTime = (value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale) =>
  formatTime(siteLang(), value, options, english);
/** From one date to another, shared parts shown once ("12–14 Jan 2027"). */
export const fmtRange = (from: DateValue, to: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale) =>
  inOrder(formatRange(siteLang(), from, to, options, english));
/** How long ago or from now ("3 days ago", "in 2 hours"). */
export const fmtRelative = (value: DateValue, now?: DateValue, english?: EnglishLocale) =>
  formatRelative(siteLang(), value, now, english);
