import { JoinLink } from "@/components/join-link";
import { lh, siteLang, t, tf } from "@/lib/site-lang";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { ArrowRight, Headphones, LifeBuoy, Mail, MessageCircle, Play, ShieldCheck, ThumbsDown, ThumbsUp, UserRoundCog, Users } from "lucide-react";
import { Empty, Row, Rows, SearchBox, Tile } from "@/components/rows";
import { THINGS, type Kind } from "@/lib/kinds";
import { answerQuestion, faqsFor, guidesFor, guidesUpdatedFor, isOwnPage, searchHelp, sectionQuestions, videoOf, type Guide, type GuideVideo, type SupportAnswer } from "@/lib/help-answer";
import { track } from "@/lib/analytics";

/* Public Guides and Support pages. Everything here comes from lib/guides.json. */

/** Each guide's picture and short name, the same wherever guides are listed. */
const TOPICS: Record<string, { kind: Kind; name: string }> = {
  brands: { kind: THINGS.ad, name: "Brands" },
  agencies: { kind: { icon: Users, color: "#1d4ed8" }, name: "Agencies" },
  "screen-owners": { kind: THINGS.screen, name: "Screen owners" },
  government: { kind: THINGS.government, name: "Government" },
  "orkiva-team": { kind: THINGS.company, name: "ORKIVA team" },
  "help-and-account": { kind: { icon: UserRoundCog, color: "#0f766e" }, name: "Account and bills" },
};
const topicOf = (guide: Guide) => TOPICS[guide.id] ?? { kind: THINGS.help, name: guide.title };

/** The guides as picture tiles. Account and bills come first: everyone has those questions. */
function GuideTiles({ except }: { except?: string }) {
  const guides = guidesFor(siteLang()).filter((guide) => guide.id !== except);
  const ordered = [...guides.filter((guide) => guide.id === "help-and-account"), ...guides.filter((guide) => guide.id !== "help-and-account")];
  return (
    <div className="hp-places">
      {ordered.map((guide) => {
        const { kind, name } = topicOf(guide);
        return <Link key={guide.id} className="hp-place" href={lh(guide.path)} data-testid={`guide-card-${guide.id}`}><Tile kind={kind} /><span><b>{t(name)}</b></span></Link>;
      })}
    </div>
  );
}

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
  return <Link className={className} href={lh(href)}>{children}</Link>;
}

/**
 * A short how-to video, only when the guide gives one (files live in
 * public/help-videos). Nothing loads until the reader presses play.
 */
function HelpVideo({ video, title }: { video: GuideVideo; title: string }) {
  const minutes = video.durationSec ? Math.max(1, Math.round(video.durationSec / 60)) : 0;
  return (
    <figure className="sx-guide-video" data-testid="guide-video">
      <video controls preload="none" src={video.src} poster={video.poster} aria-label={tf("Video: {title}", { title })} />
      <figcaption><Play size={14} aria-hidden /> {minutes ? tf("Video, about {n} min", { n: minutes }) : t("Video")}</figcaption>
    </figure>
  );
}

/** The topics people ask about most, as [guide, section]. Titles come from the guides, in the reader's language. */
const POPULAR: Array<[string, string]> = [
  ["help-and-account", "sign-up"], ["brands", "book"], ["help-and-account", "bills"],
  ["help-and-account", "ad-refused"], ["screen-owners", "add"], ["help-and-account", "reset-password"],
];

function popularTopics(lang: "en" | "ar") {
  const list = guidesFor(lang);
  return POPULAR.flatMap(([guideId, sectionId]) => {
    const guide = list.find((item) => item.id === guideId);
    const section = guide?.sections.find((item) => item.id === sectionId);
    return guide && section ? [{ href: `${guide.path}#${section.id}`, label: section.title }] : [];
  });
}

/** The ways to a person, at the end of the help pages. */
function StillNeedHelp({ support = true }: { support?: boolean }) {
  return (
    <section className="hl-part" data-testid="help-still-need">
      <h2>{t("Still need help?")}</h2>
      <Rows>
        {support && <Row href={lh("/support")} lead={<Tile kind={{ icon: MessageCircle, color: "#6941d9" }} />} title={t("Ask the support assistant")} line={t("Answers from these guides, in English or Arabic.")} />}
        <Row href={lh("/contact")} lead={<Tile kind={{ icon: Mail, color: "#1d4ed8" }} />} title={t("Send us a message")} line={t("No account yet? A person replies by email.")} />
        <Row href="/help" lead={<Tile kind={{ icon: Headphones, color: "#0f766e" }} />} title={t("Open a ticket")} line={t("Signed in? A person from the ORKIVA team replies in Help, and you get an email.")} />
      </Rows>
    </section>
  );
}

/**
 * "Was this helpful?" under a guide, and a way to a person. The answer goes to
 * site analytics only where it's switched on and the visitor agreed.
 */
function WasThisHelpful({ guideId }: { guideId: string }) {
  const [answer, setAnswer] = useState<"yes" | "no" | null>(null);
  const pick = (value: "yes" | "no") => { setAnswer(value); track("guide_feedback", { guide_id: guideId, helpful: value }); };
  const ticket = `/help?topic=other&from=${encodeURIComponent(`/guides/${guideId}`)}`;
  return (
    <div className="sx-helpful" data-testid="guide-helpful">
      {answer === null ? (
        <p>
          <span>{t("Was this guide helpful?")}</span>
          <button type="button" onClick={() => pick("yes")} data-testid="guide-helpful-yes"><ThumbsUp size={15} aria-hidden /> {t("Yes")}</button>
          <button type="button" onClick={() => pick("no")} data-testid="guide-helpful-no"><ThumbsDown size={15} aria-hidden /> {t("No")}</button>
        </p>
      ) : (
        <p role="status">{answer === "yes" ? t("Thanks.") : t("Sorry it didn't help. A person can.")}</p>
      )}
      <p>
        <LifeBuoy size={15} aria-hidden /> {t("Still need help?")} <Link href={ticket} data-testid="guide-open-ticket">{t("Open a ticket")}</Link> {t("if you have an account, or")} <Link href={lh("/contact")}>{t("send us a message")}</Link>.
      </p>
    </div>
  );
}

export function GuidesIndexPage() {
  // Searches every guide and common question on this page, in the reader's browser. Nothing typed is sent anywhere.
  const [query, setQuery] = useState("");
  const typed = query.trim().slice(0, 300);
  const hits = typed ? searchHelp(typed, siteLang()).filter((hit) => isOwnPage(hit.href)) : [];
  return (
    <section className="sx-section pr-top">
      <div className="sx-wrap hl-page">
        <header className="pr-head"><h1>{t("How can we help?")}</h1></header>
        <div data-testid="guides-search">
          <SearchBox label={t("Search the guides")} value={query} onChange={setQuery} testId="guides-search-input"
            found={tf("Answers found: {n}", { n: hits.length })} />
        </div>
        {typed ? (
          <div className="hl-results">
            {hits.length > 0 ? (
              <Rows label={t("Answers")}>
                {hits.map((hit) => <Row key={hit.href + hit.label} href={lh(hit.href)} testId="guides-search-hit" title={t(hit.label)} line={<span className="hl-clip">{t(hit.text)}</span>} />)}
              </Rows>
            ) : (
              <Empty kind={THINGS.help} title={t("Nothing found")} line={t("Try one or two other words, or ask the support assistant.")}>
                <Link className="sx-btn-quiet" href={lh("/support")}>{t("Ask the support assistant")}</Link>
              </Empty>
            )}
          </div>
        ) : <>
          <section className="hl-part is-first" aria-label={t("Guides")}><GuideTiles /></section>
          <section className="hl-part" data-testid="help-popular">
            <h2>{t("Popular topics")}</h2>
            <Rows>{popularTopics(siteLang()).map((topic) => <Row key={topic.href} href={lh(topic.href)} title={t(topic.label)} />)}</Rows>
          </section>
          <section className="hl-part">
            <h2>{t("Common questions")}</h2>
            <div className="sx-qa" data-testid="help-common-questions">
              {faqsFor(siteLang()).slice(0, 8).map((faq) => (
                <details key={faq.id}>
                  <summary>{t(faq.q)}</summary>
                  <p>{t(faq.a)} <OwnLink href={lh(faq.link)}>{t("Read more")}</OwnLink></p>
                </details>
              ))}
            </div>
            <Link className="hp-more" href={lh("/support#questions")}>{t("See all common questions")} <ArrowRight size={17} aria-hidden /></Link>
          </section>
          <StillNeedHelp />
        </>}
      </div>
    </section>
  );
}

/** Under a section's steps: its video, the pages it's about and the questions asked about it. */
function SectionExtras({ guide, section }: { guide: Guide; section: Guide["sections"][number] }) {
  const video = videoOf(section);
  const links = (section.links ?? []).filter((link) => isOwnPage(link.href));
  const questions = sectionQuestions(guide, section, siteLang());
  return (
    <>
      {video && <HelpVideo video={video} title={t(section.title)} />}
      {links.length > 0 && (
        <p className="sx-guide-links">
          {links.map((link) => <Link key={link.href} href={lh(link.href)} className="sx-guide-go">{t(link.label)} <ArrowRight size={13} aria-hidden /></Link>)}
        </p>
      )}
      {questions.length > 0 && (
        <div className="sx-guide-faq" data-testid={`guide-faq-${section.id}`}>
          <h3>{t("Questions about this")}</h3>
          <div className="sx-qa">
            {questions.map((faq) => (
              <details key={faq.id}>
                <summary>{t(faq.q)}</summary>
                <p>{t(faq.a)}</p>
              </details>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function GuidePage({ id }: { id: string }) {
  useHashScroll(id);
  const guide = guidesFor(siteLang()).find((item) => item.id === id);
  if (!guide) return null;
  return (
    <section className="sx-section">
      <div className="sx-wrap sx-guide-layout">
        <nav className="sx-guide-toc" aria-label={t("In this guide")}>
          <Link className="sx-guide-back" href={lh("/guides")}>{t("All guides")}</Link>
          <ol>
            {guide.sections.map((section) => (
              <li key={section.id}><a href={`#${section.id}`}>{t(section.title)}</a></li>
            ))}
          </ol>
        </nav>
        <article>
          <header className="sx-head sx-doc-head">
            <span className="sx-eyebrow">{t(guide.audience)}</span>
            <h1>{t(guide.title)}</h1>
            <p>{t(guide.summary)}</p>
            <p className="sx-doc-date">{t("Last updated")} {guidesUpdatedFor(siteLang())}</p>
          </header>
          {videoOf(guide) && <HelpVideo video={videoOf(guide)!} title={t(guide.title)} />}
          <div className="sx-doc">
            {guide.sections.map((section, index) => (
              <section key={section.id} id={section.id} className="sx-doc-part sx-guide-part">
                <h2><span className="sx-guide-num">{index + 1}</span>{t(section.title)}</h2>
                {section.intro && <p>{t(section.intro)}</p>}
                <ol className="sx-guide-steps">
                  {section.steps.map((step) => <li key={step}>{t(step)}</li>)}
                </ol>
                {section.tips && section.tips.length > 0 && (
                  <ul className="sx-guide-tips" aria-label={t("Good to know")}>
                    {section.tips.map((tip) => <li key={tip}>{t(tip)}</li>)}
                  </ul>
                )}
                <SectionExtras guide={guide} section={section} />
              </section>
            ))}
          </div>
          <WasThisHelpful guideId={guide.id} />
          <nav className="sx-help-related" aria-label={t("Other guides")} data-testid="guide-related">
            <h2>{t("Other guides")}</h2>
            <GuideTiles except={guide.id} />
          </nav>
          <div className="sx-guide-next">
            <JoinLink className="pg-button sx-btn" to="/create-account">{t("Get started")} <ArrowRight size={16} /></JoinLink>
            <Link className="sx-link" href={lh("/support")}>{t("Still stuck? Ask support")} <ArrowRight size={15} /></Link>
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
    setTurns((current) => [...current.slice(-9), { question: clean, answer: answerQuestion(clean, siteLang()) }]);
    setQuestion("");
  };
  const submit = (event: FormEvent) => { event.preventDefault(); ask(question); };

  return (
    <>
      <section className="sx-section pr-top">
        <div className="sx-wrap hl-page">
          <header className="pr-head">
            <h1>{t("Ask us anything")}</h1>
            <p>{t("Answers come only from our own guides.")}</p>
          </header>
          <div className="sx-assist" data-testid="support-assistant">
            <form className="sx-assist-form" onSubmit={submit}>
              <label className="sr-only" htmlFor="support-question">{t("Your question")}</label>
              <input id="support-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} placeholder={t("Type your question")} autoComplete="off" data-testid="support-question" />
              <button type="submit" className="pg-button" disabled={!question.trim()} data-testid="support-ask">{t("Ask")}</button>
            </form>
            <div className="sx-assist-log" aria-live="polite">
              {turns.length === 0 && (
                <div className="sx-assist-chips">
                  {suggestions.map((text) => <button key={text} type="button" onClick={() => ask(t(text))}>{t(text)}</button>)}
                </div>
              )}
              {turns.map((turn, index) => (
                <div key={`${index}-${turn.question}`} className="sx-assist-turn">
                  <p className="sx-assist-q">{t(turn.question)}</p>
                  <div className="sx-assist-a" data-testid="support-answer">
                    <p>{t(turn.answer.text)}</p>
                    {turn.answer.steps && <ol>{turn.answer.steps.map((step) => <li key={step}>{t(step)}</li>)}</ol>}
                    {turn.answer.link && <OwnLink className="sx-assist-link" href={lh(turn.answer.link.href)}>{t(turn.answer.found ? "Read more: " : "")}{t(turn.answer.link.label)} <ArrowRight size={13} /></OwnLink>}
                    {!turn.answer.found && <Link className="sx-assist-link" href={lh("/contact")}>{t("Contact a person")} <ArrowRight size={13} /></Link>}
                    {turn.answer.related.length > 0 && (
                      <div className="sx-assist-related">
                        <span>{t("Related")}</span>
                        {turn.answer.related.map((link) => <OwnLink key={link.href} href={lh(link.href)}>{t(link.label)}</OwnLink>)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <p className="sx-form-fine"><ShieldCheck size={13} aria-hidden /> {t("Your question stays in your browser. It isn't sent or stored.")}</p>
          </div>
        </div>
      </section>

      <section className="sx-section is-flush" id="guides">
        <div className="sx-wrap hl-page">
          <div className="hl-part is-first"><h2>{t("Guides")}</h2><GuideTiles /></div>
          <div className="hl-part" id="questions">
            <h2>{t("Common questions")}</h2>
            <div className="sx-qa">
              {faqsFor(siteLang()).map((faq) => (
                <details key={faq.id} id={`q-${faq.id}`}>
                  <summary>{t(faq.q)}</summary>
                  <p>{t(faq.a)} <OwnLink href={lh(faq.link)}>{t("Read more")}</OwnLink></p>
                </details>
              ))}
            </div>
          </div>
          <StillNeedHelp support={false} />
        </div>
      </section>
    </>
  );
}
