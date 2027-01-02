import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, Loader2, MessageCircle, Send, ShieldCheck, Headphones, X } from "lucide-react";
import { basePath, lh, siteLang, t, tf } from "@/lib/site-lang";
import { answerQuestion, chatLines, chatTranscript, isOwnPage, wantsPerson, type SupportAnswer } from "@/lib/support-answer";
import { apiUrl } from "@/lib/api-url";
import { track } from "@/lib/analytics";
import { primeHumanCheck, takeHumanCheck } from "@/lib/human-check";
import { getWorkspaceRequestHeaders, useWorkspace } from "@/lib/workspace-context";
import { spaceOf } from "@/lib/market-client";
import { answerFor, askExamples } from "@/lib/ask-answer";
import "@/site-chat.css";

/**
 * The help chat: a button on every public page and inside the app. It answers
 * from the website's own guides first (the same answers as the Support page),
 * in the person's browser. Signed in, the question goes to the same place as
 * the top bar's box (lib/ask-answer): the person's own account first, then the
 * help articles and the guides, so the two never disagree.
 *
 * "Talk to a person" is always there, and is offered when nothing answers or
 * when someone asks for a human. Signed in, the chat goes to the ORKIVA team
 * as a support ticket once the person confirms. Otherwise it fills in the
 * website's contact form with the chat, behind the same human check as the
 * contact form; the team sees it under Website messages and replies by email.
 */

type Turn = { question: string; answer: SupportAnswer; person?: boolean };
type Handoff = "closed" | "open" | "sending" | "sent";

const suggestions = ["How much does it cost?", "How do I book screens?", "How do I list my screen?", "Who approves ads?"];
const topics: Array<[string, string]> = [
  ["booking", "Booking screens"], ["approval", "Ad approval"], ["payment", "Bills and payment"], ["screens", "My screens and player"],
  ["payout", "Earnings and payouts"], ["account", "Account and sign-in"], ["other", "Something else"],
];
/** Pages with their own help, where the floating chat stays out of the way. */
const NO_CHAT = ["/support", "/help", "/support-inbox"];

function loadTurns(store: string): Turn[] {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(store) ?? "[]");
    return Array.isArray(saved) ? (saved as Turn[]).slice(-10) : [];
  } catch { return []; }
}

async function postJson<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Your message could not be sent");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Your message could not be sent");
  return data as T;
}

export function SiteChat({ variant = "site" }: { variant?: "site" | "app" }) {
  const [location] = useLocation();
  const { status, session } = useWorkspace();
  const signedIn = status === "authenticated" && Boolean(session);
  const store = variant === "app" ? "orkiva-app-chat" : "orkiva-site-chat";
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>(() => (typeof window === "undefined" ? [] : loadTurns(store)));
  const [thinking, setThinking] = useState(false);
  const [handoff, setHandoff] = useState<Handoff>("closed");
  const [ticketId, setTicketId] = useState("");
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const [lift, setLift] = useState(0);

  // Focus goes back to whatever opened the chat: the floating button, or the header's chat button on phones.
  const opener = useRef<HTMLElement | null>(null);
  const close = () => {
    setOpen(false);
    window.setTimeout(() => {
      const back = opener.current?.isConnected && opener.current.offsetParent !== null ? opener.current : launcher.current;
      back?.focus();
    }, 0);
  };
  useEffect(() => {
    if (variant !== "site") return;
    const openFrom = (event: Event) => { opener.current = (event as CustomEvent<HTMLElement | undefined>).detail ?? null; setOpen(true); };
    window.addEventListener("orkiva-open-chat", openFrom);
    return () => window.removeEventListener("orkiva-open-chat", openFrom);
  }, [variant]);
  // Inside the app on a phone the chat opens from the menu (portal-shell), not from a button over the page.
  useEffect(() => {
    if (variant !== "app") return;
    const show = () => setOpen(true);
    window.addEventListener("orkiva-open-chat", show);
    return () => window.removeEventListener("orkiva-open-chat", show);
  }, [variant]);

  useEffect(() => { try { window.sessionStorage.setItem(store, JSON.stringify(turns.slice(-10))); } catch { /* private mode */ } }, [turns, store]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "nearest" }); }, [open, turns.length, handoff, thinking]);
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

  const bare = basePath(location);
  const push = (turn: Turn) => setTurns((current) => [...current.slice(-9), turn]);
  const startHandoff = () => {
    setHandoff("open");
    setProblem("");
    setTicketId("");
    if (!signedIn) primeHumanCheck("contact");
  };

  const ask = async (text: string) => {
    const clean = text.trim().slice(0, 300);
    if (!clean || thinking) return;
    setQuestion("");
    setProblem("");
    if (wantsPerson(clean)) {
      push({
        question: clean, person: true,
        answer: { found: false, related: [], text: signedIn ? "I can send this chat to the ORKIVA team. A person replies in Help, and you get an email." : "I can pass this chat to the ORKIVA team. A person replies by email." },
      });
      startHandoff();
      return;
    }
    setHandoff("closed");
    const local = answerQuestion(clean, siteLang());
    if (!signedIn) { push({ question: clean, answer: local }); return; }
    // Signed in: the person's own account first. Only when it has nothing are the help articles asked as well.
    setThinking(true);
    try {
      const own = await answerFor(clean);
      if (own.found || own.steps.length || own.guide) {
        const action = own.actions[0];
        push({ question: clean, answer: { found: true, text: own.answer, related: [], ...(own.steps.length ? { steps: own.steps } : {}), ...(action ? { link: { label: action.label, href: action.path } } : own.guide ? { link: own.guide } : {}) } });
        return;
      }
      const reply = await postJson<{ answer?: unknown; answered?: unknown }>("/api/market/support/ask", { question: clean }, getWorkspaceRequestHeaders());
      push(reply.answered === true && typeof reply.answer === "string" && reply.answer.trim()
        ? { question: clean, answer: { found: true, text: reply.answer.slice(0, 700), related: [], link: { label: "Help", href: "/help" } } }
        : { question: clean, answer: local });
    } catch {
      push({ question: clean, answer: local });
    } finally {
      setThinking(false);
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(question); };

  const lastQuestion = [...turns].reverse().find((turn) => !turn.person)?.question ?? turns[turns.length - 1]?.question ?? "";
  const lines = chatLines(turns);

  /** Signed in: the chat becomes a support ticket the person can follow in Help. */
  const sendTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const subject = String(form.get("subject") ?? "").trim().slice(0, 120) || t("Question from the help chat");
    const note = String(form.get("message") ?? "").trim().slice(0, 2000);
    const category = String(form.get("category") ?? "");
    setHandoff("sending");
    setProblem("");
    try {
      const ticket = await postJson<{ id: string }>("/api/market/tickets", {
        subject,
        message: note.length >= 5 ? note : `${t("Sent from the help chat.")} ${lastQuestion}`.trim(),
        ...(category ? { category } : {}),
        ...(/^\/(?!\/)[\w\-/]*$/.test(bare) ? { context: { page: bare.slice(0, 120) } } : {}),
        chat: lines,
      }, getWorkspaceRequestHeaders());
      track("support_handoff", { handoff_type: "ticket", form_location: variant === "app" ? "app_chat" : "site_chat" });
      setTicketId(ticket.id);
      setHandoff("sent");
    } catch (cause) {
      setProblem(t(cause instanceof Error ? cause.message : "Your message could not be sent"));
      setHandoff("open");
    }
  };

  /** Not signed in: the website's contact form, with the chat filled in. */
  const sendToPerson = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setHandoff("sending");
    setProblem("");
    try {
      await postJson("/api/public/contact", { ...Object.fromEntries(form.entries()), source: "site-chat", humanCheck: await takeHumanCheck("contact") }, { "idempotency-key": crypto.randomUUID() });
      track("generate_lead", { lead_type: "contact", form_location: "site_chat" });
      setHandoff("sent");
    } catch (cause) {
      setProblem(t(cause instanceof Error ? cause.message : "Your message could not be sent"));
      setHandoff("open");
    }
  };

  // The Support and Help pages have the same assistant on the page itself, and the team works in its own inbox.
  if (NO_CHAT.includes(bare)) return null;

  const own = variant === "app" && session ? askExamples[spaceOf(session)] : null;
  const shownSuggestions = own ? (siteLang() === "ar" ? own.ar : own.en) : suggestions;
  const handingOff = handoff === "open" || handoff === "sending";
  return (
    <div className={`sc-root${variant === "app" ? " is-app" : ""}`} data-testid="site-chat" style={lift ? { bottom: lift } : undefined}>
      {open && (
        <section className="sc-panel" style={lift ? { maxHeight: `calc(100dvh - ${lift + 90}px)` } : undefined} role="dialog" aria-modal="false" aria-label={t("Ask ORKIVA")} data-testid="site-chat-panel">
          <header className="sc-head">
            <div>
              <strong>{t("Ask ORKIVA")}</strong>
              <span>{t(signedIn ? "Answers from your account and our guides" : "Answers from our own guides")}</span>
            </div>
            <div className="sc-head-actions">
              {!handingOff && handoff !== "sent" && (
                <button type="button" className="sc-person" onClick={startHandoff} data-testid="site-chat-talk-person"><Headphones size={14} aria-hidden /> {t("Talk to a person")}</button>
              )}
              <button type="button" className="sc-icon" onClick={close} aria-label={t("Close")} data-testid="site-chat-close"><X size={16} /></button>
            </div>
          </header>
          <div className="sc-log" aria-live="polite">
            {turns.length === 0 && (
              <div className="sc-empty">
                <p>{t(variant === "app" ? "Hi. Ask about your bookings, bills, screens or account. A person can help if the guides can't." : "Hi. Ask about booking screens, listing a screen, prices or approvals.")}</p>
                <div className="sc-chips">
                  {shownSuggestions.map((text) => <button key={text} type="button" onClick={() => void ask(t(text))}>{t(text)}</button>)}
                </div>
              </div>
            )}
            {turns.map((turn, index) => (
              <div key={`${index}-${turn.question}`} className="sc-turn">
                <p className="sc-q">{turn.question}</p>
                <div className="sc-a" data-testid="site-chat-answer">
                  <p dir="auto" className="whitespace-pre-line">{t(turn.answer.text)}</p>
                  {turn.answer.steps && <ol>{turn.answer.steps.map((step) => <li key={step}>{t(step)}</li>)}</ol>}
                  {turn.answer.link && isOwnPage(turn.answer.link.href) && (
                    <Link className="sc-link" href={lh(turn.answer.link.href)} onClick={() => setOpen(false)}>{turn.answer.found && turn.answer.link.href.startsWith("/guides") ? t("Read more: ") : ""}{t(turn.answer.link.label)} <ArrowRight size={12} /></Link>
                  )}
                  {!turn.answer.found && !turn.person && index === turns.length - 1 && handoff === "closed" && (
                    <button type="button" className="sc-link" onClick={startHandoff} data-testid="site-chat-person">{t("Talk to a person")} <ArrowRight size={12} /></button>
                  )}
                </div>
              </div>
            ))}
            {thinking && <p className="sc-note is-quiet" role="status"><Loader2 size={13} className="sc-spin" aria-hidden /> {t("Looking it up…")}</p>}
            {handoff === "sent" && (ticketId
              ? <p className="sc-note" data-testid="site-chat-ticket-sent">{tf("Sent. Your ticket number is {id}. A person replies in Help, and you get an email.", { id: ticketId })} <Link className="sc-link" href="/help" onClick={() => setOpen(false)}>{t("Open Help")} <ArrowRight size={12} /></Link></p>
              : <p className="sc-note" data-testid="site-chat-sent">{t("Thanks. Our team will reply by email.")}</p>)}
            {handingOff && signedIn && (
              <form className="sc-handoff" onSubmit={sendTicket} data-testid="site-chat-ticket">
                <p>{t("Send this chat to the ORKIVA team as a support request? A person replies in Help, and you get an email. Everyone in your company can see your company's requests, so don't include a password.")}</p>
                <label className="sc-hidden" htmlFor="site-chat-subject">{t("Subject")}</label>
                <input id="site-chat-subject" name="subject" required minLength={2} maxLength={120} defaultValue={lastQuestion.slice(0, 120)} placeholder={t("Subject")} />
                <label className="sc-hidden" htmlFor="site-chat-topic">{t("What is it about?")}</label>
                <select id="site-chat-topic" name="category" defaultValue="">
                  <option value="">{t("What is it about?")}</option>
                  {topics.map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}
                </select>
                <label className="sc-hidden" htmlFor="site-chat-note">{t("Anything to add? (optional)")}</label>
                <textarea id="site-chat-note" name="message" maxLength={2000} rows={3} placeholder={t("Anything to add? (optional)")} />
                {lines.length > 0 && <p>{tf("Your chat ({n} messages) is sent with it.", { n: lines.length })}</p>}
                {problem && <p className="sc-problem" role="alert">{t(problem)}</p>}
                <div className="sc-row">
                  <button type="button" className="sc-quiet" onClick={() => setHandoff("closed")}>{t("Cancel")}</button>
                  <button type="submit" className="sc-send" disabled={handoff === "sending"} data-testid="site-chat-send-ticket">
                    {handoff === "sending" ? <Loader2 size={14} className="sc-spin" /> : <Send size={14} />} {t("Send to the team")}
                  </button>
                </div>
              </form>
            )}
            {handingOff && !signedIn && (
              <form className="sc-handoff" onSubmit={sendToPerson} data-testid="site-chat-handoff">
                <p>{t("We'll reply by email.")}{lines.length ? ` ${t("Your chat is filled in below. Change it if you like.")}` : ""}</p>
                <input required name="name" minLength={2} maxLength={120} placeholder={t("Your name")} aria-label={t("Your name")} autoComplete="name" />
                <input required name="email" type="email" maxLength={254} placeholder={t("you@company.com")} aria-label={t("Email")} autoComplete="email" />
                <input required name="organization" minLength={2} maxLength={180} placeholder={t("Company name")} aria-label={t("Company name")} autoComplete="organization" />
                <textarea required name="message" minLength={10} maxLength={4000} defaultValue={lines.length ? chatTranscript(lines, siteLang()) : ""} rows={5} placeholder={t("Your message")} aria-label={t("Your message")} />
                <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="sc-hidden" />
                {problem && <p className="sc-problem" role="alert">{t(problem)}</p>}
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
            <button type="submit" className="sc-send" disabled={!question.trim() || thinking} aria-label={t("Ask")} data-testid="site-chat-ask"><Send size={15} /></button>
          </form>
          <p className="sc-fine"><ShieldCheck size={12} aria-hidden /> {signedIn
            ? t("Answers come from your own account first, then our guides and help articles. Nothing goes to a person until you choose.")
            : t("Your question stays in your browser. It isn't sent or stored.")}</p>
        </section>
      )}
      <button ref={launcher} type="button" className="sc-launcher" onClick={() => { if (open) close(); else { opener.current = launcher.current; setOpen(true); } }} aria-expanded={open} aria-label={open ? t("Close") : t("Ask ORKIVA")} data-testid="site-chat-open">
        {open ? <X size={20} /> : <MessageCircle size={20} />}
        {!open && <span>{t("Ask")}</span>}
      </button>
    </div>
  );
}
