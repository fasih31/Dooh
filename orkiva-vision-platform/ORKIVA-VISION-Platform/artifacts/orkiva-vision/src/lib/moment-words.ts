import { siteLang, t, tf } from '@/lib/site-lang';

/**
 * The server saves a moment as an English sentence ("Show the ad when it's after iftar and it's the
 * weekend."). These read it in the page's language, one condition at a time, so any mix of them works.
 */
const SENTENCE = /^(Show|Pause|Play) the (?:"(.+?)" )?ad( more often)? when (.+?)( \((?:the screen's local time|UAE time)\))?\.$/;
/** Between conditions, never inside "between 22:00 and 04:00". */
const BETWEEN = / and (?=it's |it isn't |humidity |iftar |traffic |[^\d].* (?:wins|loses|draws)$|[^\d].* is(?:n't)? on$)/;

/** Just the conditions: what goes in the booking page's "Moment, in plain words" box. */
export function momentPhrase(description: string): string {
  const match = SENTENCE.exec(description);
  if (!match) return description;
  return match[4]!.split(BETWEEN).map((part) => t(part)).join(siteLang() === 'ar' ? ' و' : ' and ');
}

/** The whole sentence, for the reviewer. */
export function momentSentence(description: string): string {
  const match = SENTENCE.exec(description);
  if (!match || siteLang() !== 'ar') return description;
  const start = match[2]
    ? match[1] === 'Pause' ? 'Pause the "{creative}" ad when {conditions}.' : match[3] ? 'Play the "{creative}" ad more often when {conditions}.' : 'Show the "{creative}" ad when {conditions}.'
    : match[1] === 'Pause' ? 'Pause the ad when {conditions}.' : match[3] ? 'Play the ad more often when {conditions}.' : 'Show the ad when {conditions}.';
  const sentence = tf(start, { conditions: momentPhrase(description), creative: match[2] ?? '' });
  return match[5] ? sentence.replace(/\.$/, ` (${t("the screen's local time")}).`) : sentence;
}
