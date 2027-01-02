import { useEffect, useRef, useState } from 'react';
import { ImageOff, Play } from 'lucide-react';
import { creativeBlobUrl } from '@/lib/market-client';
import { t } from '@/lib/site-lang';

/**
 * The ad's own picture. Ad files need the person's sign-in, so each is fetched and shown from memory, and a small
 * one in a list only when it is about to come into view. A video in a list shows a play sign instead of the whole file.
 */
function useAdFile(creativeId: string, wanted: boolean): { url: string; failed: boolean } {
  const [state, setState] = useState({ url: '', failed: false });
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true; let made = '';
    creativeBlobUrl(creativeId).then((url) => { made = url; if (live) setState({ url, failed: false }); else URL.revokeObjectURL(url); }).catch(() => { if (live) setState({ url: '', failed: true }); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [creativeId, wanted]);
  return state;
}

/** 64 by 48 in a list, like every row's picture. The title beside it says what it is, so it is hidden from screen readers. */
export function AdThumb({ creativeId, mime }: { creativeId: string; mime: string }) {
  const box = useRef<HTMLSpanElement | null>(null);
  const [near, setNear] = useState(false);
  const video = mime.startsWith('video/');
  useEffect(() => {
    if (video || near || !box.current) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const watch = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { rootMargin: '200px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [video, near]);
  const { url, failed } = useAdFile(creativeId, near && !video);
  return <span ref={box} aria-hidden className="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
    {video ? <Play size={16} fill="currentColor" /> : url ? <img src={url} alt="" decoding="async" className="h-full w-full object-cover" /> : failed ? <ImageOff size={16} /> : null}
  </span>;
}

/** The whole ad, on its own page. */
export function AdPicture({ creativeId, mime, title }: { creativeId: string; mime: string; title: string }) {
  const { url, failed } = useAdFile(creativeId, true);
  const shape = 'max-h-[40vh] w-full object-contain sm:max-h-[420px]';
  return <div className="grid min-h-40 place-items-center overflow-hidden rounded-xl bg-black text-[15px] text-white/80" data-testid="ad-picture">
    {failed ? <span className="p-6 text-center">{t("The ad's file didn't load.")}</span> : !url ? <span role="status" className="p-6">{t('Loading the file…')}</span>
      : mime.startsWith('video/') ? <video src={url} controls muted playsInline className={shape} aria-label={title} /> : <img src={url} alt={title} className={shape} />}
  </div>;
}
