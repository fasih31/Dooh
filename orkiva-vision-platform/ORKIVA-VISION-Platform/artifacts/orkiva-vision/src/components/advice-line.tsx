import { Sparkles } from 'lucide-react';
import { aiLabel, type Written } from '@/lib/market-client';
import { t } from '@/lib/site-lang';

/** One line of real advice above the figures. A summary that only says the figures again is left out, and so is its label. */
export function AdviceLine({ written, aiOnly }: { written: Written; /** The page already shows the built-in tips where they belong. */ aiOnly?: boolean }) {
  const outside = written.ai.mode === 'claude';
  const line = outside ? written.tips[0] ?? written.summary : aiOnly ? undefined : written.tips[0];
  if (!line) return null;
  return <p className="flex items-start gap-2 text-[14px] leading-6" data-testid="advice-line">
    <Sparkles size={14} className="mt-[5px] shrink-0 text-accent" aria-hidden />
    <span className="min-w-0">{line} <span className="whitespace-nowrap text-[13px] text-muted-foreground">{t(aiLabel(written.ai))}</span></span>
  </p>;
}
