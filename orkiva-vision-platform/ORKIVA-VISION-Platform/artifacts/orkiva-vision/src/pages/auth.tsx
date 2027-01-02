import { lh, siteLang, t, tf } from "@/lib/site-lang";
import { useAppArabic } from "@/lib/use-app-arabic";
import { track } from "@/lib/analytics";
import { LanguageSwitch } from "@/components/language-switch";
import { SkipLink } from "@/components/skip-link";
import { JoinLink } from "@/components/join-link";
import { FieldError, MARKED, useFormErrors } from "@/components/form-errors";
import { useJoinOpen } from "@/lib/signup-open";
import "@/auth.css";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Layers3,
  LockKeyhole,
  MonitorUp,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";
import { apiUrl } from "@/lib/api-url";
import { returnPathFor, safeReturnPath } from "@/lib/return-path";
import { PasswordSignup, ResendConfirmation } from "@/pages/account-pages";
import { demoAccountFor, DemoRolePicker } from "@/components/demo-role-picker";

type DemoAccount = {
  email: string;
  name: string;
  role: string;
  portal: PortalId;
  organizationName: string;
  homePath: string;
};

const referenceAuthenticationEnabled =
  import.meta.env.DEV || import.meta.env.VITE_REFERENCE_AUTH === "true";

const isReferenceSandbox =
  referenceAuthenticationEnabled &&
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    (import.meta.env.VITE_REFERENCE_SANDBOX === "true" &&
      [
        "demo-digital.orkiva.io",
        "demo.digital.orkiva.io",
        // Extra hosts for a sandbox build, such as its free hosting address.
        ...String(import.meta.env.VITE_REFERENCE_SANDBOX_HOSTS ?? "")
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean),
      ].includes(window.location.hostname)));

function readAuthEntry() {
  if (typeof window === "undefined")
    return { demoPortal: "", returnTo: "", startTour: false };
  const params = new URLSearchParams(window.location.search);
  // Microsoft and UAE PASS come back without the page asked for, so it waits in this tab until then.
  let returnTo = safeReturnPath(params.get("returnTo"));
  try {
    if (returnTo) window.sessionStorage.setItem(RETURN_KEY, returnTo);
    else if (window.location.hash.startsWith("#orkiva_challenge=")) returnTo = safeReturnPath(window.sessionStorage.getItem(RETURN_KEY));
    else window.sessionStorage.removeItem(RETURN_KEY);
  } catch { /* private mode */ }
  return {
    demoPortal: params.get("demo") ?? "",
    returnTo,
    startTour: params.get("tour") === "1",
  };
}

const RETURN_KEY = "orkiva-return-to";
/** The page to open now, which is then forgotten. */
function takeReturnPath(homePath: string, requested: string): string {
  try { window.sessionStorage.removeItem(RETURN_KEY); } catch { /* private mode */ }
  return returnPathFor(homePath, requested);
}

const portalLabels: Record<PortalId, string> = {
  advertiser: "Advertiser",
  agency: "Agency",
  publisher: "Publisher",
  creative: "Creative",
  approver: "Approvals",
  finance: "Finance",
  operations: "NOC",
  compliance: "Compliance",
  "ai-admin": "AI control",
  "workspace-admin": "Workspace admin",
  admin: "Platform admin",
};

function AuthMark() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-background">
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className="text-[16px] font-semibold tracking-[-.02em] text-foreground">
        {t("Orkiva")} <span className="font-normal text-muted-foreground">{t("Vision")}</span>
      </span>
    </span>
  );
}

/**
 * The second way in: Sign in with UAE PASS. Shown only once UAE PASS has approved ORKIVA and the server is set up.
 * It uses the official button artwork from the UAE PASS developer kit (public/uaepass/), as its design guidelines require,
 * and falls back to the plain label while that file isn't there.
 */
function UaePassButton() {
  const [artwork, setArtwork] = useState(true);
  return (
    <div className="mt-5" data-testid="uaepass">
      <div className="mb-4 flex items-center gap-3 text-[13px] text-muted-foreground">
        <span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" />
      </div>
      <a
        href={apiUrl(`/api/auth/uaepass/start?lang=${siteLang()}`)}
        className="flex min-h-12 w-full items-center justify-center rounded-xl border border-foreground/80 bg-background px-4 py-2 text-[14px] font-semibold text-foreground hover:bg-muted"
        aria-label={t("Sign in with UAE PASS")}
        data-testid="button-uaepass"
      >
        {artwork ? (
          <img src={`/uaepass/sign-in-with-uaepass-${siteLang()}.svg`} alt={t("Sign in with UAE PASS")} className="h-8" onError={() => setArtwork(false)} />
        ) : (
          t("Sign in with UAE PASS")
        )}
      </a>
    </div>
  );
}

export function AuthPage({
  mode = "sign-in",
}: {
  mode?: "sign-in" | "create-account";
}) {
  useAppArabic();
  const [, navigate] = useLocation();
  const { status, session, login, loginWithCode, register } = useWorkspace();
  const authEntry = useMemo(readAuthEntry, []);
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [referencePassword, setReferencePassword] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const form = useFormErrors();
  const { open: joinOpen } = useJoinOpen();
  const [challenge, setChallenge] = useState("");
  const [signInCode, setSignInCode] = useState("");
  const [codeNote, setCodeNote] = useState("");
  const [resending, setResending] = useState(false);
  // How the code step is confirmed: a code from the person's authenticator app, or one we emailed.
  const [codeMethod, setCodeMethod] = useState<"app" | "email">("email");
  const [useRecovery, setUseRecovery] = useState(false);
  const [registration, setRegistration] = useState({
    name: "",
    email: "",
    company: "",
    accountType: "advertiser" as "advertiser" | "agency" | "publisher",
  });

  const [accountsFailed, setAccountsFailed] = useState(false);
  const [accountsTry, setAccountsTry] = useState(0);
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    if (!isReferenceSandbox) return;
    setAccountsFailed(false);
    fetch(apiUrl("/api/auth/demo-accounts"))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data?.accounts) { setAccountsFailed(true); return; }
        setAccounts(data.accounts);
        if (typeof data.password === "string") {
          setReferencePassword(data.password);
          setPassword(data.password);
        }
        const requestedDemo = data.accounts.find(
          (account: DemoAccount) => account.portal === authEntry.demoPortal,
        );
        if (requestedDemo) setEmail(requestedDemo.email);
      })
      .catch(() => setAccountsFailed(true));
  }, [authEntry.demoPortal, accountsTry]);
  useEffect(() => {
    // Sessions are never taken from the address bar: an old link with #orkiva_token= is dropped
    // unread, so nobody can be signed in to someone else's account by a crafted link.
    if (typeof window !== "undefined" && window.location.hash.startsWith("#orkiva_token="))
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
  }, []);
  useEffect(() => {
    // Microsoft and UAE PASS sign-ins come back here with a one-time code challenge in the URL fragment
    // (never a session): the code box asks for the code ORKIVA just emailed. The challenge is taken out
    // of the address bar at once.
    if (typeof window === "undefined" || !window.location.hash.startsWith("#orkiva_challenge=")) return;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const value = fragment.get("orkiva_challenge") ?? "";
    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(value)) return;
    // Signing out later also ends the UAE PASS session, as UAE PASS asks of every service.
    if (fragment.get("via") === "uaepass") window.sessionStorage.setItem("orkiva-signed-in-via", "uaepass");
    else window.sessionStorage.removeItem("orkiva-signed-in-via");
    setCodeMethod(fragment.get("method") === "app" ? "app" : "email");
    setUseRecovery(false);
    setChallenge(value);
    setSignInCode("");
  }, []);
  const resendCode = async () => {
    if (!challenge || resending) return;
    setResending(true);
    setError("");
    setCodeNote("");
    try {
      const response = await fetch(apiUrl("/api/auth/login/code/resend"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ challenge }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; error?: string; code?: string };
      if (!response.ok) {
        if (data.code === "CODE_EXPIRED") { setChallenge(""); setSignInCode(""); }
        setError(data.error ?? "A new code couldn't be sent. Sign in again.");
        return;
      }
      setSignInCode("");
      setCodeNote(data.message ?? "We emailed you a new 6-digit code. The earlier code no longer works.");
    } catch {
      setError("Couldn't reach ORKIVA. Check your connection and try again.");
    } finally {
      setResending(false);
    }
  };
  const [uaePassOn, setUaePassOn] = useState(false);
  // Where email isn't switched on, a code can't arrive, so the code step says so instead of "we emailed".
  const [emailOff, setEmailOff] = useState(false);
  useEffect(() => {
    fetch(apiUrl("/api/auth/options"))
      .then((response) => (response.ok ? response.json() : null))
      .then((options: { uaePass?: boolean; email?: { configured?: boolean } } | null) => {
        setUaePassOn(Boolean(options?.uaePass));
        setEmailOff(options?.email?.configured === false);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    // UAE PASS's own wording for each case, from its design guidelines.
    const code = new URLSearchParams(window.location.search).get("uaepass_error");
    if (!code) return;
    const messages: Record<string, string> = {
      cancelled: "User cancelled the login.",
      sop1: "You are not eligible to access this service. Your account is either not upgraded or you have a visitor account. Please contact ORKIVA VISION to access the services.",
      not_registered: "This Service is only for registered users, please contact ORKIVA VISION in order to access the services",
      suspended: "This ORKIVA VISION account is suspended. Contact ORKIVA support.",
      staff: "UAE PASS can't be used for ORKIVA team or government reviewer accounts. Sign in with your email and password instead.",
      locked: "Too many wrong codes for this account. Wait 30 minutes, then sign in again.",
    };
    setError(messages[code] ?? "Something went wrong during the login, please try again later!");
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("oidc_error");
    if (!code) return;
    const messages: Record<string, string> = {
      not_configured: "Organization SSO is not configured yet.",
      not_authorized:
        "Your Entra account is not assigned to an ORKIVA workspace.",
      state: "The SSO request expired. Please try again.",
      exchange:
        "Microsoft sign-in could not be completed. Please try again or contact your administrator.",
      mfa_required: "Microsoft sign-in needs multi-factor authentication. Set it up for your account, then try again.",
      suspended: "This account is suspended. Contact ORKIVA support.",
      locked: "Too many wrong codes for this account. Wait 30 minutes, then sign in again.",
    };
    setError(messages[code] ?? "Organization SSO could not be completed.");
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);
  // The demo's role chosen on the website, until it has been opened once.
  const wantedDemo = isReferenceSandbox ? demoAccountFor(authEntry.demoPortal) : "";
  const autoOpened = useRef(false);
  useEffect(() => {
    if (status === "authenticated" && session) {
      // Someone still in the demo as one person chose another: wait for that one to open.
      if (wantedDemo && !autoOpened.current && session.email !== wantedDemo) return;
      if (authEntry.startTour)
        window.sessionStorage.setItem("orkiva-force-product-guide", "1");
      navigate(
        mode === "create-account"
          ? "/onboarding"
          : takeReturnPath(session.homePath, authEntry.returnTo),
      );
    }
  }, [status, session, mode, navigate, authEntry]);

  const selected = useMemo(
    () => accounts.find((account) => account.email === email),
    [accounts, email],
  );
  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.check(event.currentTarget)) { setError(""); setErrorCode(""); return; }
    setPending(true);
    setError("");
    setErrorCode("");
    setCodeNote("");
    // A password sign-in isn't a UAE PASS one: signing out later shouldn't go through UAE PASS.
    if (!challenge) window.sessionStorage.removeItem("orkiva-signed-in-via");
    try {
      const next = challenge
        ? await loginWithCode(challenge, signInCode, codeMethod === "app" && useRecovery ? "recovery" : "code")
        : await login(email, password);
      const via = challenge ? window.sessionStorage.getItem("orkiva-signed-in-via") : null;
      track("login", { method: via === "uaepass" ? "uae_pass" : challenge ? (codeMethod === "app" ? (useRecovery ? "recovery_code" : "authenticator_app") : "email_code") : "password" });
      if (authEntry.startTour)
        window.sessionStorage.setItem("orkiva-force-product-guide", "1");
      navigate(takeReturnPath(next.homePath, authEntry.returnTo));
    } catch (reason) {
      const failure = reason as { code?: string; challenge?: string; method?: "app" | "email" };
      if (failure?.code === "CODE_REQUIRED" && failure.challenge) {
        setCodeMethod(failure.method === "app" ? "app" : "email");
        setUseRecovery(false);
        setChallenge(failure.challenge);
        setSignInCode("");
        return;
      }
      if (failure?.code === "CODE_EXPIRED" || failure?.code === "CODE_LOCKED") {
        setChallenge("");
        setSignInCode("");
        setCodeNote("");
        window.sessionStorage.removeItem("orkiva-signed-in-via");
      }
      const message = reason instanceof Error ? reason.message : "Sign in failed";
      setErrorCode(failure?.code ?? "");
      // Said at the field it is about. A wrong email or password could be either, so both are marked and one message names both.
      if (failure?.code === "CODE_WRONG" || failure?.code === "CODE_REUSED" || failure?.code === "RECOVERY_CODE_WRONG") { form.show({ code: t(message) }); return; }
      setError(message);
      if (failure?.code === "INVALID_CREDENTIALS") form.show({ email: MARKED, password: MARKED });
    } finally {
      setPending(false);
    }
  };
  // The demo's role picker: one tap signs in as that sample account, with the demo's own password.
  const [demoBusy, setDemoBusy] = useState("");
  const [demoError, setDemoError] = useState("");
  const pickDemoAccount = async (accountEmail: string) => {
    if (demoBusy) return;
    setDemoBusy(accountEmail);
    setDemoError("");
    try {
      const next = await login(accountEmail, referencePassword);
      track("login", { method: "demo" });
      navigate(takeReturnPath(next.homePath, authEntry.returnTo));
    } catch (reason) {
      setDemoError(reason instanceof Error ? reason.message : "Sign in failed");
    } finally {
      setDemoBusy("");
    }
  };
  // The role was already chosen on the demo page: open it, instead of asking a second time. The choice is
  // taken out of the address first, so Back or a later visit to this page shows the roles again.
  useEffect(() => {
    if (!wantedDemo || autoOpened.current || status === "loading" || session?.email === wantedDemo) return;
    if (!referencePassword || !accounts.some((account) => account.email === wantedDemo)) return;
    autoOpened.current = true;
    window.history.replaceState({}, document.title, window.location.pathname);
    void pickDemoAccount(wantedDemo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, referencePassword, status]);
  const submitRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.check(event.currentTarget)) { setError(""); return; }
    setPending(true);
    setError("");
    try {
      await register(registration);
      track("sign_up", { method: "password" });
      navigate("/onboarding");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Account creation failed",
      );
    } finally {
      setPending(false);
    }
  };
  const accountTypeOptions = [
    {
      type: "advertiser" as const,
      label: "Advertiser",
      detail: "Book screens for your ads.",
      icon: Target,
    },
    {
      type: "agency" as const,
      label: "Agency",
      detail: "Book for your clients.",
      icon: Layers3,
    },
    {
      type: "publisher" as const,
      label: "Screen owner",
      detail: "List screens and earn.",
      icon: MonitorUp,
    },
  ];

  return (
    <div className="pg-auth-page min-h-[100dvh] bg-background text-foreground">
      <div className="grid min-h-[100dvh]">

        <SkipLink />
        <main id="app-main" tabIndex={-1} className="flex min-h-screen flex-col outline-none">
          <div className="safe-top safe-sides flex h-[72px] items-center justify-between border-b border-border">
            <Link href={lh("/")} className="flex min-h-11 shrink-0 items-center whitespace-nowrap">
              <AuthMark />
            </Link>
            <div className="flex items-center gap-2 sm:gap-5">
            <Link
              href={lh("/")}
              className="hidden min-h-11 items-center gap-2 whitespace-nowrap text-[14px] font-semibold text-foreground/80 hover:text-foreground min-[480px]:inline-flex"
            >
              {/* On small phones the logo is the way back, so the header stays on one line. */}
              <ArrowLeft size={14} /> {t("Back to website")}
            </Link>
            <LanguageSwitch />
            <span className="hidden text-[14px] text-foreground/80 sm:block">
              {/* While accounts are closed there is nothing to create: the way on is under the form. */}
              {mode === "sign-in" ? joinOpen && (
                <>
                  {t("New to Orkiva Vision?")}{t(" ")}
                  <Link
                    href={lh("/create-account")}
                    className="ms-1 font-semibold text-accent"
                  >
                    {t("Create account")}
                  </Link>
                </>
              ) : (
                <>
                  {t("Already have an account?")}{t(" ")}
                  <Link
                    href={lh("/sign-in")}
                    className="ms-1 font-semibold text-accent"
                  >
                    {t("Sign in")}
                  </Link>
                </>
              )}
            </span>
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-[860px] flex-1 items-start px-5 py-10 sm:items-center sm:px-8 sm:py-12">
            {mode === "sign-in" ? (
              <div className={isReferenceSandbox ? "grid w-full gap-10 lg:grid-cols-[1.2fr_.8fr] lg:items-start" : "mx-auto w-full max-w-[420px]"}>
                {isReferenceSandbox ? (
                  <div className="order-first min-w-0">
                    <DemoRolePicker accounts={accounts} failed={accountsFailed} onRetry={() => setAccountsTry((n) => n + 1)} busyEmail={demoBusy} onPick={(accountEmail) => void pickDemoAccount(accountEmail)} />
                    {demoError && (
                      <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-[14px] text-destructive">{t(demoError)}</div>
                    )}
                  </div>
                ) : null}
                <form
                  noValidate
                  onInput={form.onInput}
                  onSubmit={submitLogin}
                  className={`auth-signin-panel self-start ${isReferenceSandbox ? "order-last border-t border-border pt-8 lg:border-t-0 lg:pt-0" : ""}`}
                >
                  {isReferenceSandbox ? (
                    <>
                      <h2 className="text-[20px] font-semibold leading-tight tracking-[-.02em]">{t("Or sign in with an email")}</h2>
                      <p className="mt-2 text-[14px] leading-6 text-foreground/80">{t("Any sample account's email works here, with the password already filled in.")}</p>
                    </>
                  ) : (
                    <>
                      <h1 className="text-[30px] font-semibold leading-[1.05] tracking-[-.02em]">
                        {t("Welcome back")}
                      </h1>
                      <p className="mt-3 text-[16px] leading-6 text-foreground/80">
                        {t("Sign in with your email.")}
                      </p>
                    </>
                  )}
                  {challenge ? (
                    <div className="mt-7">
                      <p className="text-[13px] leading-5 text-foreground/80" data-testid="sign-in-code-intro">
                        {codeMethod === "app" ? (
                          useRecovery
                            ? t("Enter one of the recovery codes you saved when you turned on your authenticator app. Each code works once.")
                            : t("Enter the code from your authenticator app.")
                        ) : emailOff ? (
                          <span data-testid="sign-in-email-off">
                            {t("This account needs a sign-in code by email, and our emails aren't switched on yet.")}{" "}
                            <Link href={lh("/contact")} className="font-semibold text-foreground underline">{t("Contact us")}</Link>{" "}
                            {t("and we'll help you sign in. If you already have a code, enter it below.")}
                          </span>
                        ) : email ? (
                          <>{t("We emailed a 6-digit code to")} <b dir="ltr">{email}</b>{t(". It expires in 10 minutes.")}</>
                        ) : (
                          t("We emailed a 6-digit code to the address on your ORKIVA account. It expires in 10 minutes.")
                        )}
                      </p>
                      <label className="mt-4 block">
                        <span className="auth-label">{codeMethod === "app" && useRecovery ? t("Recovery code") : t("Sign-in code")}</span>
                        {codeMethod === "app" && useRecovery ? (
                          <input
                            key="recovery"
                            {...form.field("code")}
                            data-testid="input-recovery-code"
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            maxLength={20}
                            required
                            autoFocus
                            value={signInCode}
                            onChange={(event) => setSignInCode(event.target.value)}
                            className="auth-field"
                          />
                        ) : (
                          <input
                            key="code"
                            {...form.field("code")}
                            data-problem="Enter the 6 digits of the code."
                            data-testid="input-sign-in-code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9 ]{6,7}"
                            maxLength={7}
                            required
                            autoFocus
                            value={signInCode}
                            onChange={(event) => setSignInCode(event.target.value)}
                            className="auth-field"
                          />
                        )}
                        <FieldError form={form} name="code" />
                      </label>
                      {error && (
                        <div role="alert" className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-[14px] leading-5 text-destructive">
                          {t(error)}
                        </div>
                      )}
                      {codeNote && !error && (
                        <p role="status" className="mt-4 text-[14px] leading-5 text-foreground/80">{t(codeNote)}</p>
                      )}
                      <button
                        data-testid="button-sign-in-code"
                        disabled={pending}
                        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-foreground text-background hover:opacity-90 px-4 py-3.5 text-[14px] font-semibold disabled:opacity-60"
                      >
                        {t(pending ? "Checking…" : "Finish signing in")} <ArrowRight size={14} />
                      </button>
                      {codeMethod === "app" ? (
                        <button
                          type="button"
                          data-testid="button-use-recovery-code"
                          onClick={() => { setUseRecovery(!useRecovery); setSignInCode(""); setError(""); }}
                          className="mt-1 min-h-11 w-full text-center text-[14px] text-muted-foreground underline-offset-4 hover:underline"
                        >
                          {useRecovery ? t("Use the code from my app") : t("Use a recovery code")}
                        </button>
                      ) : emailOff ? null : (
                        <button
                          type="button"
                          data-testid="button-resend-sign-in-code"
                          disabled={resending}
                          onClick={() => void resendCode()}
                          className="mt-1 min-h-11 w-full text-center text-[14px] text-muted-foreground underline-offset-4 hover:underline disabled:opacity-60"
                        >
                          {t(resending ? "Sending…" : "Send a new code")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setChallenge(""); setSignInCode(""); setError(""); setCodeNote(""); setCodeMethod("email"); setUseRecovery(false); window.sessionStorage.removeItem("orkiva-signed-in-via"); }}
                        className="mt-1 min-h-11 w-full text-center text-[14px] text-muted-foreground underline-offset-4 hover:underline"
                      >
                        {t("Start again")}
                      </button>
                    </div>
                  ) : (
                  <>
                      <label className="mt-7 block">
                        <span className="auth-label">{t("Email")}</span>
                        <input
                          data-testid="input-sign-in-email"
                          {...form.field("email", error ? "sign-in-error" : undefined)}
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          className="auth-field"
                        />
                        <FieldError form={form} name="email" />
                      </label>
                      <label className="mt-4 block">
                        <span className="auth-label">{t("Password")}</span>
                        <span className="relative block">
                          <input
                            data-testid="input-sign-in-password"
                            {...form.field("password", error ? "sign-in-error" : undefined)}
                            type={showPassword ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(event) =>
                              setPassword(event.target.value)
                            }
                            className="auth-field pe-11"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((value) => !value)}
                            className="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label={
                              t(showPassword ? "Hide password" : "Show password")
                            }
                          >
                            {showPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </span>
                        <FieldError form={form} name="password" />
                      </label>
                      {selected && (
                        <div className="mt-4 rounded-xl border border-foreground/25 bg-muted p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[13px] font-semibold">
                                {t(selected.organizationName)}
                              </div>
                              <div className="mt-1 text-[13px] text-muted-foreground">
                                {t(selected.role)}
                              </div>
                            </div>
                            <span className="rounded-md bg-muted px-2 py-1 text-[13px] text-muted-foreground">
                              {t(portalLabels[selected.portal])}
                            </span>
                          </div>
                        </div>
                      )}
                      {error && (
                        <div
                          id="sign-in-error"
                          role="alert"
                          className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-[14px] leading-5 text-destructive"
                        >
                          {t(error)}
                        </div>
                      )}
                      {errorCode === "EMAIL_NOT_VERIFIED" && (
                        <ResendConfirmation email={email} />
                      )}
                      <button
                        data-testid="button-sign-in"
                        disabled={pending}
                        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-foreground text-background hover:opacity-90 px-4 py-3.5 text-[14px] font-semibold disabled:opacity-60"
                      >
                        {t(pending ? "Verifying…" : "Sign in")}{t(" ")}
                        <ArrowRight size={14} />
                      </button>
                      <div className="mt-4 flex items-center justify-between gap-3 text-[14px] text-muted-foreground">
                        <Link
                          href={lh("/auth/forgot-password")}
                          className="inline-flex min-h-11 items-center font-semibold text-accent"
                        >
                          {t("Forgot password?")}
                        </Link>
                      </div>
                      {uaePassOn && !challenge && <UaePassButton />}
                      {isReferenceSandbox ? null : (
                        <a
                          href={lh(apiUrl("/api/auth/oidc/start"))}
                          className="mt-4 inline-flex min-h-11 items-center gap-2 text-[14px] font-semibold text-muted-foreground hover:text-foreground"
                        >
                          <LockKeyhole size={13} /> {t("ORKIVA team? Sign in with Microsoft")}
                        </a>
                      )}
                      {!isReferenceSandbox && (
                        <p className="mt-8 border-t border-border pt-6 text-[15px] text-foreground/80">
                          {t("New here?")}{t(" ")}
                          <JoinLink to="/create-account" className="inline-flex min-h-11 items-center font-semibold text-accent">
                            {t("Create a free account")}
                          </JoinLink>
                        </p>
                      )}
                  </>
                  )}
                </form>
              </div>
            ) : isReferenceSandbox ? (
              <form
                noValidate
                onInput={form.onInput}
                onSubmit={submitRegistration}
                className="mx-auto w-full max-w-[560px]"
              >
                <h1 className="text-[30px] font-semibold leading-[1.05] tracking-[-.02em]">
                  {t("Create your workspace")}
                </h1>
                <p className="mt-3 text-[16px] leading-6 text-foreground/80">
                  {t("You become its first admin.")}
                </p>
                <div className="auth-role-doorways mt-7 grid grid-cols-3 gap-2">
                  {accountTypeOptions.map(
                    ({ type, label, detail, icon: Icon }) => (
                      <button
                        type="button"
                        key={type}
                        onClick={() =>
                          setRegistration((current) => ({
                            ...current,
                            accountType: type,
                          }))
                        }
                        aria-pressed={registration.accountType === type}
                        className={`auth-role-door rounded-xl border px-3 py-3 text-start ${registration.accountType === type ? "border-foreground bg-muted text-foreground" : "border-border bg-muted/50 text-muted-foreground"}`}
                      >
                        <span className="auth-role-visual">
                          <Icon size={22} />
                        </span>
                        <strong>{t(label)}</strong>
                        <small>{t(detail)}</small>
                      </button>
                    ),
                  )}
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className="auth-label">{t("Full name")}</span>
                    <input
                      required
                      {...form.field("name")}
                      autoComplete="name"
                      minLength={2}
                      value={registration.name}
                      onChange={(event) =>
                        setRegistration((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      className="auth-field"
                      placeholder={t("Your name")}
                    />
                    <FieldError form={form} name="name" />
                  </label>
                  <label>
                    <span className="auth-label">{t("Work email")}</span>
                    <input
                      required
                      {...form.field("email")}
                      type="email"
                      autoComplete="email"
                      value={registration.email}
                      onChange={(event) =>
                        setRegistration((current) => ({
                          ...current,
                          email: event.target.value,
                        }))
                      }
                      className="auth-field"
                      placeholder={t("you@company.com")}
                    />
                    <FieldError form={form} name="email" />
                  </label>
                </div>
                <label className="mt-4 block">
                  <span className="auth-label">{t("Organization name")}</span>
                  <input
                    required
                    {...form.field("company")}
                    autoComplete="organization"
                    minLength={2}
                    value={registration.company}
                    onChange={(event) =>
                      setRegistration((current) => ({
                        ...current,
                        company: event.target.value,
                      }))
                    }
                    className="auth-field"
                    placeholder={t("Company or network")}
                  />
                  <FieldError form={form} name="company" />
                </label>
                <div className="mt-5 rounded-xl border border-border bg-muted/50 p-4 text-[12px] leading-5 text-muted-foreground">
                  <LockKeyhole size={15} className="mb-2 text-accent" />
                  {t("Sample workspace for testing. Live accounts confirm their email first.")}
                </div>
                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-[12px] text-destructive"
                  >
                    {t(error)}
                  </div>
                )}
                <button
                  disabled={pending}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-foreground text-background hover:opacity-90 px-4 py-3.5 text-[14px] font-semibold disabled:opacity-60"
                >
                  {t(pending ? "Creating workspace…" : "Create workspace")}{t(" ")}
                  <ArrowRight size={14} />
                </button>
              </form>
            ) : (
              <PasswordSignup />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
