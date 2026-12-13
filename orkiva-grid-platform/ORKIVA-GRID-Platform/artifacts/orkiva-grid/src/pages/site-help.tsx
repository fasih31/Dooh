import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { ArrowRight, BookOpen, Building2, Landmark, LifeBuoy, Megaphone, MessageCircle, Monitor, Search, ShieldCheck, Users } from "lucide-react";
import { answerQuestion, faqs, guides, guidesUpdated, isOwnPage, type Guide, type SupportAnswer } from "@/lib/support-answer";

/* Public Guides and Support pages. Everything here comes from lib/guides.json. */

const guideIcons: Record<string, typeof BookOpen> = {
  brands: Megaphone,
  agencies: Users,
  "screen-owners": Monitor,
  government: Landmark,
  "orkiva-team": Building2,
};

/** Moves to the section named in the address (#book) once the page is drawn. */
function useHashScroll(key: string) {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 60);
    return () => window.clearTimeout(timer);
  }, [key]);
}

function OwnLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  if (!isOwnPage(href)) return null;
  return <Link className={className} href={href}>{children}</Link>;
}

export function GuidesIndexPage() {
  return (
    <section className="sx-section">
      <div className="sx-wrap">
        <header className="sx-head sx-doc-head">
          <span className="sx-eyebrow">Guides</span>
          <h1>How to use ORKIVA GRID</h1>
          <p>Step-by-step guides for each kind of user. Pick yours.</p>
        </header>
        <div className="sx-guide-grid">
          {guides.map((guide) => {
            const Icon = guideIcons[guide.id] ?? BookOpen;
            return (
              <Link key={guide.id} className="sx-guide-card" href={guide.path} data-testid={`guide-card-${guide.id}`}>
                <span className="sx-guide-icon" aria-hidden><Icon size={20} /></span>
                <span className="sx-guide-audience">{guide.audience}</span>
                <strong>{guide.title}</strong>
                <span className="sx-guide-summary">{guide.summary}</span>
                <span className="sx-guide-more">Read the guide <ArrowRight size={14} /></span>
              </Link>
            );
          })}
        </div>
        <p className="sx-guide-foot">
          Can't find it? <Link href="/support">Ask the support assistant</Link> or <Link href="/contact">contact a person</Link>.
        </p>
      </div>
    </section>
  );
}

export function GuidePage({ guide }: { guide: Guide }) {
  useHashScroll(guide.id);
  return (
    <section className="sx-section">
      <div className="sx-wrap sx-guide-layout">
        <nav className="sx-guide-toc" aria-label="In this guide">
          <Link className="sx-guide-back" href="/guides">All guides</Link>
          <ol>
            {guide.sections.map((section) => (
              <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>
            ))}
          </ol>
        </nav>
        <article>
          <header className="sx-head sx-doc-head">
            <span className="sx-eyebrow">{guide.audience}</span>
            <h1>{guide.title}</h1>
            <p>{guide.summary}</p>
            <p className="sx-doc-date">Last updated {guidesUpdated}</p>
          </header>
          <div className="sx-doc">
            {guide.sections.map((section, index) => (
              <section key={section.id} id={section.id} className="sx-doc-part sx-guide-part">
                <h2><span className="sx-guide-num">{index + 1}</span>{section.title}</h2>
                {section.intro && <p>{section.intro}</p>}
                <ol className="sx-guide-steps">
                  {section.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
                {section.tips && section.tips.length > 0 && (
                  <ul className="sx-guide-tips" aria-label="Good to know">
                    {section.tips.map((tip) => <li key={tip}>{tip}</li>)}
                  </ul>
                )}
              </section>
            ))}
          </div>
          <div className="sx-guide-next">
            <Link className="pg-button sx-btn" href="/create-account">Get started <ArrowRight size={16} /></Link>
            <Link className="sx-link" href="/support">Still stuck? Ask support <ArrowRight size={15} /></Link>
          </div>
        </article>
      </div>
    </section>
  );
}

type Turn = { question: string; answer: SupportAnswer };

const suggestions = ["How much does it cost?", "How do I book screens?", "Who approves ads?", "How do I list my screen?", "Can I cancel a booking?"];

export function SupportPage() {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  useHashScroll("support");
  useEffect(() => { if (turns.length) endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [turns.length]);

  const ask = (text: string) => {
    const clean = text.trim().slice(0, 300);
    if (!clean) return;
    setTurns((current) => [...current.slice(-9), { question: clean, answer: answerQuestion(clean) }]);
    setQuestion("");
  };
  const submit = (event: FormEvent) => { event.preventDefault(); ask(question); };

  return (
    <>
      <section className="sx-section">
        <div className="sx-wrap">
          <header className="sx-head sx-doc-head">
            <span className="sx-eyebrow">Support</span>
            <h1>How can we help?</h1>
            <p>Ask a question. Answers come only from our own guides on this website.</p>
          </header>
          <div className="sx-assist" data-testid="support-assistant">
            <div className="sx-assist-log" aria-live="polite">
              {turns.length === 0 && (
                <div className="sx-assist-empty">
                  <MessageCircle size={20} aria-hidden />
                  <p>Try one of these, or type your own question.</p>
                  <div className="sx-assist-chips">
                    {suggestions.map((text) => <button key={text} type="button" onClick={() => ask(text)}>{text}</button>)}
                  </div>
                </div>
              )}
              {turns.map((turn, index) => (
                <div key={`${index}-${turn.question}`} className="sx-assist-turn">
                  <p className="sx-assist-q">{turn.question}</p>
                  <div className="sx-assist-a" data-testid="support-answer">
                    <p>{turn.answer.text}</p>
                    {turn.answer.steps && <ol>{turn.answer.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
                    {turn.answer.link && <OwnLink className="sx-assist-link" href={turn.answer.link.href}>{turn.answer.found ? "Read more: " : ""}{turn.answer.link.label} <ArrowRight size={13} /></OwnLink>}
                    {!turn.answer.found && <Link className="sx-assist-link" href="/contact">Contact a person <ArrowRight size={13} /></Link>}
                    {turn.answer.related.length > 0 && (
                      <div className="sx-assist-related">
                        <span>Related</span>
                        {turn.answer.related.map((link) => <OwnLink key={link.href} href={link.href}>{link.label}</OwnLink>)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <form className="sx-assist-form" onSubmit={submit}>
              <Search size={17} aria-hidden />
              <label className="sr-only" htmlFor="support-question">Your question</label>
              <input id="support-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} placeholder="Type your question" autoComplete="off" data-testid="support-question" />
              <button type="submit" className="pg-button" disabled={!question.trim()} data-testid="support-ask">Ask</button>
            </form>
            <p className="sx-form-fine"><ShieldCheck size={13} aria-hidden /> Your question stays in your browser. It isn't sent or stored.</p>
          </div>
        </div>
      </section>

      <section className="sx-section is-tint" id="guides">
        <div className="sx-wrap">
          <header className="sx-head">
            <h2>Guides for every role</h2>
          </header>
          <div className="sx-guide-grid is-compact">
            {guides.map((guide) => {
              const Icon = guideIcons[guide.id] ?? BookOpen;
              return (
                <Link key={guide.id} className="sx-guide-card" href={guide.path}>
                  <span className="sx-guide-icon" aria-hidden><Icon size={18} /></span>
                  <strong>{guide.title}</strong>
                  <span className="sx-guide-summary">{guide.summary}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="sx-section" id="questions">
        <div className="sx-wrap">
          <header className="sx-head">
            <h2>Common questions</h2>
          </header>
          <div className="sx-qa">
            {faqs.map((faq) => (
              <details key={faq.id} id={`q-${faq.id}`}>
                <summary>{faq.q}</summary>
                <p>{faq.a} <OwnLink href={faq.link}>Read more</OwnLink></p>
              </details>
            ))}
          </div>
          <div className="sx-guide-next">
            <LifeBuoy size={18} aria-hidden />
            <span>Need a person? <Link href="/contact">Send us a message</Link>. Customers can also send a ticket from Help after signing in.</span>
          </div>
        </div>
      </section>
    </>
  );
}
