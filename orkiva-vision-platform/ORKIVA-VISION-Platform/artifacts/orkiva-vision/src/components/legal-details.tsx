import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { siteLang, t } from "@/lib/site-lang";

/**
 * Who runs the service and where its data is kept, as the API server's settings say
 * (api-server/src/privacy/legal-details.ts). The Privacy Notice shows these values and never
 * a fixed one, so it always matches the deployment. An empty setting shows a visible
 * "To be completed" marker with the setting's name instead of a value.
 */
type Localized = { en: string; ar: string };
export type LegalDetails = {
  controller: { legalName: Localized | null; address: Localized | null; privacyEmail: string | null };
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

/** One stated fact, or the marker naming the setting that is still empty. */
export function LegalValue({ value, setting, loaded, email = false }: { value: Localized | string | null | undefined; setting: string; loaded: boolean; email?: boolean }) {
  if (!loaded) return <span aria-busy="true">…</span>;
  if (!value) {
    return (
      <mark data-testid={`legal-missing-${setting}`} className="rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
        [{t("To be completed")}: {`{{${setting}}}`}]
      </mark>
    );
  }
  const text = typeof value === "string" ? value : siteLang() === "ar" ? value.ar : value.en;
  return email ? <a href={`mailto:${text}`} dir="ltr">{text}</a> : <strong>{text}</strong>;
}
