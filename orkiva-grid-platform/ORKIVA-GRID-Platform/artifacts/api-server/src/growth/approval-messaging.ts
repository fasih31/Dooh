import { formatAed } from "./pricing";

/**
 * WhatsApp-style approval messages, behind a provider-agnostic hook.
 *
 * The platform composes the message and hands it to whichever
 * ApprovalMessenger is registered. The only provider shipped here is
 * "record-only": it stores the message in the outbox and sends nothing, so the
 * person who requested approval shares the link themselves. A real provider
 * (for example a WhatsApp Business API account the business has contracted)
 * can be plugged in with registerApprovalMessenger() without changing the flow.
 */

export type ApprovalLocale = "en" | "ar";

export type OutgoingApprovalMessage = {
  channel: "whatsapp";
  recipientE164: string;
  locale: ApprovalLocale;
  body: string;
  approvalUrl: string;
  relatedType: "buy_order";
  relatedId: string;
};

export type MessengerResult = { status: "recorded" | "queued" | "sent" | "failed"; delivered: boolean; providerReference?: string; detail?: string };

export interface ApprovalMessenger {
  readonly name: string;
  send(message: OutgoingApprovalMessage): Promise<MessengerResult>;
}

export const recordOnlyMessenger: ApprovalMessenger = {
  name: "record-only",
  async send() {
    return { status: "recorded", delivered: false, detail: "No messaging provider is connected. Share the approval link yourself." };
  },
};

let activeMessenger: ApprovalMessenger = recordOnlyMessenger;

export function registerApprovalMessenger(messenger: ApprovalMessenger): void {
  activeMessenger = messenger;
}

export function getApprovalMessenger(): ApprovalMessenger {
  return activeMessenger;
}

/** Accepts UAE mobile numbers (05x, 9715x, +9715x) and other E.164 numbers. */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, "");
  if (/^05\d{8}$/.test(compact)) return `+971${compact.slice(1)}`;
  if (/^9715\d{8}$/.test(compact)) return `+${compact}`;
  if (/^009715\d{8}$/.test(compact)) return `+${compact.slice(2)}`;
  if (/^\+9715\d{8}$/.test(compact)) return compact;
  if (/^\+971/.test(compact)) return null;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const country = e164.startsWith("+971") ? "+971" : `+${digits.slice(0, Math.max(1, digits.length - 9))}`;
  return `${country} ••• •• ${digits.slice(-3)}`;
}

export type ApprovalMessageInput = {
  locale: ApprovalLocale;
  businessName: string;
  packageName: { en: string; ar: string };
  screens: number;
  weeks: number;
  startWeek: string;
  totalFils: number;
  approvalUrl: string;
  expiresAt: string;
};

const arabicDigits = (value: string) => value.replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]!);

export function buildApprovalMessage(input: ApprovalMessageInput): string {
  const expires = new Date(input.expiresAt).toISOString().slice(0, 16).replace("T", " ");
  if (input.locale === "ar") {
    const total = arabicDigits(formatAed(input.totalFils).replace("AED ", "")) + " درهم";
    return [
      `مرحبًا، طلبت ${input.businessName} موافقتك على حملة إعلانية على الشاشات.`,
      `الباقة: ${input.packageName.ar}`,
      `الشاشات: ${arabicDigits(String(input.screens))} · المدة: ${arabicDigits(String(input.weeks))} أسبوع · البداية: ${arabicDigits(input.startWeek)}`,
      `الإجمالي شامل الرسوم وضريبة القيمة المضافة: ${total}`,
      `للمراجعة والموافقة أو الرفض: ${input.approvalUrl}`,
      `ينتهي الرابط في ${arabicDigits(expires)} (توقيت UTC). لن يتم الحجز قبل موافقتك.`,
    ].join("\n");
  }
  return [
    `Hi, ${input.businessName} is asking you to approve a screen advertising campaign.`,
    `Package: ${input.packageName.en}`,
    `Screens: ${input.screens} · Length: ${input.weeks} week${input.weeks === 1 ? "" : "s"} · Starts: ${input.startWeek}`,
    `Total including all fees and VAT: ${formatAed(input.totalFils)}`,
    `Review and approve or decline: ${input.approvalUrl}`,
    `The link expires ${expires} UTC. Nothing is booked until you approve.`,
  ].join("\n");
}
