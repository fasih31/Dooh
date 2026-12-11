import type { ReactNode } from "react";
import type { FeeBreakdown } from "@workspace/api-client-react";
import { formatAed, useLanguage } from "@/lib/i18n";

export const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(" ");

/** Sends `{}` so body-less POSTs still pass the API's JSON-only rule. */
export const EMPTY_JSON = { body: "{}" };

export function PageHeader({ eyebrow, title, intro, aside }: { eyebrow: string; title: string; intro: string; aside?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div>
        <div className="mb-2 font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">{eyebrow}</div>
        <h1 className="text-[clamp(26px,4vw,40px)] font-extrabold tracking-[-.05em]">{title}</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">{intro}</p>
      </div>
      {aside}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-xl border border-card-border bg-card p-5 shadow-sm", className)}>{children}</section>;
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return <label htmlFor={htmlFor} className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{children}</label>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  const styles = { info: "border-border bg-muted/40 text-foreground", error: "border-destructive/40 bg-destructive/10 text-destructive", success: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" };
  return <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2 text-[12px] leading-5", styles[tone])}>{children}</div>;
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const good = ["approved", "listed", "confirmed", "executed", "available", "valid"];
  const waiting = ["pending_review", "awaiting_approval", "awaiting_human_approval", "quoted", "pending", "draft"];
  const tone = good.includes(status) ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : waiting.includes(status) ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-muted text-muted-foreground";
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-[.12em]", tone)}>{label ?? status.replace(/_/g, " ")}</span>;
}

export function Button({ children, onClick, disabled, variant = "primary", type = "button", testId }: { children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: "primary" | "secondary" | "danger"; type?: "button" | "submit"; testId?: string }) {
  const styles = { primary: "bg-primary text-primary-foreground", secondary: "border border-border bg-background text-foreground", danger: "border border-destructive/50 text-destructive" };
  return (
    <button type={type} onClick={onClick} disabled={disabled} data-testid={testId} className={cn("inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50", styles[variant])}>
      {children}
    </button>
  );
}

/** Every fee line, in AED, so the total holds no surprises. */
export function FeeTable({ fees }: { fees: FeeBreakdown }) {
  const language = useLanguage();
  return (
    <table className="w-full text-[12px]" data-testid="fee-breakdown">
      <tbody>
        {fees.lines.map((line) => (
          <tr key={line.key} className="border-b border-border/60">
            <td className="py-1.5 pe-3">
              <div className="font-semibold">{line.label[language]}</div>
              <div className="text-[10px] text-muted-foreground">{line.basis[language]}</div>
            </td>
            <td className="py-1.5 text-end font-mono tabular-nums">{formatAed(line.amountFils, language)}</td>
          </tr>
        ))}
        <tr>
          <td className="pt-2 font-extrabold">{language === "ar" ? "الإجمالي" : "Total"}</td>
          <td className="pt-2 text-end font-mono text-[14px] font-extrabold tabular-nums">{formatAed(fees.totalFils, language)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export type CreativeShape = { languages: Array<"en" | "ar">; headlineEn: string; headlineAr: string; bodyEn: string; bodyAr: string; callToActionEn: string; callToActionAr: string };

/** How the ad reads on screen, with Arabic laid out right to left. */
export function CreativePreview({ creative }: { creative: CreativeShape }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {creative.languages.includes("en") && (
        <div dir="ltr" lang="en" className="flex aspect-video flex-col justify-end rounded-lg bg-gradient-to-br from-[#14123a] to-[#3b2fa8] p-4 text-left text-white">
          <div className="text-[17px] font-extrabold leading-tight">{creative.headlineEn || "Your headline"}</div>
          {creative.bodyEn && <div className="mt-1 text-[11px] text-white/80">{creative.bodyEn}</div>}
          {creative.callToActionEn && <div className="mt-2 inline-flex w-fit rounded bg-white px-2 py-1 text-[10px] font-bold text-[#14123a]">{creative.callToActionEn}</div>}
        </div>
      )}
      {creative.languages.includes("ar") && (
        <div dir="rtl" lang="ar" className="flex aspect-video flex-col justify-end rounded-lg bg-gradient-to-bl from-[#0f2f2a] to-[#1d7a63] p-4 text-right text-white">
          <div className="text-[18px] font-extrabold leading-snug">{creative.headlineAr || "عنوان إعلانك"}</div>
          {creative.bodyAr && <div className="mt-1 text-[12px] text-white/85">{creative.bodyAr}</div>}
          {creative.callToActionAr && <div className="mt-2 inline-flex w-fit rounded bg-white px-2 py-1 text-[11px] font-bold text-[#0f2f2a]">{creative.callToActionAr}</div>}
        </div>
      )}
    </div>
  );
}
