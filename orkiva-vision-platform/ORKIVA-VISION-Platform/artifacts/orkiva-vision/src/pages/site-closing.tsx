import { ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { JoinLink } from "@/components/join-link";
import { AmbientBackground } from "@/components/motion";
import { demoAvailable } from "@/lib/demo-link";
import { basePath, lh, t } from "@/lib/site-lang";

/** The last block of most website pages: one thing to do next. Kept apart, so the home page doesn't download the others. */
/** While accounts are closed the button opens the demo, unless there is none or this is its page: "Talk to us" is beside it. */
const closedJoin = () => (demoAvailable && basePath(window.location.pathname) !== "/demo" ? "demo" : "hide");

export function SiteClosing({ government = false }: { government?: boolean }) {
  if (government) return (
    <section className="sx-section is-tight">
      <div className="sx-wrap">
        <div className="sx-closing ox-ambient-host">
          <AmbientBackground variant="band" />
          <div>
            <h2>{t("See it with your own screens.")}</h2>
            <p>{t("We can set up a pilot with your city's licensed screens and real reports.")}</p>
          </div>
          <div className="sx-actions">
            <Link className="pg-button-light sx-btn" href={lh("/contact?topic=government")}>
              {t("Book a briefing")} <ArrowRight size={16} />
            </Link>
            <Link className="sx-link is-light" href={lh(demoAvailable ? "/demo" : "/contact?topic=demo")}>{t(demoAvailable ? "Try the demo" : "Book a demo")}</Link>
          </div>
        </div>
      </div>
    </section>
  );
  // Screen owners are paid, they don't pay, so their page closes with their own words.
  const owners = basePath(window.location.pathname) === "/solutions/publishers";
  return (
    <section className="sx-section is-tight">
      <div className="sx-wrap">
        <div className="sx-closing ox-ambient-host">
          <AmbientBackground variant="band" />
          <div>
            <h2>{t("Ready when you are.")}</h2>
            <p>{t(owners ? "Look around first. You're paid after each booking." : "Look around first. You pay only after your ad is approved.")}</p>
          </div>
          <div className="sx-actions">
            <JoinLink className="pg-button-light sx-btn" to="/create-account" closed={closedJoin()}>
              {t(owners ? "List a screen" : "Start advertising")} <ArrowRight size={16} />
            </JoinLink>
            <Link className="sx-link is-light" href={lh("/contact")}>{t("Talk to us")}</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
