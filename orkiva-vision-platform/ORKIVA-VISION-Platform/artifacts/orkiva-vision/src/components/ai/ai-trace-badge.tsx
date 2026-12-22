import { Cpu, ListChecks } from 'lucide-react';
import type { AiTrace } from '@/lib/ai-client';
import { t } from '@/lib/site-lang';

/** Says whether an answer came from the model or from ORKIVA's rules, and why. */
export function AiTraceBadge({ trace }: { trace: AiTrace | null | undefined }) {
  if (!trace) return null;
  const model = trace.mode === 'claude';
  return <span title={trace.reason} data-testid={`ai-trace-${trace.feature}`} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold ${model ? 'border-primary/25 bg-accent/15 text-primary' : 'border-border bg-secondary text-muted-foreground'}`}>
    {model ? <Cpu size={11} /> : <ListChecks size={11} />}
    {model ? t('Outside AI, rules checked') : t('ORKIVA rules, on-platform')}
  </span>;
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return <div role="alert" className="mt-3 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-[13px] text-destructive">{message}</div>;
}
