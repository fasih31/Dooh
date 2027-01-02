/** Kept free of browser code so the API tests can load it too; pages pass siteLang(). */
export type SiteLang = 'en' | 'ar';

/**
 * The support assistant on the public Support page and in the help chat. It answers only from the
 * website's own guides and questions (guides.json), in the visitor's browser.
 * Nothing the visitor types is sent anywhere, and no outside AI service is
 * used, so it can't be steered into saying something the guides don't say.
 *
 * The guides are long, so they aren't part of this file. Call loadHelp(lang) before asking anything
 * here: only the reader's own language is downloaded, and only once it is needed.
 */

/** A short video for a guide section, served from public/help-videos (see the README there). Shown only when set. */
export type GuideVideo = { src: string; poster?: string; durationSec?: number };
/** A page of this website or app that a section is about, shown as a button under its steps. */
export type GuideLink = { label: string; href: string };
export type GuideSection = {
  id: string; title: string; intro?: string; steps: string[]; tips?: string[];
  links?: GuideLink[]; faqs?: Array<{ q: string; a: string }>; video?: GuideVideo;
};
export type Guide = { id: string; path: string; audience: string; title: string; summary: string; sections: GuideSection[]; video?: GuideVideo };
export type Faq = { id: string; q: string; a: string; link: string; words: string[] };

/** guides.json, or guides.ar.json for the Arabic website (/ar), which has the same ids and links. */
export type HelpContent = { guides: Guide[]; faqs: Faq[]; updated: string };
const EMPTY: HelpContent = { guides: [], faqs: [], updated: '' };
const byLang: Partial<Record<SiteLang, HelpContent>> = {};

/** Takes in one language's guides file. */
export function setHelp(lang: SiteLang, file: { guides: unknown; faq: unknown; updated: string }): void {
  byLang[lang] = { guides: file.guides as Guide[], faqs: file.faq as Faq[], updated: file.updated };
  delete indexes[lang];
}

/** True once this language's guides are here. */
export const helpReady = (lang: SiteLang) => Boolean(byLang[lang]);

const loading: Partial<Record<SiteLang, Promise<void>>> = {};
/** Downloads one language's guides once. A failed try can be made again. */
export function loadHelp(lang: SiteLang): Promise<void> {
  if (byLang[lang]) return Promise.resolve();
  return (loading[lang] ??= (lang === 'ar' ? import('./guides.ar.json') : import('./guides.json'))
    .then((file) => setHelp(lang, file.default))
    .catch((problem: unknown) => { delete loading[lang]; throw problem; }));
}

/**
 * The questions under each guide section, as common questions the assistant
 * and the search can answer. Their link is the section itself.
 */
function questionsOfSections(list: Guide[]): Faq[] {
  return list.flatMap((guide) => guide.sections.flatMap((section) => (section.faqs ?? []).map((faq, index): Faq => ({
    id: `${guide.id}.${section.id}.${index + 1}`, q: faq.q, a: faq.a, link: `${guide.path}#${section.id}`, words: [],
  }))));
}

/**
 * Everything asked about one section: its own questions, then the common
 * questions that point to it.
 */
export function sectionQuestions(guide: Guide, section: GuideSection, lang: SiteLang = 'en'): Array<{ id: string; q: string; a: string }> {
  const href = `${guide.path}#${section.id}`;
  const own = (section.faqs ?? []).map((faq, index) => ({ id: `${guide.id}.${section.id}.${index + 1}`, q: faq.q, a: faq.a }));
  return [...own, ...faqsFor(lang).filter((faq) => faq.link === href).map(({ id, q, a }) => ({ id, q, a }))];
}

/** A video only when it's a file under /help-videos on this website. */
export function videoOf(item: { video?: GuideVideo }): GuideVideo | null {
  const video = item.video;
  if (!video || !/^\/help-videos\/[\w-]+\.(mp4|webm)$/.test(video.src)) return null;
  return { src: video.src, ...(video.poster && /^\/help-videos\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(video.poster) ? { poster: video.poster } : {}), ...(typeof video.durationSec === 'number' && video.durationSec > 0 ? { durationSec: Math.round(video.durationSec) } : {}) };
}

/** The guides in the reader's language. */
export const guidesFor = (lang: SiteLang = 'en') => (byLang[lang] ?? EMPTY).guides;
export const faqsFor = (lang: SiteLang = 'en') => (byLang[lang] ?? EMPTY).faqs;
export const guidesUpdatedFor = (lang: SiteLang = 'en') => (byLang[lang] ?? EMPTY).updated;

export type SupportAnswer = {
  /** True when the guides hold an answer; false means "ask a person". */
  found: boolean;
  text: string;
  /** Where to read more, always a page on this website. */
  link?: { label: string; href: string };
  steps?: string[];
  related: Array<{ label: string; href: string }>;
};

const STOP = new Set(
  'a an and are as at be but by can do does for from have how i if in into is it its me my of on or our so that the their them then there these they this to was we what when where which who why will with you your please hi hello thanks want need get about tell know like write'.split(' '),
);

// Arabic words that say little about the question ("how", "can I", "my").
const STOP_AR = new Set(
  'في من الى إلى على عن مع هل كيف ماذا ما متى اين أين لماذا هذا هذه ذلك تلك انا أنا انت أنت نحن هو هي لي لك كان يكون او أو و ثم اذا إذا لو قد لا لم لن ان أن إن كل بعض اريد أريد ممكن يمكن يمكنني استطيع أستطيع عندي لدي شكرا مرحبا السلام عليكم من فضلك رجاء'.split(' ').map(normalizeArabic),
);

/** Arabic spelling varies (أ إ آ ا, ة ه, ى ي) and carries short vowels; fold them so words match. */
function normalizeArabic(word: string): string {
  return word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

/** Take off "the", "and the", "with the", "for the" and the like, so "الشاشة" finds "شاشة". */
function stemArabic(word: string): string {
  let w = normalizeArabic(word);
  for (const prefix of ['وال', 'بال', 'كال', 'فال', 'لل', 'ال']) {
    if (w.startsWith(prefix) && w.length - prefix.length >= 2) {
      w = w.slice(prefix.length);
      break;
    }
  }
  if (w.length > 3 && w.startsWith('و')) w = w.slice(1);
  for (const suffix of ['ات', 'ون', 'ين', 'ها', 'هم', 'ه', 'ي']) {
    if (w.length - suffix.length >= 3 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  return w;
}

const isArabic = (word: string) => /[\u0600-\u06FF]/.test(word);

/** Lower case, plain words, with simple endings removed so "booking" finds "book". */
export function terms(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !STOP.has(word) && !(isArabic(word) && STOP_AR.has(normalizeArabic(word))))
    .map((word) => (isArabic(word) ? stemArabic(word) : stem(word)));
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** strong: the question's own keywords and a section's title. medium: the question as written and who a guide is for. weak: the answer text. */
type Words = { strong: Set<string>; medium: Set<string>; weak: Set<string> };
type Entry = ({ kind: 'faq'; faq: Faq } | { kind: 'section'; guide: Guide; section: GuideSection }) & Words;

function buildIndex(commonFaqs: Faq[], guides: Guide[]) {
const faqs = [...commonFaqs, ...questionsOfSections(guides)];
const entries: Entry[] = [
  ...faqs.map((faq): Entry => ({ kind: 'faq', faq, strong: new Set(faq.words.flatMap(terms)), medium: new Set(terms(faq.q)), weak: new Set(terms(faq.a)) })),
  ...guides.flatMap((guide) =>
    guide.sections.map((section): Entry => ({
      kind: 'section',
      guide,
      section,
      strong: new Set(terms(section.title)),
      medium: new Set(terms(guide.audience)),
      weak: new Set(terms([section.intro ?? '', ...section.steps, ...(section.tips ?? [])].join(' '))),
    })),
  ),
];

// Topic words that many answers share ("book", "screen") say less than rare ones ("permit", "team"),
// so each word counts between 1 and 2 times, the rarer the more.
const rarity = new Map<string, number>();
for (const entry of entries) for (const word of new Set([...entry.strong, ...entry.medium])) rarity.set(word, (rarity.get(word) ?? 0) + 1);
const weight = (word: string) => 1 + Math.log(entries.length / (rarity.get(word) ?? 1)) / Math.log(entries.length);
return { entries, weight };
}

type Index = ReturnType<typeof buildIndex>;
const indexes: Partial<Record<SiteLang, Index>> = {};
const indexFor = (lang: SiteLang): Index => (indexes[lang] ??= buildIndex(faqsFor(lang), guidesFor(lang)));

function score(entry: Entry, asked: string[], weight: (word: string) => number): number {
  let total = 0;
  let body = 0;
  for (const word of asked) {
    if (entry.strong.has(word)) total += 2 * weight(word);
    else if (entry.medium.has(word)) total += 1 * weight(word);
    else if (entry.weak.has(word)) body += 0.5;
  }
  // The answer text only breaks ties, so a long section can't win on many small matches.
  total += Math.min(body, 1);
  // Questions are the friendliest answer when the match is as good.
  return entry.kind === 'faq' ? total * 1.1 : total;
}

const MAX_QUESTION = 300;

const NOT_FOUND: Record<SiteLang, string> = {
  en: "I couldn't find that in our guides. Try other words, or send your question to the ORKIVA team and a person will reply by email.",
  ar: 'لم أجد ذلك في أدلتنا. جرّب كلمات أخرى، أو أرسل سؤالك إلى فريق ORKIVA وسيرد عليك أحد أفراد الفريق بالبريد الإلكتروني.',
};

export function answerQuestion(question: string, lang: SiteLang = 'en'): SupportAnswer {
  const { entries, weight } = indexFor(lang);
  const asked = [...new Set(terms(question.slice(0, MAX_QUESTION)))];
  const ranked = entries
    .map((entry) => ({ entry, score: score(entry, asked, weight) }))
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score);
  const related = ranked.slice(1, 4).map(({ entry }) => linkOf(entry));
  const best = ranked[0]?.entry;
  if (!best)
    return {
      found: false,
      text: NOT_FOUND[lang],
      related: [],
    };
  if (best.kind === 'faq') return { found: true, text: best.faq.a, link: linkOf(best), related: dedupe(related, best.faq.link) };
  return {
    found: true,
    text: best.section.intro ?? (lang === 'ar' ? `إليك الطريقة، من ${best.guide.title}:` : `Here's how, from the ${best.guide.title.toLowerCase()}:`),
    steps: best.section.steps,
    link: linkOf(best),
    related: dedupe(related, `${best.guide.path}#${best.section.id}`),
  };
}

/** One result of the help search on the Guides page: a common question or a section of a guide. */
export type HelpHit = { kind: 'faq' | 'section'; label: string; href: string; text: string };

/**
 * Searches the guides and common questions, best first, for the search box on
 * the Guides page. Same words and weights as the assistant, but it lists every
 * good match instead of answering with one.
 */
export function searchHelp(query: string, lang: SiteLang = 'en', limit = 8): HelpHit[] {
  const { entries, weight } = indexFor(lang);
  const asked = [...new Set(terms(query.slice(0, MAX_QUESTION)))];
  if (!asked.length) return [];
  const hits = entries
    .map((entry) => ({ entry, score: score(entry, asked, weight) }))
    .filter((item) => item.score >= 1)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }): HelpHit => ({
      kind: entry.kind,
      ...linkOf(entry),
      text: entry.kind === 'faq' ? entry.faq.a : entry.section.intro ?? entry.section.steps[0] ?? '',
    }));
  return hits.filter((hit, index) => hits.findIndex((other) => other.href === hit.href) === index).slice(0, limit);
}

function linkOf(entry: Entry): { label: string; href: string } {
  return entry.kind === 'faq'
    ? { label: entry.faq.q, href: entry.faq.link }
    : { label: `${entry.guide.title}: ${entry.section.title}`, href: `${entry.guide.path}#${entry.section.id}` };
}

function dedupe(links: Array<{ label: string; href: string }>, shown: string) {
  return links.filter((link, index) => link.href !== shown && links.findIndex((other) => other.href === link.href) === index);
}

/** Only links to this website's own pages are ever shown. */
export function isOwnPage(href: string): boolean {
  return /^\/(?!\/)[\w\-/#.?=&]*$/.test(href);
}

/**
 * True when someone asks for a person rather than an answer ("can I talk to a
 * human?", "أريد التحدث مع موظف"). The chat then offers to pass the
 * conversation to the ORKIVA team instead of searching the guides.
 */
export function wantsPerson(text: string): boolean {
  const plain = normalizeArabic(text.toLowerCase().normalize('NFKC'));
  if (/\b(human|real person|representative|customer service|live agent|live chat|operator)\b/.test(plain)) return true;
  if (/\b(talk|speak|chat)\s+(to|with)\s+(a |an |the |some |your )?(person|someone|somebody|agent|people|team|staff|support)\b/.test(plain)) return true;
  if (/\b(contact|call|reach)\s+(a |an |the |your )?(person|human|agent|someone|staff)\b/.test(plain)) return true;
  return /(موظف|انسان|بشري|خدمه العملاء|شخص حقيقي|(تحدث|اكلم|التواصل) مع (شخص|احد|فريق))/.test(plain);
}

/** One exchange in the help chat, as sent with a request to a person. */
export type ChatLine = { from: 'person' | 'assistant'; text: string };

/** The chat as lines, newest last, for a ticket. Answers keep their steps. */
export function chatLines(turns: Array<{ question: string; answer: SupportAnswer }>, max = 20): ChatLine[] {
  const lines = turns.flatMap((turn): ChatLine[] => [
    { from: 'person', text: turn.question.slice(0, 300) },
    { from: 'assistant', text: [turn.answer.text, ...(turn.answer.steps ?? []).map((step, index) => `${index + 1}. ${step}`)].join(' ').slice(0, 1000) },
  ]);
  return lines.slice(-max);
}

/**
 * The chat as plain text for the website's contact form, newest kept when it's
 * too long. The form's message holds up to 4000 characters.
 */
export function chatTranscript(lines: ChatLine[], lang: SiteLang = 'en', max = 3000): string {
  const you = lang === 'ar' ? 'أنا' : 'Me';
  const bot = lang === 'ar' ? 'المساعد' : 'Assistant';
  const head = lang === 'ar' ? 'محادثتي مع مساعد المساعدة:' : 'My chat with the help assistant:';
  const cut = lang === 'ar' ? '(حُذفت رسائل أقدم)' : '(earlier messages left out)';
  const kept: string[] = [];
  let size = head.length;
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = `${lines[index]!.from === 'person' ? you : bot}: ${lines[index]!.text}`;
    if (size + line.length + 1 > max) { kept.unshift(cut); break; }
    kept.unshift(line);
    size += line.length + 1;
  }
  return [head, ...kept].join('\n');
}
