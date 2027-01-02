/**
 * Everything kept in memory about the signed-in person's data registers here, and is emptied together when
 * someone signs in, signs out or changes role, so one person never sees what was loaded for another.
 */
const clearers = new Set<() => void>();
let turn = 0;

/** Runs `clear` at every change of session. */
export function onSessionChange(clear: () => void): void {
  clearers.add(clear);
}

/** Counts the changes of session: an answer asked for before one is not kept after it. */
export const sessionTurn = () => turn;

/** Named like the query library's own client, which registers its cache here (lib/query-client). */
export const queryClient = {
  clear() {
    turn += 1;
    for (const clear of clearers) clear();
  },
};
