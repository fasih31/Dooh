import type { ImgHTMLAttributes } from "react";

/**
 * A photo from public/images in the lightest form the browser can show: AVIF, then WebP, then the JPG. Each comes in
 * two widths: 960 for phones and smaller boxes, and the full width for computers and TVs, so it stays sharp there.
 * The name after the last slash decides the files, so a new photo needs all of them:
 *   x-v1.jpg (960) with x-wide-v1.jpg (1920), or one wide x.jpg with x-960; each also as .avif and .webp.
 * The tests and the page's first HTML (scripts/generate-orkiva-seo.mjs) use the same names.
 */
const TWO_JPGS = /\/hfd-all-[a-z]+-v1\.jpg$/;
const CITY = /\/orkiva-grid-city-network-v1\.jpg$/;
/** A hero photo covers a tall box on a phone, where the 960 file is enough; on a wide screen it fills the width. */
export const FULL_WIDTH = "(max-width: 900px) 50vw, 100vw";

function files(src: string, kind: string): string | undefined {
  const base = src.replace(/\.jpg$/, "");
  if (TWO_JPGS.test(src)) return `${base}.${kind} 960w, ${base.replace(/-v1$/, "-wide-v1")}.${kind} 1920w`;
  if (CITY.test(src)) return kind === "jpg" ? undefined : `${base}-960.${kind} 960w, ${base}.${kind} 1774w`;
  return undefined;
}

/** `sizes` is how wide the photo is drawn. Leave it out for one that fills the screen. */
export function Photo({ src, alt, sizes = FULL_WIDTH, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "alt"> & { src: string; alt: string }) {
  const avif = files(src, "avif");
  const webp = files(src, "webp");
  const jpg = files(src, "jpg");
  return (
    // "contents": the picture element draws no box of its own, so the photo is placed by its own class as before.
    <picture style={{ display: "contents" }}>
      {avif && <source type="image/avif" srcSet={avif} sizes={sizes} />}
      {webp && <source type="image/webp" srcSet={webp} sizes={sizes} />}
      <img {...rest} sizes={jpg ? sizes : undefined} srcSet={jpg} src={src} alt={alt} />
    </picture>
  );
}
