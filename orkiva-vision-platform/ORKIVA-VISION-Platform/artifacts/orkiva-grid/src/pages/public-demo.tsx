import { lh, t, tf } from "@/lib/site-lang";
import {
  ArrowRight,
  BriefcaseBusiness,
  MonitorUp,
  ShieldCheck,
  Target,
} from "lucide-react";
import { Link } from "wouter";
import { PublicFrame } from "@/pages/premium-public";
import { SiteClosing } from "@/pages/site-pages";

const demoRoles = [
  { id: "advertiser", label: "Brand", title: "Book screens", homePath: "/app/advertiser", icon: Target, accent: "violet" },
  { id: "agency", label: "Agency", title: "Book for clients", homePath: "/app/agency", icon: BriefcaseBusiness, accent: "cyan" },
  { id: "publisher", label: "Screen owner", title: "List and earn", homePath: "/app/publisher", icon: MonitorUp, accent: "gold" },
  { id: "admin", label: "Admin", title: "Run the marketplace", homePath: "/app/admin", icon: ShieldCheck, accent: "violet" },
];

export function PublicDemo() {
  return (
    <PublicFrame page="demo">
      <section className="sx-hero is-plain" aria-labelledby="demo-title">
        <div className="sx-wrap sx-head is-center">
          <span className="sx-eyebrow">{t("Demo")}</span>
          <h1 id="demo-title">{t("Try it")} <em>{t("as anyone.")}</em></h1>
          <p className="sx-lead">{t("Pick a role. Sample data, nothing real is charged.")}</p>
        </div>
      </section>
      <section id="demo-perspectives" className="sx-section is-tight" aria-label={t("Demo roles")}>
        <div className="sx-wrap">
        <ul className="sx-features cols-4" style={{ marginTop: 0 }}>
          {demoRoles.map((role) => {
            const RoleIcon = role.icon;
            const href = `/sign-in?demo=${encodeURIComponent(role.id)}&returnTo=${encodeURIComponent(role.homePath)}&tour=1`;
            return (
              <li key={role.id}>
                <span className="sx-icon"><RoleIcon size={22} /></span>
                <h3>{t(role.label)}</h3>
                <p>{t(role.title)}</p>
                <Link className="sx-link" style={{ marginTop: 16 }} href={lh(href)} data-testid={`launch-demo-${role.id}`}>
                  {t("Open")} <ArrowRight size={15} />
                </Link>
              </li>
            );
          })}
        </ul>
        </div>
      </section>
      <SiteClosing />
    </PublicFrame>
  );
}
