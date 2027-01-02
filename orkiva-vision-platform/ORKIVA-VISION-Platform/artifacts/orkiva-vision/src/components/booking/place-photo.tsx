import { useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api-url';
import { placeKind } from '@/lib/kinds';

/** A screen's own photo, or the picture of the kind of place it stands in, always in the same space so names line up. */
export function PlacePhoto({ src, venue, name, className = 'h-16 w-16 rounded-xl' }: { src?: string | null; venue?: string | null; name?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (src && !broken) return <img src={apiUrl(src)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className={`shrink-0 bg-muted object-cover ${className}`} />;
  const kind = placeKind(venue, name);
  const Icon = kind.icon;
  return <span aria-hidden className={`grid shrink-0 place-items-center text-white ${className}`} style={{ backgroundColor: kind.color }}><Icon size={26} strokeWidth={1.8} /></span>;
}
