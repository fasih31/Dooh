import { useState } from 'react';
import { CheckCircle2, CircleAlert, FileSearch, ImagePlus, Loader2, MonitorCheck, PenLine, XCircle } from 'lucide-react';
import { checkContent, checkLegibility, draftCreativeVariants, fileToImagePayload, type ContentCheckResponse, type CreativeVariant, type ImagePayload, type LegibilityResult, type AiTrace } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from './ai-trace-badge';
import { t, tf } from '@/lib/site-lang';
import { placeName } from '@/lib/place-names';

const cn = (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' ');
const label = 'mb-1.5 block text-[12px] text-muted-foreground';
const panel = 'rounded-xl border border-card-border bg-card p-5 shadow-sm';

type Tab = 'write' | 'screens' | 'content';

/** Feature 2 (screen-ready creative) and feature 3 (content and permit pre-check), inside Creative Studio. */
export function CreativeCopilot() {
  const [tab, setTab] = useState<Tab>('write');
  const [headline, setHeadline] = useState('Fresh coffee, two minutes away');
  const [supporting, setSupporting] = useState('');
  return <div className="space-y-5" data-testid="creative-copilot">
    <div className="flex flex-wrap gap-2">
      {([['write', 'Write variants', PenLine], ['screens', 'Check on screens', MonitorCheck], ['content', 'Pre-check content', FileSearch]] as const).map(([id, text, Icon]) =>
        <button key={id} onClick={() => setTab(id)} className={cn('inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-semibold', tab === id ? 'bg-primary text-primary-foreground' : 'border border-border bg-card')}><Icon size={13} />{t(text)}</button>)}
    </div>
    {tab === 'write' && <WriteVariants onUse={(variant) => { setHeadline(variant.headline); setSupporting(variant.supportingText); setTab('screens'); }} />}
    {tab === 'screens' && <ScreenCheck headline={headline} setHeadline={setHeadline} supporting={supporting} setSupporting={setSupporting} />}
    {tab === 'content' && <ContentCheck headline={headline} setHeadline={setHeadline} supporting={supporting} />}
  </div>;
}

function WriteVariants({ onUse }: { onUse: (variant: CreativeVariant) => void }) {
  const [product, setProduct] = useState('Harbor Coffee, new Marina branch');
  const [offer, setOffer] = useState('');
  const [tone, setTone] = useState('Warm and simple');
  const [arabic, setArabic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ variants: CreativeVariant[]; ai: AiTrace; note: string } | null>(null);
  const run = async () => {
    setBusy(true); setError('');
    try { setResult(await draftCreativeVariants({ product, offer, tone, languages: arabic ? ['en', 'ar'] : ['en'], count: 4 })); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('Variants could not be drafted')); }
    finally { setBusy(false); }
  };
  return <section className={panel}>
    <div className="grid gap-4 md:grid-cols-3">
      <div><label className={label}>{t('Product or brand')}</label><input value={product} onChange={(event) => setProduct(event.target.value)} className="field" dir="auto" /></div>
      <div><label className={label}>{t('Offer, if any')}</label><input value={offer} onChange={(event) => setOffer(event.target.value)} className="field" dir="auto" placeholder={t("Leave empty if none")} /></div>
      <div><label className={label}>{t('Tone')}</label><input value={tone} onChange={(event) => setTone(event.target.value)} className="field" /></div>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={arabic} onChange={(event) => setArabic(event.target.checked)} />{t('Include Arabic')}</label>
      <button onClick={() => void run()} disabled={busy || product.trim().length < 2} data-testid="button-draft-variants" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />}{t('Draft variants')}</button>
    </div>
    <ErrorNote message={error} />
    {result && <div className="mt-5 space-y-3">
      <div className="flex items-center justify-between"><p className="text-[13px] text-muted-foreground">{result.note}</p><AiTraceBadge trace={result.ai} /></div>
      <div className="grid gap-3 md:grid-cols-2">{result.variants.map((variant) => <div key={variant.id} className="rounded-lg border border-border p-4" dir={variant.language === 'ar' ? 'rtl' : 'ltr'}>
        <div className="text-[16px] font-semibold leading-6">{variant.headline || t('(headline to write)')}</div>
        {variant.supportingText && <div className="mt-1 text-[12px]">{variant.supportingText}</div>}
        {variant.callToAction && <div className="mt-2 text-[13px] font-semibold text-primary">{variant.callToAction}</div>}
        <div className="mt-3 text-[13px] text-muted-foreground" dir="ltr">{tf('{n} words', { n: variant.words })} · {variant.venueFit} · {variant.rationale}</div>
        {variant.contentFlags.length > 0 && <div className="mt-2 space-y-1" dir="ltr">{variant.contentFlags.map((flag) => <div key={flag.ruleId} className="flex gap-1.5 text-[13px] text-amber-700 dark:text-amber-300"><CircleAlert size={12} className="mt-0.5 shrink-0" />{flag.title}: {flag.fix}</div>)}</div>}
        {variant.headline && <button onClick={() => onUse(variant)} className="mt-3 text-[13px] font-semibold text-primary" dir="auto">{t('Check this on screens →')}</button>}
      </div>)}</div>
    </div>}
  </section>;
}

function ScreenCheck({ headline, setHeadline, supporting, setSupporting }: { headline: string; setHeadline: (value: string) => void; supporting: string; setSupporting: (value: string) => void }) {
  const [size, setSize] = useState(12);
  const [textColour, setTextColour] = useState('#FFFFFF');
  const [backgroundColour, setBackgroundColour] = useState('#0B3D2E');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<LegibilityResult[]>([]);
  // Said out loud when there is no screen to check against, so an empty answer isn't taken for a pass.
  const [nothing, setNothing] = useState('');
  const run = async () => {
    setBusy(true); setError('');
    try { const answer = await checkLegibility({ headline, supportingText: supporting, headlineSizePercent: size, textColour, backgroundColour }); setResults(answer.results); setNothing(answer.results.length ? '' : answer.message ?? t('No screens are listed yet, so there is nothing to check against.')); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The check could not run')); }
    finally { setBusy(false); }
  };
  return <section className={panel}>
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-4">
        <div><label className={label}>{t('Headline')}</label><input value={headline} onChange={(event) => setHeadline(event.target.value)} className="field" dir="auto" /></div>
        <div><label className={label}>{t('Supporting text')}</label><input value={supporting} onChange={(event) => setSupporting(event.target.value)} className="field" dir="auto" /></div>
        <div><label className={label}>{tf('Headline height: {size}% of the screen', { size })}</label><input type="range" min={3} max={30} value={size} onChange={(event) => setSize(Number(event.target.value))} className="w-full" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label}>{t('Text colour')}</label><input type="color" value={textColour} onChange={(event) => setTextColour(event.target.value.toUpperCase())} className="h-9 w-full rounded border border-border" /></div>
          <div><label className={label}>{t('Background')}</label><input type="color" value={backgroundColour} onChange={(event) => setBackgroundColour(event.target.value.toUpperCase())} className="h-9 w-full rounded border border-border" /></div>
        </div>
        <button onClick={() => void run()} disabled={busy || !headline.trim()} data-testid="button-check-legibility" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />}{t('Check on screens')}</button>
        <ErrorNote message={error} />
      </div>
      <div>
        <div className={label}>{t('Preview, landscape and portrait')}</div>
        <div className="flex items-start gap-3">
          <Preview width={240} height={135} headline={headline} supporting={supporting} size={size} text={textColour} background={backgroundColour} />
          <Preview width={90} height={160} headline={headline} supporting={supporting} size={size} text={textColour} background={backgroundColour} />
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">{t('The dashed line marks a 5% safe margin that some screens crop.')}</p>
      </div>
    </div>
    {nothing && <p className="mt-5 rounded-lg border border-border p-3 text-[14px] text-muted-foreground" role="status" data-testid="legibility-none">{nothing}</p>}
    {results.length > 0 && <div className="mt-5 space-y-2">{results.map((result) => <div key={result.screenId} className="rounded-lg border border-border p-3">
      <div className="flex items-center justify-between"><div className="text-[12px] font-semibold">{placeName(result.screenName)}</div><div className={cn(' text-[12px] font-semibold', result.score >= 80 ? 'text-emerald-600' : result.score >= 60 ? 'text-amber-600' : 'text-destructive')}>{result.score}/100</div></div>
      <div className="mt-2 grid gap-1 md:grid-cols-2">{result.checks.map((check) => <div key={check.id} className="flex gap-1.5 text-[13px]">{check.status === 'pass' ? <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-emerald-600" /> : check.status === 'warn' ? <CircleAlert size={12} className="mt-0.5 shrink-0 text-amber-600" /> : <XCircle size={12} className="mt-0.5 shrink-0 text-destructive" />}<span><b>{check.label}:</b> {check.detail}</span></div>)}</div>
      <div className="mt-2 text-[12px] text-muted-foreground">{tf("Assumes people read from about {distance} m for about {seconds} seconds. The screen's passport replaces these once measured.", { distance: result.assumptions.viewingDistanceM, seconds: result.assumptions.dwellSeconds })}</div>
    </div>)}</div>}
  </section>;
}

function Preview({ width, height, headline, supporting, size, text, background }: { width: number; height: number; headline: string; supporting: string; size: number; text: string; background: string }) {
  return <div style={{ width, height, background, color: text }} className="relative flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-md p-2 text-center" dir="auto">
    <div className="pointer-events-none absolute inset-[5%] rounded border border-dashed border-border" />
    <div style={{ fontSize: Math.max(6, (height * size) / 100), lineHeight: 1.05 }} className="font-semibold">{headline}</div>
    {supporting && <div style={{ fontSize: Math.max(5, (height * size) / 220) }} className="mt-1 opacity-90">{supporting}</div>}
  </div>;
}

function ContentCheck({ headline, setHeadline, supporting }: { headline: string; setHeadline: (value: string) => void; supporting: string }) {
  const [body, setBody] = useState(supporting);
  const [category, setCategory] = useState('Food and drink');
  const [advertiser, setAdvertiser] = useState('');
  const [flightStart, setFlightStart] = useState('');
  const [flightEnd, setFlightEnd] = useState('');
  const [image, setImage] = useState<ImagePayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ContentCheckResponse | null>(null);
  const chooseImage = async (file: File | undefined) => {
    if (!file) return;
    try { setImage(await fileToImagePayload(file)); } catch (problem) { setError(problem instanceof Error ? problem.message : t('The image could not be read')); }
  };
  const run = async () => {
    setBusy(true); setError('');
    try { setResult(await checkContent({ headline, body, advertiserCategory: category, advertiser: advertiser || undefined, flightStart: flightStart || undefined, flightEnd: flightEnd || undefined, image: image ?? undefined })); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The pre-check could not run')); }
    finally { setBusy(false); }
  };
  const tone = result?.verdict === 'clear' ? 'border-emerald-500/25 bg-emerald-500/10' : result?.verdict === 'needs_changes' ? 'border-amber-500/25 bg-amber-500/10' : 'border-destructive/25 bg-destructive/10';
  return <section className={panel}>
    <div className="grid gap-4 md:grid-cols-2">
      <div><label className={label}>{t('Headline')}</label><input value={headline} onChange={(event) => setHeadline(event.target.value)} className="field" dir="auto" /></div>
      <div><label className={label}>{t('Other text on the ad')}</label><input value={body} onChange={(event) => setBody(event.target.value)} className="field" dir="auto" /></div>
      <div><label className={label}>{t('Advertiser category')}</label><input value={category} onChange={(event) => setCategory(event.target.value)} className="field" /></div>
      <div><label className={label}>{t('Advertiser name, for the permit pack')}</label><input value={advertiser} onChange={(event) => setAdvertiser(event.target.value)} className="field" /></div>
      <div><label className={label}>{t('Flight start')}</label><input type="date" value={flightStart} onChange={(event) => setFlightStart(event.target.value)} className="field" /></div>
      <div><label className={label}>{t('Flight end')}</label><input type="date" value={flightEnd} onChange={(event) => setFlightEnd(event.target.value)} className="field" /></div>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px] font-semibold"><ImagePlus size={13} />{image ? t('Artwork added') : t('Add the artwork (optional)')}<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => void chooseImage(event.target.files?.[0])} /></label>
      <button onClick={() => void run()} disabled={busy || !headline.trim()} data-testid="button-content-precheck" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />}{t('Run pre-check')}</button>
    </div>
    <ErrorNote message={error} />
    {result && <div className="mt-5 space-y-4">
      <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3', tone)}><div className="text-[12px] font-semibold">{result.summary}</div><AiTraceBadge trace={result.ai} /></div>
      {result.imageText && <p className="text-[13px] text-muted-foreground">{t('Text read from the artwork:')} <span dir="auto">{result.imageText}</span></p>}
      <div className="space-y-2">{result.findings.map((finding) => <div key={finding.ruleId} className="rounded-lg border border-border p-3 text-[13px]">
        <div className="flex items-center justify-between gap-2"><b>{finding.title}</b><span className={cn('rounded-full px-2 py-0.5 text-[12px]', finding.severity === 'high' ? 'bg-destructive/15 text-destructive' : finding.severity === 'medium' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-secondary text-muted-foreground')}>{t(finding.severity)}</span></div>
        <div className="mt-1 text-muted-foreground">{finding.detail}</div>
        {finding.matched.length > 0 && <div className="mt-1 text-[13px]" dir="auto">{tf('Found: {items}', { items: finding.matched.join(', ') })}</div>}
        <div className="mt-1 font-semibold text-primary">{finding.fix}</div>
      </div>)}</div>
      <div className="rounded-lg border border-border bg-secondary/35 p-4 text-[13px]"><div className="font-semibold">{t('Permit pack checklist')}</div><ul className="mt-2 list-disc space-y-1 ps-5">{result.permitPack.items.map((item) => <li key={item}>{item}</li>)}</ul><p className="mt-2 text-[13px] text-muted-foreground">{result.permitPack.submittedBy}</p></div>
      <p className="text-[13px] text-muted-foreground">{result.disclaimer} {tf('Rule pack {pack}.', { pack: result.rulePack })}</p>
    </div>}
  </section>;
}
