import { useState } from 'react';
import { CircleDot, RefreshCw } from 'lucide-react';
import { SecurityRecord } from '@/components/privacy-security';
import { getActivity, type ActivityEntry } from '@/lib/governance-client';
import { when } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { Loading, Page, Problem, quiet, useLoad } from '@/components/app-ui';
import { ChoiceGrid, ChosenRow, Empty, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { THINGS, type Kind } from '@/lib/kinds';

/**
 * Activity: the real audit record in plain words. The server decides who sees what (the ORKIVA team,
 * a government office's own countries, a company's own owner and administrators). Nothing here is a sample.
 */
type Group = 'ads' | 'screens' | 'money' | 'other';
const GROUPS: Array<['all' | Group, string]> = [['all', 'Everything'], ['ads', 'Ads'], ['screens', 'Screens'], ['money', 'Money'], ['other', 'Other']];
const KINDS: Record<'all' | Group, Kind> = { all: { icon: CircleDot, color: '#3730a3' }, ads: THINGS.ad, screens: THINGS.screen, money: THINGS.payout, other: { icon: CircleDot, color: '#475569' } };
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
  'workflow.signoff.started': 'Ad waits for a sign-off before review',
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

export function ActivityPage() {
  const record = useLoad(getActivity);
  const [group, setGroup] = useState<'all' | Group>('all');
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(20);
  const [find, setFind] = useState('');
  const [choosing, setChoosing] = useState(false);
  const all: ActivityEntry[] = record.data?.actions ?? [];
  const words = find.trim().toLowerCase();
  // Typing looks through everything, whatever kind is chosen.
  const shown = words ? all.filter((entry) => `${wordsFor(entry.action)} ${entry.about ? `${entry.about} ${t(entry.about)}` : ''} ${entry.who}`.toLowerCase().includes(words)) : group === 'all' ? all : all.filter((entry) => groupOf(entry.action) === group);
  // Only the kinds that have something in them, so no choice leads to an empty list.
  const kinds = GROUPS.filter(([id]) => id === 'all' || all.some((entry) => groupOf(entry.action) === id));
  const refresh = async () => { setBusy(true); await record.refresh(); setBusy(false); };
  return <Page testId="activity-page" title={t('Activity')} actions={<button type="button" className={quiet} disabled={busy} data-testid="button-refresh-activity" onClick={() => void refresh()}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden /> {t('Refresh')}</button>}>
    <div className="space-y-4">
      {all.length > 20 && <SearchBox label={t('Find an ad, a screen or a person')} value={find} onChange={(next) => { setFind(next); setLimit(20); }} found={tf('Found: {n}', { n: shown.length })} testId="activity-search" />}
      {kinds.length > 2 && !words && <ChosenRow kind={KINDS[group]} title={t(GROUPS.find(([id]) => id === group)![1])} onChange={() => setChoosing(true)} testId="button-filter-activity" />}
      <Problem text={t(record.error)} onRetry={record.refresh} />
      {!record.data ? (record.error ? null : <Loading />) : shown.length === 0
        ? <Empty testId="empty-activity" kind={KINDS.all} title={all.length ? t('Nothing found') : t('Nothing has happened yet')} line={all.length ? t('Try fewer letters.') : t('Bookings, approvals, permits and payments show here as they happen.')} />
        : <Rows testId="activity-list" label={t('Activity')}>{shown.slice(0, limit).map((entry) => <Row key={entry.id} lead={<Tile kind={KINDS[groupOf(entry.action)]} />} title={wordsFor(entry.action)}
          line={<>{entry.about && <span className="block text-foreground"><bdi>{t(entry.about)}</bdi></span>}<bdi>{entry.who}</bdi> · <time dateTime={entry.at}>{when(entry.at)}</time></>} />)}</Rows>}
      {shown.length > limit ? <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 50)} data-testid="button-activity-more">{t('Show more')}</button>
        : all.length >= 200 && <p className="text-[14px] text-muted-foreground">{t('Showing the latest 200.')}</p>}
    </div>
    {choosing && <Sheet title={t('What to show')} onClose={() => setChoosing(false)}><ChoiceGrid name={t('Show')} options={kinds.map(([id, name]) => ({ id, text: t(name), kind: KINDS[id] }))} chosen={group} onPick={(id) => { setGroup(id); setLimit(20); setChoosing(false); }} testId="activity-kind" /></Sheet>}
    <SecurityRecord />
  </Page>;
}
