import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, Loader2, MessageCircle, Send, ShieldCheck, X } from "lucide-react";
import { basePath, lh, siteLang, t } from "@/lib/site-lang";
import { answerQuestion, isOwnPage, type SupportAnswer } from "@/lib/support-answer";
import { apiUrl } from "@/lib/api-url";
import { track } from "@/lib/analytics";
import { primeHumanCheck, takeHumanCheck } from "@/lib/human-check";
import "@/site-chat.css";

/**
 * The chat button on every public page. It answers only from the website's own
 * guides (the same answers as the Support page), in the visitor's browser: no
 * outside AI service, nothing sent while they ask. If the guides have no answer,
 * the visitor can send the question to a person from inside the chat; that one
 * message goes to ORKIVA's own contact inbox, after the same human check as the
 * contact form.
 */

type Turn = { question: string; answer: SupportAnswer };
const STORE = "orkiva-site-chat";
const suggestions = ["How much does it cost?", "How do I book screens?", "How do I list my screen?", "Who approves ads?"];

function loadTurns(): Turn[] {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORE) ?? "[]");
    return Array.isArray(saved) ? (saved as Turn[]).slice(-10) : [];
  } catch { return []; }
}

export function SiteChat() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>(() => (typeof window === "undefined" ? [] : loadTurns()));
  const [handoff, setHandoff] = useState<"closed" | "open" | "sending" | "sent">("closed");
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const [lift, setLift] = useState(0);

  useEffect(() => { try { window.sessionStorage.setItem(STORE, JSON.stringify(turns.slice(-10))); } catch { /* private mode */ } }, [turns]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "nearest" }); }, [open, turns.length, handoff]);
  useEffect(() => {
    if (!open) return;
    window.setTimeout(() => input.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Sit above the cookie note while it shows, whatever its height in each language.
  useEffect(() => {
    const frame = launcher.current?.closest(".pg-site");
    const measure = () => {
      const note = frame?.querySelector(".pg-cookie");
      const button = launcher.current;
      if (!note || !button) return setLift(0);
      const n = note.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      setLift(b.right > n.left && b.left < n.right ? Math.ceil(window.innerHeight - n.top + 12) : 0);
    };
    measure();
    const watch = new MutationObserver(measure);
    if (frame) watch.observe(frame, { childList: true });
    window.addEventListener("resize", measure);
    return () => { watch.disconnect(); window.removeEventListener("resize", measure); };
  }, [location]);

  // The Support page has the same assistant on the page itself.
  if (basePath(location) === "/support") return null;

  const close = () => { setOpen(false); window.setTimeout(() => launcher.current?.focus(), 0); };
  const ask = (text: string) => {
    const clean = text.trim().slice(0, 300);
    if (!clean) return;
    setTurns((current) => [...current.slice(-9), { question: clean, answer: answerQuestion(clean, siteLang()) }]);
    setQuestion("");
    setHandoff("closed");
  };
  const submit = (event: FormEvent) => { event.preventDefault(); ask(question); };
  const startHandoff = () => { setHandoff("open"); setProblem(""); primeHumanCheck("contact"); };

  const sendToPerson = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setHandoff("sending");
    setProblem("");
    try {
      const response = await fetch(apiUrl("/api/public/contact"), {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ ...Object.fromEntries(form.entries()), source: "site-chat", humanCheck: await takeHumanCheck("contact") }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Your message could not be sent");
      }
      track("generate_lead", { lead_type: "contact", form_location: "site_chat" });
      setHandoff("sent");
    } catch (cause) {
      setProblem(t(cause instanceof Error ? cause.message : "Your message could not be sent"));
      setHandoff("open");
    }
  };

  const lastQuestion = turns[turns.length - 1]?.question ?? "";
  return (
    <div className="sc-root" data-testid="site-chat" style={lift ? { bottom: lift } : undefined}>
      {open && (
        <section className="sc-panel" style={lift ? { maxHeight: `calc(100vh - ${lift + 90}px)` } : undefined} role="dialog" aria-modal="false" aria-label={t("Ask ORKIVA")} data-testid="site-chat-panel">
          <header className="sc-head">
            <div>
              <strong>{t("Ask ORKIVA")}</strong>
              <span>{t("Answers from our own guides")}</span>
            </div>
            <button type="button" className="sc-icon" onClick={close} aria-label={t("Close")} data-testid="site-chat-close"><X size={16} /></button>
          </header>
          <div className="sc-log" aria-live="polite">
            {turns.length === 0 && (
              <div className="sc-empty">
                <p>{t("Hi. Ask about booking screens, listing a screen, prices or approvals.")}</p>
                <div className="sc-chips">
                  {suggestions.map((text) => <button key={text} type="button" onClick={() => ask(t(text))}>{t(text)}</button>)}
                </div>
              </div>
            )}
            {turns.map((turn, index) => (
              <div key={`${index}-${turn.question}`} className="sc-turn">
                <p className="sc-q">{turn.question}</p>
                <div className="sc-a" data-testid="site-chat-answer">
                  <p>{t(turn.answer.text)}</p>
                  {turn.answer.steps && <ol>{turn.answer.steps.map((step) => <li key={step}>{t(step)}</li>)}</ol>}
                  {turn.answer.link && isOwnPage(turn.answer.link.href) && (
                    <Link className="sc-link" href={lh(turn.answer.link.href)} onClick={() => setOpen(false)}>{t(turn.answer.found ? "Read more: " : "")}{t(turn.answer.link.label)} <ArrowRight size={12} /></Link>
                  )}
                  {!turn.answer.found && index === turns.length - 1 && handoff === "closed" && (
                    <button type="button" className="sc-link" onClick={startHandoff} data-testid="site-chat-person">{t("Send this to a person")} <ArrowRight size={12} /></button>
                  )}
                </div>
              </div>
            ))}
            {handoff === "sent" && <p className="sc-note" data-testid="site-chat-sent">{t("Thanks. Our team will reply by email, usually within one working day.")}</p>}
            {(handoff === "open" || handoff === "sending") && (
              <form className="sc-handoff" onSubmit={sendToPerson} data-testid="site-chat-handoff">
                <p>{t("We'll reply by email.")}</p>
                <input required name="name" minLength={2} maxLength={120} placeholder={t("Your name")} autoComplete="name" />
                <input required name="email" type="email" maxLength={254} placeholder={t("you@company.com")} autoComplete="email" />
                <input required name="organization" minLength={2} maxLength={180} placeholder={t("Company name")} autoComplete="organization" />
                <textarea required name="message" minLength={10} maxLength={2000} defaultValue={lastQuestion} rows={3} />
                <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="sc-hidden" />
                {problem && <p className="sc-problem" role="alert">{problem}</p>}
                <div className="sc-row">
                  <button type="button" className="sc-quiet" onClick={() => setHandoff("closed")}>{t("Cancel")}</button>
                  <button type="submit" className="sc-send" disabled={handoff === "sending"} data-testid="site-chat-send-person">
                    {handoff === "sending" ? <Loader2 size={14} className="sc-spin" /> : <Send size={14} />} {t("Send")}
                  </button>
                </div>
              </form>
            )}
            <div ref={end} />
          </div>
          <form className="sc-form" onSubmit={submit}>
            <label className="sc-hidden" htmlFor="site-chat-question">{t("Your question")}</label>
            <input id="site-chat-question" ref={input} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} placeholder={t("Type your question")} autoComplete="off" data-testid="site-chat-question" />
            <button type="submit" className="sc-send" disabled={!question.trim()} aria-label={t("Ask")} data-testid="site-chat-ask"><Send size={15} /></button>
          </form>
          <p className="sc-fine"><ShieldCheck size={12} aria-hidden /> {t("Your question stays in your browser. It isn't sent or stored.")}</p>
        </section>
      )}
      <button ref={launcher} type="button" className="sc-launcher" onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-label={open ? t("Close") : t("Ask ORKIVA")} data-testid="site-chat-open">
        {open ? <X size={20} /> : <MessageCircle size={20} />}
        {!open && <span>{t("Ask")}</span>}
      </button>
    </div>
  );
}
