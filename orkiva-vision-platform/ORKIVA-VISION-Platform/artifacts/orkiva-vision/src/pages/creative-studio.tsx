import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, Send, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { AdWords, AdCheckWords, AdReadability } from '@/components/ai/creative-copilot';
import { handAd } from '@/lib/ad-handoff';
import { AD_COLOURS, AD_SIZES, adFile, drawAd, type AdSizeId } from '@/lib/ad-maker';
import { loadImage } from '@/lib/ad-resize';
import { t, tf } from '@/lib/site-lang';
import { card, field, label, Page, primary, Problem, quiet } from '@/components/app-ui';

/**
 * Ad maker: pick a size, a background and a few words, see the ad, then download it or take it into a
 * booking. The same words can be written, checked for reading distance and checked against the ad rules.
 * Nothing is sent anywhere until the booking is sent.
 */
type Tab = 'make' | 'write' | 'read' | 'check';
const TABS: Array<[Tab, string]> = [['make', 'Make the ad'], ['write', 'Write the words'], ['read', 'Readable from far?'], ['check', 'Check the words']];

export function AdMakerPage() {
  const [, navigate] = useLocation();
  const [tab, setTab] = useState<Tab>('make');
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

  return <Page testId="ad-maker" title={t('Ad maker')} intro={t('Make a simple ad for a screen, then download it or use it in a booking.')}>
    <div role="group" aria-label={t('Ad maker')} className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} data-testid={`button-ad-maker-${id}`} onClick={() => setTab(id)}
        className={`min-h-[44px] rounded-lg px-4 text-[14px] font-medium ${tab === id ? 'bg-primary text-primary-foreground' : 'border border-border bg-card hover:bg-muted'}`}>{t(name)}</button>)}
    </div>

    {tab === 'make' && <section className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
      <div className={`${card} space-y-5`}>
        <fieldset>
          <legend className={label}>{t('Size')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">{AD_SIZES.map((item) => <button key={item.id} type="button" aria-pressed={sizeId === item.id} data-testid={`button-ad-size-${item.id}`} onClick={() => setSizeId(item.id)}
            className={`min-h-[44px] rounded-lg border px-3 py-2 text-start text-[14px] ${sizeId === item.id ? 'border-primary bg-primary/5 font-semibold' : 'border-border hover:bg-muted'}`}>{t(item.name)}<span dir="ltr" className="block text-[13px] font-normal text-muted-foreground">{item.width} × {item.height}</span></button>)}</div>
        </fieldset>
        <fieldset>
          <legend className={label}>{t('Background')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            {AD_COLOURS.map((colour) => <button key={colour} type="button" aria-label={tf('Background colour {colour}', { colour })} aria-pressed={!picture && background === colour} onClick={() => { setPicture(null); setBackground(colour); }}
              className={`h-11 w-11 rounded-lg border-2 ${!picture && background === colour ? 'border-primary ring-2 ring-ring' : 'border-border'}`} style={{ background: colour }} />)}
            <input type="color" aria-label={t('Another colour')} title={t('Another colour')} value={background} onChange={(event) => { setPicture(null); setBackground(event.target.value.toUpperCase()); }} className="h-11 w-14 cursor-pointer rounded-lg border border-border bg-card p-1" />
          </div>
          {picture ? <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-border px-3 text-[14px]"><span className="min-w-0 truncate"><bdi>{picture.name}</bdi></span>
            <button type="button" className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => setPicture(null)}><X size={14} /> {t('Remove')}</button></div>
            : <label className={`${quiet} mt-3 cursor-pointer focus-within:ring-2 focus-within:ring-ring`}><ImagePlus size={15} /> {t('Use your own picture')}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" data-testid="input-ad-picture" onChange={(event) => { void choosePicture(event.target.files?.[0]); event.target.value = ''; }} /></label>}
        </fieldset>
        <label className="block"><span className={label}>{t('Arabic words')}</span><input className={field} dir="rtl" lang="ar" maxLength={80} value={arabic} onChange={(event) => setArabic(event.target.value)} placeholder="تخفيضات الشتاء" data-testid="input-ad-arabic" /></label>
        <label className="block"><span className={label}>{t('English words')}</span><input className={field} dir="ltr" lang="en" maxLength={80} value={english} onChange={(event) => setEnglish(event.target.value)} placeholder="Winter sale" data-testid="input-ad-english" /></label>
        <label className="block"><span className={label}>{t('Small line (if you want one)')}</span><input className={field} dir="auto" maxLength={100} value={small} onChange={(event) => setSmall(event.target.value)} data-testid="input-ad-small" /></label>
        <p className="text-[13px] leading-5 text-muted-foreground">{t('People pass a screen in a few seconds. Seven words or fewer read best.')}</p>
      </div>
      {/* On a phone the ad stays in view above the words, and the buttons come after them. */}
      <div className="contents h-fit lg:sticky lg:top-20 lg:block lg:space-y-4 lg:rounded-xl lg:border lg:border-card-border lg:bg-card lg:p-6">
        <div className="order-first flex justify-center rounded-lg border border-border bg-muted p-3 max-lg:sticky max-lg:top-[calc(60px+env(safe-area-inset-top))] max-lg:z-10 lg:border-0">
          <canvas ref={canvas} role="img" aria-label={words.length ? tf('Your ad: {words}', { words: words.join(', ') }) : t('Your ad, with no words yet')} className="max-h-[26dvh] max-w-full rounded-md lg:max-h-[420px]" style={{ aspectRatio: `${size.width} / ${size.height}` }} data-testid="ad-preview" />
        </div>
        <div className="space-y-4">
        <Problem text={problem} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={!ready} onClick={book} data-testid="button-ad-book"><Send size={15} /> {t('Use in a booking')}</button>
          <button type="button" className={quiet} disabled={!ready} onClick={download} data-testid="button-ad-download"><Download size={15} /> {t('Download')}</button>
        </div>
        <p className="text-[13px] leading-5 text-muted-foreground">{ready ? t('Every ad is checked and approved before it plays on a screen.') : t('Add some words or a picture first.')}</p>
        </div>
      </div>
    </section>}
    {tab === 'write' && <AdWords onUse={(variant) => { if (variant.language === 'ar') setArabic(variant.headline.slice(0, 80)); else setEnglish(variant.headline.slice(0, 80)); if (variant.supportingText) setSmall(variant.supportingText.slice(0, 100)); setTab('make'); }} />}
    {tab === 'read' && <AdReadability headline={english || arabic} supporting={small} background={background} />}
    {tab === 'check' && <AdCheckWords headline={english || arabic} supporting={[english ? arabic : '', small].filter((line) => line.trim()).join('. ')} />}
  </Page>;
}
