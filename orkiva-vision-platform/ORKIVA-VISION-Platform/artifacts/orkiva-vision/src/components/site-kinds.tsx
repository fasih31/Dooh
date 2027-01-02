import { Building2, Headphones, Landmark, Megaphone, MonitorPlay, UserRoundCog, Users } from "lucide-react";
import type { Kind } from "@/lib/kinds";

/**
 * The picture and colour for each kind of person who uses ORKIVA, the same on the help, demo and sign-up pages.
 * They match lib/kinds.ts, which the website doesn't read: it would bring every other kind's picture along.
 */
export const PEOPLE = {
  brand: { icon: Megaphone, color: "#6941d9" },
  agency: { icon: Users, color: "#1d4ed8" },
  owner: { icon: MonitorPlay, color: "#475569" },
  government: { icon: Landmark, color: "#3730a3" },
  team: { icon: Building2, color: "#0f766e" },
  account: { icon: UserRoundCog, color: "#a14a07" },
  help: { icon: Headphones, color: "#0f766e" },
} satisfies Record<string, Kind>;
