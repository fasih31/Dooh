import type { InventoryScreen } from "../types.ts";

const base = { imageUrl: null, verified: true, capabilities: ["Proof-of-play"], availableSlots: 10, nextWindow: null } as const;

export const screens: InventoryScreen[] = [
  { ...base, id: "s1", name: "Marina Promenade North", venue: "JBR", location: "Dubai Marina", category: "Retail / Outdoor", status: "Live", score: 94, uptime: 99.8, footfall: 18400, cpm: 31, orientation: "Landscape", resolution: "1920 × 1080", capabilities: ["Proof-of-play", "QR"] },
  { ...base, id: "s2", name: "Business Bay Tower", venue: "Exec Towers", location: "Business Bay", category: "Office / Indoor", status: "Live", score: 89, uptime: 99.2, footfall: 12700, cpm: 24, orientation: "Portrait", resolution: "1080 × 1920" },
  { ...base, id: "s3", name: "Downtown Arrival", venue: "Dubai Mall", location: "Downtown Dubai", category: "Entertainment", status: "Available", score: 91, uptime: 98.9, footfall: 26300, cpm: 38, orientation: "Landscape", resolution: "3840 × 2160", capabilities: ["Premium"] },
  { ...base, id: "s4", name: "JLT Fitness", venue: "Gym", location: "JLT", category: "Fitness", status: "Available", score: 86, uptime: 99.6, footfall: 9100, cpm: 19, orientation: "Portrait", resolution: "1080 × 1920" },
  { ...base, id: "s5", name: "Marina Mall Atrium", venue: "Marina Mall", location: "Dubai Marina", category: "Retail / Indoor", status: "Live", score: 88, uptime: 99.5, footfall: 15000, cpm: 22, orientation: "Portrait", resolution: "1080 × 1920" },
  { ...base, id: "s6", name: "Offline Screen", venue: "X", location: "Dubai Marina", category: "Retail / Indoor", status: "Offline", score: 99, uptime: 99.9, footfall: 50000, cpm: 10, orientation: "Landscape", resolution: "1920 × 1080" },
  { ...base, id: "s7", name: "Unverified Screen", venue: "Y", location: "Dubai Marina", category: "Retail / Indoor", status: "Live", score: 99, uptime: 99.9, footfall: 50000, cpm: 10, orientation: "Landscape", resolution: "1920 × 1080", verified: false },
];
