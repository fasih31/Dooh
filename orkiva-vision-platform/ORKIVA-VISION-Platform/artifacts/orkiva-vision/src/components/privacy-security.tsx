import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileCheck2, KeyRound, LockKeyhole, LogOut, Mail, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { button as plainButton, field, label, quiet, Section } from "@/components/app-ui";
import { AuthenticatorAppPart } from "@/components/authenticator-app";
import { Empty, mainButton, Row, Rows, Sheet, Tile } from "@/components/rows";
import { Link } from "wouter";
import { acceptCurrentTerms, changePassword, downloadMyData, getPrivacy, setMarketingEmails, getSecurityEvents, requestDeletion, setSignInCodes, signOutOtherDevices } from "@/lib/account-client";
import { isCompanyOwner } from "@/lib/market-client";
import { THINGS, type Kind } from "@/lib/kinds";
import { useWorkspace } from "@/lib/workspace-context";
import { t, tf } from "@/lib/site-lang";
import { counted } from "@/lib/counted";
import { fmtDate, fmtDateTime } from "@/lib/dates";

/**
 * Privacy and security for one person: sign-in codes, signing out other
 * devices, downloading their data and asking for deletion. These are the
 * rights the UAE data protection law (PDPL) gives people, and the account
 * protections that go with them. Each is one row that says how it is set now
 * and opens its own sheet.
 */
type Part = "password" | "app" | "codes" | "others" | "marketing" | "data" | "delete";
const KINDS: Record<Part | "terms", Kind> = {
  password: { icon: LockKeyhole, color: "#3730a3" },
  app: { icon: Smartphone, color: "#0f766e" },
  codes: { icon: KeyRound, color: "#6941d9" },
  others: { icon: LogOut, color: "#475569" },
  marketing: { icon: Mail, color: "#1d4ed8" },
  data: { icon: Download, color: "#15803d" },
  terms: { icon: FileCheck2, color: "#475569" },
  delete: { icon: Trash2, color: "#b91c1c" },
};
const wide = `${mainButton} sm:w-full`;

/** What just happened in this sheet, or why it didn't. */
function Outcome({ said, failed }: { said?: string | null; failed?: Error | null }) {
  return <>
    {said && <p role="status" className="text-[16px] font-medium leading-6 text-emerald-700 dark:text-emerald-400">{said}</p>}
    {failed && <p role="alert" className="text-[15px] leading-6 text-destructive">{failed.message}</p>}
  </>;
}

function PasswordInput({ name, value, onChange, testId, next, invalid }: { name: string; value: string; onChange: (value: string) => void; testId?: string; /** A new password, so the browser offers to make one. */ next?: boolean; invalid?: boolean }) {
  const id = useId();
  return <div><label htmlFor={id} className={label}>{name}</label>
    <input id={id} type="password" autoComplete={next ? "new-password" : "current-password"} required minLength={next ? 10 : undefined} value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={invalid || undefined} className={field} data-testid={testId} /></div>;
}

export function PrivacySecurity() {
  const { logout } = useWorkspace();
  const queryClient = useQueryClient();
  const privacy = useQuery({ queryKey: ["privacy-settings"], queryFn: getPrivacy, retry: false });
  const settings = privacy.data?.settings ?? null;
  const [open, setOpen] = useState<Part | null>(null);
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // Recovery codes are shown once: while they are on the page the sheet stays until the person says they saved them.
  const [codesShowing, setCodesShowing] = useState(false);
  const [saveFirst, setSaveFirst] = useState(false);

  const keep = (next: NonNullable<typeof settings>) => queryClient.setQueryData(["privacy-settings"], { ...privacy.data, settings: next });
  const clear = () => { setPassword(""); setNewPassword(""); setRepeatPassword(""); setMismatch(false); };
  const codes = useMutation({
    mutationFn: () => setSignInCodes(!settings?.signinCode, password),
    onSuccess: (data) => { keep(data.settings); clear(); setSaid(data.settings.signinCode ? t("Sign-in codes are on. We've emailed you to confirm.") : t("Sign-in codes are off.")); },
  });
  const others = useMutation({
    mutationFn: signOutOtherDevices,
    onSuccess: (data) => setSaid(data.signedOut ? (data.signedOut === 1 ? t("Signed out 1 other device.") : tf("Signed out {n} other devices.", { n: data.signedOut })) : t("No other devices were signed in.")),
  });
  const marketing = useMutation({
    mutationFn: () => setMarketingEmails(!settings?.marketingEmails),
    onSuccess: (data) => { keep(data.settings); setSaid(data.settings.marketingEmails ? t("You'll get news and offers by email.") : t("No more news and offers by email. Account emails still come.")); },
  });
  const passwordChange = useMutation({
    mutationFn: () => changePassword(password, newPassword),
    onSuccess: (data) => { clear(); setSaid(data.signedOut === 1 ? t("Password changed. 1 other device was signed out.") : data.signedOut ? tf("Password changed. {n} other devices were signed out.", { n: data.signedOut }) : t("Password changed. We've emailed you to confirm.")); },
  });
  const download = useMutation({ mutationFn: downloadMyData, onSuccess: () => setSaid(t("Your data file is downloading.")) });
  const removal = useMutation({ mutationFn: () => requestDeletion(password), onSuccess: () => { void logout(); } });

  const show = (part: Part) => {
    clear(); setSaid(null); setSaveFirst(false);
    for (const action of [codes, others, marketing, passwordChange, download, removal]) action.reset();
    setOpen(part);
  };
  const close = () => { if (codesShowing) { setSaveFirst(true); return; } clear(); setOpen(null); };

  const minutes = privacy.data?.sessionMinutes;
  const app = settings?.authenticatorApp;
  const noPassword = settings?.hasPassword === false;
  const onOff = (on: boolean) => (on ? t("On") : t("Off"));
  const names: Record<Part, string> = { password: t("Password"), app: t("Authenticator app"), codes: t("Sign-in codes"), others: t("Other devices"), marketing: t("News and offers by email"), data: t("Your data"), delete: t("Delete your account") };
  const row = (part: Part, line?: string) => <Row key={part} testId={`setting-${part}`} opens="dialog" onClick={() => show(part)} lead={<Tile kind={KINDS[part]} />} title={names[part]} line={line} />;
  const text = "text-[16px] leading-6 text-muted-foreground";
  const notHere = <p className={text}>{t("This choice isn't available for this account.")}</p>;

  return <div id="privacy" data-testid="privacy-security" className="scroll-mt-20 space-y-6 sm:space-y-8">
    <Section title={t("Signing in")} hint={minutes ? tf("You're signed out after {idle} minutes without use, and after {longest} at most.", { idle: minutes.idle, longest: counted(minutes.longest / 60, { one: "1 hour", two: "2 hours", few: "{n} hours, 3 to 10", many: "{n} hours" }) }) : undefined}>
      <Rows label={t("Signing in")}>
        {row("password", noPassword ? t("You sign in with Microsoft or UAE PASS") : t("Change your password"))}
        {app && row("app", app.enabled ? t("Switched on") : app.available ? t("Switched off") : t("Not available yet"))}
        {row("codes", !settings ? undefined : app?.enabled ? t("Your app is used instead") : settings.signinCodeRequiredByRole ? t("Always on") : onOff(settings.signinCode))}
        {row("others", t("Sign out everywhere else"))}
      </Rows>
    </Section>
    <Section title={t("Privacy")}>
      <Rows label={t("Privacy")}>
        {row("marketing", settings ? onOff(settings.marketingEmails) : undefined)}
        {row("data", t("Download what we keep about you"))}
        <Row lead={<Tile kind={KINDS.terms} />} title={t("Terms and privacy notice")} href="/legal/terms" line={settings?.termsAcceptedAt
          ? tf("You agreed on {date}.", { date: fmtDate(settings.termsAcceptedAt, { day: "numeric", month: "long", year: "numeric" }, "en-GB") })
          : settings ? t("You haven't agreed to the current version yet.") : undefined} />
        {row("delete", settings?.deletionRequestedAt ? t("Asked for") : undefined)}
      </Rows>
    </Section>
    {privacy.isError && <p className="text-[15px] text-muted-foreground">{t("Some of these choices aren't available for this account.")}</p>}

    {open && <Sheet title={names[open]} onClose={close} testId={`sheet-${open}`}>
      {open === "password" && (!settings ? notHere : noPassword ? <p className={text}>{t("You sign in with Microsoft or UAE PASS, so there's no password here to change.")}</p>
        : said ? <Outcome said={said} /> : <form className="space-y-4" data-testid="change-password-form" onSubmit={(event) => {
          event.preventDefault();
          if (newPassword !== repeatPassword) { setMismatch(true); return; }
          setMismatch(false); passwordChange.mutate();
        }}>
          <p className={text}>{t("Your other devices are signed out, and we email you to confirm.")}</p>
          <PasswordInput name={t("Your current password")} value={password} onChange={setPassword} testId="input-current-password" />
          <PasswordInput name={t("New password, 10 or more characters")} value={newPassword} onChange={setNewPassword} next testId="input-new-password" />
          <PasswordInput name={t("New password again")} value={repeatPassword} onChange={(value) => { setRepeatPassword(value); setMismatch(false); }} next invalid={mismatch} testId="input-repeat-password" />
          {mismatch && <p role="alert" className="text-[15px] text-destructive">{t("The two new passwords don't match.")}</p>}
          <Outcome failed={passwordChange.error} />
          <button type="submit" disabled={passwordChange.isPending || !password || !newPassword || !repeatPassword} className={wide} data-testid="button-save-password">{passwordChange.isPending ? t("Saving…") : t("Save new password")}</button>
        </form>)}

      {open === "app" && <>
        {saveFirst && codesShowing && <p role="alert" className="rounded-lg bg-amber-500/15 px-3 py-2.5 text-[15px] font-medium text-amber-800 dark:text-amber-300">{t("Save these codes first, then press I've saved them. They are not shown again.")}</p>}
        <AuthenticatorAppPart settings={settings} onSettings={keep} onCodes={setCodesShowing} />
      </>}

      {open === "codes" && (!settings ? notHere : <div className="space-y-4">
        <p className={text}>{app?.enabled
          ? t("Your authenticator app confirms each sign-in, so we don't email you codes.")
          : settings.signinCodeRequiredByRole
            ? (settings as { signinCodeRequiredByPolicy?: boolean }).signinCodeRequiredByPolicy
              ? t("ORKIVA asks every account to confirm each sign-in with a code we email you.")
              : t("Your role always confirms each sign-in with a code we email you.")
            : t("Each time you sign in, we email you a code to finish. Someone with only your password can't get in.")}</p>
        {said ? <Outcome said={said} /> : !settings.signinCodeRequiredByRole && !app?.enabled && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); codes.mutate(); }}>
          <PasswordInput name={t("Your current password")} value={password} onChange={setPassword} testId="input-privacy-password" />
          <Outcome failed={codes.error} />
          <button type="submit" disabled={codes.isPending || !password} className={wide} data-testid="button-toggle-signin-code">{codes.isPending ? t("Saving…") : settings.signinCode ? t("Turn off") : t("Turn on")}</button>
        </form>}
      </div>)}

      {open === "others" && <div className="space-y-4">
        <p className={text}>{t("Sign out everywhere else, for example a shared or lost computer. This device stays signed in.")}</p>
        <Outcome said={said} failed={others.error} />
        {!said && <button type="button" data-testid="button-sign-out-others" className={wide} disabled={others.isPending} onClick={() => others.mutate()}>{others.isPending ? t("Signing out…") : t("Sign out others")}</button>}
      </div>}

      {open === "marketing" && (!settings ? notHere : <div className="space-y-4">
        <p className={text}>{settings.marketingEmails ? t("On. You said yes to these. Emails about your account, bookings and bills always come.") : t("Off. We only email you about your account, bookings and bills.")}</p>
        <Outcome said={said} failed={marketing.error} />
        <button type="button" data-testid="button-toggle-marketing" className={`${quiet} w-full`} disabled={marketing.isPending} onClick={() => { setSaid(null); marketing.mutate(); }}>{settings.marketingEmails ? t("Turn off") : t("Turn on")}</button>
      </div>)}

      {open === "data" && <div className="space-y-4">
        <p className={text}>{t("Download what we keep about your account: your details, your roles and your sign-in history.")}</p>
        <Outcome said={said} failed={download.error} />
        <button type="button" data-testid="button-download-my-data" className={wide} disabled={download.isPending} onClick={() => { setSaid(null); download.mutate(); }}>{download.isPending ? t("Preparing…") : t("Download")}</button>
      </div>}

      {open === "delete" && <div className="space-y-4">
        <p className={text}>{settings?.deletionRequestedAt
          ? settings.deletionDueAt
            ? tf("You've asked us to delete your account. It will be done by {date}, and we'll email you.", { date: fmtDate(settings.deletionDueAt) })
            : t("You've asked us to delete your account. We'll finish within 30 days and email you.")
          : t("We remove your account and personal data within 30 days. Invoices are kept as long as the law asks.")}</p>
        {!settings?.deletionRequestedAt && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); removal.mutate(); }}>
          <PasswordInput name={t("Your current password to confirm deletion")} value={password} onChange={setPassword} />
          <Outcome failed={removal.error} />
          <button type="submit" disabled={removal.isPending || !password} data-testid="button-delete-account" className={`${plainButton} min-h-[50px] w-full bg-destructive text-[16px] font-semibold text-destructive-foreground hover:opacity-90`}>{removal.isPending ? t("Sending…") : t("Delete and sign out")}</button>
          <button type="button" className={`${quiet} w-full`} onClick={close}>{t("Keep my account")}</button>
        </form>}
      </div>}
    </Sheet>}
  </div>;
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

const SIGN_INS: Kind = { icon: ShieldCheck, color: THINGS.permit.color };

/** The sign-in and security record, for ORKIVA administrators and company owners. */
export function SecurityRecord() {
  const { session } = useWorkspace();
  const allowed = Boolean(session && (session.role === "Super Admin" || isCompanyOwner(session)));
  const record = useQuery({ queryKey: ["security-events"], queryFn: getSecurityEvents, enabled: allowed, retry: false });
  const [shown, setShown] = useState(10);
  if (!allowed) return null;
  const events = record.data?.events ?? [];
  return <Section testId="security-record" title={t("Sign-ins and security")} hint={t("Kept for one year. Network addresses are stored only as a code.")}>
    {record.isLoading ? <p className="text-[15px] text-muted-foreground">{t("Loading…")}</p>
      : record.isError ? <p className="text-[15px] text-muted-foreground">{t("The record couldn't be loaded right now.")}</p>
        : events.length === 0 ? <Empty kind={SIGN_INS} title={t("Nothing recorded yet.")} />
          : <><Rows label={t("Sign-ins and security")}>{events.slice(0, shown).map((event) => <Row key={event.id} lead={<Tile kind={/failed|denied|limited|suspended/.test(event.event) ? { ...SIGN_INS, color: "#b91c1c" } : SIGN_INS} />} title={t(EVENT_WORDS[event.event] ?? "A change was saved")}
            line={<time dateTime={event.at}>{fmtDateTime(event.at, { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }, "en-GB")}</time>} />)}</Rows>
          {events.length > shown && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setShown(shown + 20)}>{t("Show more")}</button>}</>}
  </Section>;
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
    <div role="region" aria-label={t("Updated terms")} data-testid="terms-update" className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3 text-[15px] sm:flex-row sm:items-center sm:justify-between">
      <p className="text-foreground/80">
        {settings.termsVersion ? t("We've updated our terms and privacy notice.") : t("Please read and agree to our terms and privacy notice.")}{" "}
        <Link href="/legal/terms" className="font-medium text-foreground underline">{t("Terms")}</Link> ·{" "}
        <Link href="/legal/privacy" className="font-medium text-foreground underline">{t("Privacy notice")}</Link>
      </p>
      <button type="button" data-testid="button-accept-terms" className={quiet} disabled={accept.isPending} onClick={() => accept.mutate()}>
        {accept.isPending ? t("Saving…") : t("I agree")}
      </button>
    </div>
  );
}
