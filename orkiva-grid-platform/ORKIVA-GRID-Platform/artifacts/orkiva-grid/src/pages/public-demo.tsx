import {
  ArrowRight,
  Bot,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileCheck2,
  Gauge,
  MonitorUp,
  Play,
  Radar,
  ShieldCheck,
  Sparkles,
  Target,
} from "lucide-react";
import { Link } from "wouter";
import { PublicFrame } from "@/pages/premium-public";

const demoRoles = [
  {
    id: "advertiser",
    label: "Advertiser",
    title: "Discover, plan and prove",
    detail: "Explore inventory, create a governed plan, manage campaigns and review evidence.",
    homePath: "/app/advertiser",
    icon: Target,
    accent: "violet",
  },
  {
    id: "agency",
    label: "Agency",
    title: "Coordinate clients and approvals",
    detail: "Move between portfolio context, planning, approvals, billing and client reporting.",
    homePath: "/app/agency",
    icon: BriefcaseBusiness,
    accent: "cyan",
  },
  {
    id: "publisher",
    label: "Publisher",
    title: "Operate screens and revenue",
    detail: "Review inventory readiness, Screen Passports, yield signals, edge health and earnings.",
    homePath: "/app/publisher",
    icon: MonitorUp,
    accent: "gold",
  },
  {
    id: "creative",
    label: "Creative",
    title: "Prepare compliant creative",
    detail: "Work through variants, contextual previews, AI precheck and approval handoff.",
    homePath: "/app/creative",
    icon: Sparkles,
    accent: "coral",
  },
  {
    id: "operations",
    label: "Operations / NOC",
    title: "Protect network continuity",
    detail: "Inspect edge signals, campaign health, incidents, evidence and recovery queues.",
    homePath: "/app/operations",
    icon: Radar,
    accent: "cyan",
  },
  {
    id: "admin",
    label: "Platform administrator",
    title: "Govern the operating system",
    detail: "Review organizations, access boundaries, AI policy, audit and platform controls.",
    homePath: "/app/admin",
    icon: ShieldCheck,
    accent: "violet",
  },
];

const journey = [
  [Compass, "Discover", "Browse public context, then sign in for protected commercial terms."],
  [Bot, "Plan", "Use governed AI to turn a brief into an explainable recommendation."],
  [ClipboardCheck, "Approve", "Keep advertiser, publisher and compliance decisions explicit."],
  [Gauge, "Activate", "Release only after inventory, creative, policy and payment gates close."],
  [FileCheck2, "Prove", "Reconcile playback evidence, outcomes and settlement with confidence labels."],
];

export function PublicDemo() {
  return (
    <PublicFrame page="demo">
      <section className="pd-hero" aria-labelledby="demo-title">
        <div className="pd-orbit pd-orbit-one" />
        <div className="pd-orbit pd-orbit-two" />
        <div className="pd-hero-content">
          <span className="pg-eyebrow pg-live">INTERACTIVE REFERENCE DEMO</span>
          <h1 id="demo-title" className="pg-display">
            See the whole system.
            <br />
            <em>Enter through one perspective.</em>
          </h1>
          <p>
            Follow the operating loop, choose a responsibility and launch a
            guided workspace. Every demo session keeps role authority and data
            scope visible.
          </p>
          <div className="pd-hero-actions">
            <a className="pg-button" href="#demo-perspectives">
              Choose a demo <Play size={14} />
            </a>
            <Link className="pg-button-ghost" href="/marketplace">
              Explore public marketplace <ArrowRight size={14} />
            </Link>
          </div>
          <div className="pd-demo-note">
            <ShieldCheck size={16} />
            <span>
              Reference identities and sample data are enabled only in the
              local/demo environment. Production configuration disables them.
            </span>
          </div>
        </div>
        <div className="pd-console" aria-label="ORKIVA GRID operating loop preview">
          <div className="pd-console-top">
            <span>ORKIVA GRID / GUIDED RUN</span>
            <span className="pg-live">POLICY ONLINE</span>
          </div>
          <div className="pd-console-stage">
            <span className="pd-console-icon"><Sparkles size={23} /></span>
            <span>RECOMMENDATION</span>
            <strong>Marina launch network</strong>
            <p>24 verified screens · approval required before spend</p>
          </div>
          <div className="pd-console-gates">
            {[
              "Inventory verified",
              "Creative precheck passed",
              "Human approval waiting",
            ].map((item, index) => (
              <div key={item} className={index === 2 ? "is-waiting" : ""}>
                <CheckCircle2 size={13} /> {item}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="demo-journey" className="pd-journey" aria-labelledby="demo-journey-title">
        <div className="pm-section-heading">
          <div>
            <span className="pg-eyebrow">FIVE-MINUTE PRODUCT STORY</span>
            <h2 id="demo-journey-title">One governed operating loop.</h2>
            <p>
              The demo follows the same transaction spine while the available
              actions change with the selected responsibility.
            </p>
          </div>
        </div>
        <ol>
          {journey.map(([Icon, title, detail], index) => {
            const JourneyIcon = Icon as typeof Compass;
            return (
              <li key={String(title)}>
                <span className="pd-step-number">0{index + 1}</span>
                <span className="pd-step-icon"><JourneyIcon size={18} /></span>
                <div>
                  <h3>{String(title)}</h3>
                  <p>{String(detail)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section id="demo-perspectives" className="pd-perspectives" aria-labelledby="demo-perspectives-title">
        <div className="pm-section-heading">
          <div>
            <span className="pg-eyebrow">CHOOSE YOUR RESPONSIBILITY</span>
            <h2 id="demo-perspectives-title">Start where your work starts.</h2>
            <p>
              The sign-in screen will preselect the correct reference identity.
              After sign-in, the role-aware product guide starts automatically.
            </p>
          </div>
        </div>
        <div className="pd-role-grid">
          {demoRoles.map((role) => {
            const RoleIcon = role.icon;
            const href = `/sign-in?demo=${encodeURIComponent(role.id)}&returnTo=${encodeURIComponent(role.homePath)}&tour=1`;
            return (
              <article key={role.id} className={`pd-role-card is-${role.accent}`}>
                <span className="pd-role-icon"><RoleIcon size={20} /></span>
                <span className="pg-eyebrow">{role.label}</span>
                <h3>{role.title}</h3>
                <p>{role.detail}</p>
                <Link href={href} data-testid={`launch-demo-${role.id}`}>
                  Launch {role.label} demo <ArrowRight size={13} />
                </Link>
              </article>
            );
          })}
        </div>
      </section>

      <section className="pd-boundary">
        <div>
          <span className="pd-boundary-icon"><Building2 size={22} /></span>
          <div>
            <span className="pg-eyebrow">DEMO BOUNDARY</span>
            <h2>A working reference—not a production transaction.</h2>
          </div>
        </div>
        <p>
          The demo exercises signed sessions, RBAC, planning, approvals and
          durable reference workflows. Identity providers, payments, publisher
          feeds, screen hardware and external AI models still require production
          commissioning.
        </p>
      </section>
    </PublicFrame>
  );
}
