import { t } from "@/lib/site-lang";

/** The first stop for the keyboard: past what every page repeats, to the page itself (the main with id="app-main"). */
export function SkipLink() {
  return (
    <a
      href="#app-main"
      onClick={(event) => { event.preventDefault(); document.getElementById("app-main")?.focus(); }}
      className="fixed start-3 top-3 z-[100] -translate-y-20 rounded-lg bg-primary px-4 py-3 text-[14px] font-semibold text-primary-foreground focus:translate-y-0"
    >
      {t("Skip to main content")}
    </a>
  );
}
