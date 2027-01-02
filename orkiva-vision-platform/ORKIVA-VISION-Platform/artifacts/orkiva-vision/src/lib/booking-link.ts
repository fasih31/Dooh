/**
 * A link to a booking plan: the screens and the days, and nothing else. No name, ad, price or company is in it,
 * so it can be sent to anyone; they sign in to their own account and book for themselves.
 */
const ID = /^[\w-]{1,80}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** As many screens as fit in an address every browser and mail app keeps whole. */
export const LINK_SCREENS = 120;

export function planLink(origin: string, plan: { screens: string[]; from?: string; to?: string }): string {
  const query = [`screens=${plan.screens.slice(0, LINK_SCREENS).map(encodeURIComponent).join(',')}`];
  if (plan.from && plan.to && DAY.test(plan.from) && DAY.test(plan.to)) query.push(`from=${plan.from}`, `to=${plan.to}`);
  return `${origin}/send-ad?${query.join('&')}`;
}

/** The screens named in an address: ?screens=a,b from a shared plan, or ?screen=a from a screen's own Book button. */
export function screensInLink(search: string): string[] {
  const query = new URLSearchParams(search);
  const ids = [query.get('screen') ?? '', ...(query.get('screens') ?? '').split(',')].map((id) => id.trim()).filter((id) => ID.test(id));
  return [...new Set(ids)].slice(0, LINK_SCREENS);
}

/** Copies text, also in a browser that only allows the older way. False when neither works, so the page can show the text instead. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* not allowed here: try the older way */ }
  const box = document.createElement('textarea');
  box.value = text; box.setAttribute('readonly', ''); box.style.position = 'fixed'; box.style.opacity = '0';
  document.body.appendChild(box);
  const before = document.activeElement as HTMLElement | null;
  box.select();
  let done = false;
  try { done = document.execCommand('copy'); } catch { done = false; }
  box.remove(); before?.focus?.();
  return done;
}
