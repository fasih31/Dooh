import { useId, useState, type ReactNode } from 'react';
import { button, danger, primary, quiet } from '@/components/app-ui';
import { t } from '@/lib/site-lang';

/**
 * A button whose action can't be taken back with one tap: it asks once, in a full sentence that names the
 * amount and who it concerns, right where it was pressed. The page says what happened afterwards.
 */
export function ConfirmStep({ label, question, yes, tone = 'plain', disabled, busy, onYes, testId }: {
  label: ReactNode; question: string; yes: string; tone?: 'main' | 'plain' | 'danger'; disabled?: boolean; busy?: boolean; onYes: () => Promise<unknown> | void; testId?: string;
}) {
  const uid = useId();
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={tone === 'main' ? primary : tone === 'danger' ? danger : quiet} disabled={disabled || busy} onClick={() => setAsking(true)} data-testid={testId}>{label}</button>;
  return <div role="alertdialog" aria-labelledby={uid} className={`flex basis-full flex-wrap items-center gap-2 rounded-lg p-3 text-start ${tone === 'danger' ? 'bg-destructive/10' : 'bg-amber-500/10'}`} data-testid={testId ? `${testId}-confirm` : undefined}>
    <p id={uid} className="basis-full text-[14px] leading-6">{question}</p>
    <button type="button" autoFocus className={tone === 'danger' ? `${button} bg-destructive text-destructive-foreground` : primary} disabled={busy} onClick={() => void Promise.resolve(onYes()).finally(() => setAsking(false))} data-testid={testId ? `${testId}-yes` : undefined}>{busy ? t('One moment…') : yes}</button>
    <button type="button" className={quiet} disabled={busy} onClick={() => setAsking(false)}>{t('Cancel')}</button>
  </div>;
}
