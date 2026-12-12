import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import { useLocation } from "wouter";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";

type GuideMission = {
  workspace: string;
  title: string;
  description: string;
  route: string;
  action: string;
  checklist: string[];
};

type GuideStep = {
  eyebrow: string;
  title: string;
  description: string;
  icon: LucideIcon;
  points: string[];
};

const missions: Record<PortalId, GuideMission> = {
  advertiser: {
    workspace: "Advertiser workspace",
    title: "Build a campaign with evidence in view",
    description:
      "Start with verified inventory, use the planner for an explainable recommendation, then keep approval and proof attached to the campaign.",
    route: "/marketplace",
    action: "Explore marketplace",
    checklist: [
      "Compare verified sites",
      "Create an AI-assisted plan",
      "Review delivery evidence",
    ],
  },
  agency: {
    workspace: "Agency portfolio",
    title: "Coordinate the client decision chain",
    description:
      "Keep client scope visible while moving from plan to approval, campaign operation, billing and reporting.",
    route: "/planner",
    action: "Create a client plan",
    checklist: [
      "Confirm client context",
      "Prepare approval package",
      "Export client report",
    ],
  },
  publisher: {
    workspace: "building and screen workspace",
    title: "Manage advertising in your building",
    description:
      "List your screens, set availability and minimum pricing, approve suitable adverts, check delivery, and follow payout status.",
    route: "/screenos/publisher",
    action: "See my screens",
    checklist: [
      "Check screen listings",
      "Review booking requests",
      "Follow revenue and proof",
    ],
  },
  creative: {
    workspace: "Creative workspace",
    title: "Prepare creative for every physical context",
    description:
      "Build variants, preview format and language fit, run precheck and hand work into human approval.",
    route: "/studio",
    action: "Open Creative Studio",
    checklist: [
      "Review format matrix",
      "Run AI precheck",
      "Submit for approval",
    ],
  },
  approver: {
    workspace: "Approvals center",
    title: "Make an explicit, auditable decision",
    description:
      "Review campaign, creative, policy and evidence context before approving, returning or rejecting work.",
    route: "/app/approvals",
    action: "Open approval queue",
    checklist: [
      "Review decision context",
      "Inspect creative",
      "Record an approval decision",
    ],
  },
  finance: {
    workspace: "Finance workspace",
    title: "Follow money without losing evidence",
    description:
      "Inspect orders, fees, authorization, reconciliation and settlement states inside the signed organization scope.",
    route: "/finance",
    action: "Review finance",
    checklist: [
      "Review open transactions",
      "Check reconciliation",
      "Export a statement",
    ],
  },
  operations: {
    workspace: "Network operations",
    title: "Protect campaign and screen continuity",
    description:
      "Use edge, incident and evidence signals to diagnose issues while preserving operational audit history.",
    route: "/screenos/edge",
    action: "Inspect edge fleet",
    checklist: [
      "Review fleet health",
      "Triage an incident",
      "Verify recovery evidence",
    ],
  },
  compliance: {
    workspace: "Compliance control",
    title: "Apply policy before activation",
    description:
      "Review creative, data, approval and audit context without taking financial or platform authority.",
    route: "/app/compliance",
    action: "Open compliance queue",
    checklist: [
      "Inspect policy flags",
      "Review creative context",
      "Record disposition",
    ],
  },
  "ai-admin": {
    workspace: "AI control",
    title: "Set the authority around model reasoning",
    description:
      "Manage autonomy, data, creative and financial policy while keeping irreversible actions human-authorized.",
    route: "/app/ai-control",
    action: "Review AI policy",
    checklist: [
      "Inspect autonomy level",
      "Review denied actions",
      "Audit model-assisted decisions",
    ],
  },
  "workspace-admin": {
    workspace: "Organization administration",
    title: "Give each person the access their job needs",
    description:
      "Manage organization members and perspectives, protect the final owner and watch for segregation-of-duties risk.",
    route: "/app/workspace-admin",
    action: "Manage access",
    checklist: [
      "Review profile assignments",
      "Check owner safeguard",
      "Inspect access audit",
    ],
  },
  admin: {
    workspace: "Platform administration",
    title: "Govern the platform boundary",
    description:
      "Review organizations, policies, operations and audit state without impersonating customer perspectives.",
    route: "/app/admin",
    action: "Open platform overview",
    checklist: [
      "Review organization posture",
      "Inspect policy state",
      "Check audit activity",
    ],
  },
};

function buildSteps(portal: PortalId, organizationName: string): GuideStep[] {
  const mission = missions[portal];
  return [
    {
      eyebrow: "STEP 1 · WELCOME",
      title: `Welcome to ${mission.workspace}`,
      description: `You are entering ${organizationName} through one signed responsibility. The interface, data and actions follow that active perspective.`,
      icon: BookOpen,
      points: [
        "Role-specific navigation",
        "Organization-scoped data",
        "Guided next action",
      ],
    },
    {
      eyebrow: "STEP 2 · YOUR ACCESS",
      title: "Your active job profile controls what you can do",
      description:
        "If more than one profile is assigned, use the perspective control in the sidebar. Switching rotates the signed session and does not merge permissions.",
      icon: ShieldCheck,
      points: [
        "One active perspective",
        "No silent privilege blending",
        "Switches are audited",
      ],
    },
    {
      eyebrow: "STEP 3 · NAVIGATION",
      title: "The workspace follows your job",
      description:
        "Use the left navigation on desktop or the bottom and drawer navigation on mobile. Modules outside your responsibility remain blocked.",
      icon: Compass,
      points: [
        "Desktop workspace rail",
        "Mobile quick actions",
        "Permission-aware modules",
      ],
    },
    {
      eyebrow: "STEP 4 · ASSISTANCE",
      title: "Ask ORKIVA or search your workspace",
      description:
        "The command field helps you find screens, campaigns, proof and tasks. AI may recommend a next step, but a person still approves spend and important changes.",
      icon: Search,
      points: [
        "Search across your scope",
        "Explainable recommendations",
        "No autonomous spend or approval",
      ],
    },
    {
      eyebrow: "STEP 5 · YOUR FIRST MISSION",
      title: mission.title,
      description: mission.description,
      icon: Sparkles,
      points: mission.checklist,
    },
  ];
}

export function ProductGuide({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [, navigate] = useLocation();
  const { session, portal } = useWorkspace();
  const [step, setStep] = useState(0);
  const storageKey =
    session && portal ? `orkiva-product-guide:v1:${session.sub}:${portal}` : "";
  const steps = useMemo(
    () =>
      session && portal ? buildSteps(portal, session.organizationName) : [],
    [session, portal],
  );

  useEffect(() => {
    if (!storageKey) return;
    const force =
      window.sessionStorage.getItem("orkiva-force-product-guide") === "1";
    if (force) window.sessionStorage.removeItem("orkiva-force-product-guide");
    // The guide opens only when someone asks for it (the Guide button, or a
    // link that sets the force flag). Popping it up on first sign-in got in
    // the way of the one thing people came to do.
    setStep(0);
    if (force) onOpenChange(true);
  }, [storageKey, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open, onOpenChange]);

  if (!open || !session || !portal || !steps.length) return null;
  const current = steps[step]!;
  const CurrentIcon = current.icon;
  const finalStep = step === steps.length - 1;
  const mission = missions[portal];
  const finish = () => {
    window.localStorage.setItem(storageKey, "complete");
    onOpenChange(false);
    navigate(mission.route);
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/30 p-3 backdrop-blur-md sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-guide-title"
      data-testid="product-guide-dialog"
    >
      <div className="relative grid w-full max-w-[920px] overflow-hidden rounded-[24px] border border-border bg-card text-foreground shadow-sm md:grid-cols-[.42fr_.58fr]">
        <aside className="relative hidden min-h-[580px] overflow-hidden border-r border-border bg-muted/40 p-8 md:flex md:flex-col">
          <div className="relative text-[12px] font-medium text-accent">
            ORKIVA GRID · START HERE
          </div>
          <h2 className="relative mt-5 text-[30px] font-semibold leading-[1.02] tracking-[-.05em]">
            A guided start for your responsibility.
          </h2>
          <p className="relative mt-4 text-[13px] leading-5 text-muted-foreground">
            Five short steps explain the operating model, security boundary and
            best first action.
          </p>
          <div className="relative mt-9 space-y-2">
            {steps.map((item, index) => (
              <button
                type="button"
                key={item.title}
                onClick={() => setStep(index)}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${index === step ? "border-foreground/25 bg-muted" : "border-border bg-muted/50 text-muted-foreground hover:text-foreground"}`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-[12px] ${index < step ? "bg-emerald-500/10 text-emerald-600" : index === step ? "bg-foreground text-background" : "bg-muted/50"}`}
                >
                  {index < step ? <Check size={12} /> : index + 1}
                </span>
                <span className="truncate text-[12px] font-bold">
                  {item.title}
                </span>
              </button>
            ))}
          </div>
          <div className="relative mt-auto flex items-center gap-2 border-t border-border pt-5 text-[12px] leading-4 text-muted-foreground">
            <ShieldCheck size={14} className="shrink-0 text-emerald-600" />
            Guide completion is a local preference. It does not change your
            permissions.
          </div>
        </aside>

        <section className="flex min-h-[520px] flex-col p-5 sm:p-8 md:min-h-[580px] md:p-10">
          <div className="flex items-center justify-between gap-4">
            <div className="font-mono text-[12px] uppercase tracking-[.16em] text-accent">
              {current.eyebrow}
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"
              aria-label="Close product guide"
            >
              <X size={15} />
            </button>
          </div>
          <div className="mt-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-foreground">
            <CurrentIcon size={23} />
          </div>
          <h1
            id="product-guide-title"
            className="mt-6 max-w-xl text-[clamp(25px,4vw,38px)] font-semibold leading-[1.02] tracking-[-.052em]"
          >
            {current.title}
          </h1>
          <p className="mt-4 max-w-xl text-[13px] leading-6 text-muted-foreground">
            {current.description}
          </p>
          <div className="mt-7 grid gap-2 sm:grid-cols-3">
            {current.points.map((point, index) => (
              <div
                key={point}
                className="rounded-xl border border-border bg-muted/50 p-3"
              >
                <span className="font-mono text-[12px] text-emerald-600">
                  0{index + 1}
                </span>
                <span className="mt-2 block text-[12px] font-bold leading-4 text-foreground/80">
                  {point}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-auto pt-8">
            <div
              className="mb-5 flex gap-1"
              aria-label={`Guide step ${step + 1} of ${steps.length}`}
            >
              {steps.map((_, index) => (
                <span
                  key={index}
                  className={`h-1 flex-1 rounded-full ${index <= step ? "bg-foreground" : "bg-muted/50"}`}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="text-[12px] font-bold text-muted-foreground hover:text-foreground"
              >
                Continue without guide
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setStep((currentStep) => Math.max(0, currentStep - 1))
                  }
                  disabled={step === 0}
                  className="inline-flex items-center gap-2 rounded-lg border border-border px-3.5 py-2.5 text-[12px] font-bold text-muted-foreground disabled:opacity-30"
                >
                  <ArrowLeft size={12} /> Back
                </button>
                {finalStep ? (
                  <button
                    type="button"
                    onClick={finish}
                    className="inline-flex items-center gap-2 rounded-lg bg-foreground px-4 py-2.5 text-[12px] font-bold text-background"
                    data-testid="button-guide-finish"
                  >
                    {mission.action} <ArrowRight size={12} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setStep((currentStep) =>
                        Math.min(steps.length - 1, currentStep + 1),
                      )
                    }
                    className="inline-flex items-center gap-2 rounded-lg bg-foreground px-4 py-2.5 text-[12px] font-bold text-background"
                    data-testid="button-guide-next"
                  >
                    Next <ArrowRight size={12} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
