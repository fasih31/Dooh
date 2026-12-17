/**
 * Reads a screen owner's own notes without AI: orientation, size, hours, venue type,
 * area and a footfall figure they wrote. Used when no AI key is set, and to fill gaps the
 * model leaves. Everything here is the owner's own words, so it is labelled "from your notes".
 */
export type NoteFields = {
  orientation?: string;
  widthM?: number;
  heightM?: number;
  operatingHours?: string;
  category?: string;
  venue?: string;
  location?: string;
  footfall?: number;
  resolution?: string;
};

const VENUES: Array<[RegExp, string, string]> = [
  [/\b(airport|terminal|metro|station|bus stop)\b/i, "Transit / Indoor", "Transit hub"],
  [/\b(gym|fitness)\b/i, "Fitness", "Gym"],
  [/\b(office|business park|lobby|tower)\b/i, "Office / Indoor", "Office building"],
  [/\b(mall|shop|store|retail|supermarket|hypermarket)\b/i, "Retail / Indoor", "Retail"],
  [/\b(cafe|café|coffee|restaurant|food court)\b/i, "Food & Beverage / Indoor", "Café or restaurant"],
  [/\b(cinema|entertainment|arena|stadium)\b/i, "Entertainment", "Entertainment venue"],
  [/\b(billboard|roadside|highway|street|facade|façade|outdoor)\b/i, "Roadside / Outdoor", "Outdoor"],
];

function hour(value: string, meridiem: string | undefined): string {
  let h = Number(value);
  if (meridiem?.toLowerCase() === "pm" && h < 12) h += 12;
  if (meridiem?.toLowerCase() === "am" && h === 12) h = 0;
  return `${String(h % 24).padStart(2, "0")}:00`;
}

export function readPassportNotes(notes: string, matchArea: (text: string) => string[]): NoteFields {
  const found: NoteFields = {};
  if (!notes.trim()) return found;
  if (/\bportrait\b|vertical/i.test(notes)) found.orientation = "Portrait";
  else if (/\blandscape\b|horizontal/i.test(notes)) found.orientation = "Landscape";
  const inches = notes.match(/\b(\d{2,3})\s*(?:"|inch|inches|in\b)/i);
  if (inches) {
    // A 16:9 panel: width = diagonal × 0.8716, height = diagonal × 0.4903.
    const diagonalM = Number(inches[1]) * 0.0254;
    const long = Math.round(diagonalM * 0.8716 * 100) / 100;
    const short = Math.round(diagonalM * 0.4903 * 100) / 100;
    const portrait = found.orientation === "Portrait";
    found.widthM = portrait ? short : long;
    found.heightM = portrait ? long : short;
  }
  const metres = notes.match(/\b(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?)\s*(?:x|by|×)\s*(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?)?\b/i);
  if (metres) { found.widthM = Number(metres[1]); found.heightM = Number(metres[2]); }
  if (/\b24\s*(?:\/|x)\s*7\b|24 hours|round the clock/i.test(notes)) found.operatingHours = "00:00–24:00";
  else {
    const hours = notes.match(/\b(\d{1,2})(?::00)?\s*(am|pm)?\s*(?:to|-|–|until|till)\s*(\d{1,2})(?::00)?\s*(am|pm)\b/i);
    if (hours) found.operatingHours = `${hour(hours[1]!, hours[2] ?? hours[4])}–${hour(hours[3]!, hours[4])}`;
  }
  const venue = VENUES.find(([pattern]) => pattern.test(notes));
  if (venue) { found.category = venue[1]; found.venue = venue[2]; }
  const area = matchArea(notes)[0];
  if (area) found.location = area;
  const people = notes.match(/\b(\d{1,3}(?:,\d{3})+|\d{3,7})\s*(?:people|visitors|footfall|passers?-?by)\b(?:[^.]{0,20}\b(?:a|per)\s+day|\s+daily)?/i);
  if (people) found.footfall = Number(people[1]!.replace(/,/g, ""));
  const resolution = notes.match(/\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/);
  if (resolution) found.resolution = `${resolution[1]}x${resolution[2]}`;
  else if (/\b4k\b/i.test(notes)) found.resolution = found.orientation === "Portrait" ? "2160x3840" : "3840x2160";
  else if (/\bfull hd\b|\b1080p?\b/i.test(notes)) found.resolution = found.orientation === "Portrait" ? "1080x1920" : "1920x1080";
  return found;
}
