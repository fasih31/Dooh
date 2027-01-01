/**
 * The five daily prayer times for a place and a date, worked out on the server
 * from the position of the sun, so moment rules about iftar and prayer times
 * need no outside feed.
 *
 * Each country's own convention is used: Umm al-Qura in Saudi Arabia, the
 * angles and the few minutes of margin the UAE's timetables use, and 18 degrees
 * with Isha 90 minutes after Maghrib in Qatar and elsewhere in the Gulf. Asr is
 * when a shadow is as long as the object (Shafi, Maliki and Hanbali), the
 * timing published in all three countries.
 *
 * These are calculated times, within about two minutes of the published ones.
 * A local mosque's call can differ by a little more.
 */

export type PrayerName = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";
export const PRAYER_NAMES: PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

export type PrayerMethod = {
  /** How far the sun is below the horizon at Fajr, in degrees. */
  fajrAngle: number;
  /** Isha by the sun's angle, or a fixed number of minutes after Maghrib. */
  isha: { angle: number } | { minutes: number; ramadanMinutes: number };
  /** Minutes the country's timetables add to the calculated time. */
  adjust: Partial<Record<PrayerName | "sunrise", number>>;
};

const METHODS: Record<string, PrayerMethod> = {
  AE: { fajrAngle: 18.2, isha: { angle: 18.2 }, adjust: { sunrise: -3, dhuhr: 3, asr: 3, maghrib: 3 } },
  SA: { fajrAngle: 18.5, isha: { minutes: 90, ramadanMinutes: 120 }, adjust: {} },
  QA: { fajrAngle: 18, isha: { minutes: 90, ramadanMinutes: 90 }, adjust: {} },
};
const GULF: PrayerMethod = { fajrAngle: 18.5, isha: { minutes: 90, ramadanMinutes: 90 }, adjust: {} };
export const prayerMethodOf = (country: string | undefined): PrayerMethod => METHODS[country ?? "AE"] ?? GULF;

export type PrayerTimes = Record<PrayerName | "sunrise", Date>;

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const deg = (radians: number) => (radians * 180) / Math.PI;
const turn = (value: number, whole: number) => ((value % whole) + whole) % whole;

/** The sun's declination in degrees and the equation of time in hours, for a Julian date. */
function sunAt(julian: number): { declination: number; equation: number } {
  const days = julian - 2451545;
  const anomaly = rad(turn(357.529 + 0.98560028 * days, 360));
  const mean = turn(280.459 + 0.98564736 * days, 360);
  const longitude = rad(turn(mean + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly), 360));
  const tilt = rad(23.439 - 0.00000036 * days);
  const ascension = deg(Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude))) / 15;
  let equation = mean / 15 - turn(ascension, 24);
  if (equation > 12) equation -= 24;
  if (equation < -12) equation += 24;
  return { declination: deg(Math.asin(Math.sin(tilt) * Math.sin(longitude))), equation };
}

/** The prayer times on a calendar date (yyyy-mm-dd, the date at the place). Null where the sun gives none, far north or south. */
export function prayerTimesFor(date: string, place: { latitude: number; longitude: number; country?: string }, ramadan = false): PrayerTimes | null {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight)) return null;
  const method = prayerMethodOf(place.country);
  const latitude = rad(place.latitude);
  const julian = midnight / 86_400_000 + 2440587.5;
  // Hours are UTC from midnight of the date; each time uses the sun's position at about that time.
  const noonAt = (hours: number) => 12 - place.longitude / 15 - sunAt(julian + hours / 24).equation;
  const dhuhr = noonAt(12 - place.longitude / 15);
  const atAltitude = (altitude: number, side: -1 | 1, guess: number): number => {
    let hours = guess;
    for (let pass = 0; pass < 3; pass += 1) {
      const sun = sunAt(julian + hours / 24);
      const declination = rad(sun.declination);
      const cosine = (Math.sin(rad(altitude)) - Math.sin(latitude) * Math.sin(declination)) / (Math.cos(latitude) * Math.cos(declination));
      if (cosine < -1 || cosine > 1) return NaN;
      hours = noonAt(hours) + side * (deg(Math.acos(cosine)) / 15);
    }
    return hours;
  };
  // A shadow as long as the object, on top of its noon shadow.
  const asrSun = rad(sunAt(julian + (dhuhr + 3) / 24).declination);
  const asrAltitude = deg(Math.atan(1 / (1 + Math.tan(Math.abs(latitude - asrSun)))));
  const sunset = atAltitude(-0.833, 1, dhuhr + 6);
  const hours = {
    fajr: atAltitude(-method.fajrAngle, -1, dhuhr - 7),
    sunrise: atAltitude(-0.833, -1, dhuhr - 6),
    dhuhr,
    asr: atAltitude(asrAltitude, 1, dhuhr + 3),
    maghrib: sunset,
    isha: "angle" in method.isha ? atAltitude(-method.isha.angle, 1, dhuhr + 7) : sunset + (ramadan ? method.isha.ramadanMinutes : method.isha.minutes) / 60,
  };
  if (Object.values(hours).some((value) => !Number.isFinite(value))) return null;
  const at = (name: PrayerName | "sunrise") => {
    const minutes = Math.round(hours[name] * 60) + (method.adjust[name] ?? 0);
    return new Date(midnight + minutes * 60_000);
  };
  return { fajr: at("fajr"), sunrise: at("sunrise"), dhuhr: at("dhuhr"), asr: at("asr"), maghrib: at("maghrib"), isha: at("isha") };
}
