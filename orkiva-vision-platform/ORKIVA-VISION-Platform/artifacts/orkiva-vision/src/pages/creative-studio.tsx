import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Eye, ImagePlus, Monitor, PencilLine, ShieldCheck, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { AdWords, AdCheckWords, AdReadability } from '@/components/ai/creative-copilot';
import { handAd } from '@/lib/ad-handoff';
import { AD_COLOURS, AD_SIZES, adFile, drawAd, type AdSizeId } from '@/lib/ad-maker';
import { loadImage } from '@/lib/ad-resize';
import { t, tf } from '@/lib/site-lang';
import { Over } from '@/components/booking/over';
import { ChosenRow, MainAction, mainButton, Row, Rows, Sheet, Tile } from '@/components/rows';
import { THINGS, type Kind } from '@/lib/kinds';
import { field, h2Class, label, Page, Problem, quiet } from '@/components/app-ui';

/**
 * Ad maker: type a few words and watch the ad, then take it into a booking or download it. Its size and background
 * fold into one row, and the three helpers (write the words, reading distance, the ad rules) each open on their own.
 * Nothing is sent anywhere until the booking is sent.
 */
type Tab = 'make' | 'write' | 'read' | 'check';
const HELPERS: Array<{ id: Exclude<Tab, 'make'>; name: string; line: string; kind: Kind }> = [
  { id: 'write', name: 'Write the words', line: 'Four versions in English and Arabic', kind: { icon: PencilLine, color: THINGS.ad.color } },
  { id: 'read', name: 'Readable from far?', line: 'See if people can read it as they pass', kind: { icon: Eye, color: THINGS.bill.color } },
  { id: 'check', name: 'Check the words', line: 'Against the ad rules, before you book', kind: { icon: ShieldCheck, color: THINGS.permit.color } },
];

export function AdMakerPage() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>('make');
  const [look, setLook] = useState(false);
  const [sizeId, setSizeId] = useState<AdSizeId>('landscape');
  const [background, setBackground] = useState(AD_COLOURS[0]!);
  const [picture, setPicture] = useState<{ img: HTMLImageElement; name: string } | null>(null);
  const [english, setEnglish] = useState('');
  const [arabic, setArabic] = useState('');
  const [small, setSmall] = useState('');
  const [problem, setProblem] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = AD_SIZES.find((item) => item.id === sizeId)!;
  const ready = Boolean(english.trim() || arabic.trim() || picture);
  const words = useMemo(() => [arabic, english, small].map((line) => line.trim()).filter(Boolean), [arabic, english, small]);

  useEffect(() => {
    if (tab !== 'make' || !canvas.current) return;
    try { drawAd(canvas.current, { width: size.width, height: size.height, background, picture: picture?.img ?? null, english, arabic, small }); setProblem(''); }
    catch (error) { setProblem(error instanceof Error ? t(error.message) : t('The picture could not be drawn')); }
  }, [tab, size, background, picture, english, arabic, small]);

  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setProblem(t('Use a PNG, JPEG or WebP picture.')); return; }
    const url = URL.createObjectURL(file);
    try { setPicture({ img: await loadImage(url), name: file.name }); } catch { setProblem(t('The picture could not be read')); } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1_000); }
  };
  const finish = () => {
    if (!canvas.current) return null;
    try { return adFile(canvas.current); } catch { setProblem(t('The picture could not be drawn')); return null; }
  };
  const download = () => {
    const file = finish();
    if (!file) return;
    const link = document.createElement('a');
    link.href = file.dataUrl; link.download = `orkiva-${size.width}x${size.height}-${file.name}`; link.click();
  };
  const book = () => {
    const file = finish();
    if (!file) return;
    handAd({ name: file.name, dataUrl: file.dataUrl, title: (english || arabic || picture?.name.replace(/\.[^.]+$/, '') || '').trim().slice(0, 120), copy: words.join('. ') });
    navigate('/send-ad');
  };

  const helper = HELPERS.find((item) => item.id === tab);
  const open = (next: Tab) => { setTab(next); window.requestAnimationFrame(() => window.scrollTo({ top: 0 })); };

  return <Page testId="ad-maker" title={helper ? t(helper.name) : t('Ad maker')}>
    {helper && <button type="button" className="!mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-medium text-muted-foreground hover:text-foreground" onClick={() => open('make')} data-testid="button-ad-maker-make"><ArrowLeft size={18} className="rtl:rotate-180" aria-hidden /> {t('Back to your ad')}</button>}
    {tab === 'make' && <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      {/* The ad itself comes first, and on a phone stays in view above the words while they are typed. */}
      <div className="relative flex justify-center rounded-xl border border-border bg-muted p-3 max-lg:sticky max-lg:top-[calc(60px+env(safe-area-inset-top))] max-lg:z-10 lg:col-start-2 lg:row-start-1 lg:p-6">
        <canvas ref={canvas} role="img" aria-label={words.length ? tf('Your ad: {words}', { words: words.join(', ') }) : t('Your ad, with no words yet')} className="max-h-[26dvh] max-w-full rounded-md lg:max-h-[420px]" style={{ aspectRatio: `${size.width} / ${size.height}` }} data-testid="ad-preview" />
        {/* Before anything is typed the preview says what it is, so it isn't just an empty colour. */}
        {!words.length && !picture && <span className="pointer-events-none absolute inset-0 grid place-items-center px-8 text-center text-[17px] font-medium text-white/80" aria-hidden>{t('Type below and your ad shows here')}</span>}
      </div>
      <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <label className="block"><span className={label}>{t('Arabic words')}</span><input className={field} dir="rtl" lang="ar" maxLength={80} value={arabic} onChange={(event) => setArabic(event.target.value)} placeholder="تخفيضات الشتاء" data-testid="input-ad-arabic" /></label>
        <label className="block"><span className={label}>{t('English words')}</span><input className={field} dir="ltr" lang="en" maxLength={80} value={english} onChange={(event) => setEnglish(event.target.value)} placeholder="Winter sale" data-testid="input-ad-english" /></label>
        <label className="block"><span className={label}>{t('Small line (if you want one)')}</span><input className={field} dir="auto" maxLength={100} value={small} onChange={(event) => setSmall(event.target.value)} data-testid="input-ad-small" /></label>
        <p className="text-[14px] leading-5 text-muted-foreground">{t('People pass a screen in a few seconds. Seven words or fewer read best.')}</p>
        <ChosenRow kind={THINGS.screen} testId="button-ad-look" title={t('Size and background')} line={<><span>{t(size.name)}</span> · <span dir="ltr">{size.width} × {size.height}</span> · {picture ? <bdi>{picture.name}</bdi> : t('Plain colour')}</>} onChange={() => setLook(true)} />
        {!look && <Problem text={problem} />}
      </div>
      <div className="max-lg:contents lg:col-start-2 lg:row-start-2 lg:space-y-4">
        <MainAction><button type="button" className={mainButton} disabled={!ready} onClick={book} data-testid="button-ad-book"><Monitor size={18} aria-hidden /> {t('Use in a booking')}</button></MainAction>
        <button type="button" className={`${quiet} max-sm:w-full sm:self-start`} disabled={!ready} onClick={download} data-testid="button-ad-download"><Download size={18} aria-hidden /> {t('Download')}</button>
        <p className="text-[14px] leading-5 text-muted-foreground">{ready ? t('Every ad is checked and approved before it plays on a screen.') : t('Add some words or a picture first.')}</p>
      </div>
    </div>}
    {tab === 'make' && <section className="space-y-3"><h2 className={h2Class}>{t('Help with your ad')}</h2>
      <Rows>{HELPERS.map((item) => <Row key={item.id} testId={`button-ad-maker-${item.id}`} onClick={() => open(item.id)} lead={<Tile kind={item.kind} />} title={t(item.name)} line={t(item.line)} />)}</Rows></section>}
    {look && <Over><Sheet title={t('Size and background')} onClose={() => setLook(false)} testId="ad-look" footer={<button type="button" className={`${mainButton} sm:!w-full`} onClick={() => setLook(false)}>{t('Done')}</button>}>
      <fieldset>
        <legend className={label}>{t('Size')}</legend>
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">{AD_SIZES.map((item) => <button key={item.id} type="button" aria-pressed={sizeId === item.id} data-testid={`button-ad-size-${item.id}`} onClick={() => setSizeId(item.id)}
          className={`flex min-h-[60px] min-w-0 items-center gap-3 rounded-xl border p-3 text-start text-[15px] font-semibold min-[360px]:flex-col min-[360px]:text-center ${sizeId === item.id ? 'border-accent bg-accent/10 ring-1 ring-accent' : 'border-border hover:bg-muted/60'}`}>
          {/* The shape itself, drawn small. */}
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center"><span className="rounded-[3px] border-2 border-current" style={{ aspectRatio: `${item.width} / ${item.height}`, ...(item.width >= item.height ? { width: item.width === item.height ? '30px' : '38px' } : { height: '38px' }) }} /></span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{t(item.name)}<span dir="ltr" className="block text-[13px] font-normal text-muted-foreground">{item.width} × {item.height}</span></span></button>)}</div>
      </fieldset>
      <fieldset>
        <legend className={label}>{t('Background')}</legend>
        <div className="flex flex-wrap items-center gap-2">
          {AD_COLOURS.map((colour) => <button key={colour} type="button" aria-label={tf('Background colour {colour}', { colour })} aria-pressed={!picture && background === colour} onClick={() => { setPicture(null); setBackground(colour); }}
            className={`h-11 w-11 rounded-lg border-2 ${!picture && background === colour ? 'border-accent ring-2 ring-accent' : 'border-border'}`} style={{ background: colour }} />)}
          <input type="color" aria-label={t('Another colour')} title={t('Another colour')} value={background} onChange={(event) => { setPicture(null); setBackground(event.target.value.toUpperCase()); }} className="h-11 w-14 cursor-pointer rounded-lg border border-border bg-card p-1" />
        </div>
        {picture ? <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-muted/60 ps-4 text-[15px]"><span className="min-w-0 truncate"><bdi>{picture.name}</bdi></span>
          <button type="button" className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-3 text-muted-foreground hover:text-foreground" onClick={() => setPicture(null)}><X size={16} aria-hidden /> {t('Remove')}</button></div>
          : <label className={`${quiet} mt-3 cursor-pointer focus-within:ring-2 focus-within:ring-ring max-sm:w-full`}><ImagePlus size={18} aria-hidden /> {t('Use your own picture')}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" data-testid="input-ad-picture" onChange={(event) => { void choosePicture(event.target.files?.[0]); event.target.value = ''; }} /></label>}
      </fieldset>
      <Problem text={problem} />
    </Sheet></Over>}
    {tab === 'write' && <AdWords onUse={(variant) => { if (variant.language === 'ar') setArabic(variant.headline.slice(0, 80)); else setEnglish(variant.headline.slice(0, 80)); if (variant.supportingText) setSmall(variant.supportingText.slice(0, 100)); open('make'); }} />}
    {tab === 'read' && <AdReadability headline={english || arabic} supporting={small} background={background} />}
    {tab === 'check' && <AdCheckWords headline={english || arabic} supporting={[english ? arabic : '', small].filter((line) => line.trim()).join('. ')} />}
  </Page>;
}
