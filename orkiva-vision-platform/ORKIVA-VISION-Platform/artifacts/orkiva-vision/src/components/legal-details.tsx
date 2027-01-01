import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api-url";
import { lh, siteLang, t } from "@/lib/site-lang";

/**
 * The company that runs the service and where its data is kept, as the API server's settings say
 * (api-server/src/privacy/legal-details.ts). Pages show these values and never a fixed one, so they
 * always match the deployment. Where a setting is empty, the company block leaves the line out and
 * the Privacy Notice offers a link to ask for it. A setting's name is never shown.
 */
type Localized = { en: string; ar: string };
export type LegalDetails = {
  controller: { legalName: Localized | null; address: Localized | null; privacyEmail: string | null };
  company?: { licence: Localized | null; vatNumber: string | null; phone: string | null; supportEmail: string | null };
  hostingLocation: Localized | null;
};

let request: Promise<LegalDetails | null> | null = null;
function loadLegalDetails(): Promise<LegalDetails | null> {
  request ??= fetch(apiUrl("/api/public/legal-details"), { headers: { accept: "application/json" } })
    .then((response) => (response.ok ? (response.json() as Promise<LegalDetails>) : null))
    .catch(() => null);
  return request;
}

export function useLegalDetails(): { details: LegalDetails | null; loaded: boolean } {
  const [state, setState] = useState<{ details: LegalDetails | null; loaded: boolean }>({ details: null, loaded: false });
  useEffect(() => {
    let live = true;
    void loadLegalDetails().then((details) => { if (live) setState({ details, loaded: true }); });
    return () => { live = false; };
  }, []);
  return state;
}

const shown = (value: Localized | string) => (typeof value === "string" ? value : siteLang() === "ar" ? value.ar : value.en);

function MailLink({ address }: { address: string }) {
  return <a href={`mailto:${address}`} dir="ltr">{address}</a>;
}

/** One stated fact, or a link to ask for it while it isn't set. */
export function LegalValue({ value, loaded, email = false }: { value: Localized | string | null | undefined; loaded: boolean; email?: boolean }) {
  if (!loaded) return <span aria-busy="true">…</span>;
  if (!value) return <a href={lh("/contact")} data-testid="legal-ask">{t("Ask us for this detail")}</a>;
  const text = shown(value);
  return email ? <MailLink address={text} /> : <strong>{text}</strong>;
}

/**
 * The company block: legal name, licence, VAT number, address, phone and emails, only the parts that
 * are set. With none set it shows nothing in the footer, and `empty` elsewhere.
 */
export function CompanyBlock({ className = "", empty = null }: { className?: string; empty?: ReactNode }) {
  const { details, loaded } = useLegalDetails();
  if (!loaded) return null;
  const { controller, company } = details ?? {};
  const rows = ([
    ["Company", controller?.legalName && shown(controller.legalName)],
    ["Licence", company?.licence && shown(company.licence)],
    ["VAT number", company?.vatNumber && <bdi dir="ltr">{company.vatNumber}</bdi>],
    ["Registered address", controller?.address && shown(controller.address)],
    ["Phone", company?.phone && <a href={`tel:${company.phone.replace(/[^\d+]/g, "")}`} dir="ltr">{company.phone}</a>],
    ["Support", company?.supportEmail && <MailLink address={company.supportEmail} />],
    ["Privacy", controller?.privacyEmail && <MailLink address={controller.privacyEmail} />],
  ] as Array<[string, ReactNode]>).filter(([, value]) => Boolean(value));
  if (!rows.length) return <>{empty}</>;
  return (
    <dl className={`sx-company ${className}`} data-testid="company-block">
      {rows.map(([label, value]) => (
        <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

/** Said in the footer and on the government pages. */
export function NotGovernment({ className = "" }: { className?: string }) {
  return <p className={className} data-testid="not-government">{t("ORKIVA VISION is a private platform. It is not affiliated with or endorsed by any government body.")}</p>;
}

/** What the Contact page falls back to in the Terms and policies. */
export function AskForCompany() {
  return <p>{t("Want our company details?")} <Link href={lh("/contact")}>{t("Ask us from the contact page")}</Link>.</p>;
}
