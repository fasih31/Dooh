import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { apiUrl } from "@/lib/api-url";
import { t } from "@/lib/site-lang";

/**
 * A screen's own photos and video, added by its owner. With none, the drawn
 * scene (fallback) shows instead, so every card still has a picture.
 */
export function ScreenMediaView({ photos, videoUrl, name, fallback, compact = false }: {
  photos?: string[] | null;
  videoUrl?: string | null;
  name: string;
  fallback: ReactNode;
  compact?: boolean;
}) {
  const list = photos ?? [];
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  if ((!list.length && !videoUrl) || broken) return <>{fallback}</>;

  if (playing && videoUrl) {
    return (
      <div className="ox-media">
        <video
          className="ox-media-fill"
          src={apiUrl(videoUrl)}
          poster={list[0] ? apiUrl(list[0]) : undefined}
          autoPlay
          muted
          loop
          playsInline
          controls
          aria-label={`${name}: ${t("video of the screen")}`}
        />
        <button type="button" className="ox-media-close" onClick={() => setPlaying(false)} aria-label={t("Close the video")}><X size={14} /></button>
      </div>
    );
  }

  const shown = list[index % Math.max(1, list.length)];
  const step = (by: number) => setIndex((i) => (i + by + list.length) % list.length);
  return (
    <div className="ox-media">
      {shown ? (
        <img className="ox-media-fill" src={apiUrl(shown)} alt={`${name}: ${t("photo")} ${index + 1}`} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <div className="ox-media-fill">{fallback}</div>
      )}
      {videoUrl && (
        <button type="button" className={`ox-media-play ${compact ? "is-small" : ""}`} onClick={() => setPlaying(true)} aria-label={`${t("Play the video of")} ${name}`}>
          <Play size={compact ? 14 : 18} fill="currentColor" />
          {!compact && <span>{t("Video")}</span>}
        </button>
      )}
      {list.length > 1 && !compact && (
        <>
          <button type="button" className="ox-media-arrow is-left" onClick={() => step(-1)} aria-label={t("Previous photo")}><ChevronLeft size={16} className="rtl:-scale-x-100" /></button>
          <button type="button" className="ox-media-arrow is-right" onClick={() => step(1)} aria-label={t("Next photo")}><ChevronRight size={16} className="rtl:-scale-x-100" /></button>
          <span className="ox-media-dots" aria-hidden>{list.map((_, i) => <i key={i} className={i === index ? "is-on" : ""} />)}</span>
        </>
      )}
    </div>
  );
}
