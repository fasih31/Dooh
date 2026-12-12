import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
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
import { PasswordSignup, ResendConfirmation } from "@/pages/account-pages";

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
      ["demo-digital.orkiva.io", "demo.digital.orkiva.io"].includes(
        window.location.hostname,
      )));

function readAuthEntry() {
  if (typeof window === "undefined")
    return { demoPortal: "", returnTo: "", startTour: false };
  const params = new URLSearchParams(window.location.search);
  const requestedReturn = params.get("returnTo") ?? "";
  const permittedReturns = new Set([
    "/marketplace",
    "/app/advertiser",
    "/app/agency",
    "/app/publisher",
    "/app/creative",
    "/app/approvals",
    "/app/finance",
    "/app/operations",
    "/app/compliance",
    "/app/ai-control",
    "/app/admin",
  ]);
  return {
    demoPortal: params.get("demo") ?? "",
    returnTo: permittedReturns.has(requestedReturn) ? requestedReturn : "",
    startTour: params.get("tour") === "1",
  };
}

function authorizedReturnPath(
  session: { homePath: string; portal: PortalId },
  requestedReturn: string,
) {
  if (requestedReturn === session.homePath) return requestedReturn;
  if (
    requestedReturn === "/marketplace" &&
    ["advertiser", "agency", "admin"].includes(session.portal)
  )
    return requestedReturn;
  return session.homePath;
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
      <span className="relative flex h-9 w-9 items-center justify-center rounded-[11px] bg-[#7457ff] text-white shadow-[0_0_28px_rgba(116,87,255,.42)]">
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className="text-[16px] font-extrabold tracking-[-.055em] text-white">
        ORKIVA <span className="text-[#9b8aff]">GRID</span>
      </span>
    </span>
  );
}

export function AuthPage({
  mode = "sign-in",
}: {
  mode?: "sign-in" | "create-account";
}) {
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
  const [challenge, setChallenge] = useState("");
  const [signInCode, setSignInCode] = useState("");
  const [registration, setRegistration] = useState({
    name: "",
    email: "",
    company: "",
    accountType: "advertiser" as "advertiser" | "agency" | "publisher",
  });

  useEffect(() => {
    document.documentElement.classList.add("dark");
    if (!isReferenceSandbox) return;
    fetch(apiUrl("/api/auth/demo-accounts"))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data?.accounts) return;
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
      .catch(() => undefined);
  }, [authEntry.demoPortal]);
  useEffect(() => {
    // OIDC returns the short-lived signed ORKIVA session in the URL fragment so
    // it is never sent in web-server request logs. Verify it immediately and
    // perform a deterministic full-page transition to the authorized portal.
    if (
      typeof window === "undefined" ||
      !window.location.hash.startsWith("#orkiva_token=")
    )
      return;
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      "orkiva_token",
    );
    if (!token) return;
    window.sessionStorage.setItem("orkiva-session-token", token);
    window.history.replaceState(
      {},
      document.title,
      `${window.location.pathname}${window.location.search}`,
    );
    void fetch(apiUrl("/api/auth/session"), {
      headers: { authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          session?: { homePath: string; portal: PortalId };
        };
        if (!response.ok || !data.session)
          throw new Error("Session verification failed");
        window.location.replace(
          authorizedReturnPath(data.session, authEntry.returnTo),
        );
      })
      .catch(() => {
        window.sessionStorage.removeItem("orkiva-session-token");
        setError(
          "Microsoft sign-in completed, but the ORKIVA session could not be verified. Please try again.",
        );
      });
  }, [authEntry.returnTo]);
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
    };
    setError(messages[code] ?? "Organization SSO could not be completed.");
    window.history.replaceState({}, document.title, window.location.pathname);
  }, []);
  useEffect(() => {
    if (status === "authenticated" && session) {
      if (authEntry.startTour)
        window.sessionStorage.setItem("orkiva-force-product-guide", "1");
      navigate(
        mode === "create-account"
          ? "/onboarding"
          : authorizedReturnPath(session, authEntry.returnTo),
      );
    }
  }, [status, session, mode, navigate, authEntry]);

  const selected = useMemo(
    () => accounts.find((account) => account.email === email),
    [accounts, email],
  );
  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setErrorCode("");
    try {
      const next = challenge
        ? await loginWithCode(challenge, signInCode)
        : await login(email, password);
      if (authEntry.startTour)
        window.sessionStorage.setItem("orkiva-force-product-guide", "1");
      navigate(authorizedReturnPath(next, authEntry.returnTo));
    } catch (reason) {
      const failure = reason as { code?: string; challenge?: string };
      if (failure?.code === "CODE_REQUIRED" && failure.challenge) {
        setChallenge(failure.challenge);
        setSignInCode("");
        return;
      }
      if (failure?.code === "CODE_EXPIRED") {
        setChallenge("");
        setSignInCode("");
      }
      setError(reason instanceof Error ? reason.message : "Sign in failed");
      setErrorCode(failure?.code ?? "");
    } finally {
      setPending(false);
    }
  };
  const submitRegistration = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await register(registration);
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
      detail: "Find, plan, approve and prove campaigns.",
      icon: Target,
    },
    {
      type: "agency" as const,
      label: "Agency",
      detail: "Operate separate client portfolios and approvals.",
      icon: Layers3,
    },
    {
      type: "publisher" as const,
      label: "Media owner",
      detail: "Publish inventory, operate screens and reconcile revenue.",
      icon: MonitorUp,
    },
  ];

  return (
    <div className="pg-auth-page min-h-[100dvh] bg-[#070812] text-white">
      <div className="grid min-h-[100dvh] lg:grid-cols-[.92fr_1.08fr]">
        <aside className="relative hidden overflow-hidden border-r border-white/[.08] bg-[#0a0c17] p-12 lg:flex lg:flex-col">
          <div className="absolute inset-0 opacity-[.13] [background-image:linear-gradient(rgba(255,255,255,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.08)_1px,transparent_1px)] [background-size:52px_52px]" />
          <div className="absolute -left-40 top-1/3 h-96 w-96 rounded-full bg-[#7457ff]/25 blur-3xl" />
          <div className="absolute -right-40 bottom-0 h-96 w-96 rounded-full bg-[#2dd4bf]/10 blur-3xl" />
          <div className="relative">
            <Link href="/">
              <AuthMark />
            </Link>
          </div>
          <div className="relative my-auto max-w-xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#7457ff]/30 bg-[#7457ff]/10 px-3 py-1.5 font-mono text-[9px] tracking-[.16em] text-[#a99cff]">
              <Sparkles size={12} /> UAE AND SAUDI ARABIA
            </div>
            <h1 className="text-[clamp(44px,5vw,68px)] font-extrabold leading-[.95] tracking-[-.07em]">
              Book city screens.
              <br />
              <span className="text-[#42e2d0]">
                Or earn from yours.
              </span>
            </h1>
            <p className="mt-6 max-w-lg text-[15px] leading-7 text-white/48">
              Brands describe who they want to reach and book screens in a few
              minutes. Screen owners list their screens and get paid. Every ad
              is approved by the government before it plays.
            </p>
            <div className="mt-10 grid gap-3 sm:grid-cols-2">
              {[
                ["Government-approved ads", ShieldCheck],
                ["Pay only once approved", Building2],
                ["Your team, your access", KeyRound],
                ["AI picks the screens", Sparkles],
              ].map(([label, Icon]) => (
                <div
                  key={String(label)}
                  className="flex items-center gap-3 rounded-xl border border-white/[.08] bg-white/[.025] px-3 py-3 text-[11px] font-semibold text-white/62"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7457ff]/12 text-[#9b8aff]">
                    <Icon size={15} />
                  </span>
                  {String(label)}
                </div>
              ))}
            </div>
          </div>
          <div className="relative flex items-center gap-2 font-mono text-[8px] uppercase tracking-[.14em] text-white/25">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2dd4bf]" />{" "}
            {isReferenceSandbox
              ? "Reference environment · sample accounts only"
              : "Passwords are stored hashed · sessions expire after 2 hours"}
          </div>
        </aside>

        <main className="flex min-h-screen flex-col">
          <div className="flex h-[72px] items-center justify-between border-b border-white/[.08] px-5 sm:px-8">
            <Link href="/" className="flex min-h-11 items-center lg:hidden">
              <AuthMark />
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 text-[11px] font-bold text-white/48 hover:text-white"
            >
              <ArrowLeft size={14} /> Back to website
            </Link>
            <span className="hidden text-[10px] text-white/34 sm:block">
              {mode === "sign-in" ? (
                <>
                  New to GRID?{" "}
                  <Link
                    href="/create-account"
                    className="ml-1 font-bold text-[#9b8aff]"
                  >
                    Create account
                  </Link>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <Link
                    href="/sign-in"
                    className="ml-1 font-bold text-[#9b8aff]"
                  >
                    Sign in
                  </Link>
                </>
              )}
            </span>
          </div>
          <div className="mx-auto flex w-full max-w-[860px] flex-1 items-center px-5 py-12 sm:px-8">
            {mode === "sign-in" ? (
              <div className="grid w-full gap-10 xl:grid-cols-[.84fr_1.16fr]">
                <form
                  onSubmit={submitLogin}
                  className="auth-signin-panel self-start"
                >
                  <div className="font-mono text-[9px] uppercase tracking-[.18em] text-[#2dd4bf]">
                    SECURE ACCESS
                  </div>
                  <h2 className="mt-3 text-[32px] font-extrabold tracking-[-.055em]">
                    Sign in to your portal
                  </h2>
                  <p className="mt-2 text-[12px] leading-5 text-white/58">
                    {isReferenceSandbox
                      ? "Choose a local reference persona or enter assigned credentials."
                      : "Use the email and password you signed up with."}
                  </p>
                  {challenge ? (
                    <div className="mt-7">
                      <p className="text-[13px] leading-5 text-white/70">
                        We emailed a 6-digit code to <b>{email}</b>. Enter it to finish signing in. It works once and expires in 10 minutes.
                      </p>
                      <label className="mt-4 block">
                        <span className="auth-label">Sign-in code</span>
                        <input
                          data-testid="input-sign-in-code"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9 ]{6,7}"
                          maxLength={7}
                          required
                          autoFocus
                          value={signInCode}
                          onChange={(event) => setSignInCode(event.target.value)}
                          className="auth-field font-mono tracking-[.4em]"
                        />
                      </label>
                      {error && (
                        <div role="alert" className="mt-4 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-[13px] leading-5 text-red-200">
                          {error}
                        </div>
                      )}
                      <button
                        data-testid="button-sign-in-code"
                        disabled={pending}
                        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-4 py-3.5 text-[14px] font-extrabold disabled:opacity-60"
                      >
                        {pending ? "Checking…" : "Finish signing in"} <ArrowRight size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setChallenge(""); setSignInCode(""); setError(""); }}
                        className="mt-3 w-full text-center text-[12px] text-white/52 underline-offset-4 hover:underline"
                      >
                        Start again
                      </button>
                    </div>
                  ) : (
                  <>
                      <label className="mt-7 block">
                        <span className="auth-label">Email</span>
                        <input
                          data-testid="input-sign-in-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          className="auth-field"
                        />
                      </label>
                      <label className="mt-4 block">
                        <span className="auth-label">Password</span>
                        <span className="relative block">
                          <input
                            data-testid="input-sign-in-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(event) =>
                              setPassword(event.target.value)
                            }
                            className="auth-field pr-11"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((value) => !value)}
                            className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/35 hover:bg-white/[.04] hover:text-white"
                            aria-label={
                              showPassword ? "Hide password" : "Show password"
                            }
                          >
                            {showPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </span>
                      </label>
                      {selected && (
                        <div className="mt-4 rounded-xl border border-[#7457ff]/22 bg-[#7457ff]/[.07] p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-[11px] font-bold">
                                {selected.organizationName}
                              </div>
                              <div className="mt-1 text-[9px] text-white/38">
                                {selected.role}
                              </div>
                            </div>
                            <span className="rounded-md bg-[#7457ff]/15 px-2 py-1 font-mono text-[8px] uppercase text-[#aa9dff]">
                              {portalLabels[selected.portal]}
                            </span>
                          </div>
                        </div>
                      )}
                      {error && (
                        <div
                          role="alert"
                          className="mt-4 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-[13px] leading-5 text-red-200"
                        >
                          {error}
                        </div>
                      )}
                      {errorCode === "EMAIL_NOT_VERIFIED" && (
                        <ResendConfirmation email={email} />
                      )}
                      <button
                        data-testid="button-sign-in"
                        disabled={pending}
                        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-4 py-3.5 text-[14px] font-extrabold shadow-[0_14px_40px_rgba(116,87,255,.25)] disabled:opacity-60"
                      >
                        {pending ? "Verifying…" : "Sign in"}{" "}
                        <ArrowRight size={14} />
                      </button>
                      <div className="mt-4 flex items-center justify-between gap-3 text-[12px] text-white/52">
                        {isReferenceSandbox && (
                          <span>
                            Reference password:{" "}
                            <b className="font-mono text-white/70">
                              {referencePassword || "provided by the sandbox"}
                            </b>
                          </span>
                        )}
                        <Link
                          href="/auth/forgot-password"
                          className="inline-flex min-h-11 items-center font-semibold text-[#9b8aff]"
                        >
                          Forgot password?
                        </Link>
                      </div>
                      {isReferenceSandbox ? (
                        <div className="mt-4 grid grid-cols-2 gap-2">
                          <Link
                            href="/auth/passwordless"
                            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-white/[.08] px-3 py-2 text-center text-[11px] font-bold text-white/45 hover:text-white"
                          >
                            Email sign-in link
                          </Link>
                          <a
                            href={apiUrl("/api/auth/oidc/start")}
                            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-white/[.08] px-3 py-2 text-center text-[11px] font-bold text-white/45 hover:text-white"
                          >
                            Organization SSO
                          </a>
                        </div>
                      ) : (
                        <a
                          href={apiUrl("/api/auth/oidc/start")}
                          className="mt-4 inline-flex min-h-11 items-center gap-2 text-[12px] font-bold text-white/45 hover:text-white"
                        >
                          <LockKeyhole size={13} /> ORKIVA team? Sign in with
                          Microsoft
                        </a>
                      )}
                  </>
                  )}
                </form>
                {isReferenceSandbox ? (
                  <section className="auth-perspective-panel">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <div className="text-[12px] font-bold">
                          Enter by responsibility
                        </div>
                        <div className="mt-1 text-[9px] text-white/32">
                          Each account opens a different portal and navigation.
                        </div>
                      </div>
                      <Users size={18} className="text-white/25" />
                    </div>
                    <div className="grid max-h-[530px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-1">
                      {accounts.map((account) => (
                        <button
                          type="button"
                          key={account.email}
                          onClick={() => {
                            setEmail(account.email);
                            setPassword(referencePassword);
                          }}
                          className={`group flex items-center gap-3 rounded-xl border p-3 text-left transition ${email === account.email ? "border-[#7457ff]/55 bg-[#7457ff]/10" : "border-white/[.08] bg-white/[.025] hover:border-white/20 hover:bg-white/[.04]"}`}
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[.05] font-mono text-[9px] text-white/55">
                            {account.name
                              .split(" ")
                              .map((part) => part[0])
                              .join("")
                              .slice(0, 2)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[10px] font-bold text-white/80">
                              {account.name} · {portalLabels[account.portal]}
                            </span>
                            <span className="mt-1 block truncate text-[8px] text-white/30">
                              {account.organizationName} · {account.role}
                            </span>
                          </span>
                          {email === account.email ? (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#7457ff] text-white">
                              <Check size={11} />
                            </span>
                          ) : (
                            <ChevronRight
                              size={13}
                              className="text-white/18 transition group-hover:translate-x-0.5"
                            />
                          )}
                        </button>
                      ))}
                    </div>
                  </section>
                ) : (
                  <section className="self-start rounded-2xl border border-white/[.08] bg-white/[.025] p-6">
                    <Sparkles size={22} className="text-[#42e2d0]" />
                    <h3 className="mt-5 text-xl font-extrabold">
                      New to ORKIVA GRID?
                    </h3>
                    <ul className="mt-4 space-y-3 text-[14px] leading-6 text-white/65">
                      <li className="flex gap-2">
                        <Check size={16} className="mt-1 shrink-0 text-[#2dd4bf]" />
                        Brands pick screens on the map, upload an ad and pay
                        once it is approved.
                      </li>
                      <li className="flex gap-2">
                        <Check size={16} className="mt-1 shrink-0 text-[#2dd4bf]" />
                        Screen owners list their screens, set a daily price
                        and get paid for each booking.
                      </li>
                    </ul>
                    <Link
                      href="/create-account"
                      className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-[13px] font-extrabold text-[#090b15]"
                    >
                      Create a free account <ArrowRight size={14} />
                    </Link>
                  </section>
                )}
              </div>
            ) : isReferenceSandbox ? (
              <form
                onSubmit={submitRegistration}
                className="mx-auto w-full max-w-[560px]"
              >
                <div className="font-mono text-[9px] uppercase tracking-[.18em] text-[#2dd4bf]">
                  CREATE ORGANIZATION
                </div>
                <h2 className="mt-3 text-[34px] font-extrabold tracking-[-.055em]">
                  Build your GRID workspace
                </h2>
                <p className="mt-2 text-[12px] leading-5 text-white/42">
                  Start with the operating perspective your organization needs.
                  Your first user becomes its administrator.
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
                        className={`auth-role-door rounded-xl border px-3 py-3 text-left ${registration.accountType === type ? "border-[#42e2d0] bg-[#7457ff]/12 text-white" : "border-white/[.09] bg-white/[.025] text-white/55"}`}
                      >
                        <span className="auth-role-visual">
                          <Icon size={22} />
                        </span>
                        <strong>{label}</strong>
                        <small>{detail}</small>
                      </button>
                    ),
                  )}
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className="auth-label">Full name</span>
                    <input
                      required
                      minLength={2}
                      value={registration.name}
                      onChange={(event) =>
                        setRegistration((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      className="auth-field"
                      placeholder="Your name"
                    />
                  </label>
                  <label>
                    <span className="auth-label">Work email</span>
                    <input
                      required
                      type="email"
                      value={registration.email}
                      onChange={(event) =>
                        setRegistration((current) => ({
                          ...current,
                          email: event.target.value,
                        }))
                      }
                      className="auth-field"
                      placeholder="you@company.com"
                    />
                  </label>
                </div>
                <label className="mt-4 block">
                  <span className="auth-label">Organization name</span>
                  <input
                    required
                    minLength={2}
                    value={registration.company}
                    onChange={(event) =>
                      setRegistration((current) => ({
                        ...current,
                        company: event.target.value,
                      }))
                    }
                    className="auth-field"
                    placeholder="Company or network"
                  />
                </label>
                <div className="mt-5 rounded-xl border border-white/[.08] bg-white/[.025] p-4 text-[10px] leading-5 text-white/42">
                  <LockKeyhole size={15} className="mb-2 text-[#9b8aff]" />
                  This creates a functional reference workspace and signed
                  session. Production activation additionally requires email
                  verification, MFA/SSO, KYB and billing-provider commissioning.
                </div>
                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2.5 text-[10px] text-red-200"
                  >
                    {error}
                  </div>
                )}
                <button
                  disabled={pending}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-4 py-3.5 text-[12px] font-extrabold disabled:opacity-60"
                >
                  {pending ? "Creating workspace…" : "Create workspace"}{" "}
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
