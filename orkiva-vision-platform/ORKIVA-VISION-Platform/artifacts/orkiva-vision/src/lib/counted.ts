import { siteLang, t, tf } from '@/lib/site-lang';

/**
 * A count with its noun. English has one word for 1 and one for more; Arabic has its own word for 1 and 2,
 * the plural for 3 to 10 and the singular from 11, so those are separate keys read only on Arabic pages.
 * Kept apart from the pages, so a small page doesn't load the whole booking page for it.
 */
export function counted(n: number, words: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return t(words.one);
  if (siteLang() === 'ar') {
    if (n === 2) return t(words.two);
    if (n % 100 >= 3 && n % 100 <= 10) return tf(words.few, { n: n.toLocaleString('en-US') });
  }
  return tf(words.many, { n: n.toLocaleString('en-US') });
}
export const screensCounted = (n: number) => counted(n, { one: '1 screen', two: '2 screens', few: '{n} screens, 3 to 10', many: '{n} screens' });
/** A comma between items in the reader's language. */
export const listSep = () => (siteLang() === 'ar' ? '، ' : ', ');
