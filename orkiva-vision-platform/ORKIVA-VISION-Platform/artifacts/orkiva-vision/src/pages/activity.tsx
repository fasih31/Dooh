import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SecurityRecord } from '@/components/privacy-security';
import { getActivity, type ActivityEntry } from '@/lib/governance-client';
import { fmtDateTime } from '@/lib/dates';
import { spaceOf } from '@/lib/market-client';
import { t } from '@/lib/site-lang';
import { useWorkspace } from '@/lib/workspace-context';
import { card, Loading, Page, Problem, quiet, useLoad } from '@/pages/market';

/**
 * Activity: the real audit record in plain words. The server decides who sees what (the ORKIVA team,
 * a government office's own countries, a company's own owner and administrators). Nothing here is a sample.
 */
type Group = 'ads' | 'screens' | 'money' | 'other';
const GROUPS: Array<['all' | Group, string]> = [['all', 'Everything'], ['ads', 'Ads'], ['screens', 'Screens'], ['money', 'Money'], ['other', 'Other']];
function groupOf(action: string): Group {
  const kind = action.split('.')[0];
  if (['submission', 'approval', 'creative', 'alert', 'study', 'exposure'].includes(kind) || action.startsWith('workflow.signoff')) return 'ads';
  if (['screen', 'screens', 'listing', 'install'].includes(kind) || action === 'security.player_key.replaced') return 'screens';
  if (['invoice', 'payout', 'refund', 'credit-note', 'einvoice', 'pacing', 'commission', 'pricing_page', 'tax-details'].includes(kind)) return 'money';
  return 'other';
}

/** Every action the server records, in words. One that isn't here yet still shows, as "A change was saved". */
const WORDS: Record<string, string> = {
  'submission.sent': 'Ad sent for approval',
  'submission.approved': 'Ad approved',
  'submission.refused': 'Ad refused',
  'submission.cancelled': 'Booking cancelled',
  'submission.repeated': 'Ad booked again',
  'submission.changes_asked': 'Changes asked for on an ad',
  'submission.changes_sent': 'Changes to an ad sent',
  'submission.review_expired': 'Ad not reviewed in time, screens released',
  'approval.issued': 'Approval issued for the screens',
  'approval.pulled': 'Ad stopped by the reviewer',
  'creative.uploaded': 'Ad file uploaded',
  'alert.sent': 'Emergency message sent',
  'alert.ended': 'Emergency message ended',
  'exposure.exported': 'Play record downloaded',
  'study.requested': 'Study asked for',
  'study.updated': 'Study updated',
  'screen.registered': 'Screen added',
  'screen.permit_updated': 'Permit sent for checking',
  'screen.permit_file_attached': 'Permit document attached',
  'screen.permit_accepted': 'Permit accepted',
  'screen.permit_refused': 'Permit refused',
  'screen.media_added': 'Screen photo or video added',
  'screen.media_removed': 'Screen photo or video removed',
  'screen.days_closed': 'Days closed for bookings',
  'screen.days_opened': 'Days opened for bookings',
  'screen.arabic_names_saved': 'Arabic screen name saved',
  'screens.bulk_added': 'Screens added from a file',
  'security.player_key.replaced': 'New player key made',
  'listing.saved': 'Price and details saved',
  'install.printed': 'Poster printed',
  'install.up': 'Poster put up',
  'install.down': 'Poster taken down',
  'invoice.issued': 'Bill sent',
  'invoice.paid': 'Bill paid',
  'invoice.marked_paid': 'Bill marked as paid',
  'invoice.voided': 'Bill cancelled',
  'credit-note.issued': 'Credit note sent',
  'refund.requested': 'Refund asked for',
  'refund.approved': 'Refund approved',
  'refund.refused': 'Refund refused',
  'payout.requested': 'Payout asked for',
  'payout.rejected': 'Payout refused',
  'payout.marked_paid': 'Payout marked as paid',
  'payout.sent': 'Payout sent',
  'pacing.paused': 'Ad paused on a screen',
  'pacing.auto_paused': 'Ad paused on a screen automatically',
  'pacing.auto_pause': 'Automatic pausing changed',
  'tax-details.set': 'Tax details saved',
  'pricing_page.saved': 'Pricing page changed',
  'company-check.sent': 'Company papers sent',
  'company-check.accepted': 'Company papers accepted',
  'company-check.refused': 'Company papers refused',
  'company-check.settings': 'Company check rules changed',
  'support.opened': 'Support question sent',
  'support.replied': 'Support question answered',
  'support.closed': 'Support question closed',
  'support.updated': 'Support question updated',
  'contact.updated': 'Website enquiry updated',
  'contact.ticket_opened': 'Website enquiry moved to support',
  'deal_request.updated': 'Offer request updated',
  'crm.exported': 'Customer list downloaded',
  'crm.note_added': 'Customer note added',
  'crm.stage_changed': 'Customer stage changed',
  'crm.tags_changed': 'Customer labels changed',
  'workflow.created': 'Workflow created',
  'workflow.updated': 'Workflow changed',
  'workflow.enabled': 'Workflow turned on',
  'workflow.disabled': 'Workflow turned off',
  'workflow.deleted': 'Workflow deleted',
  'workflow.signoff.started': 'Ad sent for sign-off inside the company',
  'workflow.signoff.approved': 'Ad signed off inside the company',
  'workflow.signoff.refused': 'Ad turned down inside the company',
  'workflow.signoff.expired': 'Sign-off ran out of time',
  'guardrails.saved': 'AI rules changed',
  'brand-rules.set': 'Rules for ads on your screens saved',
  'approval_authority.changed': 'Who reviews ads was changed',
  'regulator.countries': "A government office's countries changed",
  'country.added': 'Country added',
  'country.changed': 'Country settings changed',
  'country.city_added': 'City added',
  'country.city_changed': 'City changed',
  'country.area_added': 'Area added',
  'country.area_changed': 'Area changed',
  'partner.created': 'Partner access key made',
  'partner.revoked': 'Partner access key turned off',
  'invitation.sent': 'Invitation sent',
  'invitation.link_made': 'Invitation link made to copy',
};
const wordsFor = (action: string) => t(WORDS[action] ?? (action.startsWith('commission') ? 'Commission changed' : action.startsWith('einvoice.') ? 'E-invoice status updated' : 'A change was saved'));

const INTRO = {
  team: 'What people did on ORKIVA VISION, newest first.',
  owners: 'What happened with your screens, bookings and money, newest first.',
  brands: 'What happened with your ads, bookings and bills, newest first.',
  government: 'What happened with ads and screens in your area, newest first.',
} as const;

export function ActivityPage() {
  const { session } = useWorkspace();
  const space = session ? spaceOf(session) : 'brands';
  const record = useLoad(getActivity);
  const [group, setGroup] = useState<'all' | Group>('all');
  const [busy, setBusy] = useState(false);
  const all: ActivityEntry[] = record.data?.actions ?? [];
  const shown = group === 'all' ? all : all.filter((entry) => groupOf(entry.action) === group);
  const refresh = async () => { setBusy(true); await record.refresh(); setBusy(false); };
  return <Page testId="activity-page" title={t('Activity')} intro={t(INTRO[space])}>
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t('Show')} className="flex flex-wrap gap-2">
          {all.length > 0 && GROUPS.map(([id, name]) => <button key={id} type="button" aria-pressed={group === id} data-testid={`button-filter-activity-${id}`} onClick={() => setGroup(id)}
            className={`min-h-[44px] rounded-lg border px-3 text-[14px] font-medium ${group === id ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted'}`}>{t(name)}</button>)}
        </div>
        <button type="button" className={quiet} disabled={busy} data-testid="button-refresh-activity" onClick={() => void refresh()}><RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> {t('Refresh')}</button>
      </div>
      <div className="mt-4"><Problem text={t(record.error)} onRetry={record.refresh} /></div>
      {!record.data ? (record.error ? null : <Loading />) : shown.length === 0
        ? <p data-testid="empty-activity" className="py-8 text-center text-[14px] text-muted-foreground">{all.length ? t('Nothing of this kind yet.') : t('Nothing has happened yet. Bookings, approvals, permits and payments show here as they happen.')}</p>
        : <ul className="divide-y divide-border" data-testid="activity-list">
          {shown.map((entry) => <li key={entry.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <div className="text-[14px] font-medium">{wordsFor(entry.action)}{entry.about && <span className="font-normal text-foreground/80 [overflow-wrap:anywhere]">: <bdi>{t(entry.about)}</bdi></span>}</div>
              <div className="text-[13px] text-muted-foreground"><bdi>{entry.who}</bdi></div>
            </div>
            <time dateTime={entry.at} className="shrink-0 text-[13px] text-muted-foreground">{fmtDateTime(entry.at, { dateStyle: 'medium', timeStyle: 'short' }, 'en-GB')}</time>
          </li>)}
        </ul>}
      {all.length >= 200 && <p className="mt-3 text-[13px] text-muted-foreground">{t('Showing the latest 200.')}</p>}
    </section>
    <SecurityRecord />
  </Page>;
}
