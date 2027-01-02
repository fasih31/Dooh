import {
  Banknote, Building2, Dumbbell, FileCheck2, Gamepad2, Gem, GraduationCap, Headphones, Hospital, Hotel, Landmark, Megaphone, MonitorPlay, Plane, Printer,
  ReceiptText, Route, ShoppingBag, Siren, TrainFront, Trophy, Undo2, UserRound, Utensils, Waves, type LucideIcon,
} from 'lucide-react';

/**
 * A picture and a colour for each kind of place and each kind of thing, the same on every page, so a list can be read
 * at a glance. Never shown without the name beside it. Each colour carries a white picture at 4.5 to 1 or better.
 */
export type Kind = { icon: LucideIcon; color: string };
const VIOLET = '#6941d9', BLUE = '#1d4ed8', INDIGO = '#3730a3', TEAL = '#0f766e', GREEN = '#15803d', AMBER = '#a14a07', PINK = '#be2a72', SLATE = '#475569', RED = '#b91c1c';

const PLACES: Array<[RegExp, Kind]> = [
  [/airport|مطار/, { icon: Plane, color: INDIGO }],
  [/metro|transit|station|train|bus|tram|مترو|محطة/, { icon: TrainFront, color: TEAL }],
  [/mall|retail|shop|store|market|souq|مول|سوق|متجر/, { icon: ShoppingBag, color: VIOLET }],
  [/kids|play|family|أطفال|عائل/, { icon: Gamepad2, color: PINK }],
  [/school|univers|college|مدرس|جامع/, { icon: GraduationCap, color: BLUE }],
  [/gym|fitness|رياض/, { icon: Dumbbell, color: GREEN }],
  [/stadium|arena|sport|ملعب/, { icon: Trophy, color: GREEN }],
  [/hospital|clinic|health|مستشف|عياد/, { icon: Hospital, color: RED }],
  [/hotel|resort|فندق/, { icon: Hotel, color: AMBER }],
  [/restaurant|cafe|café|food|مطعم|مقه/, { icon: Utensils, color: AMBER }],
  [/luxury|premium|فاخر/, { icon: Gem, color: AMBER }],
  [/beach|marina|waterfront|corniche|شاطئ|كورنيش/, { icon: Waves, color: TEAL }],
  [/office|tower|business|lobby|residential|building|مكتب|برج/, { icon: Building2, color: SLATE }],
  [/road|highway|street|bridge|outdoor|billboard|طريق|شارع|جسر/, { icon: Route, color: BLUE }],
];
const ANY_PLACE: Kind = { icon: MonitorPlay, color: SLATE };

/** The kind of place a screen stands in, from its own words for it ("Mall", "Metro station"). The first word given that is known wins. */
export function placeKind(...words: Array<string | null | undefined>): Kind {
  for (const word of words) {
    const text = (word ?? '').toLowerCase();
    const found = text && PLACES.find(([pattern]) => pattern.test(text));
    if (found) return found[1];
  }
  return ANY_PLACE;
}

export const THINGS = {
  ad: { icon: Megaphone, color: VIOLET },
  bill: { icon: ReceiptText, color: BLUE },
  payout: { icon: Banknote, color: GREEN },
  refund: { icon: Undo2, color: AMBER },
  permit: { icon: FileCheck2, color: TEAL },
  screen: { icon: MonitorPlay, color: SLATE },
  company: { icon: Building2, color: INDIGO },
  person: { icon: UserRound, color: SLATE },
  emergency: { icon: Siren, color: RED },
  help: { icon: Headphones, color: TEAL },
  print: { icon: Printer, color: AMBER },
  government: { icon: Landmark, color: INDIGO },
} satisfies Record<string, Kind>;
