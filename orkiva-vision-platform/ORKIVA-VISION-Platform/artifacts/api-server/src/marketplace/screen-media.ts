import { randomBytes } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { governanceStore } from "../governance/store";
import { clean, contentMatchesType, GovernanceError, logAction } from "../governance/service";
import { publicListChanged } from "./public-list";
import { recordStore } from "./records";
import { spaceOf } from "./spaces";
import { codecName, PLAYABLE_CODECS, probeVideo } from "./media-probe";

/**
 * Photos and a short video of a screen, so a brand sees the real place before booking.
 * The owner adds them; anyone can see them on a listed screen.
 * Each file is kept in its own record ("file:<id>") so the list stays small.
 */
export type MediaItem = { id: string; kind: "photo" | "video"; mimeType: string; size: number; name: string; addedAt: string };
export type ScreenMedia = { photos: MediaItem[]; video: MediaItem | null };

export const MAX_PHOTOS = 4;
const PHOTO_BYTES = 3 * 1024 * 1024;
const VIDEO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
const empty = (): ScreenMedia => ({ photos: [], video: null });

export const mediaUrl = (id: string) => `/api/public/screen-media/${id}`;

/** What the website shows for a screen: photo addresses and the video address, or nothing. */
export function mediaView(media: ScreenMedia | null | undefined) {
  const photos = (media?.photos ?? []).map((p) => mediaUrl(p.id));
  return { photos, videoUrl: media?.video ? mediaUrl(media.video.id) : null };
}

export async function screenMediaMap(): Promise<Map<string, ScreenMedia>> {
  const rows = await recordStore().list<ScreenMedia>("screen_media", { statuses: ["active"], limit: "all" });
  return new Map(rows.map((row) => [row.id, row.data]));
}

async function ownScreen(session: SessionClaims, screenId: string) {
  const screen = await governanceStore().getScreen(clean(screenId, 20));
  const space = spaceOf(session);
  const mine = space === "team" || (space === "owners" && screen?.ownerOrganizationId === session.organizationId);
  if (!screen || !mine) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  return screen;
}

export async function getScreenMedia(session: SessionClaims, screenId: string) {
  const screen = await ownScreen(session, screenId);
  const record = await recordStore().get<ScreenMedia>("screen_media", screen.id);
  const media = record?.data ?? empty();
  return { media, ...mediaView(media) };
}

export async function addScreenMedia(session: SessionClaims, screenId: string, input: Record<string, unknown>) {
  const screen = await ownScreen(session, screenId);
  const kind = input.kind === "video" ? "video" : input.kind === "photo" ? "photo" : null;
  if (!kind) throw new GovernanceError(422, "MEDIA_KIND", "Say if this is a photo or a video");
  const dataUrl = typeof input.dataUrl === "string" ? input.dataUrl : "";
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new GovernanceError(422, "MEDIA_INVALID", "Send the file as a base64 data URL");
  const mimeType = match[1]!;
  const types = kind === "photo" ? PHOTO_TYPES : VIDEO_TYPES;
  if (!types.has(mimeType)) throw new GovernanceError(415, "MEDIA_TYPE", kind === "photo" ? "Photos must be PNG, JPEG or WebP" : "Videos must be MP4 or WebM");
  const bytes = Buffer.from(match[2]!.replace(/\s/g, ""), "base64");
  const limit = kind === "photo" ? PHOTO_BYTES : VIDEO_BYTES;
  if (!bytes.length || bytes.length > limit) throw new GovernanceError(413, "MEDIA_SIZE", kind === "photo" ? "Each photo must be under 3 MB" : "The video must be under 8 MB");
  if (!contentMatchesType(bytes, mimeType)) throw new GovernanceError(415, "MEDIA_CONTENT", "The file's contents don't match its type");
  if (kind === "video") checkPlayableVideo(bytes);

  const store = recordStore();
  const at = new Date().toISOString();
  const existing = await store.get<ScreenMedia>("screen_media", screen.id);
  const media = existing?.data ?? empty();
  if (kind === "photo" && media.photos.length >= MAX_PHOTOS) throw new GovernanceError(409, "MEDIA_FULL", `A screen can have up to ${MAX_PHOTOS} photos. Remove one first.`);
  const item: MediaItem = { id: randomBytes(12).toString("hex"), kind, mimeType, size: bytes.length, name: clean(input.name, 80) || (kind === "photo" ? "Photo" : "Video"), addedAt: at };
  await store.put({ kind: "screen_media", id: `file:${item.id}`, organizationId: screen.ownerOrganizationId, status: "file", createdAt: at, updatedAt: at, data: { screenId: screen.id, mimeType, dataBase64: bytes.toString("base64") } });
  const replaced = kind === "video" ? media.video : null;
  const next: ScreenMedia = kind === "photo" ? { ...media, photos: [...media.photos, item] } : { ...media, video: item };
  await store.put({ kind: "screen_media", id: screen.id, organizationId: screen.ownerOrganizationId, status: "active", createdAt: existing?.createdAt ?? at, updatedAt: at, data: next });
  publicListChanged();
  if (replaced) await dropFile(replaced.id, screen.ownerOrganizationId);
  await logAction(session, "screen.media_added", screen.id, { kind, mediaId: item.id, size: item.size });
  return { media: next, ...mediaView(next) };
}

/** A screen's video plays in brands' browsers: its length and encoding must be readable, and the encoding one every browser plays. */
function checkPlayableVideo(bytes: Buffer) {
  const probe = probeVideo(bytes);
  if (probe.seconds === null || !probe.codec)
    throw new GovernanceError(422, "MEDIA_UNREADABLE", "We couldn't read this video's length or how it was encoded. Export it again as an H.264 MP4 and upload it.");
  if (!PLAYABLE_CODECS.has(probe.codec))
    throw new GovernanceError(422, "MEDIA_CODEC", `This video is encoded as ${codecName(probe.codec)}, which many browsers can't play. Export it again as an H.264 MP4 and upload it.`);
}

export async function removeScreenMedia(session: SessionClaims, screenId: string, mediaId: string) {
  const screen = await ownScreen(session, screenId);
  const store = recordStore();
  const existing = await store.get<ScreenMedia>("screen_media", screen.id);
  const media = existing?.data ?? empty();
  const id = clean(mediaId, 40);
  const found = media.photos.some((p) => p.id === id) || media.video?.id === id;
  if (!existing || !found) throw new GovernanceError(404, "MEDIA_NOT_FOUND", "That photo or video isn't on this screen");
  const next: ScreenMedia = { photos: media.photos.filter((p) => p.id !== id), video: media.video?.id === id ? null : media.video };
  const at = new Date().toISOString();
  await store.put({ ...existing, updatedAt: at, data: next });
  publicListChanged();
  await dropFile(id, screen.ownerOrganizationId);
  await logAction(session, "screen.media_removed", screen.id, { mediaId: id });
  return { media: next, ...mediaView(next) };
}

async function dropFile(id: string, organizationId: string) {
  const at = new Date().toISOString();
  await recordStore().put({ kind: "screen_media", id: `file:${id}`, organizationId, status: "removed", createdAt: at, updatedAt: at, data: { screenId: "", mimeType: "", dataBase64: "" } });
  cache.delete(id);
}

// A small cache, so a video played in parts doesn't read the whole file from the database each time.
const cache = new Map<string, { mimeType: string; bytes: Buffer }>();
const CACHE_BYTES = 48 * 1024 * 1024;
let cached = 0;

/** A photo or video for the public website. Only files still attached to a screen are served. */
export async function publicMediaFile(mediaId: string): Promise<{ mimeType: string; bytes: Buffer }> {
  const id = /^[a-f0-9]{24}$/.test(mediaId) ? mediaId : "";
  if (!id) throw new GovernanceError(404, "MEDIA_NOT_FOUND", "Not found");
  const hit = cache.get(id);
  if (hit) return hit;
  const row = await recordStore().get<{ screenId: string; mimeType: string; dataBase64: string }>("screen_media", `file:${id}`);
  if (!row || row.status !== "file" || !row.data.dataBase64) throw new GovernanceError(404, "MEDIA_NOT_FOUND", "Not found");
  const file = { mimeType: row.data.mimeType, bytes: Buffer.from(row.data.dataBase64, "base64") };
  if (file.bytes.length < CACHE_BYTES / 4) {
    while (cached + file.bytes.length > CACHE_BYTES && cache.size) {
      const [oldest, value] = cache.entries().next().value!;
      cache.delete(oldest); cached -= value.bytes.length;
    }
    cache.set(id, file); cached += file.bytes.length;
  }
  return file;
}

/** Reads a "Range: bytes=a-b" header. Returns null for none, "bad" for one that can't be met. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | "bad" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return "bad";
  let start: number; let end: number;
  if (!match[1]) { const tail = Number(match[2]); start = Math.max(0, size - tail); end = size - 1; }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
  if (start > end || start >= size) return "bad";
  return { start, end };
}
