import { governanceStore } from "../governance/store";
import { recordStore } from "./records";

/** How long the public list of screens is kept. Free slots and "live now" may be this old; a change to a screen shows at once. */
export const PUBLIC_LIST_MS = 30_000;

let kept: { at: number; stores: [unknown, unknown]; list: Promise<unknown> } | null = null;

/** A listing, permit, photo, name or company changed: the next visitor gets a fresh list. */
export function publicListChanged(): void { kept = null; }

/** The list as built at most PUBLIC_LIST_MS ago. Visitors who ask while it is being built wait for the same one. */
export function keptPublicList<T>(build: () => Promise<T>): Promise<T> {
  const stores: [unknown, unknown] = [governanceStore(), recordStore()];
  if (kept && Date.now() - kept.at < PUBLIC_LIST_MS && kept.stores[0] === stores[0] && kept.stores[1] === stores[1]) return kept.list as Promise<T>;
  const list = build();
  const mine = { at: Date.now(), stores, list };
  kept = mine;
  // A list that couldn't be built isn't kept.
  list.catch(() => { if (kept === mine) kept = null; });
  return list;
}
