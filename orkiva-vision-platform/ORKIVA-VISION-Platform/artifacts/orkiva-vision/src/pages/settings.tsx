import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Page } from '@/components/app-ui';
import { Detail, Details } from '@/components/detail-lines';
import { AiSettings, GuardrailsSection } from '@/components/guardrails-section';
import { roleName } from '@/components/portal-shell';
import { PrivacySecurity } from '@/components/privacy-security';
import { mainButton, Row, Rows, Sheet, Tile } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { spaceOf } from '@/lib/market-client';
import { siteLang, t } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';
import { Link } from 'wouter';

/**
 * Settings: a short list. Each row says how the thing is set now and opens its own part. Who you are comes first,
 * because people also come here to check which account and company they are in; only ORKIVA changes it.
 */
export function SettingsPage() {
  const { identity, session } = useWorkspace();
  const [part, setPart] = useState<'list' | 'rules'>('list');
  const [me, setMe] = useState(false);
  if (!session) return null;
  const team = spaceOf(session) === 'team';
  const role = roleName(session.role, siteLang() === 'ar');
  const go = (next: typeof part) => { setPart(next); window.scrollTo({ top: 0 }); };
  // A company's own AI rules, for its administrators: a long form, so it takes the page instead of a sheet a tap could close.
  if (part === 'rules') return <Page testId="settings-page" title={t('AI rules')}>
    <div className="space-y-4">
      <button type="button" autoFocus onClick={() => go('list')} className="inline-flex min-h-[44px] items-center gap-1 text-[15px] font-semibold text-accent"><ChevronLeft size={18} aria-hidden className="rtl:-scale-x-100" />{t('Settings')}</button>
      <GuardrailsSection testId="settings-guardrails" titled />
    </div>
  </Page>;
  return <Page testId="settings-page" title={t('Settings')}>
    <Rows><Row testId="profile-access-summary" opens="dialog" onClick={() => setMe(true)} lead={<Tile kind={THINGS.person} />} title={<bdi>{identity.name}</bdi>} line={<>{role} · <bdi>{session.organizationName}</bdi></>} /></Rows>
    <PrivacySecurity />
    {/* The ORKIVA team sets the product's rules in one place: Admin, AI guardrails. */}
    <AiSettings rulesHref={team ? '/admin/ai-guardrails' : undefined} onRules={() => go('rules')} />
    {me && <Sheet title={t('Your account')} onClose={() => setMe(false)} testId="sheet-account">
      <Details>
        <Detail name={t('Name')}><bdi>{identity.name}</bdi></Detail>
        {identity.email && <Detail name={t('Email')}><bdi dir="ltr">{identity.email}</bdi></Detail>}
        <Detail name={t('Role')}>{role}</Detail>
        <Detail name={t('Company')}><bdi>{session.organizationName}</bdi></Detail>
      </Details>
      {team ? <p className="text-[15px] leading-6 text-muted-foreground">{t('An ORKIVA Super Admin sets names and roles under Admin, People.')}</p>
        : <Link href="/help" className={`${mainButton} sm:w-full`}>{t('Ask us to change your name or role')}</Link>}
    </Sheet>}
  </Page>;
}
