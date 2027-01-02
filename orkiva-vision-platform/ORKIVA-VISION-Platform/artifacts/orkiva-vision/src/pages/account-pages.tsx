import { carrySiteLanguageIntoApp, lh, t, tf } from "@/lib/site-lang";
import { useAppArabic } from "@/lib/use-app-arabic";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, ShieldCheck, Eye, EyeOff, KeyRound, LockKeyhole, Mail, Megaphone, MonitorPlay, Users, Loader2 } from "lucide-react";
import { Tile } from "@/components/rows";
import type { Kind } from "@/lib/kinds";
import { Link, useLocation } from "wouter";
import {
  acceptInvite, confirmSignUp, forgotPassword, landingFor, resendConfirmation, resetPassword, signUp, takeTokenFromUrl,
  type AccountFailure, type AccountType,
} from "@/lib/account-client";
import { FieldError, useFormErrors, type FormErrors } from "@/components/form-errors";
import { SkipLink } from "@/components/skip-link";
import { demoAvailable } from "@/lib/demo-link";
import { useSignupOpen } from "@/lib/signup-open";
import { useWorkspace } from "@/lib/workspace-context";
import { primeHumanCheck } from "@/lib/human-check";
import { track } from "@/lib/analytics";
import "@/auth.css";

/** Says that the form is protected by ORKIVA's own human check, which runs by itself. */
function HumanCheckNote() {
  return <p className="mt-3 flex items-center justify-center gap-1.5 text-[14px] leading-[1.45] text-muted-foreground"><ShieldCheck size={13} aria-hidden /> {t("Protected by ORKIVA's own security check. No outside service.")}</p>;
}

const problemOf = (error: unknown) => (error instanceof Error ? error.message : "That could not be completed.");

function PasswordField({ form, value, onChange, label = "Password", autoComplete = "new-password", hint }: { form: FormErrors; value: string; onChange: (value: string) => void; label?: string; autoComplete?: string; hint?: string }) {
  const [show, setShow] = useState(false);
  const uid = useId();
  return (
    <label className="mt-4 block">
      <span className="auth-label">{t(label)}</span>
      <span className="relative block">
        <input
          type={show ? "text" : "password"}
          required
          {...form.field("password", hint ? `${uid}-hint` : undefined)}
          minLength={autoComplete === "new-password" ? 10 : 1}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="auth-field pe-12"
        />
        <button type="button" onClick={() => setShow((v) => !v)} className="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground" aria-label={t(show ? "Hide password" : "Show password")}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      <FieldError form={form} name="password" />
      {hint && <span id={`${uid}-hint`} className="mt-1.5 block text-[14px] text-muted-foreground">{t(hint)}</span>}
    </label>
  );
}

function Problem({ text }: { text: string }) {
  if (!text) return null;
  return <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-[14px] leading-5 text-destructive">{t(text)}</div>;
}

function Note({ children }: { children: ReactNode }) {
  return <div role="status" className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-[14px] leading-5 text-emerald-700 dark:text-emerald-300">{children}</div>;
}

/** The field a message from the server is about, so it is said there. Anything else shows above the button. */
const FIELD_OF: Record<string, string> = {
  EMAIL_INVALID: "email", ACCOUNT_EXISTS: "email", NAME_REQUIRED: "name", COMPANY_REQUIRED: "company",
  PASSWORD_WEAK: "password", PASSWORD_SAME: "password", PASSWORD_MISMATCH: "password", TERMS_REQUIRED: "terms",
};

/** The same pictures and colours as the demo's roles and the help topics. */
const ACCOUNT_TYPES: Array<{ type: AccountType; label: string; detail: string; kind: Kind }> = [
  { type: "advertiser", label: "Brand", detail: "Run your ads.", kind: { icon: Megaphone, color: "#6941d9" } },
  { type: "agency", label: "Agency", detail: "Book for clients.", kind: { icon: Users, color: "#1d4ed8" } },
  { type: "publisher", label: "Screen owner", detail: "List screens, earn.", kind: { icon: MonitorPlay, color: "#475569" } },
];

/** Create an account with email and password. Nothing is created until the email is confirmed. */
export function PasswordSignup() {
  useAppArabic();
  const [form, setForm] = useState(() => {
    const wanted = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("as");
    const accountType: AccountType = wanted === "publisher" || wanted === "agency" ? wanted : "advertiser";
    return { name: "", email: "", company: "", accountType, password: "", acceptTerms: false, marketingEmails: false };
  });
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [resent, setResent] = useState("");
  const fields = useFormErrors();
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  // A new account opens from a link we email. Without email switched on here that link never arrives,
  // so the page says so instead of taking someone's details and leaving them waiting.
  const signup = useSignupOpen();
  const emailOff = signup.open === false;
  // The human check runs in the background while the form is filled in.
  useEffect(() => { primeHumanCheck("signup"); }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem("");
    if (!fields.check(event.currentTarget)) return;
    setPending(true);
    try {
      await signUp(form);
      track("sign_up", { method: "email" });
      setSentTo(form.email.trim());
    } catch (error) {
      const field = FIELD_OF[(error as AccountFailure).code ?? ""];
      if (field) fields.show({ [field]: t(problemOf(error)) }); else setProblem(problemOf(error));
    } finally { setPending(false); }
  };
  const resend = async () => {
    setResent(""); setProblem("");
    try { setResent((await resendConfirmation(sentTo)).message); } catch (error) { setProblem(problemOf(error)); }
  };

  if (sentTo) return (
    <section className="mx-auto w-full max-w-[520px]" data-testid="signup-check-email">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600"><Mail size={22} /></span>
      <h1 className="mt-5 text-[30px] font-semibold tracking-[-.02em]">{t("Check your email")}</h1>
      <p className="mt-3 text-[16px] leading-6 text-foreground/80">
        {t("We sent a link to")} <b className="text-foreground">{t(sentTo)}</b>{t(". Open it to finish.")}
      </p>
      <p className="mt-3 text-[14px] leading-5 text-muted-foreground">{t("Not there? Check spam.")}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={resend} className="min-h-11 rounded-xl border border-border px-4 text-[15px] font-semibold hover:bg-muted">{t("Send the link again")}</button>
        <button type="button" onClick={() => { setSentTo(""); setResent(""); }} className="min-h-11 rounded-xl px-4 text-[15px] font-semibold text-foreground/80 hover:text-foreground">{t("Use a different email")}</button>
      </div>
      {resent && <Note>{t(resent)}</Note>}
      <Problem text={t(problem)} />
    </section>
  );

  // The form is drawn only once it can be used, so it never shows for a moment and then goes away.
  if (!signup.known) return <div role="status" aria-label={t("Loading")} className="flex min-h-[320px] items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" size={22} /></div>;
  if (emailOff) return (
    <section className="mx-auto w-full max-w-[520px]" data-testid="signup-closed">
      <h1 className="text-[30px] font-semibold leading-[1.05] tracking-[-.02em]">{t("New accounts open soon")}</h1>
      <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t("A new account is confirmed by email, and our emails aren't switched on yet. Send us a message and we'll set yours up, or try everything now with sample data.")}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {demoAvailable && <Link href={lh("/demo")} className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-[16px] font-semibold text-background hover:opacity-90" data-testid="signup-closed-demo">{t("Try the demo")} <ArrowRight size={17} className="rtl-flip" /></Link>}
        <Link href={lh("/contact")} className="inline-flex min-h-[50px] items-center justify-center rounded-xl border border-border px-5 text-[16px] font-semibold hover:bg-muted" data-testid="signup-closed-contact">{t("Contact us")}</Link>
      </div>
    </section>
  );

  return (
    <form noValidate onInput={fields.onInput} onSubmit={submit} className="mx-auto w-full max-w-[560px]" data-testid="signup-form">
      <h1 className="text-[30px] font-semibold leading-[1.05] tracking-[-.02em]">{t("Create your account")}</h1>
      <p className="mt-2 text-[16px] leading-6 text-foreground/80">{t("Free to join. Pick what fits you.")}</p>
      {/* Three side by side on a phone too, so the form itself is on the first screen. */}
      <div className="mt-5 grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("Account type")}>
        {ACCOUNT_TYPES.map(({ type, label, detail, kind }) => {
          const on = form.accountType === type;
          return (
            <button
              type="button" key={type} role="radio" aria-checked={on} onClick={() => set({ accountType: type })}
              className={`relative flex min-h-[96px] min-w-0 flex-col items-center gap-2 rounded-xl border px-2 py-3 text-center transition-colors sm:items-start sm:px-3 sm:text-start ${on ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-border hover:bg-muted/60"}`}
            >
              <Tile kind={kind} size={36} />
              <span className="min-w-0"><strong className="block text-[15px] font-semibold leading-5">{t(label)}</strong><small className="hidden text-[14px] leading-5 text-muted-foreground sm:block">{t(detail)}</small></span>
              {/* A tick, so the picked type shows by shape as well as by colour. */}
              {on && <CheckCircle2 size={18} aria-hidden className="absolute end-1.5 top-1.5 text-accent" />}
            </button>
          );
        })}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label><span className="auth-label">{t("Full name")}</span><input required {...fields.field("name")} minLength={2} autoComplete="name" value={form.name} onChange={(e) => set({ name: e.target.value })} className="auth-field" placeholder={t("Your name")} /><FieldError form={fields} name="name" /></label>
        <label><span className="auth-label">{t("Email")}</span><input required {...fields.field("email")} type="email" autoComplete="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className="auth-field" placeholder={t("you@company.com")} /><FieldError form={fields} name="email" /></label>
      </div>
      <label className="mt-4 block">
        <span className="auth-label">{t(form.accountType === "publisher" ? "Company or screen network" : "Company or brand")}</span>
        <input required {...fields.field("company")} minLength={2} autoComplete="organization" value={form.company} onChange={(e) => set({ company: e.target.value })} className="auth-field" placeholder={t(form.accountType === "publisher" ? "e.g. Marina Screens" : "e.g. Harbor Coffee")} />
        <FieldError form={fields} name="company" />
      </label>
      <PasswordField form={fields} value={form.password} onChange={(password) => set({ password })} hint={t("At least 10 characters.")} />
      <ConsentBox
        form={fields} checked={form.acceptTerms} onChange={(acceptTerms) => set({ acceptTerms })} required testId="checkbox-accept-terms"
      >
        {t("I agree to the")} <Link href={lh("/legal/terms")} className="font-semibold text-foreground underline">{t("terms")}</Link> {t("and have read the")} <Link href={lh("/legal/privacy")} className="font-semibold text-foreground underline">{t("privacy notice")}</Link>.
      </ConsentBox>
      <ConsentBox checked={form.marketingEmails} onChange={(marketingEmails) => set({ marketingEmails })} testId="checkbox-marketing-emails">
        {t("Send me news and offers by email. You can stop them any time in Settings.")}
      </ConsentBox>
      <Problem text={t(problem)} />
      <button disabled={pending} className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground hover:opacity-90 px-4 text-[16px] font-semibold disabled:opacity-60">
        {t(pending ? "Creating your account…" : "Create account")} <ArrowRight size={17} className="rtl-flip" />
      </button>
      <HumanCheckNote />
    </form>
  );
}

/** A tick box for a yes the person gives themselves. Never ticked in advance. */
function ConsentBox({ form, checked, onChange, required, testId, children }: { /** Given for a box that has to be ticked. */ form?: FormErrors; checked: boolean; onChange: (value: boolean) => void; required?: boolean; testId: string; children: ReactNode }) {
  return (
    <label className="mt-4 flex cursor-pointer items-start gap-3 text-[14px] leading-5 text-foreground/80">
      <input
        type="checkbox" {...form?.field("terms")} required={required} checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId}
        className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-foreground"
      />
      <span className="min-w-0">{children}{form && <FieldError form={form} name="terms" />}</span>
    </label>
  );
}

/** Shown under the sign-in form when the email isn't confirmed yet. */
export function ResendConfirmation({ email }: { email: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-3">
      <button type="button" disabled={busy || !email} onClick={async () => {
        setBusy(true);
        try { setMessage((await resendConfirmation(email)).message); } catch (error) { setMessage(problemOf(error)); } finally { setBusy(false); }
      }} className="min-h-11 rounded-xl border border-border px-4 text-[15px] font-semibold hover:bg-muted disabled:opacity-60">
        {t(busy ? "Sending…" : "Send a new confirmation link")}
      </button>
      {message && <Note>{t(message)}</Note>}
    </div>
  );
}

type LinkKind = "verify" | "reset" | "invite" | "forgot";
const COPY: Record<LinkKind, { title: string; intro: string; action: string; icon: typeof Mail }> = {
  verify: { title: "Confirm your email", intro: "Enter the password you chose to finish.", action: "Confirm and sign in", icon: Mail },
  reset: { title: "Choose a new password", intro: "Other devices will be signed out.", action: "Save and sign in", icon: KeyRound },
  invite: { title: "Set your password", intro: "Choose a password to join your team.", action: "Save and sign in", icon: LockKeyhole },
  forgot: { title: "Reset your password", intro: "We will email you a reset link.", action: "Send the link", icon: Mail },
};

export function AccountLinkPage({ kind }: { kind: LinkKind }) {
  useAppArabic();
  const [, navigate] = useLocation();
  const { adoptSession } = useWorkspace();
  const [token] = useState(() => (kind === "forgot" ? "" : takeTokenFromUrl()));
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [expired, setExpired] = useState(false);
  const [sent, setSent] = useState("");
  const [agreed, setAgreed] = useState(false);
  const copy = COPY[kind];
  const signup = useSignupOpen();
  const emailOff = signup.open === false;
  const Icon = copy.icon;
  const fields = useFormErrors();

  useEffect(() => { document.documentElement.classList.remove("dark"); }, []);
  useEffect(() => { if (kind === "forgot") primeHumanCheck("forgot"); }, [kind]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem("");
    if (!fields.check(event.currentTarget)) return;
    setPending(true);
    try {
      if (kind === "forgot") { setSent((await forgotPassword(value)).message); return; }
      const issued = kind === "verify" ? await confirmSignUp(token, value) : kind === "reset" ? await resetPassword(token, value) : await acceptInvite(token, value, agreed);
      // A staff account confirms with the emailed code on the sign-in page before it gets a session.
      if ("challenge" in issued) { window.location.assign(`${lh("/sign-in")}#orkiva_challenge=${encodeURIComponent(issued.challenge)}${issued.method === "app" ? "&method=app" : ""}`); return; }
      await carrySiteLanguageIntoApp();
      const session = adoptSession(issued);
      navigate(kind === "verify" ? landingFor(session) : session.homePath);
    } catch (error) {
      const code = (error as AccountFailure).code;
      if (code === "LINK_EXPIRED") setExpired(true);
      const field = FIELD_OF[code ?? ""];
      if (field) fields.show({ [field]: t(problemOf(error)) }); else setProblem(problemOf(error));
    } finally { setPending(false); }
  };

  const missingToken = kind !== "forgot" && !token;
  return (
    <div className="pg-auth-page flex min-h-[100dvh] flex-col bg-background text-foreground" data-testid={`account-${kind}`}>
      <SkipLink />
      {/* The same top bar as the sign-in page, so these pages read as part of ORKIVA, with the way home. */}
      <div className="safe-top safe-sides flex h-[72px] shrink-0 items-center justify-between border-b border-border">
        <Link href={lh("/")} className="flex min-h-11 items-center gap-2.5" aria-label={t("Orkiva Vision home")}>
          <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-background" aria-hidden>
            <span className="absolute h-4 w-4 rounded-full border border-current" />
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
          </span>
          <span className="text-[16px] font-semibold tracking-[-.02em] text-foreground">{t("Orkiva")} <span className="font-normal text-muted-foreground">{t("Vision")}</span></span>
        </Link>
        {/* No language link here: these pages have one address, and a reload would lose the link from the email. */}
      </div>
      <main id="app-main" tabIndex={-1} className="flex flex-1 items-center justify-center px-5 pb-12 pt-4 outline-none max-sm:items-start">
        <div className="w-full max-w-[480px]">
        <Link href={lh("/sign-in")} className="mb-2 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft size={17} className="rtl-flip" /> {t("Back to sign in")}</Link>
        <div className="rounded-2xl border border-border bg-card p-5 sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground"><Icon size={20} /></span>
          <h1 className="mt-5 text-[30px] font-semibold leading-[1.1] tracking-[-.02em]">{t(copy.title)}</h1>
          {missingToken ? (
            <>
              <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t("This page needs the link from your email. Open the newest email from ORKIVA VISION and tap its button again.")}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href={lh("/sign-in")} className="inline-flex min-h-11 items-center rounded-xl bg-foreground text-background hover:opacity-90 px-4 text-[15px] font-semibold">{t("Go to sign in")}</Link>
                <Link href={lh("/auth/forgot-password")} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-[15px] font-semibold">{t("Reset my password")}</Link>
              </div>
            </>
          ) : kind === "forgot" && emailOff ? (
            <div data-testid="forgot-email-off">
              <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t("We can't send a reset link yet, because our emails aren't switched on. Send us a message from your work address, with your name and company, and we'll help you get back in.")}</p>
              <Link href={lh("/contact")} className="mt-5 inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-[16px] font-semibold text-background hover:opacity-90">{t("Contact us")} <ArrowRight size={17} className="rtl-flip" /></Link>
            </div>
          ) : sent ? (
            <div className="mt-5">
              <CheckCircle2 size={20} className="text-emerald-600" />
              <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t(sent)} {t("The link works for 1 hour.")}</p>
              <Link href={lh("/sign-in")} className="mt-5 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-accent">{t("Back to sign in")} <ArrowRight size={17} className="rtl-flip" /></Link>
            </div>
          ) : (
            <form noValidate onInput={fields.onInput} onSubmit={submit}>
              <p className="mt-3 text-[16px] leading-6 text-foreground/80">{t(copy.intro)}</p>
              {kind === "forgot" ? (
                <label className="mt-5 block"><span className="auth-label">{t("Email")}</span><input required {...fields.field("email")} type="email" autoComplete="email" value={value} onChange={(e) => setValue(e.target.value)} className="auth-field" /><FieldError form={fields} name="email" /></label>
              ) : (
                <PasswordField
                  form={fields} value={value} onChange={setValue}
                  label={t(kind === "verify" ? "Your password" : "New password")}
                  autoComplete={kind === "verify" ? "current-password" : "new-password"}
                  hint={t(kind === "verify" ? undefined : "At least 10 characters.")}
                />
              )}
              {kind === "invite" && (
                <ConsentBox form={fields} checked={agreed} onChange={setAgreed} required testId="checkbox-accept-terms">
                  {t("I agree to the")} <Link href={lh("/legal/terms")} className="font-semibold text-foreground underline">{t("terms")}</Link> {t("and have read the")} <Link href={lh("/legal/privacy")} className="font-semibold text-foreground underline">{t("privacy notice")}</Link>.
                </ConsentBox>
              )}
              <Problem text={t(problem)} />
              {expired ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={lh(kind === "verify" ? "/create-account" : "/auth/forgot-password")} className="inline-flex min-h-11 items-center rounded-xl bg-foreground text-background hover:opacity-90 px-4 text-[15px] font-semibold">{t(kind === "verify" ? "Sign up again" : "Get a new link")}</Link>
                  <Link href={lh("/sign-in")} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-[15px] font-semibold">{t("Sign in")}</Link>
                </div>
              ) : (
                <button disabled={pending} className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground hover:opacity-90 px-4 text-[16px] font-semibold disabled:opacity-60">
                  {t(pending ? "One moment…" : copy.action)} <ArrowRight size={17} className="rtl-flip" />
                </button>
              )}
              {kind === "forgot" && !sent && <HumanCheckNote />}
            </form>
          )}
          <p className="mt-6 border-t border-border pt-4 text-[14px] leading-[1.45] text-muted-foreground">{t("We never ask for your password by email or phone.")}</p>
        </div>
        </div>
      </main>
    </div>
  );
}
