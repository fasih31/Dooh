import { isEmailAddress } from "../email/mailer";

/**
 * The facts the website states about the company that runs the service and where its data is kept
 * (footer, Terms, Contact and Privacy Notice). Each one comes from a single setting on the API
 * server, so the pages and the deployment can't say different things. A setting that is empty is
 * answered as null: the company block leaves it out, and the Privacy Notice offers a link to ask for
 * it. It never shows a guessed value or the setting's name.
 *
 *   CONTROLLER_LEGAL_NAME (+ _AR)   the company responsible for the personal data (data controller)
 *   CONTROLLER_ADDRESS (+ _AR)      its registered address
 *   COMPANY_LICENCE (+ _AR)         trade licence or commercial registration, e.g. "Dubai trade licence 123456"
 *   COMPANY_VAT_NUMBER              VAT (tax registration) number
 *   COMPANY_PHONE                   a phone number people can call
 *   SUPPORT_EMAIL                   where questions and complaints go
 *   PRIVACY_CONTACT_EMAIL           where privacy requests go
 *   DATA_HOSTING_LOCATION (+ _AR)   where the version ORKIVA hosts keeps its data, e.g. "Frankfurt, Germany (EU)"
 *
 * The _AR settings are the Arabic wording; without one, the Arabic pages show the English value.
 */
export type Localized = { en: string; ar: string };
export type LegalDetails = {
  controller: { legalName: Localized | null; address: Localized | null; privacyEmail: string | null };
  /** The rest of the company block. Every part is optional. */
  company: { licence: Localized | null; vatNumber: string | null; phone: string | null; supportEmail: string | null };
  hostingLocation: Localized | null;
};

function setting(name: string, env: NodeJS.ProcessEnv): string | null {
  const value = env[name]?.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  // A line copied from the settings template and not filled in ("<company-legal-name>") counts as empty.
  return value && !/^<.*>$/.test(value) ? value.slice(0, 300) : null;
}

function localized(name: string, env: NodeJS.ProcessEnv): Localized | null {
  const en = setting(name, env);
  return en ? { en, ar: setting(`${name}_AR`, env) ?? en } : null;
}

function address(name: string, env: NodeJS.ProcessEnv): string | null {
  const email = setting(name, env)?.toLowerCase() ?? null;
  return email && isEmailAddress(email) ? email : null;
}

/** A phone number with its country code, as written in the setting; anything else counts as unset. */
function phone(env: NodeJS.ProcessEnv): string | null {
  const value = setting("COMPANY_PHONE", env);
  return value && /^\+?[\d\s().-]{6,30}$/.test(value) && value.replace(/\D/g, "").length >= 6 ? value : null;
}

/** The address for questions and complaints, or null when none is set. */
export function supportEmail(env: NodeJS.ProcessEnv = process.env): string | null {
  return address("SUPPORT_EMAIL", env);
}

export function legalDetails(env: NodeJS.ProcessEnv = process.env): LegalDetails {
  return {
    controller: {
      legalName: localized("CONTROLLER_LEGAL_NAME", env),
      address: localized("CONTROLLER_ADDRESS", env),
      privacyEmail: address("PRIVACY_CONTACT_EMAIL", env),
    },
    company: {
      licence: localized("COMPANY_LICENCE", env),
      vatNumber: setting("COMPANY_VAT_NUMBER", env),
      phone: phone(env),
      supportEmail: supportEmail(env),
    },
    hostingLocation: localized("DATA_HOSTING_LOCATION", env),
  };
}

/** The settings still empty, for the start-up log: the ones a data protection law or a regulator expects. */
export function missingLegalSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const details = legalDetails(env);
  return [
    !details.controller.legalName && "CONTROLLER_LEGAL_NAME",
    !details.controller.address && "CONTROLLER_ADDRESS",
    !details.controller.privacyEmail && "PRIVACY_CONTACT_EMAIL",
    !details.company.licence && "COMPANY_LICENCE",
    !details.company.supportEmail && "SUPPORT_EMAIL",
    !details.hostingLocation && "DATA_HOSTING_LOCATION",
  ].filter((name): name is string => Boolean(name));
}
