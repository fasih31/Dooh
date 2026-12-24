import { useState, type FormEvent } from "react";
import { Check, Copy, ExternalLink, Smartphone } from "lucide-react";
import {
  confirmAuthenticatorSetup, renewRecoveryCodes, startAuthenticatorSetup, turnOffAuthenticator, type PrivacySettings,
} from "@/lib/account-client";
import { t, tf } from "@/lib/site-lang";
import { fmtDate } from "@/lib/dates";

/**
 * Sign-in with an authenticator app (any app that reads otpauth:// keys, such as Microsoft
 * Authenticator or Google Authenticator). Turning it on: the password again, then the key goes
 * into the app (copied, or opened straight in the app on a phone), then one code from the app
 * switches it on and shows ten recovery codes, once. Turning it off needs the password and a
 * code from the app, or a recovery code.
 */
const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-[14px] font-medium transition hover:bg-muted disabled:opacity-50 sm:min-h-0 sm:text-[13px]";
/** The step forward in a form: filled, so it is the strongest button there. */
const submitButton = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-[14px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50 sm:min-h-0 sm:text-[13px]";
const quiet = "min-h-[44px] px-3 text-[14px] text-muted-foreground hover:text-foreground sm:min-h-0 sm:text-[13px]";

type Step = null | "password" | "scan" | "codes" | "off" | "renew";

function useCopy() {
  const [copied, setCopied] = useState("");
  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied(""), 2000); } catch { setCopied(""); }
  };
  return { copied, copy };
}

export function AuthenticatorAppRow({ settings, onSettings }: { settings: PrivacySettings | null; onSettings: (settings: PrivacySettings) => void }) {
  const app = settings?.authenticatorApp;
  const [step, setStep] = useState<Step>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [setup, setSetup] = useState<{ key: string; uri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const { copied, copy } = useCopy();
  if (!settings || !app) return null;

  const begin = (next: Step) => { setStep(next); setPassword(""); setCode(""); setUseRecovery(false); setProblem(""); setNote(""); };
  const run = async (event: FormEvent, action: () => Promise<void>) => {
    event.preventDefault();
    setBusy(true); setProblem("");
    try { await action(); } catch (error) { setProblem(error instanceof Error ? error.message : t("That could not be completed.")); } finally { setBusy(false); }
  };

  const start = (event: FormEvent) => run(event, async () => {
    setSetup(await startAuthenticatorSetup(password));
    setPassword(""); setCode(""); setStep("scan");
  });
  const confirm = (event: FormEvent) => run(event, async () => {
    const done = await confirmAuthenticatorSetup(code.replace(/\s/g, ""));
    setSetup(null); setCode(""); setRecoveryCodes(done.recoveryCodes); setStep("codes");
    onSettings(done.settings);
  });
  const off = (event: FormEvent) => run(event, async () => {
    const done = await turnOffAuthenticator(useRecovery ? { password, recoveryCode: code } : { password, code: code.replace(/\s/g, "") });
    onSettings(done.settings);
    setStep(null); setPassword(""); setCode(""); setNote(t("Your authenticator app is off."));
  });
  const renew = (event: FormEvent) => run(event, async () => {
    const done = await renewRecoveryCodes({ password, code: code.replace(/\s/g, "") });
    onSettings(done.settings);
    setPassword(""); setCode(""); setRecoveryCodes(done.recoveryCodes); setStep("codes");
  });

  const passwordField = (
    <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)}
      placeholder={t("Your current password")} aria-label={t("Your current password")} className="field sm:max-w-[220px]" data-testid="input-authenticator-password" />
  );
  const codeField = (recovery: boolean) => recovery
    ? <input key="recovery" required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} value={code} onChange={(event) => setCode(event.target.value)}
        placeholder={t("Recovery code")} aria-label={t("Recovery code")} className="field sm:max-w-[180px]" data-testid="input-authenticator-recovery" />
    : <input key="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(event) => setCode(event.target.value)}
        placeholder={t("6-digit code")} aria-label={t("6-digit code from your app")} className="field sm:max-w-[160px]" data-testid="input-authenticator-code" />;
  const cancel = <button type="button" className={quiet} onClick={() => { setStep(null); setSetup(null); setProblem(""); }}>{t("Cancel")}</button>;
  const groupedKey = setup?.key.match(/.{1,4}/g)?.join(" ") ?? "";

  return (
    <div data-testid="authenticator-app" className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-3">
          <span className="mt-0.5 text-muted-foreground"><Smartphone size={17} strokeWidth={1.6} /></span>
          <div>
            <div className="text-[14px] font-medium">{t("Authenticator app")}</div>
            <p className="mt-1 max-w-[46ch] text-[13px] leading-5 text-muted-foreground">
              {app.enabled
                ? tf("On since {date}. Each time you sign in, enter the code from your app. {n} recovery codes left.", {
                    date: app.enabledAt ? fmtDate(app.enabledAt, { day: "numeric", month: "long", year: "numeric" }, "en-GB") : "", n: app.recoveryCodesLeft })
                : app.available
                  ? t("Use an app on your phone to confirm each sign-in, instead of a code by email. It works even without signal.")
                  : t("Authenticator apps aren't available on this site yet.")}
            </p>
          </div>
        </div>
        {step === null && (
          <div className="flex shrink-0 flex-wrap gap-2 sm:ps-4">
            {!app.enabled && app.available && <button type="button" className={button} data-testid="button-authenticator-on" onClick={() => begin("password")}>{t("Set up")}</button>}
            {app.enabled && <button type="button" className={button} data-testid="button-recovery-renew" onClick={() => begin("renew")}>{t("New recovery codes")}</button>}
            {app.enabled && <button type="button" className={button} data-testid="button-authenticator-off" onClick={() => begin("off")}>{t("Turn off")}</button>}
          </div>
        )}
      </div>

      {step === "password" && (
        <form className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" onSubmit={start}>
          {passwordField}
          <button type="submit" disabled={busy} className={submitButton}>{busy ? t("Checking…") : t("Continue")}</button>
          {cancel}
          <p className="w-full text-[12px] text-muted-foreground">{t("If you sign in with Microsoft or UAE PASS and have no password here, leave it empty.")}</p>
        </form>
      )}

      {step === "scan" && setup && (
        <form className="mt-3 space-y-3 rounded-lg border border-border p-4" onSubmit={confirm} data-testid="authenticator-setup">
          <p className="text-[13px] leading-5">{t("Add ORKIVA to your authenticator app. On this phone, open it straight in the app. On a computer, copy the key into the app on your phone.")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code dir="ltr" className="rounded-md bg-muted px-2.5 py-1.5 font-mono text-[13px] tracking-wide" data-testid="authenticator-key">{groupedKey}</code>
            <button type="button" className={button} onClick={() => void copy("key", setup.key)}>
              {copied === "key" ? <Check size={14} /> : <Copy size={14} />}{copied === "key" ? t("Copied") : t("Copy key")}
            </button>
            <a href={setup.uri} className={button} data-testid="link-open-authenticator"><ExternalLink size={14} />{t("Open in authenticator app")}</a>
          </div>
          <p className="text-[12px] leading-5 text-muted-foreground">{t("Typing the key in? Choose a time based key. The account name can be your email.")}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {codeField(false)}
            <button type="submit" disabled={busy || !code.trim()} className={submitButton} data-testid="button-authenticator-confirm">{busy ? t("Checking…") : t("Turn on")}</button>
            {cancel}
          </div>
          <p className="text-[12px] text-muted-foreground">{t("Then enter the 6-digit code the app shows to finish.")}</p>
        </form>
      )}

      {step === "codes" && recoveryCodes.length > 0 && (
        <div className="mt-3 space-y-3 rounded-lg border border-border p-4" data-testid="recovery-codes">
          <p className="text-[13px] font-medium">{t("Save your recovery codes")}</p>
          <p className="text-[13px] leading-5 text-muted-foreground">{t("If you lose your phone, each of these codes lets you sign in once. Keep them somewhere safe, like a password manager. We won't show them again.")}</p>
          <ul dir="ltr" className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13px] sm:max-w-[320px]">
            {recoveryCodes.map((value) => <li key={value}>{value}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => void copy("codes", recoveryCodes.join("\n"))}>
              {copied === "codes" ? <Check size={14} /> : <Copy size={14} />}{copied === "codes" ? t("Copied") : t("Copy codes")}
            </button>
            <button type="button" className={button} data-testid="button-recovery-saved" onClick={() => { setRecoveryCodes([]); setStep(null); setNote(t("Your authenticator app is on.")); }}>{t("I've saved them")}</button>
          </div>
        </div>
      )}

      {(step === "off" || step === "renew") && (
        <form className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" onSubmit={step === "off" ? off : renew}>
          {passwordField}
          {codeField(step === "off" && useRecovery)}
          <button type="submit" disabled={busy || !code.trim()} className={submitButton}>
            {busy ? t("Checking…") : step === "off" ? t("Turn off") : t("Make new codes")}
          </button>
          {cancel}
          {step === "off" && (
            <button type="button" className={`${quiet} w-full text-start sm:w-auto`} onClick={() => { setUseRecovery(!useRecovery); setCode(""); }}>
              {useRecovery ? t("Use the code from my app") : t("Use a recovery code")}
            </button>
          )}
          {step === "renew" && <p className="w-full text-[12px] text-muted-foreground">{t("Your old recovery codes stop working.")}</p>}
        </form>
      )}

      {note && <p role="status" className="mt-3 text-[13px] text-muted-foreground">{note}</p>}
      {problem && <p role="alert" className="mt-3 text-[13px] text-destructive">{t(problem)}</p>}
    </div>
  );
}
