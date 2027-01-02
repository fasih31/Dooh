// Booking days and plan links. Run: node --test scripts/booking.test.mjs
// (Node 22.18+ reads the TypeScript modules directly.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, afterEarliest, daysInRange, endOfDay, firstWholeDay, isWholeDays, startInstant, startOfDay, stillAhead, todayInDubai } from "../src/lib/booking-dates.ts";
import { LINK_SCREENS, planLink, screensInLink } from "../src/lib/booking-link.ts";

test("whole days are Dubai days, whatever the clock of the device", () => {
  assert.equal(todayInDubai(new Date("2027-01-01T21:00:00Z")), "2027-01-02");
  assert.equal(startOfDay("2027-01-05"), "2027-01-05T00:00");
  assert.equal(endOfDay("2027-01-18"), "2027-01-18T23:59");
  assert.equal(daysInRange("2027-01-05", "2027-01-18"), 14);
  assert.equal(addDays("2027-02-27", 3), "2027-03-02");
  assert.ok(isWholeDays("2027-01-05T00:00", "2027-01-18T23:59"));
  assert.ok(!isWholeDays("2027-01-05T09:30", "2027-01-18T23:59"));
});

test("the first whole day after a moment is never one that has begun", () => {
  assert.equal(firstWholeDay("2027-01-02T20:00:00Z"), "2027-01-03"); // midnight in Dubai
  assert.equal(firstWholeDay("2027-01-02T20:01:00Z"), "2027-01-04");
});

test("a booking from today starts now, and a later one at its own start", () => {
  const now = new Date("2027-01-02T10:00:00Z");
  assert.equal(startInstant("2027-01-02T00:00", now).toISOString(), now.toISOString());
  assert.equal(startInstant("2027-01-02T20:00", now).toISOString(), "2027-01-02T16:00:00.000Z");
  assert.equal(startInstant("2027-01-05T00:00", now).toISOString(), "2027-01-04T20:00:00.000Z");
  assert.ok(stillAhead("2027-01-02T00:00", now));
  assert.ok(!stillAhead("2027-01-02T09:00", now));
  assert.ok(!stillAhead("2027-01-01T00:00", now));
  assert.ok(!stillAhead("", now));
});

test("a start too soon moves, and the last day stays where the person put it", () => {
  assert.deepEqual(afterEarliest("2027-01-02T00:00", "2027-01-15T23:59", "2027-01-04"), { from: "2027-01-04T00:00", to: "2027-01-15T23:59" });
  // Dates that end before the first day keep their length instead.
  assert.deepEqual(afterEarliest("2027-01-02T00:00", "2027-01-03T23:59", "2027-01-05"), { from: "2027-01-05T00:00", to: "2027-01-06T23:59" });
  assert.equal(afterEarliest("2027-01-05T00:00", "2027-01-15T23:59", "2027-01-05"), null);
  // Exact times and half picked dates are left alone.
  assert.equal(afterEarliest("2027-01-02T09:30", "2027-01-15T23:59", "2027-01-04"), null);
  assert.equal(afterEarliest("2027-01-02T00:00", "", "2027-01-04"), null);
});

test("a plan link holds only screens and days, and reads back the same", () => {
  const link = planLink("https://example.test", { screens: ["scr-1", "scr-2"], from: "2027-01-05", to: "2027-01-18" });
  assert.equal(link, "https://example.test/send-ad?screens=scr-1,scr-2&from=2027-01-05&to=2027-01-18");
  assert.deepEqual(screensInLink(new URL(link).search), ["scr-1", "scr-2"]);
  assert.equal(planLink("https://example.test", { screens: ["scr-1"], from: "", to: "" }), "https://example.test/send-ad?screens=scr-1");
  assert.deepEqual(screensInLink("?screen=scr-9"), ["scr-9"]);
  assert.deepEqual(screensInLink("?screens=scr-1,scr-1,<b>,,a b"), ["scr-1"]);
  assert.equal(screensInLink(`?screens=${Array.from({ length: 400 }, (_, i) => `s${i}`).join(",")}`).length, LINK_SCREENS);
});

test("the screen player opens as a page of its own, never inside the app, which has no such page", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const root = new URL("../src/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((name) => /\.tsx?$/.test(name));
  for (const name of files) {
    const text = await readFile(new URL(name, root), "utf8");
    assert.doesNotMatch(text, /navigate\(\s*['"`]\/screen-player|<Link[^>]*href=\{?['"`]\/screen-player/, name);
  }
});
