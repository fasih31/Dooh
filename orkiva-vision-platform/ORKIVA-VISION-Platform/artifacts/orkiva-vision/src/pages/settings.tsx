import { useState } from 'react';
import { Link } from 'wouter';
import { card, h2Class, Page } from '@/components/app-ui';
import { GuardrailsSection, GuardrailSwitches } from '@/components/guardrails-section';
import { roleName } from '@/components/portal-shell';
import { PrivacySecurity } from '@/components/privacy-security';
import { spaceOf } from '@/lib/market-client';
import { siteLang, t } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';

/**
 * Settings: your privacy and sign-in, and the AI rules you can set. Every switch here saves as it is pressed and
 * says so beside itself. Who you are is one short card, because only ORKIVA changes it.
 */
export function SettingsPage() {
  const { identity, session } = useWorkspace();
  // The company's AI rules are on the page only for the people who set them, so the menu names them only then.
  const [rules, setRules] = useState(false);
  if (!session) return null;
  const space = spaceOf(session);
  const sections = [['#profile', 'Your account'], ['#privacy', 'Privacy and security'], ['#ai-safety', 'AI safety for you'], ...(rules ? [['#safety', 'AI rules']] : [])];
  const link = 'inline-flex min-h-[44px] items-center font-medium text-primary hover:underline';
  return <Page testId="settings-page" title={t('Settings')}>
    <div className="grid gap-6 lg:grid-cols-[180px_minmax(0,1fr)]">
      <nav aria-label={t('Settings sections')} className="hidden lg:block">
        <ul className="sticky top-20 space-y-1">{sections.map(([href, name]) => <li key={href}><a href={href} className="flex min-h-[38px] items-center rounded-lg px-3 text-[14px] text-muted-foreground transition hover:bg-muted hover:text-foreground">{t(name)}</a></li>)}</ul>
      </nav>
      <div className="min-w-0 space-y-6">
        <section id="profile" className={`${card} scroll-mt-20`} data-testid="profile-access-summary">
          <h2 className={h2Class}><bdi>{identity.name}</bdi></h2>
          <p className="mt-1 text-[14px] text-muted-foreground [overflow-wrap:anywhere]">{identity.email && <><bdi dir="ltr">{identity.email}</bdi><br /></>}{roleName(session.role, siteLang() === 'ar')} · <bdi>{session.organizationName}</bdi></p>
          <p className="mt-1 text-[14px]">{space === 'team' ? <span className="text-muted-foreground">{t('An ORKIVA Super Admin sets names and roles under Admin, People.')}</span>
            : <Link href="/help" className={link}>{t('Ask us to change your name or role')}</Link>}</p>
        </section>
        <PrivacySecurity />
        <GuardrailSwitches />
        {/* A company's own rules, for its administrators. The ORKIVA team sets the product's rules in one place: Admin, AI guardrails. */}
        {space === 'team' ? <Link href="/admin/ai-guardrails" className={`${link} text-[14px]`}>{t('The AI rules for everyone are in AI guardrails')}</Link>
          : <GuardrailsSection testId="settings-guardrails" onShown={() => setRules(true)} />}
      </div>
    </div>
  </Page>;
}
