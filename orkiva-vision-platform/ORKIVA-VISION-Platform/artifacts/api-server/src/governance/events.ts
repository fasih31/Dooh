/** In-process notifications to connected screens (server-sent events). */

export type ScreenEvent =
  | { type: "pull"; tid: string; reason: string; at: string }
  | { type: "manifest"; at: string }
  | { type: "alert"; aid: string; token: string; at: string }
  | { type: "alert-end"; aid: string; at: string }
  /** The owner got a new player key: a connection made with the old key is closed. */
  | { type: "key-replaced"; at: string };

type Listener = (event: ScreenEvent) => void;

const listeners = new Map<string, Set<Listener>>();

export function subscribeScreen(screenId: string, listener: Listener): () => void {
  const set = listeners.get(screenId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(screenId, set);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(screenId);
  };
}

export function notifyScreens(screenIds: string[], event: ScreenEvent): number {
  let delivered = 0;
  for (const id of screenIds) {
    for (const listener of listeners.get(id) ?? []) {
      try {
        listener(event);
        delivered += 1;
      } catch {
        // A broken connection is cleaned up by its own close handler.
      }
    }
  }
  return delivered;
}

export function connectedScreens(): Set<string> {
  return new Set(listeners.keys());
}
