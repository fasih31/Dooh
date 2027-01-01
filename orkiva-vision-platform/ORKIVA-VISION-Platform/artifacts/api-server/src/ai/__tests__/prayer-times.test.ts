import test from "node:test";
import assert from "node:assert/strict";
import { prayerTimesFor } from "../prayer-times.ts";

const DUBAI = { latitude: 25.2048, longitude: 55.2708, country: "AE" };
const RIYADH = { latitude: 24.7136, longitude: 46.6753, country: "SA" };
const NAMES = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const;

function check(date: string, place: typeof DUBAI, offsetHours: number, published: string[], ramadan = false, allowed = 2) {
  const times = prayerTimesFor(date, place, ramadan)!;
  NAMES.forEach((name, index) => {
    const local = new Date(times[name].getTime() + offsetHours * 3_600_000);
    assert.equal(local.toISOString().slice(0, 10), date, `${name} falls on the same day`);
    const got = local.getUTCHours() * 60 + local.getUTCMinutes();
    const [h, m] = published[index]!.split(":").map(Number);
    assert.ok(Math.abs(got - (h! * 60 + m!)) <= allowed, `${date} ${name}: ${local.toISOString().slice(11, 16)}, published ${published[index]}`);
  });
}

// Published for Dubai in February and March 2026.
test("Dubai's times match the published timetable within two minutes", () => {
  check("2026-02-01", DUBAI, 4, ["05:42", "06:58", "12:35", "15:42", "18:07", "19:23"]);
  check("2026-02-10", DUBAI, 4, ["05:38", "06:53", "12:36", "15:46", "18:13", "19:28"]);
  check("2026-02-20", DUBAI, 4, ["05:32", "06:46", "12:35", "15:50", "18:19", "19:33"], true);
  check("2026-02-28", DUBAI, 4, ["05:26", "06:39", "12:34", "15:52", "18:24", "19:37"], true);
  check("2026-03-10", DUBAI, 4, ["05:16", "06:30", "12:32", "15:54", "18:29", "19:42"], true);
  check("2026-03-19", DUBAI, 4, ["05:07", "06:20", "12:29", "15:54", "18:33", "19:47"], true);
});

// Published for Riyadh by the Umm al-Qura method, January to March 2027.
test("Riyadh's times match the Umm al-Qura timetable within two minutes", () => {
  check("2027-01-01", RIYADH, 3, ["05:14", "06:37", "11:56", "14:56", "17:16", "18:46"]);
  check("2027-01-15", RIYADH, 3, ["05:17", "06:39", "12:02", "15:05", "17:26", "18:56"]);
  check("2027-02-01", RIYADH, 3, ["05:15", "06:35", "12:06", "15:15", "17:38", "19:08"]);
  check("2027-03-01", RIYADH, 3, ["04:58", "06:16", "12:05", "15:26", "17:55", "19:25"]);
});

test("Isha waits two hours after Maghrib in Ramadan in Saudi Arabia", () => {
  const times = prayerTimesFor("2027-02-10", RIYADH, true)!;
  assert.equal((times.isha.getTime() - times.maghrib.getTime()) / 60_000, 120);
});

test("a date that isn't one, or a place with no sunset, gives no times", () => {
  assert.equal(prayerTimesFor("soon", DUBAI), null);
  assert.equal(prayerTimesFor("2026-06-21", { latitude: 78, longitude: 15 }), null);
});
