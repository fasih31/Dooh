import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  CircleAlert,
  FileCheck2,
  ImagePlus,
  Loader2,
  MapPin,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import { Link } from "wouter";
import { createPublisherAsset } from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";
import { ScreenPassportAssistant, type PassportFields } from "@/components/ai/screen-passport-assistant";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function PublisherAssetBuilder() {
  const { role, identity } = useWorkspace();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [createdId, setCreatedId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [form, setForm] = useState(() => ({
    name: `${identity.organization} Screen 01`,
    network: identity.organization,
    location: "",
    venue: "",
    category: "Retail / Outdoor",
    orientation: "Landscape",
    resolution: "1920 × 1080",
    operatingHours: "06:00 – 01:00",
    restrictions: "No tobacco, political, or adult content",
    floor: 25,
  }));
  const canCreate = role === "Publisher Operations" || role === "ORKIVA Admin";
  const create = useMutation({
    mutationFn: createPublisherAsset,
    onSuccess: (asset) => {
      setCreatedId(asset.id);
      queryClient.invalidateQueries({ queryKey: ["screenos"] });
    },
  });

  if (createdId)
    return (
      <div className="mx-auto flex min-h-[68vh] max-w-xl flex-col items-center justify-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
          <Check size={26} />
        </div>
        <div className="mt-4 font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
          SCREEN SUBMITTED
        </div>
        <h1 className="mt-2 text-[29px] font-extrabold tracking-[-.05em]">
          Your screen is ready for verification.
        </h1>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
          We saved {createdId}. It will stay private until the verification team
          confirms ownership, permits, technical details, and playback evidence.
        </p>
        <Link
          href="/screenos/publisher"
          className="mt-6 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
        >
          See my screens
        </Link>
      </div>
    );

  const steps = ["Identity", "Technical", "Availability", "Review"];
  return (
    <div className="mx-auto max-w-[1080px]">
      <div className="mb-7">
        <Link
          href="/screenos/publisher"
          className="font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground"
        >
          MY SCREENS
        </Link>
        <h1 className="mt-3 text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">
          Add a screen.
        </h1>
        <p className="mt-2 max-w-2xl text-[11px] leading-5 text-muted-foreground">
          Tell us where the screen is, how it operates, and when advertisers can
          book it. We will review the evidence before the listing becomes
          public.
        </p>
      </div>
      <div className="mb-5 grid gap-2 sm:grid-cols-4">
        {steps.map((item, index) => (
          <div
            key={item}
            className={cn(
              "rounded-lg border p-3",
              step === index
                ? "border-primary/30 bg-accent/15"
                : index < step
                  ? "border-emerald-500/20 bg-emerald-500/10"
                  : "border-border bg-card",
            )}
          >
            <span className="text-[9px] font-bold">
              {index + 1}. {item}
            </span>
          </div>
        ))}
      </div>
      {!canCreate && (
        <div className="mb-5 flex gap-3 rounded-lg border border-amber-600/20 bg-amber-500/10 p-4 text-[10px] text-amber-900 dark:text-amber-200">
          <CircleAlert size={15} />
          Switch to Publisher Operations or ORKIVA Admin to create inventory.
        </div>
      )}
      {canCreate && step === 0 && (
        <ScreenPassportAssistant
          onApply={(fields: PassportFields) =>
            setForm((current) => ({
              ...current,
              name: fields.name ?? current.name,
              venue: fields.venue ?? current.venue,
              location: fields.location ?? current.location,
              category: fields.category ?? current.category,
              orientation: fields.orientation ?? current.orientation,
              resolution: fields.resolution ?? current.resolution,
              operatingHours: fields.operatingHours ?? current.operatingHours,
              floor: fields.floor ?? current.floor,
            }))
          }
        />
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_.36fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
          {step === 0 && (
            <div>
              <Title
                icon={MapPin}
              title="Screen and location"
              eyebrow="STEP 1 OF 4"
              />
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <Field label="Asset name">
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    disabled={!canCreate}
                    className="field"
                  />
                </Field>
                <Field label="Network / owner">
                  <input
                    value={form.network}
                    readOnly
                    aria-readonly="true"
                    className="field cursor-not-allowed opacity-70"
                  />
                </Field>
                <Field label="District / location">
                  <input
                    value={form.location}
                    onChange={(e) =>
                      setForm({ ...form, location: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  />
                </Field>
                <Field label="Venue">
                  <input
                    value={form.venue}
                    onChange={(e) =>
                      setForm({ ...form, venue: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  />
                </Field>
                <Field label="Category">
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  >
                    <option>Retail / Outdoor</option>
                    <option>Office / Indoor</option>
                    <option>Fitness</option>
                    <option>Entertainment</option>
                    <option>Transit</option>
                  </select>
                </Field>
                <Field label="Operating hours">
                  <input
                    value={form.operatingHours}
                    onChange={(e) =>
                      setForm({ ...form, operatingHours: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  />
                </Field>
              </div>
            </div>
          )}
          {step === 1 && (
            <div>
              <Title
                icon={Monitor}
              title="Screen specifications"
              eyebrow="STEP 2 OF 4"
              />
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <Field label="Orientation">
                  <select
                    value={form.orientation}
                    onChange={(e) =>
                      setForm({ ...form, orientation: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  >
                    <option>Landscape</option>
                    <option>Portrait</option>
                    <option>Square</option>
                  </select>
                </Field>
                <Field label="Native resolution">
                  <select
                    value={form.resolution}
                    onChange={(e) =>
                      setForm({ ...form, resolution: e.target.value })
                    }
                    disabled={!canCreate}
                    className="field"
                  >
                    <option>1920 × 1080</option>
                    <option>1080 × 1920</option>
                    <option>3840 × 2160</option>
                  </select>
                </Field>
              </div>
              <div className="mt-5 rounded-xl border border-dashed border-border bg-secondary/30 p-7 text-center">
                <ImagePlus
                  size={24}
                  className="mx-auto text-muted-foreground"
                />
                <div className="mt-3 text-[11px] font-bold">
                  Gallery and proof photos
                </div>
                <div className="mt-1 text-[9px] text-muted-foreground">
                  Save the screen first. Photos and ownership evidence are
                  added during verification, before the listing can go public.
                </div>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {[
                  "CMS connector pending",
                  "Edge device optional",
                  "Proof-of-play required",
                ].map((item) => (
                  <div
                    key={item}
                    className="rounded-lg border border-border p-3 text-[9px] font-bold"
                  >
                    {item}
                  </div>
                ))}
              </div>
            </div>
          )}
          {step === 2 && (
            <div>
              <Title
                icon={ShieldCheck}
              title="Bookings, pricing, and restrictions"
              eyebrow="STEP 3 OF 4"
              />
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <Field label="Publisher floor / AED CPM">
                  <input
                    type="number"
                    min="1"
                    value={form.floor}
                    onChange={(e) =>
                      setForm({ ...form, floor: Number(e.target.value) })
                    }
                    disabled={!canCreate}
                    className="field"
                  />
                </Field>
                <Field label="Marketplace allocation">
                  <select disabled={!canCreate} className="field">
                    <option>Available after verification</option>
                    <option>Direct sales only</option>
                    <option>PMP allocation</option>
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Content restrictions">
                    <textarea
                      value={form.restrictions}
                      onChange={(e) =>
                        setForm({ ...form, restrictions: e.target.value })
                      }
                      disabled={!canCreate}
                      className="field min-h-24 resize-y"
                    />
                  </Field>
                </div>
              </div>
              <div className="mt-5 rounded-lg border border-amber-600/20 bg-amber-500/10 p-4 text-[10px] leading-5 text-amber-900 dark:text-amber-200">
                Publisher floor cannot be overridden by Pricing Agent or Revenue
                Autopilot. Permit and venue restrictions are evaluated before
                activation.
              </div>
            </div>
          )}
          {step === 3 && (
            <div>
              <Title
                icon={FileCheck2}
              title="Review your screen"
              eyebrow="STEP 4 OF 4"
              />
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {Object.entries({
                  Name: form.name,
                  Network: form.network,
                  Location: form.location,
                  Venue: form.venue,
                  Category: form.category,
                  Orientation: form.orientation,
                  Resolution: form.resolution,
                  "Publisher floor": `AED ${form.floor}`,
                  Restrictions: form.restrictions,
                }).map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-secondary/55 p-3">
                    <div className="font-mono text-[8px] uppercase text-muted-foreground">
                      {label}
                    </div>
                    <div className="mt-1.5 text-[10px] font-bold">{value}</div>
                  </div>
                ))}
              </div>
              <label className="mt-5 flex gap-3">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  disabled={!canCreate}
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span className="text-[10px] leading-5">
                  <b>I confirm the asset information is accurate.</b>
                  <span className="block text-muted-foreground">
                    This creates a verification-pending passport, not a live
                    marketplace listing.
                  </span>
                </span>
              </label>
            </div>
          )}
          <div className="mt-7 flex items-center justify-between border-t border-border pt-5">
            <button
              onClick={() => setStep((current) => Math.max(0, current - 1))}
              disabled={step === 0 || create.isPending}
              className="rounded-lg px-3 py-2.5 text-[10px] font-bold text-muted-foreground disabled:opacity-40"
            >
              Back
            </button>
            {step < 3 ? (
              <button
                onClick={() => setStep((current) => current + 1)}
                disabled={!canCreate}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
              >
                Continue <ChevronRight size={13} />
              </button>
            ) : (
              <button
                onClick={() => create.mutate(form)}
                disabled={!canCreate || !confirmed || create.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
              >
                {create.isPending && (
                  <Loader2 size={13} className="animate-spin" />
                )}
              Submit screen for verification
              </button>
            )}
          </div>
          {create.isError && (
            <div className="mt-3 text-[10px] text-destructive">
              {create.error.message}
            </div>
          )}
        </section>
        <aside className="space-y-5">
          <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
            <div className="font-mono text-[8px] uppercase tracking-[.15em] text-sidebar-primary">
              Publication gate
            </div>
            <div className="mt-2 text-[12px] font-bold">
              Verification required
            </div>
            <div className="mt-4 space-y-2 text-[9px] text-sidebar-foreground/55">
              {[
                "Ownership and authority",
                "Location and permit",
                "Technical specifications",
                "CMS / Edge evidence",
                "Pricing and restrictions",
              ].map((item) => (
                <div key={item} className="flex gap-2">
                  <span className="text-sidebar-primary">○</span>
                  {item}
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5">
            <div className="text-[10px] font-bold">Current role</div>
            <div className="mt-2 font-mono text-[9px] text-primary">{role}</div>
          </section>
        </aside>
      </div>
    </div>
  );
}
function Title({
  icon: Icon,
  title,
  eyebrow,
}: {
  icon: typeof MapPin;
  title: string;
  eyebrow: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/20 text-primary">
        <Icon size={17} />
      </span>
      <div>
        <div className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
          {eyebrow}
        </div>
        <h2 className="mt-1 text-[17px] font-extrabold">{title}</h2>
      </div>
    </div>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
