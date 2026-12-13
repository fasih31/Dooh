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

/** Where a screen is: its time zone and the point its weather is read for. */
export type SignalPlace = { latitude: number; longitude: number; timeZone: string; label: string };
export const DUBAI: SignalPlace = { latitude: 25.2048, longitude: 55.2708, timeZone: "Asia/Dubai", label: "Dubai" };
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

type ManualReading = { value: number | string | boolean; setBy: string; setAt: string; expiresAt: string };
const manualReadings = new Map<SignalName, ManualReading>();

type Weather = { at: number; temperature: number; humidity: number; rain: boolean };
/** One reading per area of about 10 km, kept for 10 minutes. */
const weatherCache = new Map<string, Weather>();

function localClock(now: Date, timeZone: string): { time: string; weekday: string; date: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { time: `${get("hour")}:${get("minute")}`, weekday: get("weekday").slice(0, 3).toLowerCase(), date: `${get("year")}-${get("month")}-${get("day")}` };
}

async function liveWeather(place: SignalPlace): Promise<Weather | null> {
  if (process.env["ORKIVA_LIVE_SIGNALS"] !== "true") return null;
  const key = `${place.latitude.toFixed(1)},${place.longitude.toFixed(1)}`;
  const cached = weatherCache.get(key) ?? null;
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached;
  try {
    // On-premises installs can point this at a weather service inside their own network.
    const base = (process.env["ORKIVA_WEATHER_URL"]?.trim() || "https://api.open-meteo.com/v1/forecast").replace(/\?+$/, "");
    const url = `${base}?latitude=${place.latitude.toFixed(4)}&longitude=${place.longitude.toFixed(4)}&current=temperature_2m,relative_humidity_2m,precipitation&timezone=${encodeURIComponent(place.timeZone)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return cached;
    const body = (await response.json()) as { current?: { temperature_2m?: number; relative_humidity_2m?: number; precipitation?: number } };
    const current = body.current;
    if (!current || typeof current.temperature_2m !== "number") return cached;
    const reading = { at: Date.now(), temperature: current.temperature_2m, humidity: current.relative_humidity_2m ?? 0, rain: (current.precipitation ?? 0) > 0 };
    if (weatherCache.size > 500) weatherCache.clear();
    weatherCache.set(key, reading);
    return reading;
  } catch {
    return cached;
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

/** Readings for one place; with no place given, for Dubai. */
export async function currentSignals(now = new Date(), place: SignalPlace = DUBAI): Promise<SignalSnapshot> {
  const clock = localClock(now, place.timeZone);
  const clockSource = place.timeZone === DUBAI.timeZone ? "Server clock, Gulf Standard Time" : `Server clock, ${place.timeZone}`;
  const sources: Record<string, string> = {
    local_time: clockSource,
    weekday: clockSource,
    is_ramadan: "Approximate Ramadan dates, to confirm each year",
  };
  const snapshot: SignalSnapshot = {
    observedAt: now.toISOString(),
    sources,
    local_time: clock.time,
    weekday: clock.weekday,
    is_ramadan: APPROXIMATE_RAMADAN.some((window) => clock.date >= window.start && clock.date <= window.end),
  };
  const weather = await liveWeather(place);
  if (weather) {
    snapshot.temperature_c = Math.round(weather.temperature * 10) / 10;
    snapshot.humidity_percent = Math.round(weather.humidity);
    snapshot.rain = weather.rain;
    sources["temperature_c"] = sources["humidity_percent"] = sources["rain"] = `Open-Meteo, ${place.label}`;
  }
  for (const [signal, reading] of manualReadings) {
    if (reading.expiresAt <= now.toISOString()) { manualReadings.delete(signal); continue; }
    (snapshot as Record<string, unknown>)[signal] = reading.value;
    sources[signal] = `Set by ${reading.setBy} until ${reading.expiresAt}`;
  }
  return snapshot;
}

export { WEEKDAYS };
