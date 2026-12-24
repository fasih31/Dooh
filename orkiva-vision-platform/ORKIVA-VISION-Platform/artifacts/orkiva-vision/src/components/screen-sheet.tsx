import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { MapPin } from "lucide-react";
import "./screen-sheet.css";

/**
 * One screen, laid out for a brand deciding between screens: the picture first, where it is,
 * the key facts in a grid, then the price (with what it includes), when it's free, who owns it
 * and the finer details. The page passes what it knows; a part with nothing to say is left out.
 */
export type SheetFact = { icon: LucideIcon; label: string; value: ReactNode; title?: string; testId?: string };
export type SheetChip = { icon?: LucideIcon; text: string; tone?: "good" | "warn" | "bad" | "plain"; testId?: string };

export function ScreenSheet({ media, place, address, chips, notice, facts, price, sections, testId }: {
  media: ReactNode;
  place: ReactNode;
  address?: string;
  chips: SheetChip[];
  /** A plain-words line under the chips that explains one of them (for example what Offline means for a booking). */
  notice?: ReactNode;
  facts: SheetFact[];
  /** The price block: beside the picture on a computer, under it on a phone. */
  price?: ReactNode;
  /** Availability, owner and notes, in that order, each already built. */
  sections: ReactNode[];
  testId?: string;
}) {
  return (
    <div className="ssh" data-testid={testId}>
      <div className="ssh-top">
        <div className="ssh-media">{media}</div>
        <div className="ssh-side">
          <div className="ssh-where">
            <p className="ssh-place"><MapPin size={16} aria-hidden /> <span>{place}</span></p>
            {address ? <p className="ssh-address">{address}</p> : null}
          </div>
          {chips.length > 0 && (
            <ul className="ssh-chips">
              {chips.map(({ icon: Icon, text, tone = "plain", testId: id }) => (
                <li key={text} className={`ssh-chip is-${tone}`} data-testid={id}>{Icon ? <Icon size={14} aria-hidden /> : null}{text}</li>
              ))}
            </ul>
          )}
          {notice ? <p className="ssh-notice" role="note" data-testid="sheet-notice">{notice}</p> : null}
          {price}
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="ssh-facts">
          {facts.map(({ icon: Icon, label, value, title, testId: id }) => (
            <div key={label} className="ssh-fact" data-testid={id}>
              <dt><Icon size={14} aria-hidden /> {label}</dt>
              <dd title={title}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {sections.filter(Boolean)}
    </div>
  );
}

export function SheetSection({ title, children, testId, tone }: { title: string; children: ReactNode; testId?: string; tone?: "price" }) {
  return (
    <section className={`ssh-section${tone ? ` is-${tone}` : ""}`} data-testid={testId}>
      <h3 className="ssh-heading">{title}</h3>
      {children}
    </section>
  );
}

/** A row of the price breakdown: what it is on the start side, the amount on the end side. */
export function SheetRow({ label, value, strong, testId }: { label: ReactNode; value: ReactNode; strong?: boolean; testId?: string }) {
  return (
    <div className={`ssh-row${strong ? " is-total" : ""}`} data-testid={testId}>
      <span>{label}</span>
      <span className="ssh-amount">{value}</span>
    </div>
  );
}
