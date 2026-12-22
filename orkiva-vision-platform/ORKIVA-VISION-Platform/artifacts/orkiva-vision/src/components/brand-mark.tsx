/**
 * The ORKIVA VISION mark and name, used wherever the app shows its brand
 * outside the public site's own header. Colours come from the theme, so it
 * reads in light and dark.
 */
export function BrandMark({
  className = "",
  markClassName = "bg-primary text-primary-foreground",
  textClassName = "text-foreground",
  subClassName = "text-muted-foreground",
}: {
  className?: string;
  markClassName?: string;
  textClassName?: string;
  subClassName?: string;
}) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <span aria-hidden className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${markClassName}`}>
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className={`text-[15px] font-semibold tracking-[-.02em] ${textClassName}`}>
        Orkiva <span className={`font-normal ${subClassName}`}>Vision</span>
      </span>
    </span>
  );
}
