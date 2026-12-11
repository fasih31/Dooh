import { APPROXIMATE_RAMADAN } from "./content-rules";
import type { SignalName, SignalSnapshot } from "./triggers-engine";

/**
 * The current readings that Gulf moment rules are checked against.
 *
 * - Time, weekday and the (approximate) Ramadan window come from the clock.
 * - Weather comes from Open-Meteo when ORKIVA_LIVE_SIGNALS=true (no key needed).
 * - Iftar, prayer windows, match results, traffic and events come from feeds a
 *   publisher or operator connects, or are set by hand by an operator. A signal
 *   with no reading never fires a rule.
 */

const DUBAI = { latitude: 25.2048, longitude: 55.2708, timeZone: "Asia/Dubai" };
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

type ManualReading = { value: number | string | boolean; setBy: string; setAt: string; expiresAt: string };
const manualReadings = new Map<SignalName, ManualReading>();

let weatherCache: { at: number; temperature: number; humidity: number; rain: boolean } | null = null;

function dubaiClock(now: Date): { time: string; weekday: string; date: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: DUBAI.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { time: `${get("hour")}:${get("minute")}`, weekday: get("weekday").slice(0, 3).toLowerCase(), date: `${get("year")}-${get("month")}-${get("day")}` };
}

async function liveWeather(): Promise<typeof weatherCache> {
  if (process.env["ORKIVA_LIVE_SIGNALS"] !== "true") return null;
  if (weatherCache && Date.now() - weatherCache.at < 10 * 60_000) return weatherCache;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${DUBAI.latitude}&longitude=${DUBAI.longitude}&current=temperature_2m,relative_humidity_2m,precipitation&timezone=Asia%2FDubai`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return weatherCache;
    const body = (await response.json()) as { current?: { temperature_2m?: number; relative_humidity_2m?: number; precipitation?: number } };
    const current = body.current;
    if (!current || typeof current.temperature_2m !== "number") return weatherCache;
    weatherCache = { at: Date.now(), temperature: current.temperature_2m, humidity: current.relative_humidity_2m ?? 0, rain: (current.precipitation ?? 0) > 0 };
    return weatherCache;
  } catch {
    return weatherCache;
  }
}

export function setManualSignal(signal: SignalName, value: number | string | boolean, setBy: string, minutes = 120, now = new Date()) {
  const reading: ManualReading = { value, setBy, setAt: now.toISOString(), expiresAt: new Date(now.getTime() + Math.max(5, Math.min(1440, minutes)) * 60_000).toISOString() };
  manualReadings.set(signal, reading);
  return reading;
}

export function clearManualSignal(signal: SignalName) {
  manualReadings.delete(signal);
}

export async function currentSignals(now = new Date()): Promise<SignalSnapshot> {
  const clock = dubaiClock(now);
  const sources: Record<string, string> = {
    local_time: "Server clock, Gulf Standard Time",
    weekday: "Server clock, Gulf Standard Time",
    is_ramadan: "Approximate Ramadan dates, to confirm each year",
  };
  const snapshot: SignalSnapshot = {
    observedAt: now.toISOString(),
    sources,
    local_time: clock.time,
    weekday: clock.weekday,
    is_ramadan: APPROXIMATE_RAMADAN.some((window) => clock.date >= window.start && clock.date <= window.end),
  };
  const weather = await liveWeather();
  if (weather) {
    snapshot.temperature_c = Math.round(weather.temperature * 10) / 10;
    snapshot.humidity_percent = Math.round(weather.humidity);
    snapshot.rain = weather.rain;
    sources["temperature_c"] = sources["humidity_percent"] = sources["rain"] = "Open-Meteo, Dubai";
  }
  for (const [signal, reading] of manualReadings) {
    if (reading.expiresAt <= now.toISOString()) { manualReadings.delete(signal); continue; }
    (snapshot as Record<string, unknown>)[signal] = reading.value;
    sources[signal] = `Set by ${reading.setBy} until ${reading.expiresAt}`;
  }
  return snapshot;
}

export { WEEKDAYS };
