import { databaseConfigured } from "@workspace/db";
import { listInventorySites, listLiveSites } from "../persistence/grid-repository";
import { referenceInventory } from "../routes/grid";
import type { InventoryScreen } from "./types";

export type InventorySource = { screens: InventoryScreen[]; source: "database" | "reference" };

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Verified, published screens with the fields the planner needs. With a
 * database this is the publisher supply; without one it is the demo reference
 * set, and the response says so.
 */
export async function loadInventory(): Promise<InventorySource> {
  if (!databaseConfigured()) {
    return { screens: referenceInventory() as InventoryScreen[], source: "reference" };
  }
  const [sites, live] = await Promise.all([listInventorySites(), listLiveSites()]);
  const windows = new Map<string, Record<string, unknown>>();
  for (const row of live as Array<Record<string, unknown>>) windows.set(String(row["id"]), row);
  const screens = (sites as Array<Record<string, unknown>>).map((row): InventoryScreen => {
    const window = windows.get(String(row["id"]));
    return {
      id: String(row["id"]),
      name: String(row["name"] ?? ""),
      venue: String(row["venue"] ?? ""),
      location: String(row["location"] ?? ""),
      category: String(row["category"] ?? ""),
      imageUrl: (row["imageUrl"] as string | null) ?? null,
      status: String(row["status"] ?? ""),
      score: toNumber(row["score"]),
      uptime: toNumber(row["uptime"], 100),
      footfall: toNumber(row["footfall"]),
      cpm: toNumber(row["cpm"]),
      orientation: String(row["orientation"] ?? ""),
      resolution: String(row["resolution"] ?? ""),
      verified: Boolean(row["verified"]),
      capabilities: Array.isArray(row["capabilities"]) ? (row["capabilities"] as string[]) : [],
      latitude: window ? toNumber(window["latitude"]) : null,
      longitude: window ? toNumber(window["longitude"]) : null,
      availableSlots: window ? toNumber(window["availableSlots"]) : 0,
      nextWindow: window ? String(window["nextWindow"] ?? "") : null,
    };
  });
  return { screens, source: "database" };
}
