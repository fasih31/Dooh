import { lh, t } from "@/lib/site-lang";
import { ChevronRight, Users } from "lucide-react";
import { Link } from "wouter";
import { PublicFrame } from "@/pages/premium-public";
import { Tile } from "@/components/rows";
import { THINGS, type Kind } from "@/lib/kinds";
import { demoAvailable, demoIsExternal, demoSignInHref } from "@/lib/demo-link";

const demoRoles: Array<{ id: string; label: string; title: string; homePath: string; kind: Kind }> = [
  { id: "advertiser", label: "Brand", title: "Book screens, send an ad and see results.", homePath: "/app/advertiser", kind: THINGS.ad },
  { id: "publisher", label: "Screen owner", title: "List screens, see bookings and earnings.", homePath: "/app/publisher", kind: THINGS.screen },
  { id: "compliance", label: "Government reviewer", title: "Approve or refuse ads, pull an ad, send emergency messages.", homePath: "/app/regulator", kind: THINGS.government },
  { id: "agency", label: "Agency", title: "Book screens for your clients.", homePath: "/app/agency", kind: { icon: Users, color: "#1d4ed8" } },
  { id: "admin", label: "ORKIVA team", title: "Admin, payouts, company checks and support.", homePath: "/app/admin", kind: { ...THINGS.company, color: "#0f766e" } },
];

export function PublicDemo() {
  return (
    <PublicFrame page="demo">
      <section className="sx-section pr-top" id="demo-perspectives" aria-labelledby="demo-title">
        <div className="sx-wrap hl-page">
          <header className="pr-head">
            <h1 id="demo-title">{t(demoAvailable ? "Who do you want to be?" : "See a demo")}</h1>
            <p>{t(demoAvailable ? "One tap opens the demo. Sample data, nothing real is charged." : "Pick the role you want to see. We will set up a walkthrough with sample data.")}</p>
          </header>
          <ul className="dm-roles" aria-label={t("Demo roles")}>
            {demoRoles.map((role) => {
              const inside = <><Tile kind={role.kind} /><span><b>{t(role.label)}</b><small>{t(role.title)}</small></span><ChevronRight size={18} aria-hidden /></>;
              return (
                <li key={role.id}>
                  {!demoAvailable ? <Link className="hp-place" href={lh(`/contact?topic=demo&role=${encodeURIComponent(role.id)}`)} data-testid={`book-demo-${role.id}`}>{inside}</Link>
                    : demoIsExternal ? <a className="hp-place" href={demoSignInHref(role.id, role.homePath)} data-testid={`launch-demo-${role.id}`}>{inside}</a>
                      : <Link className="hp-place" href={demoSignInHref(role.id, role.homePath)} data-testid={`launch-demo-${role.id}`}>{inside}</Link>}
                </li>
              );
            })}
          </ul>
          {demoAvailable && (
            <p className="hp-note">
              {t("The demo can take up to a minute to start.")} <Link href={lh("/contact?topic=demo")}>{t("Book a demo with our team")}</Link>
            </p>
          )}
        </div>
      </section>
    </PublicFrame>
  );
}
