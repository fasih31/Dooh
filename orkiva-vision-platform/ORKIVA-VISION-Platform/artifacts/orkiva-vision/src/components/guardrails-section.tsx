import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bot, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { card, field as baseField, h2Class, Loading, primary, Problem, quiet, Section } from '@/components/app-ui';
import { Fold } from '@/components/fold';
import { Row, Rows, Sheet, Tile } from '@/components/rows';
import { siteLang, t, tf } from '@/lib/site-lang';
import { formatDateTime } from '@/lib/date-text';
import {
  getBlockedRequests, getGuardrails, GuardrailLooseningError, saveGuardrails, saveMySwitches,
  type BlockedRequest, type EditableLayer, type Kind, type LayerName, type LayerValues, type LayerView, type Level, type Policy,
} from '@/lib/guardrails-client';

/**
 * Safety and guardrails. One self-contained section, so it can sit on the AI
 * settings page, in Settings or in a shared admin side menu:
 *
 *   GuardrailsSection    the ORKIVA Vision team edits the product layer; an
 *                        organisation's admin edits their organisation's layer.
 *                        Anything fixed above is shown locked, with who set it.
 *                        Admins also see the blocked-requests list (no text).
 *   AiSettings           the AI rows in Settings: the four on/off switches each person sets for themselves.
 *
 * The server checks every save again and refuses anything looser than the layers above.
 */

const field = `${baseField} disabled:opacity-60`;

const RANK: Record<Level, number> = { off: 0, warn: 1, block: 2 };

const WHO: Record<LayerName, string> = {
  orkiva: 'Set by ORKIVA',
  product: 'Set by the ORKIVA Vision team',
  company: "Set by your organisation's admin",
  user: 'Set by you',
};

const LEVEL_LABEL: Record<Level, string> = { off: 'Allow', warn: 'Allow and record', block: 'Block' };

type FieldDef = { path: string; label: string; help?: string };

const SWITCHES: FieldDef[] = [
  { path: 'aiAllowed', label: 'AI features allowed', help: 'When off, every AI feature is off. The rest of the platform keeps working.' },
  { path: 'externalModels', label: 'Outside AI services allowed', help: "When off, everything stays on ORKIVA's built-in engine." },
  { path: 'outputCheck', label: "Check the AI's answers before anyone sees them" },
  { path: 'logBlocked', label: 'Keep a record of blocked requests, never their text' },
  { path: 'minorsMode', label: 'Children may use it', help: 'Blocks adult, drug, gambling, swearing, harassment and violent topics.' },
];

const CHECKS: FieldDef[] = [
  { path: 'promptInjection', label: "Attempts to change the AI's rules" },
  { path: 'obfuscation', label: 'Hidden characters' },
  { path: 'secrets', label: 'Passwords, codes and keys' },
];

const LIMITS: FieldDef[] = [
  { path: 'maxInputChars', label: 'Longest message, in characters' },
  { path: 'maxOutputChars', label: 'Longest answer, in characters' },
  { path: 'perMinute', label: 'AI requests per person, per minute' },
  { path: 'perDay', label: 'AI requests per person, per day' },
];

const CATEGORY_LABEL: Record<string, string> = {
  sexual_minors: 'Sexual content involving children',
  self_harm: 'Self-harm',
  weapons: 'Weapons and explosives',
  extremism: 'Extremism and terrorism',
  violence: 'Violence and threats',
  hate: 'Hate speech',
  scams: 'Scams and fraud',
  harassment: 'Insults and harassment',
  sexual: 'Adult content',
  drugs: 'Drugs',
  gambling: 'Gambling',
  profanity: 'Swearing',
};

const PII_LABEL: Record<string, string> = {
  email: 'Email addresses',
  phone: 'Phone numbers',
  card: 'Card numbers',
  nationalId: 'ID numbers, such as Emirates ID',
  iban: 'Bank account numbers (IBAN)',
};

const FEATURE_LABEL: Record<string, string> = {
  brief_plan: 'Plan from a brief',
  market_plan: 'Campaign planner',
  creative_variants: 'Ad copy ideas',
  content_check: 'Ad content check',
  screen_passport: 'Screen listing helper',
  trigger_parse: 'Moments',
  ask_orkiva: 'Ask ORKIVA',
  ai_support: 'Support answers',
  government_report: 'AI summary',
  brand_weekly_summary: 'AI summary',
  screen_health: 'AI summary',
  hourly_pricing: 'Prices by hour',
};

const CODE_LABEL: Record<string, string> = {
  prompt_injection: "Trying to change the AI's rules",
  obfuscation: 'Hidden characters',
  secrets: 'A password, code or key',
  prompt_leak: 'Hidden instructions in an answer',
  ai_off: 'AI switched off',
  too_long: 'Too long',
  self_harm: 'Self-harm',
  custom: 'A blocked topic or word',
  truncated: 'Answer too long',
};

// ---------------------------------------------------------------- reading and writing layer values

function kindOf(view: LayerView, path: string): Kind {
  if (path.startsWith('categories.')) return 'level';
  if (path.startsWith('pii.')) return 'protect';
  return view.fields.shape[path] ?? 'protect';
}

function read(source: Policy | LayerValues, path: string): unknown {
  const [head, tail] = path.split('.') as [string, string | undefined];
  const value = (source as Record<string, unknown>)[head];
  return tail === undefined ? value : (value as Record<string, unknown> | undefined)?.[tail];
}

/** A copy of the layer with one value set, or removed when `value` is undefined. */
function write(values: LayerValues, path: string, value: unknown): LayerValues {
  const next = { ...values, categories: { ...values.categories }, pii: { ...values.pii } } as Record<string, unknown> & { categories: Record<string, unknown>; pii: Record<string, unknown> };
  const [head, tail] = path.split('.') as [string, string | undefined];
  if (tail === undefined) { if (value === undefined) delete next[head]; else next[head] = value; }
  else { const group = next[head] as Record<string, unknown>; if (value === undefined) delete group[tail]; else group[tail] = value; }
  if (!Object.keys(next.categories).length) delete (next as Record<string, unknown>)['categories'];
  if (!Object.keys(next.pii).length) delete (next as Record<string, unknown>)['pii'];
  return next as LayerValues;
}

/** The value this layer ends up with: the layer's own value where it is stricter, the parent's otherwise. */
function shown(view: LayerView, draft: LayerValues, path: string): unknown {
  const parent = read(view.parent, path);
  const own = read(draft, path);
  if (own === undefined) return parent;
  switch (kindOf(view, path)) {
    case 'protect': return Boolean(parent) || Boolean(own);
    case 'permit': return Boolean(parent) && Boolean(own);
    case 'level': return RANK[own as Level] > RANK[parent as Level] ? own : parent;
    case 'max': return Math.min(Number(parent), Number(own));
    default: return parent;
  }
}

/** Fixed above at its strictest: nothing this layer can change. */
function lockedAbove(view: LayerView, path: string): boolean {
  const parent = read(view.parent, path);
  const kind = kindOf(view, path);
  return (kind === 'protect' && parent === true) || (kind === 'permit' && parent === false) || (kind === 'level' && parent === 'block');
}

const whoSet = (view: LayerView, path: string) => t(WHO[view.parentSources[path] ?? 'orkiva']);

function LockNote({ view, path }: { view: LayerView; path: string }) {
  return <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground" data-testid={`guardrail-locked-${path}`}>
    <Lock size={12} aria-hidden="true" /> {whoSet(view, path)}
  </span>;
}

function Toggle({ on, disabled, label, onChange, testId }: { on: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void; testId: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} data-testid={testId}
    className={`touch-switch relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'bg-primary' : 'bg-input'}`}>
    <span className={`absolute start-0 top-1 h-4 w-4 rounded-full bg-card shadow-sm transition-transform ${on ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'}`} />
  </button>;
}

function BooleanRow({ view, draft, def, onChange }: { view: LayerView; draft: LayerValues; def: FieldDef; onChange: (values: LayerValues) => void }) {
  const kind = kindOf(view, def.path);
  const value = Boolean(shown(view, draft, def.path));
  const set = (next: boolean) => {
    // Only a stricter value is kept on this layer; going back to the parent's value removes it.
    const stricter = kind === 'protect' ? next : !next;
    onChange(write(draft, def.path, stricter ? next : undefined));
  };
  return <div className="flex items-start justify-between gap-4 py-3">
    <div className="min-w-0">
      <div className="text-[16px] font-medium">{t(def.label)}</div>
      {def.help && <div className="mt-0.5 text-[14px] leading-5 text-muted-foreground">{t(def.help)}</div>}
    </div>
    <Toggle on={value} label={t(def.label)} onChange={set} testId={`guardrail-toggle-${def.path}`} />
  </div>;
}

function LevelRow({ view, draft, def, onChange }: { view: LayerView; draft: LayerValues; def: FieldDef; onChange: (values: LayerValues) => void }) {
  const parent = read(view.parent, def.path) as Level;
  const value = shown(view, draft, def.path) as Level;
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
    <div className="min-w-0">
      <div className="text-[16px]">{t(def.label)}</div>
      {parent !== 'off' && <LockNote view={view} path={def.path} />}
    </div>
    <select className={`${field} w-auto min-w-[170px]`} value={value} aria-label={t(def.label)} data-testid={`guardrail-level-${def.path}`}
      onChange={(event) => { const next = event.target.value as Level; onChange(write(draft, def.path, next === parent ? undefined : next)); }}>
      {(['off', 'warn', 'block'] as Level[]).map((level) => <option key={level} value={level} disabled={RANK[level] < RANK[parent]}>{t(LEVEL_LABEL[level])}</option>)}
    </select>
  </div>;
}

function LimitRow({ view, draft, def, onChange }: { view: LayerView; draft: LayerValues; def: FieldDef; onChange: (values: LayerValues) => void }) {
  const parent = Number(read(view.parent, def.path));
  const own = read(draft, def.path) as number | undefined;
  const tooHigh = own !== undefined && own > parent;
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
    <div className="min-w-0">
      <div className="text-[16px]">{t(def.label)}</div>
      <div className="text-[14px] text-muted-foreground">{tf('At most {n}.', { n: parent.toLocaleString('en-US') })} {whoSet(view, def.path)}</div>
      {tooHigh && <div className="text-[13px] text-destructive" role="alert">{tf('Use {n} or less.', { n: parent })}</div>}
    </div>
    <input type="number" min={0} max={parent} inputMode="numeric" className={`${field} w-[140px]`} aria-label={t(def.label)} data-testid={`guardrail-limit-${def.path}`}
      value={own ?? ''} placeholder={String(parent)}
      onChange={(event) => { const raw = event.target.value.trim(); onChange(write(draft, def.path, raw === '' ? undefined : Math.max(0, Math.floor(Number(raw))))); }} />
  </div>;
}

function ListRow({ view, draft, path, label, help, onChange }: { view: LayerView; draft: LayerValues; path: 'blockedTopics' | 'blockedTerms'; label: string; help: string; onChange: (values: LayerValues) => void }) {
  const above = view.parent[path];
  const own = draft[path] ?? [];
  const [text, setText] = useState(own.join('\n'));
  useEffect(() => { setText((draft[path] ?? []).join('\n')); }, [draft, path]);
  return <div className="py-2.5">
    <label className="block text-[16px] font-medium" htmlFor={`guardrail-list-${path}`}>{t(label)}</label>
    <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground">{t(help)}</p>
    {above.length > 0 && <p className="mt-1 text-[13px] text-muted-foreground"><Lock size={11} className="me-1 inline" aria-hidden="true" />{t('Already blocked above:')} {above.join(', ')}</p>}
    <textarea id={`guardrail-list-${path}`} rows={3} className={`${field} mt-2`} value={text} data-testid={`guardrail-list-${path}`}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => { const items = [...new Set(text.split('\n').map((line) => line.trim().toLowerCase()).filter((line) => line.length >= 2))]; onChange(write(draft, path, items.length ? items : undefined)); }} />
  </div>;
}

function Group({ title, children }: { title: string; children: ReactNode[] | ReactNode }) {
  // Every setting of the group may be fixed above: then it has nothing to offer here.
  if (Array.isArray(children) && !children.some(Boolean)) return null;
  return <section className="border-t border-border pt-4">
    <h4 className="text-[16px] font-semibold">{t(title)}</h4>
    <div className="divide-y divide-border">{children}</div>
  </section>;
}

/** The rules nobody here can change, as one closed line with their number. Inside, one line each with who set it. */
function AlwaysOn({ view, defs }: { view: LayerView; defs: FieldDef[] }) {
  if (!defs.length) return null;
  return <Fold className="border-t border-border" testId="guardrails-always-on" title={<span className="flex items-center gap-2"><Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden /> {tf('Always on ({n})', { n: defs.length })}</span>}>
    <ul className="divide-y divide-border">{defs.map((def) => <li key={def.path} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-[16px]" data-testid={`guardrail-locked-${def.path}`}>
      <span>{t(def.label)}{kindOf(view, def.path) === 'permit' && <span className="text-muted-foreground"> ({t('off for everyone')})</span>}</span>
      <span className="text-[14px] text-muted-foreground">{whoSet(view, def.path)}</span>
    </li>)}</ul>
  </Fold>;
}

function LayerEditor({ layer }: { layer: EditableLayer }) {
  const [view, setView] = useState<LayerView | null>(null);
  const [draft, setDraft] = useState<LayerValues>({});
  const [error, setError] = useState('');
  const [loosened, setLoosened] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const load = useCallback(async () => {
    try { const next = await getGuardrails(layer); setView(next); setDraft(next.values); setError(''); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('Could not load')); }
  }, [layer]);
  useEffect(() => { void load(); }, [load]);
  const invalid = useMemo(() => (view ? LIMITS.some((def) => { const own = read(draft, def.path); return own !== undefined && Number(own) > Number(read(view.parent, def.path)); }) : false), [draft, view]);

  if (!view) return error ? <Problem text={error} onRetry={load} /> : <Loading />;
  const save = async () => {
    setSaving(true); setError(''); setLoosened([]); setSaved(false);
    try { const next = await saveGuardrails(layer, draft); setView(next); setDraft(next.values); setSaved(true); window.setTimeout(() => setSaved(false), 2500); }
    catch (problem) {
      if (problem instanceof GuardrailLooseningError) { setError(problem.message); setLoosened(problem.loosened); }
      else setError(problem instanceof Error ? problem.message : t('Could not save'));
    } finally { setSaving(false); }
  };
  const labelOf = (path: string) => {
    const [head, tail] = path.split('.') as [string, string | undefined];
    if (head === 'categories' && tail) return t(CATEGORY_LABEL[tail] ?? tail);
    if (head === 'pii' && tail) return t(PII_LABEL[tail] ?? tail);
    const def = [...SWITCHES, ...CHECKS, ...LIMITS].find((item) => item.path === path);
    return def ? t(def.label) : path;
  };
  const rowProps = { view, draft, onChange: setDraft };
  // What this layer can still set stands open; what is fixed above it goes to one closed line.
  const topics = view.fields.categories.map((category) => ({ path: `categories.${category}`, label: CATEGORY_LABEL[category] ?? category }));
  const personal = view.fields.pii.map((type) => ({ path: `pii.${type}`, label: PII_LABEL[type] ?? type }));
  const open = (def: FieldDef) => !lockedAbove(view, def.path);
  const fixed = [...SWITCHES, ...CHECKS, ...topics, ...personal].filter((def) => !open(def));
  return <div className="space-y-4" data-testid={`guardrails-${layer}`}>
    <div>
      <h3 className="text-[14px] font-semibold">{layer === 'product' ? t('ORKIVA Vision settings') : tf('Settings for {name}', { name: view.organizationName ?? t('your organisation') })}</h3>
      <p className="mt-0.5 text-[14px] text-muted-foreground">{layer === 'product' ? t('For everyone on ORKIVA Vision. Companies and people can only make them stricter.') : t('For everyone in your company. You can only make them stricter.')}</p>
      {view.updatedBy && view.updatedAt && <p className="mt-0.5 text-[13px] text-muted-foreground">{tf('Last changed by {name}, {when}', { name: view.updatedBy.name, when: formatDateTime(siteLang(), view.updatedAt, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>}
    </div>
    <Group title="AI use">{SWITCHES.filter(open).map((def) => <BooleanRow key={def.path} def={def} {...rowProps} />)}</Group>
    <Group title="What people type">{CHECKS.filter(open).map((def) => <LevelRow key={def.path} def={def} {...rowProps} />)}</Group>
    <Group title="Topics">{topics.filter(open).map((def) => <LevelRow key={def.path} def={def} {...rowProps} />)}</Group>
    <Group title="Personal details removed before the AI sees them">{personal.filter(open).map((def) => <BooleanRow key={def.path} def={def} {...rowProps} />)}</Group>
    <Group title="Limits">{LIMITS.map((def) => <LimitRow key={def.path} def={def} {...rowProps} />)}</Group>
    <Group title="Your own blocked topics and words">
      <ListRow {...rowProps} path="blockedTopics" label="Blocked topics" help="One per line, such as a competitor's name. A request that mentions one is blocked." />
      <ListRow {...rowProps} path="blockedTerms" label="Blocked words" help="One per line. A request or answer with one of these words is blocked." />
    </Group>
    <AlwaysOn view={view} defs={fixed} />
    {error && <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-[14px] text-destructive" data-testid={`guardrails-${layer}-error`}>
      <div>{error}</div>
      {loosened.length > 0 && <ul className="mt-1 list-disc ps-5 text-[13px]">{loosened.map((path) => <li key={path}>{labelOf(path)}</li>)}</ul>}
    </div>}
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={primary} disabled={saving || invalid} onClick={() => void save()} data-testid={`guardrails-${layer}-save`}>
        {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {t('Saving…')}</> : t('Save safety settings')}
      </button>
      <button type="button" className={quiet} disabled={saving} onClick={() => { setDraft(view.values); setError(''); setLoosened([]); }}>{t('Undo changes')}</button>
      {saved && <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300" role="status">{t('Saved')}</span>}
    </div>
  </div>;
}

// ---------------------------------------------------------------- blocked requests

function kindOfEntry(entry: BlockedRequest): string {
  const names = entry.categories
    .filter((name) => name !== 'category' && name !== 'pii' && name !== entry.code)
    .map((name) => (CATEGORY_LABEL[name] ? t(CATEGORY_LABEL[name]!) : CODE_LABEL[name] ? t(CODE_LABEL[name]!) : PII_LABEL[name] ? t(PII_LABEL[name]!) : name));
  const code = entry.code && entry.code !== 'blocked' && CODE_LABEL[entry.code] ? t(CODE_LABEL[entry.code]!) : null;
  return [...new Set([code, ...names].filter((name): name is string => Boolean(name)))].join(', ') || t('Other');
}

export function BlockedRequests({ testId = 'guardrails-blocked' }: { testId?: string }) {
  const [entries, setEntries] = useState<BlockedRequest[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setEntries((await getBlockedRequests()).entries); setError(''); } catch (problem) { setError(problem instanceof Error ? problem.message : t('Could not load')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const lang = siteLang();
  return <div className="space-y-3" data-testid={testId}>
    <p className="text-[15px] text-muted-foreground">{t('What kind of thing was found, never what was written.')}</p>
    {error ? <Problem text={error} onRetry={load} /> : !entries ? <Loading /> : !entries.length ? <p className="text-[15px] text-muted-foreground">{t('Nothing blocked yet.')}</p> :
      <div className="overflow-x-auto">
        <table className="stack-table w-full min-w-[520px] text-start text-[15px]">
          <thead><tr className="border-b border-border text-muted-foreground">
            <th scope="col" className="py-2 pe-3 text-start font-medium">{t('Time')}</th>
            <th scope="col" className="py-2 pe-3 text-start font-medium">{t('Feature')}</th>
            <th scope="col" className="py-2 pe-3 text-start font-medium">{t('What kind of thing')}</th>
            <th scope="col" className="py-2 text-start font-medium">{t('Action')}</th>
          </tr></thead>
          <tbody className="divide-y divide-border">{entries.map((entry) => <tr key={entry.id} data-testid={`guardrails-blocked-${entry.id}`}>
            <td className="py-2 pe-3 font-medium tabular-nums md:whitespace-nowrap md:font-normal">{formatDateTime(lang, entry.at, { dateStyle: 'medium', timeStyle: 'short' })}</td>
            <td data-label={t('Feature')} className="py-2 pe-3">{entry.feature ? t(FEATURE_LABEL[entry.feature] ?? 'AI feature') : t('AI feature')}{entry.direction === 'output' ? ` · ${t("AI's answer")}` : ''}</td>
            <td data-label={t('What kind of thing')} className="py-2 pe-3">{kindOfEntry(entry)}</td>
            <td data-label={t('Action')} className="py-2"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[13px] font-medium ${entry.action === 'block' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{entry.action === 'block' ? t('Blocked') : t('Recorded')}</span></td>
          </tr>)}</tbody>
        </table>
      </div>}
  </div>;
}

// ---------------------------------------------------------------- the section

/**
 * The admin part: shows only what the signed-in person may change, and nothing
 * at all for someone who is neither on the ORKIVA Vision team nor an organisation admin.
 */
export function GuardrailsSection({ testId = 'guardrails-section', titled }: { testId?: string; /** The page's own title already says it. */ titled?: boolean }) {
  const [me, setMe] = useState<LayerView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setMe(await getGuardrails('me')); setError(''); } catch (problem) { setError(problem instanceof Error ? problem.message : t('Could not load')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const access = me?.access;
  const mine = Boolean(access?.product || access?.company);
  if (!me && !error) return <Loading />;
  if (!error && !mine) return null;
  return <section id="safety" className={`${card} scroll-mt-20 space-y-4`} data-testid={testId} aria-labelledby={`${testId}-title`}>
    <h2 id={`${testId}-title`} className={titled ? 'sr-only' : h2Class}>{t('AI rules')}</h2>
    {error ? <Problem text={error} onRetry={load} /> : <>
      {access?.product && <LayerEditor layer="product" />}
      {access?.company && <LayerEditor layer="company" />}
      {access?.log && <Fold className="border-t border-border" title={t('Blocked requests')}><BlockedRequests /></Fold>}
    </>}
  </section>;
}

/** What each switch turns on. A switch whose rules are already fixed for everyone changes nothing, so it isn't offered. */
const SWITCH_SETS: Record<string, string[]> = {
  aiOff: ['aiAllowed'], noOutsideAi: ['externalModels'], cleanLanguage: ['categories.profanity', 'categories.harassment'], safeMode: ['categories.sexual', 'categories.drugs', 'categories.gambling'],
};

/**
 * The AI part of Settings: the switches each person sets for themselves, which only ever make things stricter, and a
 * way to the rules for everyone else. `rulesHref` is the ORKIVA team's own page; `onRules` opens a company's rules here,
 * and that row shows only to the people who set them.
 */
export function AiSettings({ testId = 'guardrail-switches', rulesHref, onRules }: { testId?: string; rulesHref?: string; onRules?: () => void }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<LayerView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [saved, setSaved] = useState('');
  const load = useCallback(async () => {
    try { setView(await getGuardrails('me')); setError(''); } catch (problem) { setError(problem instanceof Error ? problem.message : t('Could not load')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const lang = siteLang();
  const flip = async (id: string, on: boolean) => {
    if (!view) return;
    setBusy(id); setError(''); setSaved('');
    try { setView(await saveMySwitches({ ...(view.switches ?? {}), [id]: on })); setSaved(id); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('Could not save')); }
    finally { setBusy(''); }
  };
  const nameOf = (item: { label: { en: string; ar: string } }) => (lang === 'ar' ? item.label.ar : item.label.en);
  const all = view?.switchDefinitions ?? [];
  const settled = (id: string) => Boolean(view && SWITCH_SETS[id]?.every((path) => lockedAbove(view, path)));
  const already = all.filter((item) => settled(item.id));
  const offered = all.filter((item) => !settled(item.id));
  const on = offered.filter((item) => view?.switches?.[item.id] === true).map(nameOf);
  const setsRules = Boolean(view?.access?.product || view?.access?.company);
  return <Section title={t('AI')} testId={testId}>
    {error && !open && <Problem text={error} onRetry={load} />}
    <Rows label={t('AI')}>
      <Row testId="setting-ai" opens="dialog" onClick={() => setOpen(true)} lead={<Tile kind={{ icon: Bot, color: '#6941d9' }} />} title={t('AI safety for you')} line={!view ? undefined : on.length ? on.join(lang === 'ar' ? '، ' : ', ') : t('Nothing extra switched on')} />
      {rulesHref ? <Row href={rulesHref} testId="setting-ai-rules" lead={<Tile kind={{ icon: ShieldCheck, color: '#3730a3' }} />} title={t('AI rules for everyone')} line={t('In Admin, AI guardrails')} />
        : onRules && setsRules && <Row onClick={onRules} testId="setting-ai-rules" lead={<Tile kind={{ icon: ShieldCheck, color: '#3730a3' }} />} title={t('AI rules')} line={t('For everyone in your company')} />}
    </Rows>
    {open && <Sheet title={t('AI safety for you')} onClose={() => setOpen(false)} testId="sheet-ai">
      {error && <Problem text={error} onRetry={load} />}
      {!view ? (error ? null : <Loading />) : <div>
        <div className="divide-y divide-border">{offered.map((item) => <div key={item.id} className="flex min-h-[56px] items-center justify-between gap-4 py-3">
          <span className="text-[16px]">{nameOf(item)}</span>
          <span className="flex shrink-0 items-center gap-3">{saved === item.id && <span role="status" className="text-[14px] font-medium text-emerald-700 dark:text-emerald-300">{t('Saved')}</span>}<Toggle on={view.switches?.[item.id] === true} disabled={busy !== ''} label={nameOf(item)} onChange={(next) => void flip(item.id, next)} testId={`guardrail-switch-${item.id}`} /></span>
        </div>)}</div>
        {already.length > 0 && <Fold className={offered.length ? 'border-t border-border' : ''} testId="switches-always-on" title={<span className="flex items-center gap-2"><Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden /> {tf('Always on ({n})', { n: already.length })}</span>}>
          <ul className="divide-y divide-border">{already.map((item) => <li key={item.id} className="py-2.5 text-[16px]">{nameOf(item)}</li>)}</ul>
        </Fold>}
      </div>}
    </Sheet>}
  </Section>;
}
