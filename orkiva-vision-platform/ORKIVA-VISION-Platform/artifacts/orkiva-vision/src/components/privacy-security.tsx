import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileCheck2, KeyRound, LockKeyhole, LogOut, Mail, Trash2 } from "lucide-react";
import { AuthenticatorAppRow } from "@/components/authenticator-app";
import { Link } from "wouter";
import { acceptCurrentTerms, changePassword, downloadMyData, getPrivacy, setMarketingEmails, getSecurityEvents, requestDeletion, setSignInCodes, signOutOtherDevices } from "@/lib/account-client";
import { isCompanyOwner } from "@/lib/market-client";
import { useWorkspace } from "@/lib/workspace-context";
import { t, tf } from "@/lib/site-lang";
import { fmtDate, fmtDateTime } from "@/lib/dates";

/**
 * Privacy and security for one person: sign-in codes, signing out other
 * devices, downloading their data and asking for deletion. These are the
 * rights the UAE data protection law (PDPL) gives people, and the account
 * protections that go with them.
 */
function Row({ icon, title, text, said, failed, children }: { icon: ReactNode; title: string; text: string; /** What just happened here, shown beside the button that was pressed. */ said?: string | null; failed?: Error | null; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex gap-3">
        <span className="mt-0.5 text-muted-foreground">{icon}</span>
        <div>
          <div className="text-[14px] font-medium">{title}</div>
          <p className="mt-1 max-w-[46ch] text-[13px] leading-5 text-muted-foreground">{text}</p>
          {said && <p role="status" className="mt-2 max-w-[46ch] text-[13px] font-medium leading-5 text-emerald-700 dark:text-emerald-400">{said}</p>}
          {failed && <p role="alert" className="mt-2 max-w-[46ch] text-[13px] leading-5 text-destructive">{failed.message}</p>}
        </div>
      </div>
      {children && <div className="shrink-0 sm:ps-4">{children}</div>}
    </div>
  );
}

const cancelButton = "min-h-[44px] px-3 text-[14px] text-muted-foreground hover:text-foreground sm:min-h-0 sm:text-[13px]";
const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-[14px] font-medium transition hover:bg-muted disabled:opacity-50 sm:min-h-0 sm:text-[13px]";
/** The step forward in a form: filled, so it is the strongest button there. */
const submitButton = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-[14px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50 sm:min-h-0 sm:text-[13px]";

export function PrivacySecurity() {
  const { logout } = useWorkspace();
  const queryClient = useQueryClient();
  const privacy = useQuery({ queryKey: ["privacy-settings"], queryFn: getPrivacy, retry: false });
  const settings = privacy.data?.settings ?? null;
  const [asking, setAsking] = useState<"code" | "delete" | "password" | null>(null);
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [note, setNote] = useState<{ at: string; text: string } | null>(null);
  const said = (at: string) => (note?.at === at ? note.text : null);

  const codes = useMutation({
    mutationFn: () => setSignInCodes(!settings?.signinCode, password),
    onSuccess: (data) => {
      queryClient.setQueryData(["privacy-settings"], { ...privacy.data, settings: data.settings });
      setAsking(null); setPassword("");
      setNote({ at: "codes", text: data.settings.signinCode ? t("Sign-in codes are on. We've emailed you to confirm.") : t("Sign-in codes are off.") });
    },
  });
  const others = useMutation({
    mutationFn: signOutOtherDevices,
    onSuccess: (data) => setNote({ at: "others", text: data.signedOut ? (data.signedOut === 1 ? t("Signed out 1 other device.") : tf("Signed out {n} other devices.", { n: data.signedOut })) : t("No other devices were signed in.") }),
  });
  const marketing = useMutation({
    mutationFn: () => setMarketingEmails(!settings?.marketingEmails),
    onSuccess: (data) => {
      queryClient.setQueryData(["privacy-settings"], { ...privacy.data, settings: data.settings });
      setNote({ at: "marketing", text: data.settings.marketingEmails ? t("You'll get news and offers by email.") : t("No more news and offers by email. Account emails still come.") });
    },
  });
  const passwordChange = useMutation({
    mutationFn: () => changePassword(password, newPassword),
    onSuccess: (data) => {
      setAsking(null); setPassword(""); setNewPassword(""); setRepeatPassword("");
      setNote({ at: "password", text: data.signedOut === 1 ? t("Password changed. 1 other device was signed out.") : data.signedOut ? tf("Password changed. {n} other devices were signed out.", { n: data.signedOut }) : t("Password changed. We've emailed you to confirm.") });
    },
  });
  const download = useMutation({ mutationFn: downloadMyData, onSuccess: () => setNote({ at: "data", text: t("Your data file is downloading.") }) });
  const removal = useMutation({ mutationFn: () => requestDeletion(password), onSuccess: () => { void logout(); } });

  const minutes = privacy.data?.sessionMinutes;

  return (
    <section id="privacy" data-testid="privacy-security" className="rounded-xl border border-card-border bg-card p-5 md:p-6">
      <h2 className="text-[17px] font-semibold tracking-[-.02em]">{t("Privacy and security")}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {minutes ? tf("You're signed out after {idle} minutes without use, and after {hours} hours at most.", { idle: minutes.idle, hours: minutes.longest / 60 }) : t("Your account, your devices and your data.")}
      </p>
      <div className="mt-5 divide-y divide-border">
        <AuthenticatorAppRow settings={settings} onSettings={(next) => queryClient.setQueryData(["privacy-settings"], { ...privacy.data, settings: next })} />
        <Row icon={<LockKeyhole size={17} strokeWidth={1.6} />} title={t("Password")} said={said("password")} failed={passwordChange.error}
          text={settings?.hasPassword === false
            ? t("You sign in with Microsoft or UAE PASS, so there's no password here to change.")
            : t("Change it any time. Your other devices are signed out, and we email you to confirm.")}>
          {settings && settings.hasPassword !== false && asking !== "password" && (
            <button type="button" data-testid="button-change-password" className={button} onClick={() => { setAsking("password"); setPassword(""); setNewPassword(""); setRepeatPassword(""); setMismatch(false); setNote(null); passwordChange.reset(); }}>
              {t("Change password")}
            </button>
          )}
        </Row>
        {asking === "password" && (
          <form className="grid gap-2 pb-4 sm:grid-cols-3" data-testid="change-password-form" onSubmit={(event) => {
            event.preventDefault();
            if (newPassword !== repeatPassword) { setMismatch(true); return; }
            setMismatch(false); passwordChange.mutate();
          }}>
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)}
              placeholder={t("Your current password")} aria-label={t("Your current password")} className="field" data-testid="input-current-password" />
            <input type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={(event) => setNewPassword(event.target.value)}
              placeholder={t("New password, 10 or more characters")} aria-label={t("New password, 10 or more characters")} className="field" data-testid="input-new-password" />
            <input type="password" autoComplete="new-password" required value={repeatPassword} onChange={(event) => { setRepeatPassword(event.target.value); setMismatch(false); }}
              placeholder={t("New password again")} aria-label={t("New password again")} aria-invalid={mismatch || undefined} className="field" data-testid="input-repeat-password" />
            {mismatch && <p role="alert" className="text-[13px] text-destructive sm:col-span-3">{t("The two new passwords don't match.")}</p>}
            <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
              <button type="submit" disabled={passwordChange.isPending || !password || !newPassword || !repeatPassword} className={submitButton} data-testid="button-save-password">{passwordChange.isPending ? t("Saving…") : t("Save new password")}</button>
              <button type="button" className={cancelButton} onClick={() => setAsking(null)}>{t("Cancel")}</button>
            </div>
          </form>
        )}
        <Row icon={<KeyRound size={17} strokeWidth={1.6} />} title={t("Sign-in codes")} said={said("codes")} failed={codes.error}
          text={settings?.authenticatorApp?.enabled
            ? t("Your authenticator app confirms each sign-in, so we don't email you codes.")
            : settings?.signinCodeRequiredByRole
            ? (settings as { signinCodeRequiredByPolicy?: boolean }).signinCodeRequiredByPolicy
              ? t("ORKIVA asks every account to confirm each sign-in with a code we email you.")
              : t("Your role always confirms each sign-in with a code we email you.")
            : t("Each time you sign in, we email you a code to finish. Someone with only your password can't get in.")}>
          {settings && !settings.signinCodeRequiredByRole && !settings.authenticatorApp?.enabled && asking !== "code" && (
            <button type="button" data-testid="button-toggle-signin-code" className={button} onClick={() => { setAsking("code"); setPassword(""); setNote(null); }}>
              {settings.signinCode ? t("Turn off") : t("Turn on")}
            </button>
          )}
          {settings?.signinCodeRequiredByRole && !settings.authenticatorApp?.enabled && <span className="text-[13px] text-muted-foreground">{t("Always on")}</span>}
        </Row>
        {asking === "code" && (
          <form className="flex flex-col gap-2 pb-4 sm:flex-row sm:items-center" onSubmit={(event) => { event.preventDefault(); codes.mutate(); }}>
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)}
              placeholder={t("Your current password")} aria-label={t("Your current password")} className="field sm:max-w-[260px]" data-testid="input-privacy-password" />
            <button type="submit" disabled={codes.isPending || !password} className={submitButton}>{codes.isPending ? t("Saving…") : t("Confirm")}</button>
            <button type="button" className={cancelButton} onClick={() => setAsking(null)}>{t("Cancel")}</button>
          </form>
        )}
        <Row icon={<Mail size={17} strokeWidth={1.6} />} title={t("News and offers by email")} said={said("marketing")} failed={marketing.error}
          text={settings?.marketingEmails
            ? t("On. You said yes to these. Emails about your account, bookings and bills always come.")
            : t("Off. We only email you about your account, bookings and bills.")}>
          {settings && (
            <button type="button" data-testid="button-toggle-marketing" className={button} disabled={marketing.isPending} onClick={() => { setNote(null); marketing.mutate(); }}>
              {settings.marketingEmails ? t("Turn off") : t("Turn on")}
            </button>
          )}
        </Row>
        <Row icon={<FileCheck2 size={17} strokeWidth={1.6} />} title={t("Terms and privacy notice")}
          text={settings?.termsAcceptedAt
            ? tf("You agreed on {date}.", { date: fmtDate(settings.termsAcceptedAt, { day: "numeric", month: "long", year: "numeric" }, "en-GB") })
            : t("You haven't agreed to the current version yet.")}>
          <Link href="/legal/terms" className={button}>{t("Read")}</Link>
        </Row>
        <Row icon={<LogOut size={17} strokeWidth={1.6} />} title={t("Other devices")} said={said("others")} failed={others.error} text={t("Sign out everywhere else, for example a shared or lost computer. This device stays signed in.")}>
          <button type="button" data-testid="button-sign-out-others" className={button} disabled={others.isPending} onClick={() => { setNote(null); others.mutate(); }}>
            {others.isPending ? t("Signing out…") : t("Sign out others")}
          </button>
        </Row>
        <Row icon={<Download size={17} strokeWidth={1.6} />} title={t("Your data")} said={said("data")} failed={download.error} text={t("Download what we keep about your account: your details, your roles and your sign-in history.")}>
          <button type="button" data-testid="button-download-my-data" className={button} disabled={download.isPending} onClick={() => { setNote(null); download.mutate(); }}>
            {download.isPending ? t("Preparing…") : t("Download")}
          </button>
        </Row>
        <Row icon={<Trash2 size={17} strokeWidth={1.6} />} title={t("Delete your account")} failed={removal.error}
          text={settings?.deletionRequestedAt
            ? settings.deletionDueAt
              ? tf("You've asked us to delete your account. It will be done by {date}, and we'll email you.", { date: fmtDate(settings.deletionDueAt) })
              : t("You've asked us to delete your account. We'll finish within 30 days and email you.")
            : t("We remove your account and personal data within 30 days. Invoices are kept as long as the law asks.")}>
          {!settings?.deletionRequestedAt && asking !== "delete" && (
            <button type="button" data-testid="button-delete-account" className={`${button} text-destructive`} onClick={() => { setAsking("delete"); setPassword(""); setNote(null); }}>
              {t("Delete account")}
            </button>
          )}
        </Row>
        {asking === "delete" && (
          <form className="flex flex-col gap-2 pb-1 sm:flex-row sm:items-center" onSubmit={(event) => { event.preventDefault(); removal.mutate(); }}>
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)}
              placeholder={t("Your current password")} aria-label={t("Your current password to confirm deletion")} className="field sm:max-w-[260px]" />
            <button type="submit" disabled={removal.isPending || !password} className="min-h-[44px] rounded-lg bg-destructive px-3.5 py-2 text-[14px] font-medium text-destructive-foreground disabled:opacity-50 sm:min-h-0 sm:text-[13px]">
              {removal.isPending ? t("Sending…") : t("Delete and sign out")}
            </button>
            <button type="button" className={cancelButton} onClick={() => setAsking(null)}>{t("Cancel")}</button>
          </form>
        )}
      </div>
      {privacy.isError && <p className="mt-4 text-[13px] text-muted-foreground">{t("These choices aren't available for this account.")}</p>}
    </section>
  );
}

const EVENT_WORDS: Record<string, string> = {
  "auth.login.succeeded": "Signed in",
  "auth.login.failed": "Wrong password",
  "auth.login.rate_limited": "Too many tries, paused",
  "auth.signin_code.sent": "Sign-in code sent",
  "auth.signin_code.accepted": "Sign-in code accepted",
  "auth.logout": "Signed out",
  "auth.perspective.switched": "Switched role",
  "auth.perspective.denied": "Role switch refused",
  "auth.signup.started": "Sign-up started",
  "auth.signup.completed": "Account created",
  "auth.reset.completed": "Password reset",
  "auth.invite.completed": "Invitation accepted",
  "auth.invite.sent": "Invitation sent",
  "auth.invite.link_made": "Invitation link made",
  "security.signin_code.changed": "Sign-in codes changed",
  "security.sessions.revoked_others": "Other devices signed out",
  "security.password.changed": "Password changed",
  "security.totp.setup_started": "Authenticator app setup started",
  "security.totp.enabled": "Authenticator app turned on",
  "security.totp.disabled": "Authenticator app turned off",
  "security.totp.recovery_code_used": "Recovery code used",
  "security.totp.recovery_codes_renewed": "New recovery codes made",
  "auth.totp.challenge": "Authenticator app code asked for",
  "account.suspended": "Account suspended",
  "account.reactivated": "Account reactivated",
  "privacy.export.downloaded": "Data downloaded",
  "privacy.deletion.requested": "Deletion requested",
  "privacy.consent.recorded": "Consent recorded",
  "security.player_key.replaced": "New player key issued",
};

/** The sign-in and security record, for ORKIVA administrators and company owners. */
export function SecurityRecord() {
  const { session } = useWorkspace();
  const allowed = Boolean(session && (session.role === "Super Admin" || isCompanyOwner(session)));
  const record = useQuery({ queryKey: ["security-events"], queryFn: getSecurityEvents, enabled: allowed, retry: false });
  if (!allowed) return null;
  const events = record.data?.events ?? [];
  return (
    <section data-testid="security-record" className="mt-5 rounded-xl border border-card-border bg-card p-5 md:p-6">
      <h2 className="text-[17px] font-semibold tracking-[-.02em]">{t("Sign-ins and security")}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">{t("Kept for one year. Network addresses are stored only as a code.")}</p>
      {record.isLoading && <p className="mt-4 text-[13px] text-muted-foreground">{t("Loading…")}</p>}
      {record.isError && <p className="mt-4 text-[13px] text-muted-foreground">{t("The record couldn't be loaded right now.")}</p>}
      {!record.isLoading && !record.isError && events.length === 0 && <p className="mt-4 text-[13px] text-muted-foreground">{t("Nothing recorded yet.")}</p>}
      {events.length > 0 && (
        <ul className="mt-4 divide-y divide-border">
          {events.map((event) => (
            <li key={event.id} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
              <span>{t(EVENT_WORDS[event.event] ?? "A change was saved")}</span>
              <time className="shrink-0 text-muted-foreground" dateTime={event.at}>{fmtDateTime(event.at, { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }, "en-GB")}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Shown at the top of the app when the terms changed since this person last agreed. */
export function TermsUpdateBanner() {
  const queryClient = useQueryClient();
  const privacy = useQuery({ queryKey: ["privacy-settings"], queryFn: getPrivacy, retry: false, staleTime: 5 * 60_000 });
  const settings = privacy.data?.settings;
  const accept = useMutation({
    mutationFn: acceptCurrentTerms,
    onSuccess: (data) => queryClient.setQueryData(["privacy-settings"], { ...privacy.data, settings: data.settings }),
  });
  if (!settings || settings.termsVersion === settings.currentTermsVersion) return null;
  return (
    <div role="region" aria-label={t("Updated terms")} data-testid="terms-update" className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3 text-[14px] sm:flex-row sm:items-center sm:justify-between">
      <p className="text-foreground/80">
        {settings.termsVersion ? t("We've updated our terms and privacy notice.") : t("Please read and agree to our terms and privacy notice.")}{" "}
        <Link href="/legal/terms" className="font-medium text-foreground underline">{t("Terms")}</Link> ·{" "}
        <Link href="/legal/privacy" className="font-medium text-foreground underline">{t("Privacy notice")}</Link>
      </p>
      <button type="button" data-testid="button-accept-terms" className={button} disabled={accept.isPending} onClick={() => accept.mutate()}>
        {accept.isPending ? t("Saving…") : t("I agree")}
      </button>
    </div>
  );
}
