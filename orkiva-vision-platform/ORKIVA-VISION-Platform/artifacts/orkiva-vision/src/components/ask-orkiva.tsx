import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Sparkles, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { aiLabel, type Space } from '@/lib/market-client';
import { answerFor, askExamples as examples, type Shown } from '@/lib/ask-answer';
import { t } from '@/lib/site-lang';

/**
 * The one box for any question, in English or Arabic. The server answers from
 * the person's own account (ads, bills, earnings, screens) or a help article;
 * when it has nothing, the website's guides are searched here in the browser.
 * Every answer comes with a button that opens the right page. It never acts
 * by itself: the person always does the step on that page.
 */

export function AskOrkiva({ open, onClose, space, rtl }: { open: boolean; onClose: () => void; space: Space; rtl: boolean }) {
  const [, navigate] = useLocation();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setAnswer(null);
    setError('');
    setQuestion('');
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
      setAnswer(await answerFor(text));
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
          aria-label={t('Ask ORKIVA')}
          placeholder={rtl ? 'اسأل سؤالًا' : 'Ask a question'}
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
        <div dir={answer.arabic ? 'rtl' : 'ltr'} aria-live="polite">
          <p className="whitespace-pre-line text-[15px] leading-7" data-testid="ask-answer">{answer.answer}</p>
          {answer.steps.length > 0 && <ol className="mt-2 list-decimal space-y-1.5 ps-5 text-[15px] leading-7">{answer.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
        </div>
        <div className="flex flex-wrap gap-2">
          {answer.actions.map((action) => <button key={action.id} type="button" onClick={() => go(action.path)} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-[14px] font-semibold text-primary-foreground" data-testid={`ask-action-${action.id}`}>
            {t(action.label)} <ArrowRight size={13} className={rtl ? 'rotate-180' : ''} />
          </button>)}
          {answer.guide && <button type="button" onClick={() => go(answer.guide!.href)} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-primary/40 px-3.5 py-2 text-[14px] font-semibold text-primary" data-testid="ask-guide">{t('Read the guide')}</button>}
          <button type="button" onClick={() => go('/help')} className="min-h-[44px] rounded-lg border border-border px-3.5 py-2 text-[14px] font-semibold text-muted-foreground hover:text-foreground">{rtl ? 'اسأل الدعم' : 'Ask support'}</button>
        </div>
        <div className="text-[13px] text-muted-foreground">{t(aiLabel(answer.ai))}</div>
      </div>}
    </div>
  </div>;
}
