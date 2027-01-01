import { Link } from 'wouter';
import { GuardrailsSection, GuardrailSwitches } from '@/components/guardrails-section';
import { roleName } from '@/components/portal-shell';
import { PrivacySecurity } from '@/components/privacy-security';
import { spaceNames } from '@/components/space-nav';
import { spaceOf } from '@/lib/market-client';
import { siteLang, t } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';
import { card, Page } from '@/pages/market';

/**
 * Settings: who you are, your privacy and sign-in, and the AI rules you can set. Every switch here saves as
 * it is pressed and says so beside itself. What only ORKIVA can change is shown, not offered as a field.
 */
export function SettingsPage() {
  const { identity, session } = useWorkspace();
  if (!session) return null;
  const space = spaceOf(session);
  const arabic = siteLang() === 'ar';
  const sections = [['#profile', 'Your account'], ['#privacy', 'Privacy and security'], ['#ai-safety', 'AI safety for you']];
  const details = [
    [t('Email'), <span key="email" dir="ltr">{identity.email || t('Managed by your company')}</span>],
    [t('Your role'), roleName(session.role, arabic)],
    [t('Company'), session.organizationName],
    [t('Area'), arabic ? spaceNames[space].ar : spaceNames[space].en],
  ] as const;
  return <Page testId="settings-page" title={t('Settings')} intro={t('Your account, your privacy and the AI rules for you.')}>
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
      <nav aria-label={t('Settings sections')} className="hidden lg:block">
        <ul className="sticky top-20 space-y-0.5">{sections.map(([href, name]) => <li key={href}><a href={href} className="flex min-h-[44px] items-center rounded-lg px-3 text-[14px] text-muted-foreground transition hover:bg-muted hover:text-foreground">{t(name)}</a></li>)}</ul>
      </nav>
      <div className="min-w-0 space-y-5">
        <section id="profile" className={card} data-testid="profile-access-summary">
          <h2 className="text-[17px] font-semibold tracking-[-.02em]">{identity.name}</h2>
          <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">{details.map(([name, value]) => <div key={name}>
            <dt className="text-[13px] text-muted-foreground">{name}</dt>
            <dd className="mt-1 text-[14px] [overflow-wrap:anywhere]">{value}</dd>
          </div>)}</dl>
          <p className="mt-4 border-t border-border pt-4 text-[13px] leading-5 text-muted-foreground">
            {space === 'team' ? t('An ORKIVA Super Admin sets names and roles under Admin settings, People.')
              : <>{t("Your name, role and company name can't be changed here.")} <Link href="/help" className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">{t('To change them, ask us from Help')}</Link></>}
          </p>
        </section>
        <PrivacySecurity />
        <GuardrailSwitches />
        {/* A company's own rules, for its administrators. The ORKIVA team sets the product's rules in one place: Admin, AI guardrails. */}
        {space === 'team' ? <p className="text-[14px] text-muted-foreground"><Link href="/admin/ai-guardrails" className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">{t('The AI rules for everyone are in AI guardrails')}</Link></p>
          : <GuardrailsSection testId="settings-guardrails" />}
      </div>
    </div>
  </Page>;
}
