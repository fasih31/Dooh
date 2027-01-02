/**
 * A hero photo: the small file on phones, and the wide one on computers and TVs, so it stays sharp when it fills the screen.
 * The city photo is wide already, so it has one file.
 */
export function heroPhoto(src: string): { src: string; srcSet?: string; sizes?: string } {
  if (!/\/hfd-all-[a-z]+-v1\.jpg$/.test(src)) return { src };
  return { src, srcSet: `${src} 960w, ${src.replace("-v1.jpg", "-wide-v1.jpg")} 1920w`, sizes: "(max-width: 900px) 50vw, 100vw" };
}
