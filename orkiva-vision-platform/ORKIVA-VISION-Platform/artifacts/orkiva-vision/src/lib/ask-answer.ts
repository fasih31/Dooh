import { askOrkiva, type AskAnswer, type Space } from "@/lib/market-client";
import { arabicFor, loadAppArabic } from "@/lib/site-lang";

/**
 * One question, one answer, wherever it is asked: the top bar's box and the
 * help chat both come here, so they can never say different things. The server
 * answers from the person's own account (ads, bills, earnings, screens) or a
 * help article; when it has nothing, the website's guides are searched in the browser.
 */
export const askExamples: Record<Space, { en: string[]; ar: string[] }> = {
  brands: {
    en: ['Which of my ads are playing now?', 'What do I need to pay?', 'How much is a week in Dubai Marina?', 'Screens near malls in Dubai'],
    ar: ['ما إعلاناتي المعروضة الآن؟', 'ما الفواتير التي عليّ؟', 'كم تكلفة أسبوع في دبي مارينا؟', 'شاشات قرب المولات في دبي'],
  },
  owners: {
    en: ['How much did I earn this month?', 'Which of my screens are offline?', 'What should I charge?', 'How many of my screens are free tomorrow?'],
    ar: ['كم كسبت هذا الشهر؟', 'ما شاشاتي غير المتصلة؟', 'كم أطلب سعراً؟', 'كم شاشة متاحة من شاشاتي غداً؟'],
  },
  government: {
    en: ['Which ads are waiting for approval?', 'Which ads were refused this week?', 'How do I stop an ad?', 'Which screens are offline?'],
    ar: ['ما الإعلانات بانتظار الموافقة؟', 'ما الإعلانات المرفوضة هذا الأسبوع؟', 'كيف أوقف إعلاناً؟', 'ما الشاشات غير المتصلة؟'],
  },
  team: {
    en: ['How many bookings today?', 'Which screens are offline?', 'Which ads are waiting for review?', 'How much revenue so far?'],
    ar: ['كم عدد الحجوزات اليوم؟', 'ما الشاشات غير المتصلة؟', 'ما الإعلانات بانتظار المراجعة؟', 'كم الإيرادات حتى الآن؟'],
  },
};

/** The server's answer; a help article in its checked Arabic; or, when the server has nothing, the website's guides. */
export async function answerFor(text: string): Promise<Shown> {
  const reply = await askOrkiva(text);
  const arabic = /[\u0600-\u06FF]/.test(text);
  if (reply.found) {
    if (reply.translate && arabic) await loadAppArabic().catch(() => undefined);
    return { ...reply, answer: (reply.translate && arabic && arabicFor(reply.answer)) || reply.answer, steps: [], arabic };
  }
  const { answerQuestion, loadHelp } = await import('@/lib/help-answer');
  await loadHelp(arabic ? 'ar' : 'en');
  const guide = answerQuestion(text, arabic ? 'ar' : 'en');
  if (!guide.found) return { ...reply, steps: [], arabic };
  return { ...reply, answer: guide.text, steps: guide.steps ?? [], guide: guide.link, arabic };
}
export type Shown = AskAnswer & { steps: string[]; guide?: { label: string; href: string }; arabic: boolean };
