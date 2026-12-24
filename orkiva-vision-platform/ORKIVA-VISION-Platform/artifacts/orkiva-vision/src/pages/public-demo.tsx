import { lh, t, tf } from "@/lib/site-lang";
import {
  ArrowRight,
  BriefcaseBusiness,
  Landmark,
  MonitorUp,
  ShieldCheck,
  Target,
} from "lucide-react";
import { Link } from "wouter";
import { PublicFrame } from "@/pages/premium-public";
import { SiteClosing } from "@/pages/site-pages";
import { demoAvailable, demoIsExternal, demoSignInHref } from "@/lib/demo-link";

const demoRoles = [
  { id: "advertiser", label: "Brand", title: "Book screens", homePath: "/app/advertiser", icon: Target, accent: "violet" },
  { id: "agency", label: "Agency", title: "Book for clients", homePath: "/app/agency", icon: BriefcaseBusiness, accent: "cyan" },
  { id: "publisher", label: "Screen owner", title: "List and earn", homePath: "/app/publisher", icon: MonitorUp, accent: "gold" },
  { id: "compliance", label: "Government reviewer", title: "Approve ads and pull them", homePath: "/app/regulator", icon: Landmark, accent: "cyan" },
  { id: "admin", label: "Admin", title: "Run the marketplace", homePath: "/app/admin", icon: ShieldCheck, accent: "violet" },
];

export function PublicDemo() {
  return (
    <PublicFrame page="demo">
      <section className="sx-hero is-plain" aria-labelledby="demo-title">
        <div className="sx-wrap sx-head is-center">
          <span className="sx-eyebrow">{t("Demo")}</span>
          {demoAvailable ? (
            <>
              <h1 id="demo-title">{t("Try it")} <em>{t("as anyone.")}</em></h1>
              <p className="sx-lead">{t("Pick a role. Sample data, nothing real is charged.")}</p>
            </>
          ) : (
            <>
              <h1 id="demo-title">{t("See it with")} <em>{t("our team.")}</em></h1>
              <p className="sx-lead">{t("Pick the role you want to see. We will set up a walkthrough with sample data.")}</p>
            </>
          )}
        </div>
      </section>
      <section id="demo-perspectives" className="sx-section is-tight" aria-label={t("Demo roles")}>
        <div className="sx-wrap">
        <ul className="sx-features cols-4" style={{ marginTop: 0 }}>
          {demoRoles.map((role) => {
            const RoleIcon = role.icon;
            const bookHref = `/contact?topic=demo&role=${encodeURIComponent(role.id)}`;
            const openHref = demoSignInHref(role.id, role.homePath);
            return (
              <li key={role.id}>
                <span className="sx-icon"><RoleIcon size={22} /></span>
                <h3>{t(role.label)}</h3>
                <p>{t(role.title)}</p>
                {!demoAvailable ? (
                  <Link className="sx-link" style={{ marginTop: 16 }} href={lh(bookHref)} data-testid={`book-demo-${role.id}`}>
                    {t("Book a demo")} <ArrowRight size={15} />
                  </Link>
                ) : demoIsExternal ? (
                  <a className="sx-link" style={{ marginTop: 16 }} href={openHref} data-testid={`launch-demo-${role.id}`}>
                    {t("Open")} <ArrowRight size={15} />
                  </a>
                ) : (
                  <Link className="sx-link" style={{ marginTop: 16 }} href={openHref} data-testid={`launch-demo-${role.id}`}>
                    {t("Open")} <ArrowRight size={15} />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        {demoAvailable && (
          <p className="sx-lead" style={{ marginTop: 24, textAlign: "center", fontSize: 15 }}>
            {t("The demo can take up to a minute to start.")}{" "}
            <Link className="sx-link" href={lh("/contact?topic=demo")}>{t("Book a demo")}</Link>
          </p>
        )}
        </div>
      </section>
      <SiteClosing />
    </PublicFrame>
  );
}
