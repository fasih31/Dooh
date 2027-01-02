import { useEffect, useId, useState, type FormEvent } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import {
  confirmAuthenticatorSetup, renewRecoveryCodes, startAuthenticatorSetup, turnOffAuthenticator, type PrivacySettings,
} from "@/lib/account-client";
import { danger, field, label, quiet as button } from "@/components/app-ui";
import { mainButton } from "@/components/rows";
import { t, tf } from "@/lib/site-lang";
import { fmtDate } from "@/lib/dates";

/**
 * Sign-in with an authenticator app (any app that reads otpauth:// keys, such as Microsoft
 * Authenticator or Google Authenticator). Turning it on: the password again, then the key goes
 * into the app (copied, or opened straight in the app on a phone), then one code from the app
 * switches it on and shows ten recovery codes, once. Turning it off needs the password and a
 * code from the app, or a recovery code.
 */
const submitButton = `${mainButton} sm:w-full`;
const quiet = "inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent";

type Step = null | "password" | "scan" | "codes" | "off" | "renew";

function useCopy() {
  const [copied, setCopied] = useState("");
  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied(""), 2000); } catch { setCopied(""); }
  };
  return { copied, copy };
}

/** What is inside the "Authenticator app" sheet in Settings. */
export function AuthenticatorAppPart({ settings, onSettings, onCodes }: {
  settings: PrivacySettings | null; onSettings: (settings: PrivacySettings) => void;
  /** The recovery codes are on the page and not yet saved: they are never shown again, so the sheet must not close by itself. */
  onCodes: (showing: boolean) => void;
}) {
  const uid = useId();
  const app = settings?.authenticatorApp;
  const [step, setStep] = useState<Step>(app && !app.enabled && app.available ? "password" : null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [setup, setSetup] = useState<{ key: string; uri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const { copied, copy } = useCopy();
  const showing = step === "codes" && recoveryCodes.length > 0;
  useEffect(() => { onCodes(showing); return () => onCodes(false); }, [showing]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!settings || !app) return <p className="text-[16px] leading-6 text-muted-foreground">{t("Authenticator apps aren't available on this site yet.")}</p>;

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

  const passwordField = <div>
    <label htmlFor={`${uid}-password`} className={label}>{t("Your current password")}</label>
    <input id={`${uid}-password`} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className={field} data-testid="input-authenticator-password" />
  </div>;
  const codeField = (recovery: boolean) => recovery
    ? <div key="recovery"><label htmlFor={`${uid}-recovery`} className={label}>{t("Recovery code")}</label>
      <input id={`${uid}-recovery`} required autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} className={field} dir="ltr" data-testid="input-authenticator-recovery" /></div>
    : <div key="code"><label htmlFor={`${uid}-code`} className={label}>{t("6-digit code from your app")}</label>
      <input id={`${uid}-code`} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(event) => setCode(event.target.value)} className={field} dir="ltr" data-testid="input-authenticator-code" /></div>;
  const groupedKey = setup?.key.match(/.{1,4}/g)?.join(" ") ?? "";
  const small = "text-[14px] leading-5 text-muted-foreground";

  return (
    <div data-testid="authenticator-app" className="space-y-4">
      {step !== "codes" && step !== "scan" && <p className="text-[16px] leading-6 text-muted-foreground">
        {app.enabled
          ? tf("On since {date}. Each time you sign in, enter the code from your app. {n} recovery codes left.", {
              date: app.enabledAt ? fmtDate(app.enabledAt, { day: "numeric", month: "long", year: "numeric" }, "en-GB") : "", n: app.recoveryCodesLeft })
          : app.available
            ? t("Use an app on your phone to confirm each sign-in, instead of a code by email. It works even without signal.")
            : t("Authenticator apps aren't available on this site yet.")}
      </p>}
      {note && <p role="status" className="text-[15px] font-medium text-emerald-700 dark:text-emerald-400">{note}</p>}
      {step === null && (app.enabled || app.available) && (
        <div className="flex flex-wrap gap-2">
          {!app.enabled && app.available && <button type="button" className={button} data-testid="button-authenticator-on" onClick={() => begin("password")}>{t("Set up")}</button>}
          {app.enabled && <button type="button" className={button} data-testid="button-recovery-renew" onClick={() => begin("renew")}>{t("New recovery codes")}</button>}
          {app.enabled && <button type="button" className={danger} data-testid="button-authenticator-off" onClick={() => begin("off")}>{t("Turn off")}</button>}
        </div>
      )}

      {step === "password" && (
        <form className="space-y-3" onSubmit={start}>
          {passwordField}
          <p className={small}>{t("If you sign in with Microsoft or UAE PASS and have no password here, leave it empty.")}</p>
          <button type="submit" disabled={busy} className={submitButton}>{busy ? t("Checking…") : t("Continue")}</button>
        </form>
      )}

      {step === "scan" && setup && (
        <form className="space-y-4" onSubmit={confirm} data-testid="authenticator-setup">
          <p className="text-[16px] leading-6">{t("Add ORKIVA to your authenticator app. On this phone, open it straight in the app. On a computer, copy the key into the app on your phone.")}</p>
          <code dir="ltr" className="block break-all rounded-lg bg-muted px-3 py-2.5 font-mono text-[16px] tracking-wide" data-testid="authenticator-key">{groupedKey}</code>
          <div className="flex flex-wrap items-center gap-2">
            <a href={setup.uri} className={button} data-testid="link-open-authenticator"><ExternalLink size={16} aria-hidden />{t("Open in authenticator app")}</a>
            <button type="button" className={button} onClick={() => void copy("key", setup.key)}>
              {copied === "key" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied === "key" ? t("Copied") : t("Copy key")}
            </button>
          </div>
          <p className={small}>{t("Typing the key in? Choose a time based key. The account name can be your email.")}</p>
          {codeField(false)}
          <button type="submit" disabled={busy || !code.trim()} className={submitButton} data-testid="button-authenticator-confirm">{busy ? t("Checking…") : t("Turn on")}</button>
        </form>
      )}

      {showing && (
        <div className="space-y-4" data-testid="recovery-codes">
          <p className="text-[17px] font-semibold">{t("Save your recovery codes")}</p>
          <p className="text-[16px] leading-6 text-muted-foreground">{t("If you lose your phone, each of these codes lets you sign in once. Keep them somewhere safe, like a password manager. We won't show them again.")}</p>
          <ul dir="ltr" className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg bg-muted px-3 py-3 font-mono text-[15px]">
            {recoveryCodes.map((value) => <li key={value} className="break-all">{value}</li>)}
          </ul>
          <button type="button" className={`${button} w-full`} onClick={() => void copy("codes", recoveryCodes.join("\n"))}>
            {copied === "codes" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied === "codes" ? t("Copied") : t("Copy codes")}
          </button>
          <button type="button" className={submitButton} data-testid="button-recovery-saved" onClick={() => { setRecoveryCodes([]); setStep(null); setNote(t("Your authenticator app is on.")); }}>{t("I've saved them")}</button>
        </div>
      )}

      {(step === "off" || step === "renew") && (
        <form className="space-y-3" onSubmit={step === "off" ? off : renew}>
          {passwordField}
          {codeField(step === "off" && useRecovery)}
          {step === "off" && (
            <button type="button" className={quiet} onClick={() => { setUseRecovery(!useRecovery); setCode(""); }}>
              {useRecovery ? t("Use the code from my app") : t("Use a recovery code")}
            </button>
          )}
          {step === "renew" && <p className={small}>{t("Your old recovery codes stop working.")}</p>}
          <button type="submit" disabled={busy || !code.trim()} className={submitButton}>
            {busy ? t("Checking…") : step === "off" ? t("Turn off") : t("Make new codes")}
          </button>
          <button type="button" className={`${button} w-full`} onClick={() => { setStep(null); setProblem(""); }}>{t("Cancel")}</button>
        </form>
      )}
      {problem && <p role="alert" className="text-[15px] text-destructive">{t(problem)}</p>}
    </div>
  );
}
