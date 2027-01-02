import { useMemo, useState, type ReactNode } from 'react';
import { Bell, Check, Lock, Pencil, Plus, Trash2, Workflow as WorkflowIcon, X } from 'lucide-react';
import {
  aed, COUNTRIES, createWorkflow, decideSignoff, deleteWorkflow, mySignoffs, setWorkflowOn, updateWorkflow, when, workflowRuns, workflowsView,
  type ActionKind, type ConditionKind, type Country, type Recipient, type SignoffItem, type TriggerId, type Workflow, type WorkflowAction,
  type WorkflowCondition, type WorkflowCurrency, type WorkflowInput, type WorkflowRun, type WorkflowsView, type LockedRuleId, type RunOutcome,
} from '@/lib/market-client';
import { card, field, h2Class, label, Loading, Page, primary, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { Detail, Details } from '@/components/detail-lines';
import { Fold } from '@/components/fold';
import { Empty, mainButton, Row, Rows, Sheet, Tile } from '@/components/rows';
import { screensCounted } from '@/lib/counted';
import { THINGS, type Kind } from '@/lib/kinds';
import { siteLang, t, tf } from '@/lib/site-lang';
import { reviewerWords, useApprovalAuthority, type ApprovalMode } from '@/lib/approval-authority';

/**
 * Workflows: "when this happens, check this, then do this", one page per
 * side. Managers build them; anyone a step names signs it off here. The
 * locked steps (the reviewer's check, payment before an ad plays, permits,
 * the ad check, company checks) are shown as rows nobody can change.
 * The page opens on what waits for a signature, then the workflows as rows; each opens in a sheet.
 */

// English words, translated with t() where they are shown.
const TRIGGER_LABEL: Record<TriggerId, string> = {
  ad_sent: 'An ad is sent', ad_for_my_screens: 'An ad on our screens goes to the government reviewer', ad_approved: 'The government reviewer approves an ad',
  ad_refused: 'The government reviewer refuses an ad', booking_paid: 'A booking is paid', booking_ending: 'A booking is about to end',
  plays_behind: 'Plays fall behind', company_check_sent: 'A company sends its papers to check',
};
const TRIGGER_CLAUSE: Record<TriggerId, string> = {
  ad_sent: 'an ad is sent', ad_for_my_screens: 'an ad on our screens goes to the government reviewer', ad_approved: 'the government reviewer approves an ad',
  ad_refused: 'the government reviewer refuses an ad', booking_paid: 'a booking is paid', booking_ending: 'a booking is about to end',
  plays_behind: 'plays fall behind', company_check_sent: 'a company sends its papers to check',
};
const CONDITION_LABEL: Record<ConditionKind, string> = {
  amount_over: 'Amount over', amount_under: 'Amount under', country_is: 'Country', screen_is: 'Screen', area_is: 'Area',
  brand_trusted: 'Trusted brand', brand_new: 'New brand', ai_clear: 'Ad check is clear', topic_is: 'Topic', has_moment: 'Uses a moment',
  starts_within: 'Starts within', ends_within: 'Ends within',
};
const ACTION_LABEL: Record<ActionKind, string> = { require_approval: 'Ask for a sign-off', auto_approve: 'Accept it on our side', notify: 'Tell people' };
const LOCKED_TEXT: Record<LockedRuleId, [string, string]> = {
  regulator_review: ['The government reviewer reviews every ad', 'No workflow can approve an ad for the government reviewer.'],
  payment_before_run: ['Payment comes before an ad plays', 'An approved ad plays only once its bill is paid.'],
  valid_permits: ['Screens need a valid permit', 'Ads can only be booked on screens with a valid permit.'],
  ad_check: ['Every ad gets the ORKIVA ad check', 'The check runs on every ad. A workflow can only read its result.'],
  company_checks_brands: ['Brands pass a company check before their first ad', 'The ORKIVA team sets this for everyone.'],
  company_checks_owners: ['Screen owners pass a company check before their first payout', 'The ORKIVA team sets this for everyone.'],
  own_company_only: ['Workflows only reach your own company', 'Steps and alerts can name only people in your company.'],
};
// While ORKIVA does the reviewing itself, the locked review step says so.
const lockedText = (id: LockedRuleId, mode: ApprovalMode): [string, string] =>
  LOCKED_TEXT[id].map((text) => reviewerWords(text, mode)) as [string, string];
const OUTCOME_LABEL: Record<RunOutcome, string> = {
  skipped: 'Conditions not met', done: 'Done', waiting: 'Waiting for sign-off', approved: 'Signed off', declined: 'Declined',
  expired: 'Ran out of time', cancelled: 'Cancelled', error: 'Something failed',
};
const OUTCOME_TONE: Record<RunOutcome, 'good' | 'bad' | 'wait' | 'plain'> = {
  skipped: 'plain', done: 'good', waiting: 'wait', approved: 'good', declined: 'bad', expired: 'bad', cancelled: 'plain', error: 'bad',
};

const WORKFLOW: Kind = { icon: WorkflowIcon, color: '#3730a3' };
const ALERT: Kind = { icon: Bell, color: '#a14a07' };

function Pill({ tone, children }: { tone: 'good' | 'bad' | 'wait' | 'plain'; children: ReactNode }) {
  const color = tone === 'good' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'bg-destructive/10 text-destructive' : tone === 'wait' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-muted text-muted-foreground';
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium ${color}`}>{children}</span>;
}

function Switch({ on, onChange, disabled, name }: { on: boolean; onChange: (next: boolean) => void; disabled?: boolean; name: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={name} disabled={disabled} onClick={() => onChange(!on)}
    className={`touch-switch flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'justify-end bg-primary' : 'justify-start bg-input'}`}>
    <span className="h-5 w-5 rounded-full bg-background shadow-sm" />
  </button>;
}

// ------------------------------------------------------------------ plain sentences

type People = WorkflowsView['people'];
const list = (items: string[]) => items.join(siteLang() === 'ar' ? '، ' : ', ');
const and = () => ` ${t('and')} `;
const countryText = (code: string) => t(COUNTRIES.find((c) => c.code === code)?.name ?? code);

function whoText(recipient: Recipient, people: People, forSignoff: boolean) {
  if (recipient.kind === 'managers') return forSignoff ? t('a manager') : t('the managers');
  if (recipient.kind === 'everyone') return t('everyone in the company');
  if (recipient.kind === 'role') return t(people.flatMap((p) => p.roles).find((r) => r.role === recipient.role)?.label ?? recipient.role);
  return people.find((p) => p.id === recipient.memberId)?.name ?? t('a colleague');
}

function conditionText(condition: WorkflowCondition, view: WorkflowsView) {
  switch (condition.kind) {
    case 'amount_over': return tf('the amount is over {amount}', { amount: aed(condition.amount, condition.currency) });
    case 'amount_under': return tf('the amount is under {amount}', { amount: aed(condition.amount, condition.currency) });
    case 'country_is': return tf('the country is {list}', { list: list(condition.countries.map(countryText)) });
    case 'screen_is': return tf('it is on {list}', { list: list(condition.screens.map((id) => view.ownScreens.find((s) => s.id === id)?.name ?? id)) });
    case 'area_is': return tf('the area is {list}', { list: list(condition.areas) });
    case 'brand_trusted': return tf('the brand has {n} or more approved ads with us', { n: condition.approved });
    case 'brand_new': return tf('the brand has fewer than {n} approved ads with us', { n: condition.approved });
    case 'ai_clear': return t('the ad check is clear');
    case 'topic_is': return tf('the ad is about {list}', { list: list(condition.topics.map((id) => t(view.topics.find((x) => x.id === id)?.label ?? id))) });
    case 'has_moment': return t('the ad uses a moment');
    case 'starts_within': return tf('it starts within {n} days', { n: condition.days });
    case 'ends_within': return tf('it ends within {n} days', { n: condition.days });
  }
}

function actionText(action: WorkflowAction, people: People) {
  if (action.kind === 'auto_approve') return t('accept it on our side');
  if (action.kind === 'notify') {
    const who = list(action.to.map((r) => whoText(r, people, false)));
    return action.email ? tf('tell {who} by email', { who }) : tf('tell {who} on this page', { who });
  }
  const [first, second] = action.steps;
  if (!first) return '';
  return second ? tf('{first} signs off, then {second}', { first: whoText(first, people, true), second: whoText(second, people, true) }) : tf('{who} signs off', { who: whoText(first, people, true) });
}

function sentence(workflow: Pick<Workflow, 'trigger' | 'conditions' | 'actions'>, view: WorkflowsView) {
  const whenText = t(reviewerWords(TRIGGER_CLAUSE[workflow.trigger]));
  const then = workflow.actions.map((a) => actionText(a, view.people)).filter(Boolean).join(and());
  if (!workflow.conditions.length) return tf('When {when}, then {then}.', { when: whenText, then: then || '…' });
  return tf('When {when}, if {if}, then {then}.', { when: whenText, if: workflow.conditions.map((c) => conditionText(c, view)).join(and()), then: then || '…' });
}

// ------------------------------------------------------------------ the page

export function WorkflowsPage() {
  const { mode } = useApprovalAuthority();
  const view = useLoad(workflowsView);
  const runs = useLoad(workflowRuns);
  const signoffs = useLoad(mySignoffs);
  const [editing, setEditing] = useState<Workflow | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const refresh = () => Promise.all([view.refresh(), runs.refresh(), signoffs.refresh()]);
  const data = view.data;

  const act = async (work: () => Promise<unknown>) => {
    setProblem('');
    try { await work(); await refresh(); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not save')); }
  };

  const full = Boolean(data && data.workflows.length >= data.catalogue.limits.workflows);
  const none = data?.workflows.length === 0;
  const added = async (wf: Workflow) => { await refresh(); setEditing(wf); };
  const opened = openId ? data?.workflows.find((wf) => wf.id === openId) : undefined;
  return <Page testId="workflows" title={t('Workflows')} intro={none || !data ? t('When this happens, check this, then do this.') : undefined}
    actions={data?.canEdit && !editing ? <button type="button" className={none ? quiet : primary} onClick={() => setEditing('new')} disabled={full} data-testid="button-new-workflow"><Plus size={16} aria-hidden /> {t('New workflow')}</button> : undefined}>
    <Problem text={view.error} onRetry={view.refresh} />
    {!data ? (view.error ? null : <Loading />) : editing
      ? <Builder view={data} workflow={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />
      : <>
        <Signoffs data={signoffs.data} error={signoffs.error} onDone={refresh} />
        <Problem text={problem} />
        {/* A company with none yet starts from the ready-made ones; there is no empty list above them. */}
        {none && data.canEdit && <Section title={t('Start from a ready-made workflow')} hint={t('It starts switched off, so you can check it first.')} testId="no-workflows"><Templates view={data} onAdded={added} /></Section>}
        {none && !data.canEdit && <Empty testId="no-workflows" kind={WORKFLOW} title={t('No workflows yet')} line={t('Managers in your company can add them.')} />}
        {!none && <Section title={t('Your workflows')} testId="workflow-list"
          hint={!data.canEdit ? t('Only managers in your company can create or change workflows.') : full ? tf('You have the most workflows a company can have ({n}). Delete one to add another.', { n: data.catalogue.limits.workflows }) : undefined}>
          <Rows label={t('Your workflows')}>{data.workflows.map((wf) => <Row key={wf.id} testId={`row-workflow-${wf.id}`} opens="dialog" onClick={() => { setProblem(''); setOpenId(wf.id); }} lead={<Tile kind={WORKFLOW} />} title={t(wf.name)} line={sentence(wf, data)}
            end={<Pill tone={wf.enabled ? 'good' : 'plain'}>{wf.enabled ? t('Running') : t('Off')}</Pill>} />)}</Rows>
        </Section>}
        {/* What most visits don't need: more ready-made ones, and the rules nobody can change. */}
        {!none && data.canEdit && !full && <Fold title={t('Ready-made workflows')}><Templates view={data} onAdded={added} /></Fold>}
        {data.locked.length > 0 && <div className={`${card} !py-1`}>
          {data.locked.length > 0 && <Fold testId="workflow-locked" title={<span className="flex items-center gap-2"><Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden /> {tf('Always on ({n})', { n: data.locked.length })}</span>}>
            <ul className="divide-y divide-border">{data.locked.map((rule) => <li key={rule.id} className="py-3 text-[16px]" data-testid={`locked-${rule.id}`}>
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{t(lockedText(rule.id, mode)[0])}</span>{!rule.on && <Pill tone="wait">{t('Switched off by the ORKIVA team')}</Pill>}</div>
              <p className="mt-0.5 text-[14px] text-muted-foreground">{t(lockedText(rule.id, mode)[1])}</p>
            </li>)}</ul>
          </Fold>}
        </div>}
        <RunLog runs={runs.data?.runs ?? null} notices={runs.data?.notices ?? []} error={runs.error} onRetry={runs.refresh} />
        {opened && <Sheet title={t(opened.name)} onClose={() => setOpenId(null)} testId="workflow-sheet">
          <p className="text-[16px] leading-7">{sentence(opened, data)}</p>
          {data.canEdit ? <>
            <div className="flex min-h-[56px] items-center justify-between gap-4 border-y border-border py-2"><span className="text-[16px] font-medium">{opened.enabled ? t('Running') : t('Off')}</span>
              <Switch on={opened.enabled} name={tf('Switch {name} on or off', { name: t(opened.name) })} onChange={(on) => void act(() => setWorkflowOn(opened.id, on))} /></div>
            <Problem text={problem} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={quiet} onClick={() => { setOpenId(null); setEditing(opened); window.scrollTo({ top: 0 }); }} aria-label={tf('Edit {name}', { name: t(opened.name) })}><Pencil size={16} aria-hidden /> {t('Edit')}</button>
              <ConfirmStep label={<><Trash2 size={16} aria-hidden /> {t('Delete')}</>} question={tf('Delete "{name}"? It stops running at once.', { name: t(opened.name) })} yes={t('Delete')} tone="danger" onYes={() => act(() => deleteWorkflow(opened.id))} testId={`delete-workflow-${opened.id}`} />
            </div>
          </> : <p className="text-[15px] text-muted-foreground">{opened.enabled ? t('Running') : t('Off')}</p>}
        </Sheet>}
      </>}
  </Page>;
}

// ------------------------------------------------------------------ sign-offs

function Signoffs({ data, error, onDone }: { data: { mine: SignoffItem[]; others: SignoffItem[] } | null; error: string; onDone: () => Promise<unknown> }) {
  // The row leaves the list once it is decided, so what happened is said here, above the list.
  const [done, setDone] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  if (error) return <Problem text={error} />;
  if (!data || (!done && data.mine.length === 0 && data.others.length === 0)) return null;
  const all = [...data.mine, ...data.others];
  const opened = openId ? all.find((item) => item.id === openId) : undefined;
  const row = (item: SignoffItem) => <Row key={item.id} testId={`signoff-${item.id}`} opens="dialog" onClick={() => { setDone(''); setOpenId(item.id); }} lead={<Tile kind={THINGS.ad} />} title={item.title}
    line={[item.side === 'team' ? item.brandName : '', tf('sent by {name}', { name: item.submittedBy }), screensCounted(item.screens)].filter(Boolean).join(' · ')} end={<span className="text-[15px] font-semibold tabular-nums">{aed(item.amount, item.currency)}</span>} />;
  return <Section title={t('Waiting for your sign-off')} testId="signoffs">
    {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[15px] font-medium text-emerald-800 dark:text-emerald-300" data-testid="signoff-done">{done}</p>}
    {data.mine.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('Nothing is waiting for you.')}</p> : <Rows label={t('Waiting for your sign-off')}>{data.mine.map(row)}</Rows>}
    {data.others.length > 0 && <Fold title={tf('{n} waiting for someone else', { n: data.others.length })}><Rows>{data.others.map(row)}</Rows></Fold>}
    {opened && <SignoffSheet key={opened.id} item={opened} onDone={onDone} onSaid={setDone} onClose={() => setOpenId(null)} />}
  </Section>;
}

const REASON_TEXT = { sent_it: 'You sent this ad, so someone else signs it off.', signed_before: 'You signed the step before, so the next step needs someone else.', not_named: 'This step is for someone else in your company.' } as const;

/** One ad waiting for a signature: what it costs and until when, then the decision in reach at the bottom. */
function SignoffSheet({ item, onDone, onSaid, onClose }: { item: SignoffItem; onDone: () => Promise<unknown>; onSaid: (text: string) => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const decide = async (decision: 'approve' | 'decline') => {
    setProblem('');
    if (decision === 'decline' && note.trim().length < 5) { setProblem(t('Say why you decline, so the sender knows what to change')); return; }
    setBusy(true);
    try {
      await decideSignoff(item.id, decision, note.trim());
      onSaid(decision === 'decline'
        ? tf('You declined "{title}". The sender was told why, and the screens are free again.', { title: item.title })
        : item.step < item.stepCount
          ? tf('You signed off "{title}". It now waits for the next step.', { title: item.title })
          : tf('You signed off "{title}". It now moves on to the next check.', { title: item.title }));
      await onDone();
    }
    catch (error) { setProblem(error instanceof Error ? error.message : t('Could not save')); }
    finally { setBusy(false); }
  };
  const warn = 'rounded-lg bg-amber-500/10 px-3 py-2.5 text-[15px] leading-6 text-amber-800 dark:text-amber-300';
  return <Sheet title={item.title} onClose={onClose} testId="signoff-sheet" footer={item.canSign && <div className="space-y-2">
    <Problem text={problem} />
    <div className="flex flex-wrap gap-2">
      <button type="button" className={`${mainButton} !w-auto flex-1`} disabled={busy} onClick={() => void decide('approve')} data-testid={`button-approve-${item.id}`}><Check size={18} aria-hidden /> {t('Approve')}</button>
      <button type="button" className={`${quiet} !min-h-[50px] px-6`} disabled={busy} onClick={() => void decide('decline')} data-testid={`button-decline-${item.id}`}>{t('Decline')}</button>
    </div>
  </div>}>
    <Details>
      {item.side === 'team' && <Detail name={t('Brand')}>{item.brandName}</Detail>}
      <Detail name={t('Amount')}><b className="font-semibold">{aed(item.amount, item.currency)}</b></Detail>
      <Detail name={t('Screens')}>{screensCounted(item.screens)}</Detail>
      <Detail name={t('Sent by')}>{item.submittedBy}</Detail>
      <Detail name={t('Step')}>{tf('Step {step} of {count}', { step: item.step, count: item.stepCount })}<span className="block text-[15px] text-muted-foreground">{t(item.workflowName)}</span>
        {item.decisions.map((d) => <span key={`${d.step}-${d.at}`} className="block text-[15px]"><Check size={14} className="me-1 inline text-emerald-600" aria-hidden />{tf('Step {step} signed off by {name}', { step: d.step, name: d.name })}, {when(d.at)}</span>)}</Detail>
    </Details>
    <p className="text-[15px] leading-6 text-muted-foreground">{tf('Screens held until {date}. With no sign-off by then the ad is cancelled and the screens released.', { date: when(item.expiresAt) })}</p>
    {item.problem === 'no_one' && <p className={warn}>{t('Nobody in your company can sign this step. Add a colleague or change the workflow.')}</p>}
    {item.problem === 'check_failed' && <p className={warn}>{t("The workflow's conditions couldn't be checked, so the ad waits for a sign-off to be safe.")}</p>}
    {item.canSign ? <label className="block"><span className={label}>{t('Note for the sender (needed to decline)')}</span>
      <textarea className={field} rows={2} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      : item.reason && <p className="text-[16px]">{t(REASON_TEXT[item.reason])}</p>}
  </Sheet>;
}

// ------------------------------------------------------------------ templates

function Templates({ view, onAdded }: { view: WorkflowsView; onAdded: (wf: Workflow) => Promise<unknown> }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const full = view.workflows.length >= view.catalogue.limits.workflows;
  return <div className="space-y-3" data-testid="workflow-templates">
    <Problem text={problem} />
    <Rows label={t('Ready-made workflows')}>{view.templates.map((template) => <Row key={template.id} testId={`button-template-${template.id}`} lead={<Tile kind={WORKFLOW} />} title={t(template.name)} line={t(reviewerWords(template.description))}
      onClick={full ? undefined : () => { if (busy) return; setProblem(''); setBusy(template.id); void createWorkflow({ template: template.id }).then(onAdded).catch((e) => setProblem(e instanceof Error ? e.message : t('Could not save'))).finally(() => setBusy('')); }}
      end={!full && <span className="text-[15px] font-semibold text-accent">{busy === template.id ? t('Adding…') : t('Add')}</span>} />)}</Rows>
  </div>;
}

// ------------------------------------------------------------------ the builder

const DEFAULTS: Record<ConditionKind, (view: WorkflowsView) => WorkflowCondition> = {
  amount_over: () => ({ kind: 'amount_over', amount: 50_000, currency: 'AED' }),
  amount_under: () => ({ kind: 'amount_under', amount: 5_000, currency: 'AED' }),
  country_is: () => ({ kind: 'country_is', countries: ['AE'] }),
  screen_is: (view) => ({ kind: 'screen_is', screens: view.ownScreens.slice(0, 1).map((s) => s.id) }),
  area_is: () => ({ kind: 'area_is', areas: [] }),
  brand_trusted: () => ({ kind: 'brand_trusted', approved: 3 }),
  brand_new: () => ({ kind: 'brand_new', approved: 1 }),
  ai_clear: () => ({ kind: 'ai_clear' }),
  topic_is: (view) => ({ kind: 'topic_is', topics: view.topics.slice(0, 1).map((x) => x.id) }),
  has_moment: () => ({ kind: 'has_moment' }),
  starts_within: () => ({ kind: 'starts_within', days: 7 }),
  ends_within: () => ({ kind: 'ends_within', days: 3 }),
};
const ACTION_DEFAULTS: Record<ActionKind, () => WorkflowAction> = {
  require_approval: () => ({ kind: 'require_approval', steps: [{ kind: 'managers' }] }),
  auto_approve: () => ({ kind: 'auto_approve' }),
  notify: () => ({ kind: 'notify', to: [{ kind: 'managers' }], email: true }),
};

const recipientKey = (r: Recipient) => (r.kind === 'member' ? `member:${r.memberId}` : r.kind === 'role' ? `role:${r.role}` : r.kind);
const recipientOf = (key: string): Recipient => key.startsWith('member:') ? { kind: 'member', memberId: key.slice(7) } : key.startsWith('role:') ? { kind: 'role', role: key.slice(5) } : key === 'everyone' ? { kind: 'everyone' } : { kind: 'managers' };

function RecipientPicker({ value, onChange, view, withEveryone, name }: { value: Recipient; onChange: (r: Recipient) => void; view: WorkflowsView; withEveryone: boolean; name: string }) {
  const roles = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of view.people) for (const r of p.roles) seen.set(r.role, r.label);
    return [...seen.entries()];
  }, [view.people]);
  return <select className={`${field} sm:w-auto`} value={recipientKey(value)} onChange={(e) => onChange(recipientOf(e.target.value))} aria-label={name}>
    <option value="managers">{t('Any manager')}</option>
    {withEveryone && <option value="everyone">{t('Everyone in the company')}</option>}
    {roles.length > 0 && <optgroup label={t('A role')}>{roles.map(([role, labelText]) => <option key={role} value={`role:${role}`}>{t(labelText)}</option>)}</optgroup>}
    {view.people.length > 0 && <optgroup label={t('A person')}>{view.people.map((p) => <option key={p.id} value={`member:${p.id}`}>{p.name}</option>)}</optgroup>}
  </select>;
}

function Checks<T extends string>({ options, value, onChange }: { options: Array<{ id: T; label: string }>; value: T[]; onChange: (next: T[]) => void }) {
  return <div className="flex flex-wrap gap-x-4 gap-y-2">{options.map((o) => <label key={o.id} className="flex min-h-[44px] items-center gap-2 text-[16px] lg:min-h-0">
    <input type="checkbox" className="h-5 w-5 lg:h-4 lg:w-4" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />{o.label}
  </label>)}</div>;
}

/** Keeps what the person types as it is, and tidies it into a list only when they leave the box. */
function AreasInput({ areas, onChange }: { areas: string[]; onChange: (areas: string[]) => void }) {
  const [text, setText] = useState(areas.join(', '));
  const tidy = (value: string) => value.split(',').map((a) => a.trim()).filter(Boolean).slice(0, 20);
  return <input className={field} value={text} placeholder={t('Areas, with commas between them')} aria-label={t('Areas')}
    onChange={(e) => { setText(e.target.value); onChange(tidy(e.target.value)); }}
    onBlur={() => setText(tidy(text).join(', '))} />;
}

function ConditionEditor({ condition, onChange, view }: { condition: WorkflowCondition; onChange: (c: WorkflowCondition) => void; view: WorkflowsView }) {
  const number = (value: number, set: (n: number) => void, name: string, max: number) =>
    <input type="number" inputMode="numeric" min={0} max={max} className={`${field} w-32`} value={Number.isFinite(value) ? value : ''} aria-label={name} onChange={(e) => set(Number(e.target.value))} />;
  switch (condition.kind) {
    case 'amount_over': case 'amount_under':
      return <div className="flex flex-wrap gap-2">{number(condition.amount, (amount) => onChange({ ...condition, amount }), t('Amount'), 100_000_000)}
        <select className={`${field} w-28`} value={condition.currency} aria-label={t('Currency')} onChange={(e) => onChange({ ...condition, currency: e.target.value as WorkflowCurrency })}>
          {view.catalogue.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select></div>;
    case 'country_is': return <Checks options={COUNTRIES.map((c) => ({ id: c.code as Country, label: t(c.name) }))} value={condition.countries as Country[]} onChange={(countries) => onChange({ ...condition, countries })} />;
    case 'screen_is': return view.ownScreens.length ? <Checks options={view.ownScreens.map((s) => ({ id: s.id, label: s.name }))} value={condition.screens} onChange={(screens) => onChange({ ...condition, screens })} /> : <p className="text-[14px] text-muted-foreground">{t('You have no screens yet.')}</p>;
    case 'area_is': return <AreasInput areas={condition.areas} onChange={(areas) => onChange({ ...condition, areas })} />;
    case 'brand_trusted': case 'brand_new': return <div className="flex flex-wrap items-center gap-2 text-[16px]">{number(condition.approved, (approved) => onChange({ ...condition, approved }), t('Approved ads'), 100)} {t('approved ads')}</div>;
    case 'topic_is': return <Checks options={view.topics.map((x) => ({ id: x.id, label: t(x.label) }))} value={condition.topics} onChange={(topics) => onChange({ ...condition, topics })} />;
    case 'starts_within': case 'ends_within': return <div className="flex flex-wrap items-center gap-2 text-[16px]">{number(condition.days, (days) => onChange({ ...condition, days }), t('Days'), 60)} {t('days')}</div>;
    default: return null;
  }
}

function ActionEditor({ action, onChange, view }: { action: WorkflowAction; onChange: (a: WorkflowAction) => void; view: WorkflowsView }) {
  if (action.kind === 'auto_approve') return <p className="text-[14px] text-muted-foreground">{t(reviewerWords('Lets the ad past your own screen rules. Rules near schools and kids areas still apply, and the government reviewer still reviews it.'))}</p>;
  if (action.kind === 'require_approval') return <div className="space-y-2">
    {action.steps.map((step, index) => <div key={index} className="flex flex-wrap items-center gap-2 text-[16px]">
      <span className="w-16 shrink-0 text-muted-foreground">{tf('Step {n}', { n: index + 1 })}</span>
      <RecipientPicker value={step} view={view} withEveryone={false} name={tf('Step {n}', { n: index + 1 })} onChange={(r) => onChange({ ...action, steps: action.steps.map((s, i) => (i === index ? r : s)) })} />
      {action.steps.length > 1 && <button type="button" className={quiet} aria-label={t('Remove this step')} onClick={() => onChange({ ...action, steps: action.steps.filter((_, i) => i !== index) })}><X size={16} /></button>}
    </div>)}
    {action.steps.length < view.catalogue.limits.steps && <button type="button" className={quiet} onClick={() => onChange({ ...action, steps: [...action.steps, { kind: 'managers' }] })}><Plus size={14} /> {t('Add a second step')}</button>}
    <p className="text-[14px] text-muted-foreground">{tf('Steps go in order, to different people. The screens are held for up to {hours} hours while it waits.', { hours: view.catalogue.signoffHours })}</p>
  </div>;
  return <div className="space-y-2">
    {action.to.map((to, index) => <div key={index} className="flex flex-wrap items-center gap-2">
      <RecipientPicker value={to} view={view} withEveryone name={t('Who to tell')} onChange={(r) => onChange({ ...action, to: action.to.map((x, i) => (i === index ? r : x)) })} />
      {action.to.length > 1 && <button type="button" className={quiet} aria-label={t('Remove')} onClick={() => onChange({ ...action, to: action.to.filter((_, i) => i !== index) })}><X size={16} /></button>}
    </div>)}
    {action.to.length < view.catalogue.limits.recipients && <button type="button" className={quiet} onClick={() => onChange({ ...action, to: [...action.to, { kind: 'everyone' }] })}><Plus size={14} /> {t('Add someone')}</button>}
    <label className="flex min-h-[44px] items-center gap-2 text-[16px]"><input type="checkbox" className="h-5 w-5" checked={action.email} onChange={(e) => onChange({ ...action, email: e.target.checked })} /> {t('Send an email too')}</label>
  </div>;
}

function Builder({ view, workflow, onClose, onSaved }: { view: WorkflowsView; workflow: Workflow | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const triggers = view.catalogue.triggers;
  const [draft, setDraft] = useState<WorkflowInput>(() => workflow
    ? { name: workflow.name, trigger: workflow.trigger, conditions: workflow.conditions, actions: workflow.actions, enabled: workflow.enabled, version: workflow.version }
    : { name: '', trigger: triggers[0]!.id, conditions: [], actions: [ACTION_DEFAULTS[triggers[0]!.actions[0]!]()], enabled: false });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const info = triggers.find((x) => x.id === draft.trigger) ?? triggers[0]!;
  const freeConditions = info.conditions.filter((k) => !draft.conditions.some((c) => c.kind === k));
  const freeActions = info.actions.filter((k) => !draft.actions.some((a) => a.kind === k) && !(k === 'auto_approve' && draft.actions.some((a) => a.kind === 'require_approval')) && !(k === 'require_approval' && draft.actions.some((a) => a.kind === 'auto_approve')));

  const setTrigger = (id: TriggerId) => {
    const next = triggers.find((x) => x.id === id)!;
    const actions = draft.actions.filter((a) => next.actions.includes(a.kind));
    setDraft({ ...draft, trigger: id, conditions: draft.conditions.filter((c) => next.conditions.includes(c.kind)), actions: actions.length ? actions : [ACTION_DEFAULTS[next.actions[0]!]()] });
  };
  const save = async () => {
    setProblem('');
    if (draft.name.trim().length < 3) { setProblem(t('Give the workflow a name of at least 3 letters')); return; }
    setBusy(true);
    try {
      const input = { ...draft, name: draft.name.trim() };
      if (workflow) await updateWorkflow(workflow.id, input); else await createWorkflow(input);
      await onSaved();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not save')); }
    finally { setBusy(false); }
  };

  const block = 'space-y-3 border-t border-border pt-4';
  return <section className={`${card} space-y-4`} data-testid="workflow-builder">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={h2Class}>{workflow ? t('Change the workflow') : t('New workflow')}</h2>
    </div>
    <div>
      <label className={label} htmlFor="workflow-name">{t('Name')}</label>
      <input id="workflow-name" className={field} maxLength={view.catalogue.limits.nameLength} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t('For example: Managers sign off on big bookings')} data-testid="input-workflow-name" />
    </div>
    <div className={block}>
      <h3 className="text-[16px] font-semibold">{t('When')}</h3>
      <select className={field} value={draft.trigger} onChange={(e) => setTrigger(e.target.value as TriggerId)} aria-label={t('When')} data-testid="select-trigger">
        {triggers.map((x) => <option key={x.id} value={x.id}>{t(reviewerWords(TRIGGER_LABEL[x.id]))}</option>)}
      </select>
    </div>
    <div className={block}>
      <h3 className="text-[16px] font-semibold">{t('If')}</h3>
      {draft.conditions.length === 0 && <p className="text-[14px] text-muted-foreground">{t('No conditions: it runs every time.')}</p>}
      {draft.conditions.map((condition, index) => <div key={condition.kind} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
        <div className="flex items-center justify-between gap-2"><span className="text-[16px] font-medium">{t(CONDITION_LABEL[condition.kind])}</span>
          <button type="button" className={quiet} aria-label={t('Remove this condition')} onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((_, i) => i !== index) })}><X size={16} /></button></div>
        <ConditionEditor condition={condition} view={view} onChange={(next) => setDraft({ ...draft, conditions: draft.conditions.map((c, i) => (i === index ? next : c)) })} />
      </div>)}
      {freeConditions.length > 0 && draft.conditions.length < view.catalogue.limits.conditions && <select className={`${field} sm:w-auto`} value="" aria-label={t('Add a condition')} data-testid="select-add-condition"
        onChange={(e) => { const kind = e.target.value as ConditionKind; if (kind) setDraft({ ...draft, conditions: [...draft.conditions, DEFAULTS[kind](view)] }); }}>
        <option value="">{t('Add a condition…')}</option>
        {freeConditions.map((k) => <option key={k} value={k}>{t(CONDITION_LABEL[k])}</option>)}
      </select>}
    </div>
    <div className={block}>
      <h3 className="text-[16px] font-semibold">{t('Then')}</h3>
      {draft.actions.map((action, index) => <div key={action.kind} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
        <div className="flex items-center justify-between gap-2"><span className="text-[16px] font-medium">{t(ACTION_LABEL[action.kind])}</span>
          {draft.actions.length > 1 && <button type="button" className={quiet} aria-label={t('Remove this step')} onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })}><X size={16} /></button>}</div>
        <ActionEditor action={action} view={view} onChange={(next) => setDraft({ ...draft, actions: draft.actions.map((a, i) => (i === index ? next : a)) })} />
      </div>)}
      {freeActions.length > 0 && draft.actions.length < view.catalogue.limits.actions && <select className={`${field} sm:w-auto`} value="" aria-label={t('Add a step')}
        onChange={(e) => { const kind = e.target.value as ActionKind; if (kind) setDraft({ ...draft, actions: [...draft.actions, ACTION_DEFAULTS[kind]()] }); }}>
        <option value="">{t('Add a step…')}</option>
        {freeActions.map((k) => <option key={k} value={k}>{t(ACTION_LABEL[k])}</option>)}
      </select>}
    </div>
    <div className="rounded-lg bg-muted/50 p-4 text-[16px]" aria-live="polite" data-testid="workflow-preview">
      <p>{sentence(draft, view)}</p>
      {draft.actions.some((a) => a.kind === 'require_approval') && <p className="mt-1 text-[14px] text-muted-foreground">{view.space === 'team'
        ? t(reviewerWords('The ad waits for your team before the government reviewer sees it. Payment still comes before it plays.'))
        : t(reviewerWords("The ad waits for your team's sign-off before the government reviewer or screen owners see it."))}</p>}
    </div>
    <label className="flex min-h-[44px] items-center gap-2 text-[16px]"><input type="checkbox" className="h-5 w-5" checked={draft.enabled === true} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> {t('Switch it on')}</label>
    <Problem text={problem} />
    <div className="flex flex-wrap gap-2">
      <button type="button" className={mainButton} disabled={busy} onClick={() => void save()} data-testid="button-save-workflow">{busy ? t('Saving…') : t('Save')}</button>
      <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={onClose}>{t('Cancel')}</button>
    </div>
  </section>;
}

// ------------------------------------------------------------------ the run log

const REASON_WORDS: Record<string, string> = {
  no_one: 'Nobody to tell', notify_failed: 'The alert failed', check_failed: "The conditions couldn't be checked",
  rules_waived: 'Accepted on our side', nothing_to_waive: 'Nothing to accept',
};

function runActionsText(run: WorkflowRun) {
  return run.actions.map((a) => {
    if (a.kind === 'notify') {
      if (a.outcome === 'done') return a.emails ? (a.emails === 1 ? tf('Told {who} (1 email)', { who: list(a.to ?? []) }) : tf('Told {who} ({n} emails)', { who: list(a.to ?? []), n: a.emails })) : tf('Told {who}', { who: list(a.to ?? []) });
      return t(REASON_WORDS[a.reason ?? ''] ?? 'The alert failed');
    }
    if (a.kind === 'auto_approve') return t(REASON_WORDS[a.reason ?? ''] ?? 'Accepted on our side');
    return t('Asked for a sign-off');
  }).join(' · ');
}

/** What ran, newest first. Nothing has run yet, nothing shows. */
function RunLog({ runs, notices, error, onRetry }: { runs: WorkflowRun[] | null; notices: WorkflowRun[]; error: string; onRetry: () => unknown }) {
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = (runs ?? []).slice(0, all ? 500 : 10);
  const opened = openId ? [...(runs ?? []), ...notices].find((run) => run.id === openId) : undefined;
  const toneWord = { good: 'text-emerald-700 dark:text-emerald-400', bad: 'text-destructive', wait: 'text-amber-700 dark:text-amber-400', plain: 'text-muted-foreground' } as const;
  return <>
    {notices.length > 0 && <Section title={t('Alerts for you')} testId="workflow-notices">
      <Rows label={t('Alerts for you')}>{notices.slice(0, 10).map((run) => <Row key={run.id} lead={<Tile kind={ALERT} />} title={run.item.title} line={[run.item.brand, t(reviewerWords(TRIGGER_LABEL[run.trigger])), when(run.at)].filter(Boolean).join(' · ')} />)}</Rows>
    </Section>}
    <Problem text={error} onRetry={onRetry} />
    {runs && runs.length > 0 && <Section title={t('Run log')} testId="workflow-runs">
      <Rows label={t('Run log')}>{shown.map((run) => <Row key={run.id} opens="dialog" onClick={() => setOpenId(run.id)} lead={<Tile kind={WORKFLOW} />} title={run.item.title} line={`${t(run.workflowName)} · ${when(run.at)}`} end={<span className={`font-medium ${toneWord[OUTCOME_TONE[run.outcome]]}`}>{t(OUTCOME_LABEL[run.outcome])}</span>} />)}</Rows>
      {runs.length > shown.length && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setAll(true)}>{tf('Show all {n}', { n: runs.length })}</button>}
    </Section>}
    {opened && <Sheet title={opened.item.title} onClose={() => setOpenId(null)} testId="run-sheet"><Details>
      <Detail name={t('Result')}><Pill tone={OUTCOME_TONE[opened.outcome]}>{t(OUTCOME_LABEL[opened.outcome])}</Pill>{opened.error && <span className="mt-1 block text-destructive">{t(REASON_WORDS[opened.error] ?? 'Something failed')}</span>}</Detail>
      {opened.item.brand && <Detail name={t('Brand')}>{opened.item.brand}</Detail>}
      <Detail name={t('Workflow')}>{t(opened.workflowName)}</Detail>
      <Detail name={t('When')}>{t(reviewerWords(TRIGGER_LABEL[opened.trigger]))}<span className="block text-[15px] text-muted-foreground">{when(opened.at)}</span></Detail>
      {opened.conditions.length > 0 && <Detail name={t('If')}>{tf('{matched} of {total} conditions met', { matched: opened.conditions.filter((c) => c.matched).length, total: opened.conditions.length })}</Detail>}
      {(opened.actions.length > 0 || (opened.signedOff?.length ?? 0) > 0) && <Detail name={t('Then')}>{opened.actions.length > 0 && <span className="block">{runActionsText(opened)}</span>}
        {opened.signedOff?.map((s) => <span key={s.at} className="block">{s.decision === 'approve' ? tf('Signed off by {name}', { name: s.name }) : tf('Declined by {name}', { name: s.name })}, {when(s.at)}{s.note ? `: ${s.note}` : ''}</span>)}</Detail>}
    </Details></Sheet>}
  </>;
}
