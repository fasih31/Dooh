import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Sparkles, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { aiLabel, askOrkiva, type AskAnswer, type Space } from '@/lib/market-client';
import { t } from '@/lib/site-lang';

/**
 * The one box that answers "where do I do this?". It turns a plain question,
 * in English or Arabic, into one or two buttons that open the right page.
 * It never acts by itself: the person always does the step on that page.
 */

const examples: Record<Space, { en: string[]; ar: string[] }> = {
  brands: {
    // Things people come here to do, not only screen searches: paying, results, finding screens.
    en: ['Pay my bill', 'How are my ads doing?', 'Find screens near malls in Dubai', 'Plan a campaign in Riyadh, SAR 20,000'],
    ar: ['دفع الفاتورة', 'كيف كان أداء إعلاناتي؟', 'شاشات قرب المولات في دبي', 'خطة حملة في الرياض بميزانية 20,000 ريال'],
  },
  owners: {
    en: ['How many of my screens are free tomorrow?', 'What should I charge at night?', 'One of my screens is offline'],
    ar: ['كم أطلب سعراً في الليل؟', 'شاشتي متوقفة'],
  },
  government: {
    en: ['How much is the government share this month?', 'Which ads are waiting for me?', 'Send a storm warning to Deira'],
    ar: ['أرسل تنبيه طوارئ', 'الإعلانات التي تنتظر الموافقة'],
  },
  team: {
    en: ['Which screens are down?', 'Open support tickets', 'Reports for this month'],
    ar: ['ما الشاشات المتوقفة؟', 'تذاكر الدعم'],
  },
};

export function AskOrkiva({ open, onClose, space, rtl }: { open: boolean; onClose: () => void; space: Space; rtl: boolean }) {
  const [, navigate] = useLocation();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setAnswer(null);
    setError('');
    window.setTimeout(() => input.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const ask = async (text: string) => {
    if (text.trim().length < 2) return;
    setQuestion(text);
    setBusy(true);
    setError('');
    try {
      setAnswer(await askOrkiva(text));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Ask ORKIVA could not answer'));
    } finally {
      setBusy(false);
    }
  };
  const go = (path: string) => { onClose(); navigate(path); };

  return <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/30 p-3 pt-[8vh] backdrop-blur-sm sm:p-4 sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label={t("Ask ORKIVA")} dir={rtl ? 'rtl' : 'ltr'} onClick={onClose}>
    <div className="max-h-[calc(100dvh-10vh)] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-2xl" onClick={(event) => event.stopPropagation()} data-testid="ask-orkiva">
      <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); void ask(question); }}>
        <Sparkles size={16} className="shrink-0 text-primary" />
        <input
          ref={input}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={600}
          placeholder={rtl ? 'ماذا تريد أن تفعل؟' : 'What do you want to do?'}
          className="min-h-[44px] min-w-0 flex-1 bg-transparent py-2 text-[16px] outline-none placeholder:text-muted-foreground sm:text-[14px]"
          data-testid="input-ask-orkiva"
        />
        {busy ? <Loader2 size={16} className="animate-spin text-muted-foreground" /> : <button type="submit" className="min-h-[44px] shrink-0 rounded-lg bg-primary px-3.5 py-1.5 text-[14px] font-semibold text-primary-foreground">{rtl ? 'اسأل' : 'Ask'}</button>}
        <button type="button" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-foreground" aria-label={t("Close")}><X size={15} /></button>
      </form>
      {!answer && !busy && <div className="mt-3 flex flex-wrap gap-2">
        {(rtl ? examples[space].ar : examples[space].en).map((example) => <button key={example} type="button" onClick={() => void ask(example)} className="min-h-[44px] rounded-full border border-border px-3.5 py-2 text-start text-[14px] text-muted-foreground hover:border-primary/40 hover:text-foreground">{example}</button>)}
      </div>}
      {error && <div className="mt-3 rounded-lg bg-destructive/10 p-3 text-[14px] text-destructive">{error}</div>}
      {answer && <div className="mt-3 space-y-3">
        <p className="whitespace-pre-line text-[14px] leading-6" data-testid="ask-answer">{answer.answer}</p>
        <div className="flex flex-wrap gap-2">
          {answer.actions.map((action) => <button key={action.id} type="button" onClick={() => go(action.path)} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-[14px] font-semibold text-primary-foreground" data-testid={`ask-action-${action.id}`}>
            {t(action.label)} <ArrowRight size={13} className={rtl ? 'rotate-180' : ''} />
          </button>)}
          <button type="button" onClick={() => go('/help')} className="min-h-[44px] rounded-lg border border-border px-3.5 py-2 text-[14px] font-semibold text-muted-foreground hover:text-foreground">{rtl ? 'اسأل الدعم' : 'Ask support'}</button>
        </div>
        <div className="text-[13px] text-muted-foreground">{t(aiLabel(answer.ai))}</div>
      </div>}
    </div>
  </div>;
}
