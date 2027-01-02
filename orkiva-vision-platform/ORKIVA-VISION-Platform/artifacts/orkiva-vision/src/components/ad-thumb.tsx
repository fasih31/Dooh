import { useEffect, useRef, useState } from 'react';
import { Thumb } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { creativeBlobUrl } from '@/lib/market-client';

/**
 * An ad's own picture at the start of a row. Its file needs the person's session, so it is fetched, and only once the
 * row is near the screen. A video keeps the ad tile: its whole file is too much to load for a small picture.
 */
export function AdThumb({ creativeId, mime }: { creativeId?: string | null; mime?: string | null }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const picture = Boolean(creativeId && mime?.startsWith('image/'));
  useEffect(() => {
    if (!picture || !creativeId || !box.current) return undefined;
    let made = ''; let live = true;
    setFailed(false);
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      creativeBlobUrl(creativeId).then((next) => { made = next; if (live) setUrl(next); else URL.revokeObjectURL(next); }, () => { if (live) setFailed(true); });
    }, { rootMargin: '200px' });
    watch.observe(box.current);
    return () => { live = false; watch.disconnect(); setUrl(''); if (made) URL.revokeObjectURL(made); };
  }, [creativeId, picture]);
  return <span ref={box} className="flex w-16 shrink-0 justify-center">{picture && !url && !failed ? <span aria-hidden className="h-12 w-16 rounded-lg bg-muted" /> : <Thumb src={url} kind={THINGS.ad} />}</span>;
}

/** The ad itself, large, where one ad is open. A video has its own controls. */
export function AdPicture({ creativeId, name }: { creativeId: string; name: string }) {
  const [file, setFile] = useState<{ url: string; video: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made = ''; let live = true;
    setFile(null); setFailed(false);
    creativeBlobUrl(creativeId).then(async (url) => {
      made = url;
      const video = (await fetch(url).then((r) => r.blob()).catch(() => null))?.type.startsWith('video/') ?? false;
      if (live) setFile({ url, video }); else URL.revokeObjectURL(url);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [creativeId]);
  const look = 'max-h-[38dvh] w-full rounded-xl bg-black object-contain';
  if (failed) return null;
  if (!file) return <div className="h-40 rounded-xl bg-muted" />;
  return file.video ? <video src={file.url} controls muted aria-label={name} className={look} /> : <img src={file.url} alt={name} onError={() => setFailed(true)} className={look} />;
}
