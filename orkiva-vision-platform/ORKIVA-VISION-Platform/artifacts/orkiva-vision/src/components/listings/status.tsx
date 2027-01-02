import type { ListingRow } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { renewSoon, ymd } from '@/components/listings/permit';
import type { EditorTab } from '@/components/listings/screen-editor';

/** Whether the screen's player is connected, by the same rule as Screen health, so the list and Home agree. */
const PLAYER_ONLINE_MS = 90_000;
export function playerState(row: ListingRow): 'online' | 'offline' | 'never' | null {
  if (row.listing?.details?.format === 'printed' || row.lastSeenAt === undefined) return null;
  if (!row.lastSeenAt) return 'never';
  return Date.now() - Date.parse(row.lastSeenAt) < PLAYER_ONLINE_MS ? 'online' : 'offline';
}

const PERMIT_WORDS: Record<string, string> = { unchecked: 'Permit being checked', refused: 'Permit not accepted', expired: 'Permit expired', missing: 'No permit yet' };
export type ScreenStatus = { text: string; tone: 'good' | 'wait' | 'bad' | 'plain'; /** Where in the editor it is put right. */ tab?: EditorTab };
/** The one thing to know about a screen, the most important first: its permit, a price, its player, then whether it takes bookings. */
export function screenStatus(row: ListingRow): ScreenStatus {
  if (row.permitStatus !== 'valid') return { text: PERMIT_WORDS[row.permitStatus] ? t(PERMIT_WORDS[row.permitStatus]!) : tf('Permit: {status}', { status: row.permitStatus }), tone: row.permitStatus === 'refused' || row.permitStatus === 'expired' ? 'bad' : 'wait', tab: 'details' };
  if (row.renewalRefused) return { text: t('New permit not accepted'), tone: 'bad', tab: 'details' };
  if (renewSoon(row)) return { text: tf('Permit ends {date}', { date: ymd(row.permitExpiresOn) }), tone: 'wait', tab: 'details' };
  if (!row.listing) return { text: t('No price yet'), tone: 'wait', tab: 'price' };
  const player = playerState(row);
  if (player === 'offline' || player === 'never') return { text: player === 'offline' ? t('Player offline') : t('Player not connected'), tone: 'bad', tab: 'player' };
  if (row.listing.paused) return { text: t('Paused'), tone: 'plain', tab: 'price' };
  return { text: t('Open for booking'), tone: 'good' };
}
/** Whether the screen waits for its owner: everything with a place to put it right, but not a permit someone is checking now. */
export const needsOwner = (row: ListingRow) => { const status = screenStatus(row); return Boolean(status.tab) && status.tone !== 'plain' && row.permitStatus !== 'unchecked'; };
/** The slots still free today on a screen that is open for booking: "3 of 5 slots free today". */
export function slotsFree(row: ListingRow): string {
  const listing = row.listing;
  if (!listing || screenStatus(row).tone !== 'good') return '';
  const free = Math.max(0, listing.slots - row.bookedNow);
  if (listing.slots <= 1) return free ? t('free today') : t('booked today');
  return tf('{free} of {n} slots free today', { free, n: listing.slots });
}
