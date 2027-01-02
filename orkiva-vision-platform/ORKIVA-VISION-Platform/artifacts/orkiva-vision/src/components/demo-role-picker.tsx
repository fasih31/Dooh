import { useState } from "react";
import { Building2, ChevronRight, Landmark, Loader2, Megaphone, MonitorUp, ShieldCheck, Users } from "lucide-react";
import { t } from "@/lib/site-lang";

/**
 * The self-serve demo's way in (VITE_REFERENCE_SANDBOX builds only): one tap on a role signs in
 * as that sample account, with no password to type. The pages behind it are the live site's own.
 */
export type DemoPickAccount = { email: string; name: string; role: string; organizationName: string };

/** The roles most visitors want, in plain words, each opened by one sample account. */
const MAIN_ROLES: Array<{ email: string; title: string; detail: string; icon: typeof Users }> = [
  { email: "brand@northstar.demo", title: "Advertiser", detail: "Book screens, send an ad and see results.", icon: Megaphone },
  { email: "agency-admin@atlas.demo", title: "Agency", detail: "Book screens for your clients.", icon: Users },
  { email: "owner@marinamedia.demo", title: "Screen owner", detail: "List screens, see bookings and earnings.", icon: MonitorUp },
  { email: "regulator@authority.demo", title: "Government reviewer, UAE", detail: "Approve or refuse ads, pull an ad, send emergency messages.", icon: Landmark },
  { email: "reviewer-sa@authority.demo", title: "Government reviewer, Saudi Arabia", detail: "Check permits and approve ads for Saudi screens.", icon: Landmark },
  { email: "super-admin@orkiva.demo", title: "ORKIVA team", detail: "Admin, payouts, company checks and support.", icon: ShieldCheck },
];

/** The sample account behind each role on the website's demo page, so that choosing there is enough. */
const ROLE_ACCOUNTS: Record<string, string> = {
  advertiser: "brand@northstar.demo", agency: "agency-admin@atlas.demo", publisher: "owner@marinamedia.demo",
  compliance: "regulator@authority.demo", admin: "super-admin@orkiva.demo",
};
export const demoAccountFor = (role: string): string => (Object.prototype.hasOwnProperty.call(ROLE_ACCOUNTS, role) ? ROLE_ACCOUNTS[role]! : "");

export function DemoRolePicker({ accounts, busyEmail, failed, onRetry, onPick }: { accounts: DemoPickAccount[]; busyEmail: string; failed?: boolean; onRetry?: () => void; onPick: (email: string) => void }) {
  const [more, setMore] = useState(false);
  const byEmail = new Map(accounts.map((account) => [account.email, account]));
  const main = MAIN_ROLES.filter((role) => byEmail.has(role.email));
  const others = accounts.filter((account) => !MAIN_ROLES.some((role) => role.email === account.email));
  const busy = Boolean(busyEmail);
  if (!accounts.length && failed) return (
    <section className="space-y-3 text-[15px]" data-testid="demo-role-picker" role="alert">
      <p>{t("The sample accounts didn't load. Check your connection and try again.")}</p>
      <button type="button" onClick={onRetry} className="min-h-[44px] rounded-lg border border-border bg-card px-4 font-medium hover:bg-muted">{t("Try again")}</button>
    </section>
  );
  if (!accounts.length) return (
    <section className="flex items-center gap-2 text-[14px] text-muted-foreground" data-testid="demo-role-picker" aria-busy="true">
      <Loader2 size={15} className="animate-spin" aria-hidden /> {t("Loading the sample accounts…")}
    </section>
  );
  return (
    <section data-testid="demo-role-picker" aria-labelledby="demo-role-title">
      <h1 id="demo-role-title" className="text-[30px] font-semibold leading-[1.1] tracking-[-.02em]">{t("Try the demo")}</h1>
      <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t("Pick a role to open it. No password needed. Everything here is sample data.")}</p>
      <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
        {main.map(({ email, title, detail, icon: Icon }) => (
          <li key={email} className="min-w-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onPick(email)}
              data-testid={`demo-role-${email.split("@")[0]}`}
              className="group flex h-full min-h-[72px] w-full items-center gap-3 rounded-xl border border-border bg-card p-3.5 text-start transition hover:border-foreground/30 hover:bg-muted disabled:cursor-wait disabled:opacity-70"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground" aria-hidden>
                {busyEmail === email ? <Loader2 size={18} className="animate-spin" /> : <Icon size={18} strokeWidth={1.7} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-5">{t(title)}</span>
                <span className="mt-0.5 block text-[14px] leading-5 text-muted-foreground">{t(detail)}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
            data-testid="demo-more-roles"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-1 text-[14px] font-semibold text-foreground/80 hover:text-foreground"
          >
            <Building2 size={15} aria-hidden /> {more ? t("Hide the other sample accounts") : t("More sample accounts")}
            <ChevronRight size={14} className={`transition ${more ? "rotate-90" : "rtl:rotate-180"}`} aria-hidden />
          </button>
          {more && (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2" data-testid="demo-more-list">
              {others.map((account) => (
                <li key={account.email} className="min-w-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onPick(account.email)}
                    className="flex min-h-[56px] w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-start transition hover:bg-muted disabled:cursor-wait disabled:opacity-70"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold leading-5" data-no-translate>{account.name}</span>
                      <span className="block text-[13px] leading-5 text-muted-foreground">{t(account.role)} · {t(account.organizationName)}</span>
                    </span>
                    {busyEmail === account.email ? <Loader2 size={15} className="shrink-0 animate-spin" aria-hidden /> : <ChevronRight size={15} className="shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
