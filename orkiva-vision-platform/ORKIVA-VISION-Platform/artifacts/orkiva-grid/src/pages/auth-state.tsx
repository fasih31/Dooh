import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { Link, useParams } from "wouter";
import { apiUrl } from "@/lib/api-url";

type StateConfig = {
  code: string;
  title: string;
  description: string;
  action: string;
  field?: "email" | "code" | "password" | "none";
  tone?: "warning" | "success";
  icon?: typeof ShieldCheck;
};

const states: Record<string, StateConfig> = {
  passwordless: {
    code: "A-003",
    title: "Email me a secure sign-in link",
    description:
      "Use a short-lived link instead of a password. The link is bound to this browser and expires after 15 minutes.",
    action: "Send sign-in link",
    field: "email",
    icon: Mail,
  },
  sso: {
    code: "A-004",
    title: "Continue with organization SSO",
    description:
      "Enter your work domain to discover the identity provider configured by your organization.",
    action: "Continue to SSO",
    field: "email",
    icon: Users,
  },
  "verify-email": {
    code: "A-006",
    title: "Verify your email address",
    description:
      "We sent a six-digit verification code to the address used for your ORKIVA account.",
    action: "Verify email",
    field: "code",
    icon: Mail,
  },
  "verify-phone": {
    code: "A-007",
    title: "Verify your phone",
    description:
      "Confirm the number used for account recovery and high-risk approval notifications.",
    action: "Send verification code",
    field: "code",
    icon: Smartphone,
  },
  otp: {
    code: "A-008",
    title: "Enter your one-time code",
    description:
      "Use the code from your approved delivery channel. Never share this code with another person.",
    action: "Verify code",
    field: "code",
    icon: KeyRound,
  },
  "forgot-password": {
    code: "A-009",
    title: "Reset your password",
    description:
      "Enter your work email. If an active password account exists, we will send recovery instructions.",
    action: "Send reset instructions",
    field: "email",
    icon: Mail,
  },
  "reset-password": {
    code: "A-010",
    title: "Choose a new password",
    description:
      "Use at least 12 characters. Do not reuse a password from another service.",
    action: "Reset password",
    field: "password",
    icon: LockKeyhole,
  },
  "reset-success": {
    code: "A-011",
    title: "Password reset complete",
    description:
      "Your previous password and recovery link can no longer be used.",
    action: "Return to sign in",
    field: "none",
    tone: "success",
    icon: CheckCircle2,
  },
  "mfa-setup": {
    code: "A-012",
    title: "Protect your account with MFA",
    description:
      "ORKIVA requires an additional factor for privileged actions and administrator roles.",
    action: "Set up authenticator",
    field: "none",
    icon: ShieldCheck,
  },
  "mfa-qr": {
    code: "A-013",
    title: "Connect your authenticator",
    description:
      "Scan the organization-bound setup code in your authenticator application, then continue.",
    action: "I scanned the code",
    field: "none",
    icon: KeyRound,
  },
  "mfa-confirm": {
    code: "A-014",
    title: "Confirm your authenticator",
    description: "Enter the current six-digit code to finish MFA enrollment.",
    action: "Confirm MFA",
    field: "code",
    icon: ShieldCheck,
  },
  "recovery-codes": {
    code: "A-015",
    title: "Save your recovery codes",
    description:
      "Store these single-use codes in a secure place. They will not be shown again.",
    action: "I saved the codes",
    field: "none",
    icon: KeyRound,
  },
  "mfa-challenge": {
    code: "A-016",
    title: "Complete the MFA challenge",
    description:
      "Confirm this sign-in using the authenticator registered to your account.",
    action: "Verify and continue",
    field: "code",
    icon: ShieldCheck,
  },
  "backup-code": {
    code: "A-017",
    title: "Use a recovery code",
    description:
      "Enter one unused recovery code. A successful use invalidates that code immediately.",
    action: "Use recovery code",
    field: "code",
    icon: KeyRound,
  },
  "trusted-device": {
    code: "A-018",
    title: "Trust this device?",
    description:
      "Trusted devices reduce repeated challenges. Only trust a private, managed device.",
    action: "Trust for 30 days",
    field: "none",
    icon: Smartphone,
  },
  "new-device": {
    code: "A-019",
    title: "New device verification",
    description:
      "This device is not recognized. Confirm the sign-in before workspace data is made available.",
    action: "Verify this device",
    field: "code",
    icon: Smartphone,
  },
  "session-expired": {
    code: "A-020",
    title: "Your session expired",
    description:
      "The session reached its security limit or was revoked. Your unsaved changes were not submitted.",
    action: "Sign in again",
    field: "none",
    tone: "warning",
    icon: ShieldAlert,
  },
  locked: {
    code: "A-021",
    title: "Account temporarily locked",
    description:
      "Too many unsuccessful sign-in attempts were detected. Wait or use the verified recovery route.",
    action: "Start secure recovery",
    field: "email",
    tone: "warning",
    icon: ShieldAlert,
  },
  suspended: {
    code: "A-022",
    title: "Account suspended",
    description:
      "An administrator or security policy suspended this account. Contact your organization administrator.",
    action: "Contact support",
    field: "none",
    tone: "warning",
    icon: ShieldAlert,
  },
  deactivated: {
    code: "A-023",
    title: "Account deactivated",
    description:
      "This user no longer has active organization membership or workspace access.",
    action: "Return to website",
    field: "none",
    tone: "warning",
    icon: ShieldAlert,
  },
  invitation: {
    code: "A-024",
    title: "Join the invited organization",
    description:
      "Review the organization and assigned role before accepting workspace access.",
    action: "Accept invitation",
    field: "none",
    icon: Users,
  },
  "invitation-expired": {
    code: "A-025",
    title: "This invitation expired",
    description:
      "Ask an organization administrator to issue a new, role-scoped invitation.",
    action: "Request a new invitation",
    field: "email",
    tone: "warning",
    icon: ShieldAlert,
  },
  "invitation-invalid": {
    code: "A-026",
    title: "This invitation is invalid",
    description: "The link may have been revoked, changed or already used.",
    action: "Return to sign in",
    field: "none",
    tone: "warning",
    icon: ShieldAlert,
  },
  "join-organization": {
    code: "A-027",
    title: "Join an existing organization",
    description:
      "Request membership using your verified company email and the organization identifier.",
    action: "Request membership",
    field: "email",
    icon: Users,
  },
  "organization-exists": {
    code: "A-028",
    title: "This organization already exists",
    description:
      "A verified administrator already controls this organization. Request membership instead of creating a duplicate.",
    action: "Request access",
    field: "email",
    tone: "warning",
    icon: Users,
  },
  "switch-organization": {
    code: "A-029",
    title: "Choose an organization",
    description:
      "Your role, navigation and data scope change with the selected organization membership.",
    action: "Continue to organization",
    field: "none",
    icon: Users,
  },
  logout: {
    code: "A-030",
    title: "Sign out of this session?",
    description:
      "Unsaved changes will be discarded. Other active devices remain signed in.",
    action: "Sign out",
    field: "none",
    icon: LockKeyhole,
  },
  "logout-all": {
    code: "A-031",
    title: "Sign out every device?",
    description:
      "All sessions and trusted-device grants will be revoked. You will need MFA to return.",
    action: "Revoke all sessions",
    field: "none",
    tone: "warning",
    icon: ShieldAlert,
  },
  sessions: {
    code: "A-032",
    title: "Active sessions",
    description:
      "Review browser, device, approximate region, last activity and security status for each active session.",
    action: "Review selected session",
    field: "none",
    icon: Smartphone,
  },
  "security-activity": {
    code: "A-033",
    title: "Security activity",
    description:
      "Review sign-ins, recovery actions, MFA changes, device trust and administrator access events.",
    action: "Export activity",
    field: "none",
    icon: ShieldCheck,
  },
};

export function AuthStatePage() {
  const { state = "" } = useParams<{ state: string }>();
  const config = states[state];
  const [complete, setComplete] = useState(false);
  const [value, setValue] = useState("");
  if (!config)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <Link
          href="/sign-in"
          className="rounded-lg bg-foreground px-4 py-3 text-[13px] font-semibold"
        >
          Return to sign in
        </Link>
      </div>
    );
  const referenceAuth =
    import.meta.env.DEV || import.meta.env.VITE_REFERENCE_AUTH === "true";
  if (!referenceAuth)
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-5 py-12 text-foreground">
        <div className="absolute inset-0 opacity-[.13] [background-image:linear-gradient(rgba(255,255,255,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.08)_1px,transparent_1px)] [background-size:50px_50px]" />
        <div className="relative w-full max-w-[520px] rounded-3xl border border-border bg-card p-7 shadow-sm sm:p-9">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted text-foreground">
            <ShieldCheck size={22} />
          </span>
          <h1 className="mt-3 text-[32px] font-semibold leading-[1.05] tracking-[-.02em]">
            This page isn't used.
          </h1>
          <p className="mt-4 text-[14px] leading-6 text-muted-foreground">
            Sign in with your email and password. If you forgot it, we'll email
            you a link to set a new one. Staff of organizations with their own
            sign-in use the organization button.
          </p>
          <Link
            href="/sign-in"
            className="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-foreground px-5 py-3 text-[14px] font-semibold text-background"
          >
            Sign in <ArrowRight size={16} />
          </Link>
          <Link
            href="/auth/forgot-password"
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border px-5 py-3 text-[13px] font-semibold"
          >
            Forgot password
          </Link>
          <a
            href={apiUrl("/api/auth/oidc/start")}
            className="mt-3 inline-flex w-full items-center justify-center text-[13px] font-semibold text-muted-foreground hover:text-foreground"
          >
            Sign in with your organization
          </a>
          <Link
            href="/"
            className="mt-4 inline-flex w-full items-center justify-center text-[13px] font-semibold text-muted-foreground hover:text-foreground"
          >
            Return to ORKIVA VISION
          </Link>
        </div>
      </div>
    );
  const Icon = config.icon ?? ShieldCheck;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setComplete(true);
  };
  const fieldLabel =
    config.field === "email"
      ? "Work email"
      : config.field === "password"
        ? "New password"
        : "Verification code";
  const fieldType =
    config.field === "email"
      ? "email"
      : config.field === "password"
        ? "password"
        : "text";
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-5 py-12 text-foreground">
      <div className="absolute inset-0 opacity-[.13] [background-image:linear-gradient(rgba(255,255,255,.08)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.08)_1px,transparent_1px)] [background-size:50px_50px]" />
      <div className="absolute left-[15%] top-[20%] h-80 w-80 rounded-full bg-muted blur-3xl" />
      <div className="relative w-full max-w-[470px]">
        <Link
          href="/sign-in"
          className="mb-6 inline-flex items-center gap-2 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft size={13} /> Back to sign in
        </Link>
        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <span
            className={`flex h-11 w-11 items-center justify-center rounded-xl ${config.tone === "warning"? "bg-orange-400/10 text-orange-600": config.tone === "success"? "bg-emerald-500/10 text-emerald-600": "bg-muted text-foreground"}`}
          >
            <Icon size={20} />
          </span>
          <div className="mt-6 text-[12px] font-medium text-muted-foreground">
            {config.code} · ACCOUNT SECURITY
          </div>
          <h1 className="mt-3 text-[28px] font-semibold leading-[1.05] tracking-[-.02em]">
            {config.title}
          </h1>
          <p className="mt-3 text-[13px] leading-5 text-muted-foreground">
            {config.description}
          </p>
          {complete ? (
            <div className="mt-7 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <CheckCircle2 size={18} className="text-emerald-600" />
              <div className="mt-3 text-[13px] font-semibold">
                Reference state completed
              </div>
              <p className="mt-1 text-[12px] leading-4 text-muted-foreground">
                The interaction, success state and recovery path are
                implemented. External email, SMS, identity-provider and support
                delivery require commissioned providers.
              </p>
              <Link
                href="/sign-in"
                className="mt-4 inline-flex items-center gap-2 text-[12px] font-semibold text-accent"
              >
                Continue to sign in <ArrowRight size={12} />
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-7">
              {config.field && config.field !== "none" && (
                <label>
                  <span className="auth-label">{fieldLabel}</span>
                  <input
                    required
                    type={fieldType}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="auth-field"
                    placeholder={config.field === "code" ? "000000" : undefined}
                  />
                </label>
              )}
              <button
                className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-[13px] font-semibold ${config.field && config.field !== "none"? "mt-4": ""} ${config.tone === "warning"? "bg-orange-500 text-background": "bg-foreground text-background"}`}
              >
                {config.action} <ArrowRight size={13} />
              </button>
            </form>
          )}
          <div className="mt-5 border-t border-border pt-4 text-[12px] leading-4 text-muted-foreground">
            Never share a password, OTP or recovery code. ORKIVA support will
            not ask for one.
          </div>
        </div>
      </div>
    </div>
  );
}
