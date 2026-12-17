import { pathIn, siteLang } from "@/lib/site-lang";

/** A link to the same page in the other language. Full page load, so every text is redrawn. */
export function LanguageSwitch({ className = "pg-lang" }: { className?: string }) {
  const arabic = siteLang() === "ar";
  const here = typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
  const target = pathIn(arabic ? "en" : "ar", here);
  return (
    <a
      className={className}
      href={target}
      hrefLang={arabic ? "en" : "ar"}
      lang={arabic ? "en" : "ar"}
      data-testid="link-site-language"
      title={arabic ? "View this page in English" : "اعرض هذه الصفحة بالعربية"}
    >
      {arabic ? "English" : "العربية"}
    </a>
  );
}
