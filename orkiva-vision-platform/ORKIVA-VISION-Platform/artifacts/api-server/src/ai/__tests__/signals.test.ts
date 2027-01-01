import test from "node:test";
import assert from "node:assert/strict";
import { currentSignals, DUBAI, signalSource, type SignalPlace } from "../signals.ts";
import { momentWeight, readMoment, refuseMomentWithoutData } from "../../governance/moments.ts";

delete process.env["ORKIVA_LIVE_SIGNALS"];
const RIYADH: SignalPlace = { latitude: 24.7136, longitude: 46.6753, timeZone: "Asia/Riyadh", label: "Riyadh", country: "SA" };
const dubai = (local: string) => currentSignals(new Date(`${local}:00+04:00`), DUBAI);
const riyadh = (local: string) => currentSignals(new Date(`${local}:00+03:00`), RIYADH);

test("iftar follows sunset at the screen, in Ramadan only", async () => {
  // 20 February 2027, in Ramadan: sunset in Riyadh is about 17:50.
  assert.equal((await riyadh("2027-02-20T17:30")).after_iftar, false);
  assert.ok(Math.abs(Number((await riyadh("2027-02-20T17:30")).minutes_to_iftar) - 20) <= 3);
  assert.equal((await riyadh("2027-02-20T17:56")).after_iftar, true);
  assert.equal((await riyadh("2027-02-20T17:56")).minutes_to_iftar, undefined);
  // The evening runs on until Fajr.
  assert.equal((await riyadh("2027-02-21T02:00")).after_iftar, true);
  assert.equal((await riyadh("2027-02-21T06:00")).after_iftar, false);
  // Outside Ramadan there is no iftar, but the sun still sets.
  const june = await dubai("2027-06-10T20:00");
  assert.equal(june.after_iftar, false);
  assert.equal(june.after_sunset, true);
  assert.equal((await dubai("2027-06-10T12:00")).after_sunset, false);
});

test("an ad paused during prayer times is off the screen's list for each of the five", async () => {
  const pause = readMoment({ action: "pause", text: "during prayer times" });
  // Dubai, 10 February 2026, published: 05:38, 12:36, 15:46, 18:13, 19:28.
  for (const time of ["05:45", "12:42", "15:55", "18:20", "19:35"]) assert.equal(momentWeight(pause, await dubai(`2026-02-10T${time}`)), 0, time);
  for (const time of ["05:20", "09:00", "14:00", "17:30", "21:00", "23:59"]) assert.equal(momentWeight(pause, await dubai(`2026-02-10T${time}`)), 1, time);
});

test("the weekend is the country's own", async () => {
  const weekend = readMoment({ action: "show", text: "on weekends" });
  // 5 February 2027 is a Friday, 7 February a Sunday.
  assert.equal(momentWeight(weekend, await riyadh("2027-02-05T12:00")), 1);
  assert.equal(momentWeight(weekend, await dubai("2027-02-05T12:00")), 0);
  assert.equal(momentWeight(weekend, await riyadh("2027-02-07T12:00")), 0);
  assert.equal(momentWeight(weekend, await dubai("2027-02-07T12:00")), 1);
});

test("a moment with no readings in this set-up is refused before it is booked", () => {
  const refuse = (text: string, from = "2027-06-01", to = "2027-06-10", action = "show") => () => refuseMomentWithoutData(readMoment({ action, text }), undefined, from, to);
  const code = (wanted: string) => (error: unknown) => (error as { code?: string }).code === wanted;
  for (const text of ["above 38 degrees", "when it rains", "humidity above 80%", "when Al Ain wins", "when traffic is heavy", "during GITEX"]) assert.throws(refuse(text), code("MOMENT_NO_DATA"), text);
  assert.throws(refuse("after iftar"), code("MOMENT_NOT_IN_DATES"));
  assert.throws(refuse("in the hour before iftar"), code("MOMENT_NOT_IN_DATES"));
  for (const text of ["in the evening", "on weekends", "during prayer times", "after sunset", "between 22:00 and 04:00"]) assert.doesNotThrow(refuse(text), text);
  assert.doesNotThrow(refuse("after iftar", "2027-02-20", "2027-02-28"));
  assert.doesNotThrow(refuse("after iftar", "2027-06-01", "2027-06-10", "boost"));
  assert.throws(() => refuseMomentWithoutData(undefined, { template: "{temperature} today", position: "top" }, "2027-06-01", "2027-06-10"), code("LIVE_VALUE_NO_DATA"));
  assert.doesNotThrow(() => refuseMomentWithoutData(undefined, { template: "{time}", position: "top" }, "2027-06-01", "2027-06-10"));
  process.env["ORKIVA_LIVE_SIGNALS"] = "true";
  try { assert.equal(signalSource("temperature_c"), "weather"); assert.doesNotThrow(refuse("above 38 degrees")); } finally { delete process.env["ORKIVA_LIVE_SIGNALS"]; }
});
