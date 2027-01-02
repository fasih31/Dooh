import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { button, danger, primary, quiet } from '@/components/app-ui';
import { t } from '@/lib/site-lang';

/**
 * A button whose action can't be taken back with one tap: it asks once, in a full sentence that names the
 * amount and who it concerns, right where it was pressed. The page says what happened afterwards.
 * The keyboard moves to the answer: to Cancel where yes removes something, so a second Enter never does it.
 * Escape says no, and the focus goes back to the button.
 */
export function ConfirmStep({ label, question, yes, tone = 'plain', disabled, busy, onYes, testId }: {
  label: ReactNode; question: string; yes: string; tone?: 'main' | 'plain' | 'danger'; disabled?: boolean; busy?: boolean; onYes: () => Promise<unknown> | void; testId?: string;
}) {
  const uid = useId();
  const [asking, setAsking] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const answer = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) { asked.current = true; answer.current?.focus(); return; }
    // Only if nothing else has taken the focus since, such as the page's own message.
    if (asked.current && (document.activeElement === document.body || !document.activeElement)) opener.current?.focus();
    asked.current = false;
  }, [asking]);
  if (!asking) return <button ref={opener} type="button" className={tone === 'main' ? primary : tone === 'danger' ? danger : quiet} disabled={disabled || busy} onClick={() => setAsking(true)} data-testid={testId}>{label}</button>;
  return <div role="alertdialog" aria-labelledby={uid} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); event.stopPropagation(); setAsking(false); } }} className={`flex basis-full flex-wrap items-center gap-2 rounded-lg p-3 text-start ${tone === 'danger' ? 'bg-destructive/10' : 'bg-amber-500/10'}`} data-testid={testId ? `${testId}-confirm` : undefined}>
    <p id={uid} className="basis-full text-[14px] leading-6">{question}</p>
    <button ref={tone === 'danger' ? undefined : answer} type="button" className={tone === 'danger' ? `${button} bg-destructive text-destructive-foreground` : primary} disabled={busy} onClick={() => void Promise.resolve(onYes()).finally(() => setAsking(false))} data-testid={testId ? `${testId}-yes` : undefined}>{busy ? t('One moment…') : yes}</button>
    <button ref={tone === 'danger' ? answer : undefined} type="button" className={quiet} disabled={busy} onClick={() => setAsking(false)}>{t('Cancel')}</button>
  </div>;
}
