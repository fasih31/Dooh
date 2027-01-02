import { GuardrailsSection } from '@/components/guardrails-section';
import { AiLearned } from '@/components/ai-learned';
import { Page } from '@/components/app-ui';
import { t } from '@/lib/site-lang';

/** The admin's AI page: what the AI may do and say, then what past bookings show. */
export function AiGuardrailsPage() {
  return <Page testId="ai-guardrails" title={t('AI guardrails')} intro={t('What the AI may do and say, for everyone on ORKIVA.')}>
    <GuardrailsSection testId="admin-guardrails" />
    <AiLearned />
  </Page>;
}
