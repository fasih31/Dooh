import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Layers3, LockKeyhole, Mail, MonitorUp, Target } from "lucide-react";
import { Link, useLocation } from "wouter";
import {
  acceptInvite, confirmSignUp, forgotPassword, landingFor, resendConfirmation, resetPassword, signUp, takeTokenFromUrl,
  type AccountFailure, type AccountType,
} from "@/lib/account-client";
import { useWorkspace } from "@/lib/workspace-context";

const problemOf = (error: unknown) => (error instanceof Error ? error.message : "That could not be completed.");

function PasswordField({ value, onChange, label = "Password", autoComplete = "new-password", hint }: { value: string; onChange: (value: string) => void; label?: string; autoComplete?: string; hint?: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="mt-4 block">
      <span className="auth-label">{label}</span>
      <span className="relative block">
        <input
          type={show ? "text" : "password"}
          required
          minLength={autoComplete === "new-password" ? 10 : 1}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="auth-field pr-12"
        />
        <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/45 hover:text-white" aria-label={show ? "Hide password" : "Show password"}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {hint && <span className="mt-1.5 block text-[14px] text-white/45">{hint}</span>}
    </label>
  );
}

function Problem({ text }: { text: string }) {
  if (!text) return null;
  return <div role="alert" className="mt-4 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2.5 text-[13px] leading-5 text-red-100">{text}</div>;
}

function Note({ children }: { children: ReactNode }) {
  return <div role="status" className="mt-4 rounded-lg border border-[#2dd4bf]/25 bg-[#2dd4bf]/[.08] px-3 py-2.5 text-[13px] leading-5 text-[#c9fbf4]">{children}</div>;
}

const ACCOUNT_TYPES: Array<{ type: AccountType; label: string; detail: string; icon: typeof Target }> = [
  { type: "advertiser", label: "Brand", detail: "Rent screens and run your ads.", icon: Target },
  { type: "agency", label: "Agency", detail: "Book screens for your clients.", icon: Layers3 },
  { type: "publisher", label: "Screen owner", detail: "List your screens and earn from them.", icon: MonitorUp },
];

/** Create an account with email and password. Nothing is created until the email is confirmed. */
export function PasswordSignup() {
  const [form, setForm] = useState(() => {
    const wanted = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("as");
    const accountType: AccountType = wanted === "publisher" || wanted === "agency" ? wanted : "advertiser";
    return { name: "", email: "", company: "", accountType, password: "" };
  });
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [resent, setResent] = useState("");
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true); setProblem("");
    try {
      await signUp(form);
      setSentTo(form.email.trim());
    } catch (error) { setProblem(problemOf(error)); } finally { setPending(false); }
  };
  const resend = async () => {
    setResent(""); setProblem("");
    try { setResent((await resendConfirmation(sentTo)).message); } catch (error) { setProblem(problemOf(error)); }
  };

  if (sentTo) return (
    <section className="mx-auto w-full max-w-[520px]" data-testid="signup-check-email">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#2dd4bf]/12 text-[#2dd4bf]"><Mail size={22} /></span>
      <h2 className="mt-5 text-[30px] font-extrabold tracking-[-.05em]">Check your email</h2>
      <p className="mt-3 text-[15px] leading-6 text-white/70">
        We sent a link to <b className="text-white">{sentTo}</b>. Open it and enter the password you just chose to finish creating your account. The link works for 24 hours.
      </p>
      <p className="mt-3 text-[13px] leading-5 text-white/50">Nothing there after a few minutes? Look in your spam folder, or send it again.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={resend} className="min-h-11 rounded-xl border border-white/15 px-4 text-[13px] font-bold hover:bg-white/[.05]">Send the link again</button>
        <button type="button" onClick={() => { setSentTo(""); setResent(""); }} className="min-h-11 rounded-xl px-4 text-[13px] font-bold text-white/60 hover:text-white">Use a different email</button>
      </div>
      {resent && <Note>{resent}</Note>}
      <Problem text={problem} />
    </section>
  );

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-[560px]" data-testid="signup-form">
      <h2 className="text-[32px] font-extrabold tracking-[-.055em]">Create your account</h2>
      <p className="mt-2 text-[14px] leading-6 text-white/60">Brands rent screens for their ads. Screen owners list their screens and get paid. Pick the one that fits you.</p>
      <div className="mt-6 grid grid-cols-1 gap-2 min-[480px]:grid-cols-3" role="radiogroup" aria-label="Account type">
        {ACCOUNT_TYPES.map(({ type, label, detail, icon: Icon }) => (
          <button
            type="button" key={type} role="radio" aria-checked={form.accountType === type}
            onClick={() => set({ accountType: type })}
            className={`flex min-h-[76px] items-start gap-3 rounded-xl border px-3 py-3 text-left transition ${form.accountType === type ? "border-[#42e2d0] bg-[#7457ff]/14 text-white" : "border-white/[.1] bg-white/[.025] text-white/65 hover:border-white/25"}`}
          >
            <Icon size={20} className="mt-0.5 shrink-0" />
            <span><strong className="block text-[14px]">{label}</strong><small className="block text-[14px] leading-4 text-white/55">{detail}</small></span>
          </button>
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label><span className="auth-label">Full name</span><input required minLength={2} autoComplete="name" value={form.name} onChange={(e) => set({ name: e.target.value })} className="auth-field" placeholder="Your name" /></label>
        <label><span className="auth-label">Email</span><input required type="email" autoComplete="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className="auth-field" placeholder="you@company.com" /></label>
      </div>
      <label className="mt-4 block">
        <span className="auth-label">{form.accountType === "publisher" ? "Company or screen network" : "Company or brand"}</span>
        <input required minLength={2} autoComplete="organization" value={form.company} onChange={(e) => set({ company: e.target.value })} className="auth-field" placeholder={form.accountType === "publisher" ? "e.g. Marina Screens" : "e.g. Harbor Coffee"} />
      </label>
      <PasswordField value={form.password} onChange={(password) => set({ password })} hint="At least 10 characters. A short phrase is easiest to remember." />
      <Problem text={problem} />
      <button disabled={pending} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-4 text-[14px] font-extrabold disabled:opacity-60">
        {pending ? "Creating your account…" : "Create account"} <ArrowRight size={15} />
      </button>
      <p className="mt-4 text-[14px] leading-5 text-white/45">
        By creating an account you agree to the <Link href="/legal/terms" className="font-bold text-white/70 underline">terms</Link> and <Link href="/legal/privacy" className="font-bold text-white/70 underline">privacy policy</Link>.
      </p>
    </form>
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
      }} className="min-h-11 rounded-xl border border-white/15 px-4 text-[13px] font-bold hover:bg-white/[.05] disabled:opacity-60">
        {busy ? "Sending…" : "Send a new confirmation link"}
      </button>
      {message && <Note>{message}</Note>}
    </div>
  );
}

type LinkKind = "verify" | "reset" | "invite" | "forgot";
const COPY: Record<LinkKind, { title: string; intro: string; action: string; icon: typeof Mail }> = {
  verify: { title: "Confirm your email", intro: "Enter the password you chose when you signed up. This proves the sign-up is yours and finishes creating your account.", action: "Confirm and sign in", icon: Mail },
  reset: { title: "Choose a new password", intro: "Pick a new password for your account. Every device that was signed in will be signed out.", action: "Save and sign in", icon: KeyRound },
  invite: { title: "Set your password", intro: "You were invited to ORKIVA GRID. Choose a password to finish setting up your account.", action: "Save and sign in", icon: LockKeyhole },
  forgot: { title: "Reset your password", intro: "Enter the email you use for ORKIVA GRID. If it has an account, we'll send a link to choose a new password.", action: "Send the link", icon: Mail },
};

export function AccountLinkPage({ kind }: { kind: LinkKind }) {
  const [, navigate] = useLocation();
  const { adoptSession } = useWorkspace();
  const [token] = useState(() => (kind === "forgot" ? "" : takeTokenFromUrl()));
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [expired, setExpired] = useState(false);
  const [sent, setSent] = useState("");
  const copy = COPY[kind];
  const Icon = copy.icon;

  useEffect(() => { document.documentElement.classList.add("dark"); }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true); setProblem("");
    try {
      if (kind === "forgot") { setSent((await forgotPassword(value)).message); return; }
      const issued = kind === "verify" ? await confirmSignUp(token, value) : kind === "reset" ? await resetPassword(token, value) : await acceptInvite(token, value);
      const session = adoptSession(issued);
      navigate(kind === "verify" ? landingFor(session) : session.homePath);
    } catch (error) {
      const code = (error as AccountFailure).code;
      if (code === "LINK_EXPIRED") setExpired(true);
      setProblem(problemOf(error));
    } finally { setPending(false); }
  };

  const missingToken = kind !== "forgot" && !token;
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#070812] px-5 py-12 text-white" data-testid={`account-${kind}`}>
      <div className="absolute inset-0 opacity-[.13] [background-image:linear-gradient(rgba(255,255,255,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.08)_1px,transparent_1px)] [background-size:50px_50px]" />
      <div className="relative w-full max-w-[480px]">
        <Link href="/sign-in" className="mb-6 inline-flex min-h-11 items-center gap-2 text-[13px] font-bold text-white/55 hover:text-white"><ArrowLeft size={14} /> Back to sign in</Link>
        <div className="rounded-3xl border border-white/[.1] bg-[#0c0e1a]/95 p-6 shadow-[0_35px_100px_rgba(0,0,0,.55)] sm:p-8">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7457ff]/15 text-[#a99cff]"><Icon size={20} /></span>
          <h1 className="mt-5 text-[28px] font-extrabold leading-[1.1] tracking-[-.05em]">{copy.title}</h1>
          {missingToken ? (
            <>
              <p className="mt-3 text-[14px] leading-6 text-white/65">This page needs the link from your email. Open the newest email from ORKIVA GRID and tap its button again.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href="/sign-in" className="inline-flex min-h-11 items-center rounded-xl bg-[#7457ff] px-4 text-[13px] font-extrabold">Go to sign in</Link>
                <Link href="/auth/forgot-password" className="inline-flex min-h-11 items-center rounded-xl border border-white/15 px-4 text-[13px] font-bold">Reset my password</Link>
              </div>
            </>
          ) : sent ? (
            <div className="mt-5">
              <CheckCircle2 size={20} className="text-[#2dd4bf]" />
              <p className="mt-3 text-[14px] leading-6 text-white/75">{sent} The link works for 1 hour.</p>
              <Link href="/sign-in" className="mt-5 inline-flex min-h-11 items-center gap-2 text-[13px] font-bold text-[#9b8aff]">Back to sign in <ArrowRight size={13} /></Link>
            </div>
          ) : (
            <form onSubmit={submit}>
              <p className="mt-3 text-[14px] leading-6 text-white/65">{copy.intro}</p>
              {kind === "forgot" ? (
                <label className="mt-5 block"><span className="auth-label">Email</span><input required type="email" autoComplete="email" value={value} onChange={(e) => setValue(e.target.value)} className="auth-field" /></label>
              ) : (
                <PasswordField
                  value={value} onChange={setValue}
                  label={kind === "verify" ? "Your password" : "New password"}
                  autoComplete={kind === "verify" ? "current-password" : "new-password"}
                  hint={kind === "verify" ? undefined : "At least 10 characters."}
                />
              )}
              <Problem text={problem} />
              {expired ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={kind === "verify" ? "/create-account" : "/auth/forgot-password"} className="inline-flex min-h-11 items-center rounded-xl bg-[#7457ff] px-4 text-[13px] font-extrabold">{kind === "verify" ? "Sign up again" : "Get a new link"}</Link>
                  <Link href="/sign-in" className="inline-flex min-h-11 items-center rounded-xl border border-white/15 px-4 text-[13px] font-bold">Sign in</Link>
                </div>
              ) : (
                <button disabled={pending} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-4 text-[14px] font-extrabold disabled:opacity-60">
                  {pending ? "One moment…" : copy.action} <ArrowRight size={15} />
                </button>
              )}
            </form>
          )}
          <p className="mt-6 border-t border-white/[.08] pt-4 text-[14px] leading-5 text-white/40">ORKIVA will never ask for your password by email or phone.</p>
        </div>
      </div>
    </div>
  );
}
