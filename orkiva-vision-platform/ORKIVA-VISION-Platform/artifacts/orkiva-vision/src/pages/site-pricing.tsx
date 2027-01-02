import { useEffect, useState, type FormEvent } from "react";
import { closedTarget, JoinLink } from "@/components/join-link";
import { FieldError, useFormErrors } from "@/components/form-errors";
import { useJoinOpen } from "@/lib/signup-open";
import { useCountries } from "@/lib/countries";
import { useAppArabic } from "@/lib/use-app-arabic";
import { ArrowRight, Check, CircleCheck } from "lucide-react";
import { siteLang, t } from "@/lib/site-lang";
import { apiUrl } from "@/lib/api-url";
import { track } from "@/lib/analytics";
import { primeHumanCheck, takeHumanCheck } from "@/lib/human-check";
import { BUILT_IN_PRICING, fillRates, isInternalPath, readPublicPricing, type Bilingual, type PricingRates, type PublicPricing } from "@/lib/pricing-content";

/**
 * /pricing and /ar/pricing. The ORKIVA team edits the cards, questions and
 * title under Admin; the page reads them from the API. If the API is slow to
 * answer (it may be waking up) or fails, the page shows its built-in version.
 */

/** Text in the reader's language. Empty Arabic falls back to the site's own Arabic for that English, then to English. */
export function shownText(text: Bilingual, rates: PricingRates | null, lang = siteLang()): string {
  const value = lang === "ar" ? text.ar.trim() || t(text.en) : text.en;
  return fillRates(value, rates);
}

// One answer per visit: moving between pages doesn't ask again.
let remembered: PublicPricing | null = null;
const FALLBACK_AFTER_MS = 4_000;

function usePricing(): { pricing: PublicPricing | null; builtIn: boolean } {
  const [pricing, setPricing] = useState<PublicPricing | null>(remembered);
  const [builtIn, setBuiltIn] = useState(false);
  useEffect(() => {
    if (remembered) return undefined;
    let live = true;
    const controller = new AbortController();
    const fallBack = () => { if (live) setBuiltIn(true); };
    const timer = window.setTimeout(fallBack, FALLBACK_AFTER_MS);
    fetch(apiUrl("/api/public/pricing"), { signal: controller.signal })
      .then(async (response) => {
        const found = response.ok ? readPublicPricing(await response.json().catch(() => null)) : null;
        if (!found) throw new Error("No pricing");
        remembered = found;
        if (live) { setPricing(found); setBuiltIn(false); }
      })
      .catch(fallBack)
      .finally(() => window.clearTimeout(timer));
    return () => { live = false; controller.abort(); window.clearTimeout(timer); };
  }, []);
  return { pricing: pricing ?? (builtIn ? BUILT_IN_PRICING : null), builtIn: !pricing && builtIn };
}

const KIND_KEY = "orkiva-pricing-kind";
/** Whose price to show first: the one a link asked for (?for=owners), the one looked at last time, or none. */
function firstKind(): string {
  const asked = new URLSearchParams(window.location.search).get("for");
  if (asked) return asked.slice(0, 80);
  try { return window.localStorage.getItem(KIND_KEY) ?? ""; } catch { return ""; }
}

export function PricingPage() {
  const { pricing } = usePricing();
  const { open } = useJoinOpen();
  const [kind, setKind] = useState(firstKind);
  const pick = (id: string) => { setKind(id); try { window.localStorage.setItem(KIND_KEY, id); } catch { /* private mode: for this visit only */ } };
  const lang = siteLang();
  if (!pricing) return (
    <>
      <section className="sx-section pr-top" aria-busy="true">
        <div className="sx-wrap pr-head">
          <h1>{t("Pricing")}</h1>
          <p role="status">{t("Loading prices…")}</p>
          <div className="pr-wait" aria-hidden />
        </div>
      </section>
      <CustomDeal />
    </>
  );
  const rates = pricing.rates;
  const say = (text: Bilingual) => shownText(text, rates, lang);
  const accent = say(pricing.hero.accent);
  // While accounts are closed each card's button leads somewhere else, and no two cards side by side to the same place.
  const taken = new Set(pricing.cards.map((card) => card.buttonLink).filter((href) => !href.startsWith("/create-account")));
  const closedFor = new Map<string, "demo" | "contact" | "hide">();
  for (const card of open ? [] : pricing.cards) {
    if (!card.buttonLink.startsWith("/create-account")) continue;
    const wanted = card.buttonLink.includes("as=publisher") ? (["contact", "demo"] as const) : (["demo", "contact"] as const);
    const choice = wanted.find((way) => !taken.has(closedTarget(way)!.href)) ?? "hide";
    if (choice !== "hide") taken.add(closedTarget(choice)!.href);
    closedFor.set(card.id, choice);
  }
  const lead = say(pricing.hero.lead);
  const chosen = pricing.cards.find((card) => card.id === kind) ?? pricing.cards.find((card) => card.featured) ?? pricing.cards[0];
  return (
    <>
      <section className="sx-section pr-top" id="plans">
        <div className="sx-wrap">
          <header className="pr-head">
            <h1>{say(pricing.hero.title)}{accent && <> {accent}</>}</h1>
            {lead && <p>{lead}</p>}
          </header>
          {/* A phone shows one kind's price at a time, and remembers which. A computer has room for all of them. */}
          {pricing.cards.length > 1 && (
            <div className="pr-kinds" role="group" aria-label={t("I am a")}>
              {pricing.cards.map((plan) => <button key={plan.id} type="button" aria-pressed={plan.id === chosen?.id} onClick={() => pick(plan.id)} data-testid={`pricing-kind-${plan.id}`}>{say(plan.audience)}</button>)}
            </div>
          )}
          <div className="sx-plans">
            {pricing.cards.map((plan) => {
              const note = say(plan.note);
              const button = say(plan.buttonText);
              const on = plan.id === chosen?.id;
              return (
                <article key={plan.id} className={on ? "is-featured" : "is-other"} data-testid={`pricing-card-${plan.id}`}>
                  <span className="sx-plan-who">{say(plan.audience)}</span>
                  <h2>{say(plan.price)}</h2>
                  {note && <p>{note}</p>}
                  <ul className="sx-checks">
                    {plan.points.map((point, index) => (
                      <li key={index}><Check size={18} aria-hidden /> <span>{say(point)}</span></li>
                    ))}
                  </ul>
                  {button && isInternalPath(plan.buttonLink) && (
                    <JoinLink className={on ? "pg-button sx-btn" : "sx-btn-quiet"} to={plan.buttonLink} closed={closedFor.get(plan.id)}>
                      {button} <ArrowRight size={17} aria-hidden />
                    </JoinLink>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </section>
      {pricing.faq.length > 0 && (
        <section className="sx-section is-tint" id="faq">
          <div className="sx-wrap sx-side">
            <header className="sx-head">
              <h2>{t("Good to know")}</h2>
            </header>
            <div className="sx-qa">
              {pricing.faq.map((row, index) => (
                <details key={index}>
                  <summary>{say(row.question)}</summary>
                  <p>{say(row.answer)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}
      <CustomDeal />
    </>
  );
}

const ROLES: Array<[string, string]> = [["brand", "Brand"], ["agency", "Agency"], ["owner", "Screen owner"], ["government", "Government"], ["other", "Other"]];

/** "Need a custom deal?": goes to the ORKIVA team's list of deal requests, with the contact form's security check. */
function CustomDeal() {
  useAppArabic();
  // The live countries, from Admin settings, Countries.
  const countries = useCountries();
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const fields = useFormErrors();
  // The form opens when someone asks for it, or when a link leads straight to it.
  const [open, setOpen] = useState(() => window.location.hash === "#custom-deal");
  useEffect(() => { if (open) primeHumanCheck("contact"); }, [open]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!fields.check(formElement)) return;
    setPending(true);
    setError("");
    setSent(false);
    const form = new FormData(formElement);
    try {
      const response = await fetch(apiUrl("/api/public/deal-requests"), {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ ...Object.fromEntries(form.entries()), humanCheck: await takeHumanCheck("contact") }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "Your request could not be sent");
      track("generate_lead", { lead_type: "custom_deal", form_location: "pricing_page" });
      setSent(true);
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your request could not be sent");
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="sx-section" id="custom-deal">
      <div className="sx-wrap sx-side">
        <header className="sx-head">
          <h2>{t("Need a custom deal?")}</h2>
          <p>{t("Big budget, many screens or a government project? Tell us and we'll reply with a quote.")}</p>
        </header>
        {!open ? <div><button type="button" className="sx-btn-quiet" aria-expanded={false} onClick={() => setOpen(true)} data-testid="button-open-custom-deal">{t("Ask for a quote")}</button></div>
        : <form className="sx-form" noValidate onInput={fields.onInput} onSubmit={submit} data-testid="custom-deal-form">
          <label><span>{t("Name")}</span><input required autoFocus={!window.location.hash} {...fields.field("name")} autoComplete="name" minLength={2} maxLength={120} placeholder={t("Your name")} /><FieldError form={fields} name="name" className="sx-field-error" /></label>
          <label><span>{t("Work email")}</span><input required {...fields.field("email")} type="email" autoComplete="email" maxLength={254} placeholder={t("you@company.com")} /><FieldError form={fields} name="email" className="sx-field-error" /></label>
          <label><span>{t("Company")}</span><input required {...fields.field("company")} autoComplete="organization" minLength={2} maxLength={180} placeholder={t("Company name")} /><FieldError form={fields} name="company" className="sx-field-error" /></label>
          <label><span>{t("Phone (optional)")}</span><input name="phone" type="tel" autoComplete="tel" maxLength={30} dir="ltr" /></label>
          <label>
            <span>{t("I am a")}</span>
            <select name="role" defaultValue="brand">
              {ROLES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </label>
          <label>
            <span>{t("Country")}</span>
            <select name="country" defaultValue="AE">
              {countries.map((c) => <option key={c.code} value={c.code}>{c.code === "AE" ? t("UAE") : t(c.nameEn)}</option>)}
            </select>
          </label>
          <label className="is-wide"><span>{t("Monthly spend or number of screens")}</span><input name="volume" maxLength={120} placeholder={t("e.g. 50,000 a month")} /></label>
          <label className="is-wide"><span>{t("Message (optional)")}</span><textarea name="message" maxLength={2000} placeholder={t("What do you have in mind?")} /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          <button className="pg-button sx-btn is-wide" type="submit" disabled={pending} data-testid="button-custom-deal">
            {t(pending ? "Sending…" : "Ask for a quote")} <ArrowRight size={16} />
          </button>
          <p className="sx-form-fine is-wide">{t("Protected by ORKIVA's own security check. No outside service.")}</p>
          {sent && <div className="sx-note is-wide" role="status"><CircleCheck size={16} /> {t("Thanks. We'll reply by email with a quote.")}</div>}
          {error && <div className="sx-note is-bad is-wide" role="alert">{t(error)}</div>}
        </form>}
      </div>
    </section>
  );
}
