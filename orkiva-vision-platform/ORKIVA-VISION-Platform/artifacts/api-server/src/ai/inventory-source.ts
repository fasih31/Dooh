import { databaseConfigured } from "@workspace/db";
import { referenceInventory } from "../routes/grid";
import { cpmOf } from "../marketplace/audience";
import type { InventoryScreen } from "./types";

/** "marketplace": the screens brands can book now. "reference": the demo's sample set, used only with no database. */
export type InventorySource = { screens: InventoryScreen[]; source: "marketplace" | "reference" };

/**
 * The screens the AI features work on: every listed marketplace screen that is
 * open for booking, the same ones the booking page offers. Prices are in each
 * screen's own currency, so a caller that compares prices keeps to one country.
 */
export async function loadInventory(): Promise<InventorySource> {
  // Loaded here, not at the top: submissions.ts uses the AI checks itself.
  const { bookableScreens } = await import("../marketplace/submissions");
  const listed = await bookableScreens();
  // The demo lists its own screens too, so its answers name screens a visitor can book. Samples only stand in for an empty one.
  if (!listed.length && !databaseConfigured()) return { screens: referenceInventory() as InventoryScreen[], source: "reference" };
  return { screens: listed.map(asInventory), source: "marketplace" };
}

type Bookable = Awaited<ReturnType<typeof import("../marketplace/submissions").bookableScreens>>[number];

/** One listed screen in the shape the planner, the price guide and the readability check use. */
export function asInventory(screen: Bookable): InventoryScreen {
  const { details } = screen;
  const resolution = details.resolution || (details.orientation === "portrait" ? "1080x1920" : details.orientation === "landscape" ? "1920x1080" : "");
  const views = screen.dailyViews ?? 0;
  // The owner's price for one slot a day, over the views that slot gets.
  const cpm = cpmOf(screen.dailyAed, views / Math.max(1, screen.slots)) ?? 0;
  return {
    id: screen.id, name: screen.name, venue: screen.venue, location: screen.area, country: screen.country,
    nameAr: screen.nameAr, venueAr: screen.venueAr, locationAr: screen.areaAr,
    category: screen.venue || "Indoor", imageUrl: null, status: "live",
    // No quality score or uptime is measured for a listing, so every screen gets the same plain values and no plan boasts of them.
    score: 75, uptime: 99,
    footfall: views, cpm,
    orientation: details.orientation ? details.orientation[0]!.toUpperCase() + details.orientation.slice(1) : "",
    resolution, heightM: details.heightM ?? null,
    verified: true, capabilities: [], latitude: screen.latitude, longitude: screen.longitude, availableSlots: screen.slots, nextWindow: null,
  };
}
