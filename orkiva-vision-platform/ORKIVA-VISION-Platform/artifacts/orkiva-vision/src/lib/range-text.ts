import { dayOf } from "@/lib/booking-dates";
import { dubaiInput } from "@/lib/booking-time";
import { dateRangeText } from "@/lib/screen-filters";

/** The days something runs, from two moments: "2 to 8 Jan", with the year only when it isn't this one. */
export function daysText(from: string, to: string): string {
  const first = dayOf(dubaiInput(new Date(from)));
  const last = dayOf(dubaiInput(new Date(to)));
  const year = last.slice(0, 4);
  return `${dateRangeText(first, last)}${year === dayOf(dubaiInput(new Date())).slice(0, 4) && first.slice(0, 4) === year ? "" : ` ${year}`}`;
}
