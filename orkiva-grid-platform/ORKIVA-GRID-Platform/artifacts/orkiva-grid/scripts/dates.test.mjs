// Dates in Arabic on Arabic pages, English unchanged. Run: node --test scripts/dates.test.mjs
// (Node 22.18+ reads the TypeScript module directly.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { arabicDates, formatDate, formatDateTime, formatRange, formatRelative, formatTime } from "../src/lib/date-text.ts";

const AT = "2026-12-20T02:00:00Z"; // 06:00 in Dubai

test("English text is exactly what toLocale*String gives", () => {
  const cases = [
    ["any", AT, { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }, "en-GB"],
    ["any", AT, { dateStyle: "medium", timeStyle: "short" }, []],
    ["any", AT, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }, undefined],
    ["any", new Date(AT), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, "en-GB"],
    ["date", AT, { day: "numeric", month: "long", year: "numeric" }, "en-GB"],
    ["date", AT, { day: "numeric", month: "short", year: "numeric" }, undefined],
    ["date", AT, undefined, undefined],
    ["date", AT, { dateStyle: "medium" }, "en-GB"],
    ["date", "2026-12-20T12:00:00Z", { weekday: "short", day: "numeric", timeZone: "UTC" }, "en-GB"],
    ["date", "2027-01-01T00:00:00Z", { timeZone: "UTC", month: "long", year: "numeric" }, "en-GB"],
    ["date", "not a date", { dateStyle: "medium" }, "en-GB"],
    ["time", AT, { hour: "2-digit", minute: "2-digit" }, []],
    ["time", AT, undefined, undefined],
  ];
  for (const [kind, value, options, locale] of cases) {
    const date = new Date(value);
    const expected = kind === "date" ? date.toLocaleDateString(locale, options) : kind === "time" ? date.toLocaleTimeString(locale, options) : date.toLocaleString(locale, options);
    const got = kind === "date" ? formatDate("en", value, options, locale) : kind === "time" ? formatTime("en", value, options, locale) : formatDateTime("en", value, options, locale);
    assert.equal(got, expected, JSON.stringify([kind, options, locale]));
  }
});

test("Arabic dates: Gulf month names, Western digits, Gregorian calendar, same clock", () => {
  assert.equal(formatDateTime("ar", AT, { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }, "en-GB"), "20 ديسمبر 2026، 06:00");
  assert.equal(formatDate("ar", AT, { timeZone: "Asia/Dubai", day: "numeric", month: "long", year: "numeric" }, "en-GB"), "20 ديسمبر 2026");
  assert.equal(formatDate("ar", "2027-01-01T00:00:00Z", { timeZone: "UTC", month: "long", year: "numeric" }, "en-GB"), "يناير 2027");
  assert.equal(formatDate("ar", "2026-12-21T12:00:00Z", { weekday: "short", day: "numeric", timeZone: "UTC" }, "en-GB"), "الاثنين، 21");
  // en-US uses a 12-hour clock, so the Arabic does too; en-GB stays 24-hour.
  assert.equal(formatDateTime("ar", AT, { timeZone: "Asia/Dubai", hour: "numeric", minute: "2-digit" }, "en-US"), "6:00 ص");
  assert.equal(formatDateTime("ar", "2026-12-20T14:30:00Z", { timeZone: "Asia/Dubai", hour: "numeric", minute: "2-digit" }, "en-US"), "6:30 م");
  assert.equal(formatTime("ar", "2026-12-20T14:30:00Z", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" }, "en-GB"), "18:30");
  const months = Array.from({ length: 12 }, (_, i) => formatDate("ar", Date.UTC(2026, i, 15), { timeZone: "UTC", month: "long" }));
  assert.deepEqual(months, ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]);
  assert.match(formatDate("ar", AT), /^20 ديسمبر 2026$/);
  assert.doesNotMatch(formatDateTime("ar", AT, { dateStyle: "full", timeStyle: "short" }), /[٠-٩]/);
});

test("Ranges and relative times", () => {
  const utc = { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" };
  assert.equal(formatRange("ar", "2027-01-12", "2027-01-14", utc), "12–14 يناير 2027");
  assert.equal(formatRange("en", "2027-01-12", "2027-01-14", utc, "en-GB"), new Intl.DateTimeFormat("en-GB", utc).formatRange(new Date("2027-01-12"), new Date("2027-01-14")));
  const now = Date.UTC(2026, 11, 20, 12);
  assert.equal(formatRelative("en", now - 3 * 86_400_000, now), "3 days ago");
  assert.equal(formatRelative("en", now + 2 * 3_600_000, now), "in 2 hours");
  assert.equal(formatRelative("ar", now - 3 * 86_400_000, now), "قبل 3 أيام");
  assert.equal(formatRelative("ar", now + 2 * 3_600_000, now), "خلال ساعتين");
});

test("English dates inside text become Arabic", () => {
  const cases = {
    "20 Dec 2026, 06:00": "20 ديسمبر 2026، 06:00",
    "20 December 2026": "20 ديسمبر 2026",
    "Dec 20, 2026": "20 ديسمبر 2026",
    "Dec 20, 2026, 6:30 PM": "20 ديسمبر 2026، 6:30 م",
    "Monday 3 Jan": "الاثنين 3 يناير",
    "Mon 20 Dec": "الاثنين 20 ديسمبر",
    "Sun, 20 Dec 2026, 6 PM": "الأحد، 20 ديسمبر 2026، 6 م",
    "Monday": "الاثنين",
    "6:30 PM": "6:30 م",
    "06:00 AM": "06:00 ص",
    "6 PM": "6 م",
    "10am": "10 ص",
    "December 2026": "ديسمبر 2026",
    "3rd May, 2027": "3 مايو 2027",
    "12 – 14 Jan": "12 – 14 يناير",
    "valid until 30 June 2027.": "valid until 30 يونيو 2027.",
    "20 Dec 2026, 06:00 حتى 3 Jan 2027, 06:00": "20 ديسمبر 2026، 06:00 حتى 3 يناير 2027، 06:00",
  };
  for (const [english, arabic] of Object.entries(cases)) assert.equal(arabicDates(english), arabic, english);
});

test("Words that only look like dates stay as they are", () => {
  for (const text of ["May I help", "Marina", "Marina Mall, Mar Mikhael", "2026-12-20", "Paused on 2026-12-20: low views", "Fri", "Sat night", "Dec 6:30", "AED 14,670 Jan", "the 3rd of May", "Sunday is a word but this is 99:99 pm", "Room 5 Sun deck", "Screens: 12"]) {
    const out = arabicDates(text);
    if (text.startsWith("Sunday")) assert.equal(out, "الأحد is a word but this is 99:99 pm");
    else assert.equal(out, text, text);
  }
});

test("Converting twice changes nothing more", () => {
  for (const text of ["20 Dec 2026, 06:00", "Dec 20, 2026", "6:30 PM", "Monday 3 Jan"]) assert.equal(arabicDates(arabicDates(text)), arabicDates(text));
});
