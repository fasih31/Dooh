import { isEmailAddress } from "../email/mailer";

/**
 * The facts the Privacy Notice states about who runs the service and where its data is kept. Each
 * one comes from a single setting on the API server, so the notice and the deployment can't say
 * different things. A setting that is empty is answered as null, and the notice then shows a
 * "To be completed" marker naming the setting, never a guessed value.
 *
 *   CONTROLLER_LEGAL_NAME (+ _AR)   the company responsible for the personal data (data controller)
 *   CONTROLLER_ADDRESS (+ _AR)      its registered address
 *   PRIVACY_CONTACT_EMAIL           where privacy requests go
 *   DATA_HOSTING_LOCATION (+ _AR)   where the version ORKIVA hosts keeps its data, e.g. "Frankfurt, Germany (EU)"
 *
 * The _AR settings are the Arabic wording; without one, the Arabic notice shows the English value.
 */
export type Localized = { en: string; ar: string };
export type LegalDetails = {
  controller: { legalName: Localized | null; address: Localized | null; privacyEmail: string | null };
  hostingLocation: Localized | null;
};

function setting(name: string, env: NodeJS.ProcessEnv): string | null {
  const value = env[name]?.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return value ? value.slice(0, 300) : null;
}

function localized(name: string, env: NodeJS.ProcessEnv): Localized | null {
  const en = setting(name, env);
  return en ? { en, ar: setting(`${name}_AR`, env) ?? en } : null;
}

export function legalDetails(env: NodeJS.ProcessEnv = process.env): LegalDetails {
  const email = setting("PRIVACY_CONTACT_EMAIL", env)?.toLowerCase() ?? null;
  return {
    controller: {
      legalName: localized("CONTROLLER_LEGAL_NAME", env),
      address: localized("CONTROLLER_ADDRESS", env),
      privacyEmail: email && isEmailAddress(email) ? email : null,
    },
    hostingLocation: localized("DATA_HOSTING_LOCATION", env),
  };
}

/** The settings still empty, for the start-up log. */
export function missingLegalSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const details = legalDetails(env);
  return [
    !details.controller.legalName && "CONTROLLER_LEGAL_NAME",
    !details.controller.address && "CONTROLLER_ADDRESS",
    !details.controller.privacyEmail && "PRIVACY_CONTACT_EMAIL",
    !details.hostingLocation && "DATA_HOSTING_LOCATION",
  ].filter((name): name is string => Boolean(name));
}
