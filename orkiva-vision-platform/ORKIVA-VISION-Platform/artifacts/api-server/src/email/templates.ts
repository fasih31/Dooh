import type { OutgoingEmail } from "./mailer";
import { cachedApprovalMode, reviewerName, ReviewerName } from "../marketplace/approval-authority";
import { allCountries, countrySettings } from "../marketplace/country-registry";

/** Which country an email is about. Commerce emails go by their currency, permit and approval emails by the screen. */
export type EmailCountry = string;

/** A thin line of muted flag colours at the top of the email, and the country's name beside the logo. Never the flag itself. */
const COUNTRY_LOOK: Record<string, { name: string; stripe: string[] }> = {
  AE: { name: "United Arab Emirates", stripe: ["#b8323f", "#2e7d4f", "#e9e6df", "#2b2b2b"] },
  SA: { name: "Saudi Arabia", stripe: ["#1f6b45", "#3f8f63", "#e9efe9", "#1f6b45"] },
  QA: { name: "Qatar", stripe: ["#7a2338", "#e9e6df", "#7a2338", "#e9e6df"] },
};

export function countryOfCurrency(currency: string | undefined): EmailCountry | undefined {
  if (!currency) return undefined;
  return currency === "AED" ? "AE" : currency === "SAR" ? "SA" : currency === "QAR" ? "QA" : allCountries().find((c) => c.currency === currency)?.code;
}

const asCountry = (value: unknown): EmailCountry | undefined => (typeof value === "string" && countrySettings(value) ? value : undefined);
/** A country onboarded later gets a plain grey line and its own name. */
const lookOf = (code: EmailCountry | undefined) => (code ? COUNTRY_LOOK[code] ?? { name: countrySettings(code)!.nameEn, stripe: ["#6b7280", "#e5e7eb", "#6b7280", "#e5e7eb"] } : undefined);

/**
 * The emails ORKIVA sends. Each is short, says what happened and what to do,
 * and has a plain-text twin. Every value from a person is escaped in HTML.
 */
export function siteUrl(): string {
  return (process.env["PUBLIC_SITE_URL"]?.trim() || "https://digital.orkiva.io").replace(/\/+$/, "");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function oneLine(value: string, max = 160): string {
  return value.replace(/[\r\n]+/g, " ").trim().slice(0, max);
}

type Block = { heading: string } | { text: string } | { button: string; href: string } | { small: string } | { rows: Array<[string, string]> };

function render(to: string, subject: string, blocks: Block[], countryCode?: unknown): OutgoingEmail {
  const look = lookOf(asCountry(countryCode));
  const text: string[] = [];
  const html: string[] = [];
  for (const block of blocks) {
    if ("heading" in block) {
      text.push(block.heading);
      html.push(`<h1 style="margin:0 0 16px;font-size:20px;line-height:26px;font-weight:700;color:#1d2133">${escapeHtml(block.heading)}</h1>`);
    } else if ("text" in block) {
      text.push(block.text);
      html.push(`<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#1d2133">${escapeHtml(block.text).replace(/\n/g, "<br>")}</p>`);
    } else if ("button" in block) {
      text.push(`${block.button}: ${block.href}`);
      html.push(`<p style="margin:22px 0"><a href="${escapeHtml(block.href)}" style="display:inline-block;background:#6247f5;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:10px">${escapeHtml(block.button)}</a></p>`);
    } else if ("small" in block) {
      text.push(block.small);
      html.push(`<p style="margin:18px 0 0;font-size:12px;line-height:18px;color:#6b7083">${escapeHtml(block.small)}</p>`);
    } else {
      text.push(block.rows.map(([name, value]) => `${name}: ${value}`).join("\n"));
      html.push(`<table role="presentation" style="border-collapse:collapse;margin:0 0 14px;font-size:14px;color:#1d2133">${block.rows.map(([name, value]) => `<tr><td style="padding:4px 16px 4px 0;color:#6b7083">${escapeHtml(name)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(value)}</td></tr>`).join("")}</table>`);
    }
  }
  text.push("", look ? `ORKIVA VISION · ${look.name}` : "ORKIVA VISION", siteUrl());
  const stripe = look
    ? `<tr><td style="padding:0;line-height:0;font-size:0"><table role="presentation" width="100%" style="border-collapse:collapse;border-radius:14px 14px 0 0;overflow:hidden"><tr>${look.stripe.map((color) => `<td style="height:5px;background:${color};font-size:0;line-height:0">&nbsp;</td>`).join("")}</tr></table></td></tr>`
    : "";
  const header = look
    ? `<table role="presentation" width="100%" style="border-collapse:collapse"><tr><td style="font-size:13px;font-weight:800;letter-spacing:.14em;color:#6247f5">ORKIVA VISION</td><td align="right" style="font-size:12px;color:#6b7083">${escapeHtml(look.name)}</td></tr></table>`
    : "ORKIVA VISION";
  const body = `<!doctype html><html><body style="margin:0;background:#f3f4f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:14px;border-collapse:separate">
${stripe}<tr><td style="font-size:13px;font-weight:800;letter-spacing:.14em;color:#6247f5;padding:26px 28px 18px">${header}</td></tr>
<tr><td style="padding:0 28px 28px">${html.join("\n")}</td></tr>
</table>
<p style="font-size:11px;color:#8a8fa3;margin:14px 0 0">${escapeHtml(siteUrl())}</p>
</td></tr></table></body></html>`;
  return { to, subject, text: text.join("\n\n"), html: body };
}

/** "AED 1,200"; zero is written in full, "AED 0.00", as on the website. */
const aed = (value: number, currency = "AED") => `${/^[A-Z]{3}$/.test(currency) ? currency : "AED"} ${Math.round(value || 0) === 0 ? "0.00" : Math.round(value).toLocaleString("en-US")}`;

export const emails = {
  verify(to: string, name: string, token: string) {
    return render(to, "Confirm your email for ORKIVA VISION", [
      { text: `Hi ${oneLine(name, 60)},` },
      { text: "Confirm your email address to finish creating your ORKIVA VISION account." },
      { button: "Confirm my email", href: `${siteUrl()}/auth/verify-email#token=${token}` },
      { small: "This link works once and expires in 24 hours. If you didn't sign up, you can ignore this email." },
    ]);
  },
  alreadyRegistered(to: string) {
    return render(to, "Someone tried to sign up with your email", [
      { text: "Someone tried to create an ORKIVA VISION account with this email address, but you already have one." },
      { button: "Sign in", href: `${siteUrl()}/sign-in` },
      { text: "If you forgot your password, you can set a new one." },
      { button: "Reset my password", href: `${siteUrl()}/auth/forgot-password` },
      { small: "If this wasn't you, you don't need to do anything." },
    ]);
  },
  welcome(to: string, name: string, accountType: string) {
    const next = accountType === "publisher"
      ? "Add your screens, set a price per day, and brands can start booking them."
      : `Pick screens on the map, upload your ad, and it goes to ${reviewerName()} for approval.`;
    return render(to, "Welcome to ORKIVA VISION", [
      { text: `Hi ${oneLine(name, 60)}, your account is ready.` },
      { text: next },
      { button: "Open ORKIVA VISION", href: `${siteUrl()}/sign-in` },
    ]);
  },
  reset(to: string, token: string) {
    return render(to, "Reset your ORKIVA VISION password", [
      { text: "Use this link to choose a new password." },
      { button: "Choose a new password", href: `${siteUrl()}/auth/reset-password#token=${token}` },
      { small: "This link works once and expires in 1 hour. If you didn't ask for it, ignore this email and your password stays the same." },
    ]);
  },
  passwordChanged(to: string) {
    return render(to, "Your ORKIVA VISION password was changed", [
      { text: "Your password was just changed, and every device that was signed in has been signed out." },
      { text: "If you didn't do this, reset your password straight away and contact ORKIVA support." },
      { button: "Reset my password", href: `${siteUrl()}/auth/forgot-password` },
    ]);
  },
  invite(to: string, name: string, roleLabel: string, organizationName: string, invitedBy: string, token: string) {
    return render(to, `You're invited to ORKIVA VISION`, [
      { text: `Hi ${oneLine(name, 60)},` },
      { text: `${oneLine(invitedBy, 60)} invited you to ORKIVA VISION as ${roleLabel} for ${oneLine(organizationName, 80)}.` },
      { button: "Set my password", href: `${siteUrl()}/auth/accept-invite#token=${token}` },
      { small: "This link works once and expires in 7 days." },
    ]);
  },
  adWaiting(to: string, title: string, brand: string, screens: number, country?: EmailCountry) {
    return render(to, `New ad to review: ${oneLine(title, 80)}`, [
      { text: `${oneLine(brand, 80)} sent an ad for approval on ${screens} screen${screens === 1 ? "" : "s"}.` },
      { text: "The automatic content check has already run, and its notes are next to the ad." },
      { button: "Open the approvals queue", href: `${siteUrl()}/approvals-queue` },
    ], country);
  },
  signInCode(to: string, code: string) {
    return render(to, `Your ORKIVA sign-in code: ${code}`, [
      { text: "Enter this code to finish signing in. It works once and expires in 10 minutes." },
      { rows: [["Sign-in code", code]] },
      { small: "If you didn't just sign in, someone has your password. Reset it now and tell the ORKIVA team." },
    ]);
  },
  permitWaiting(to: string, screen: string, area: string, owner: string, country?: EmailCountry, hasFile = false) {
    return render(to, `Permit to check: ${oneLine(screen, 80)}`, [
      { text: `${oneLine(owner, 80)} listed the screen "${oneLine(screen, 80)}" in ${oneLine(area, 60)}. Ads can't be booked on it until you check its permit.` },
      { text: hasFile ? "The permit document is attached in the portal, with automatic checks already run on it." : "No permit document was attached, so you may want to ask the owner for one." },
      { button: "Open the permit", href: `${siteUrl()}/approvals-queue` },
    ], country);
  },
  permitsWaiting(to: string, count: number, owner: string, country?: EmailCountry) {
    return render(to, `${count} permits to check from ${oneLine(owner, 80)}`, [
      { text: `${oneLine(owner, 80)} added ${count} screens at once, each with a permit number. Ads can't be booked on them until you check the permits.` },
      { text: "No permit documents came with this upload, so you may want to ask the owner for them." },
      { button: "Open the permits", href: `${siteUrl()}/approvals-queue` },
    ], country);
  },
  permitDecided(to: string, screen: string, accepted: boolean, note: string, country?: EmailCountry) {
    return render(to, accepted ? `Permit accepted: ${oneLine(screen, 80)}` : `Permit not accepted: ${oneLine(screen, 80)}`, accepted
      ? [
        { text: `${ReviewerName()} accepted the permit for "${oneLine(screen, 80)}". Brands can now book it.` },
        { button: "See your screens", href: `${siteUrl()}/listings` },
      ]
      : [
        { text: `${ReviewerName()} did not accept the permit for "${oneLine(screen, 80)}", so brands can't book it yet.` },
        { rows: [["Reason given", oneLine(note, 400)]] },
        { text: "Correct the permit number or expiry date and it will be checked again." },
        { button: "Fix the permit", href: `${siteUrl()}/listings` },
      ], country);
  },
  permitExpiring(to: string, screen: string, expiresOn: string, daysLeft: number, adsAfter: number, country?: EmailCountry) {
    const left = daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
    return render(to, `Permit ends ${left}: ${oneLine(screen, 80)}`, [
      { text: `The permit for "${oneLine(screen, 80)}" ends ${left}, on ${expiresOn}. After that, brands can't book the screen and new ads can't be approved for it.` },
      ...(adsAfter > 0 ? [{ text: `${adsAfter} booked ${adsAfter === 1 ? "ad runs" : "ads run"} past that date. Renew the permit to keep ${adsAfter === 1 ? "it" : "them"} playing.` }] : []),
      { text: `Add the new permit number, expiry date and document. ${ReviewerName()} checks it again.` },
      { button: "Renew the permit", href: `${siteUrl()}/listings` },
    ], country);
  },
  permitExpired(to: string, screen: string, expiredOn: string, adsAfter: number, country?: EmailCountry) {
    return render(to, `Permit ended: ${oneLine(screen, 80)}`, [
      { text: `The permit for "${oneLine(screen, 80)}" ended on ${expiredOn}. Brands can't book the screen until a new permit is added and checked.` },
      ...(adsAfter > 0 ? [{ text: `${adsAfter} booked ${adsAfter === 1 ? "ad was" : "ads were"} due to run after that date.` }] : []),
      { button: "Add the new permit", href: `${siteUrl()}/listings` },
    ], country);
  },
  /** A screen got a new player key. The key itself is never in the email. */
  playerKeyReplaced(to: string, screen: string, by: string, at: string, country?: EmailCountry) {
    return render(to, `New player key for ${oneLine(screen, 80)}`, [
      { text: `A new player key was issued for the screen "${oneLine(screen, 80)}". The old key stopped working at once, so the screen plays nothing until it is connected again with the new key.` },
      { rows: [["Screen", oneLine(screen, 80)], ["Issued by", oneLine(by, 120)], ["When", `${at.slice(0, 16).replace("T", " ")} UTC`]] },
      { text: "The key is shown only once, to the person who asked for it. It is not in this email." },
      { text: "If nobody in your company asked for this, get a new player key yourself straight away and tell ORKIVA support." },
      { button: "See your screens", href: `${siteUrl()}/listings` },
    ], country);
  },
  companyCheckSent(to: string, company: string, kind: "brand" | "owner", country: string) {
    return render(to, `Company check to review: ${oneLine(company, 80)}`, [
      { text: `${oneLine(company, 80)} sent its ${country === "SA" || country === "QA" ? "commercial registration" : "trade licence"} for checking. It can't ${kind === "brand" ? "send ads" : "take payouts"} until someone on the team verifies it.` },
      { text: "Open the document, compare it with the details they typed, then verify or refuse it." },
      { button: "Review it", href: `${siteUrl()}/admin-overview` },
    ]);
  },
  refundRequested(to: string, brand: string, title: string, reason: string, amount: string) {
    return render(to, `Refund request: ${oneLine(title, 80)}`, [
      { text: `${oneLine(brand, 80)} asked for money back on the paid ad "${oneLine(title, 80)}".` },
      { rows: [["Reason", oneLine(reason, 120)], ["Suggested refund", amount]] },
      { text: "Check the request, then approve it with a credit note or refuse it with a reason." },
      { button: "Review it", href: `${siteUrl()}/admin-overview` },
    ]);
  },
  refundRefused(to: string, title: string, note: string) {
    return render(to, `Refund not approved: ${oneLine(title, 80)}`, [
      { text: `The ORKIVA team looked at your refund request for "${oneLine(title, 80)}" and couldn't approve it.` },
      { text: `Reason: ${oneLine(note, 400)}` },
      { text: "If something is missing, reply from Help and the team will look again." },
      { button: "Open your bills", href: `${siteUrl()}/billing` },
    ]);
  },
  companyCheckDecided(to: string, verified: boolean, note: string, kind: "brand" | "owner") {
    return render(to, verified ? "Your company is verified" : "Your company document needs another look", [
      { text: verified
        ? `The ORKIVA team checked your company document. You can now ${kind === "brand" ? "book screens and send ads" : "ask for payouts"}.`
        : "The ORKIVA team couldn't accept the company document you sent." },
      ...(note ? [{ text: `${verified ? "Note" : "Reason"}: ${oneLine(note, 400)}` }] : []),
      ...(verified ? [] : [{ text: `Fix what's listed and send it again under ${kind === "brand" ? "Bills" : "Earnings"}.` }]),
      { button: verified ? "Open ORKIVA" : "Send it again", href: `${siteUrl()}/${kind === "brand" ? "billing" : "earnings"}` },
    ]);
  },
  adReceived(to: string, title: string, screens: string[], from: string, toDate: string, totalAed: number, currency = "AED") {
    return render(to, `Order received: ${oneLine(title, 80)}`, [
      { text: `We received your ad "${oneLine(title, 80)}". The screens are held for you while ${reviewerName()} reviews it.` },
      { rows: [["Screens", screens.join(", ").slice(0, 300)], ["Dates", `${from.slice(0, 10)} to ${toDate.slice(0, 10)}`], ["Total with VAT if approved", aed(totalAed, currency)]] },
      { text: "You pay nothing unless it's approved. You can cancel it until it starts, as long as it isn't paid yet." },
      { button: "See your ads", href: `${siteUrl()}/campaigns` },
    ], countryOfCurrency(currency));
  },
  adCancelled(to: string, title: string, voided: boolean, byTeam = false) {
    return render(to, `Cancelled: ${oneLine(title, 80)}`, [
      { text: `${byTeam && voided ? `The ORKIVA team cancelled your ad "${oneLine(title, 80)}" because its bill wasn't paid. The screens are released.` : `Your ad "${oneLine(title, 80)}" is cancelled and the screens are released.`}${voided ? " Its bill is cancelled too, so there is nothing to pay." : byTeam ? " The refund comes on a credit note." : " You haven't been charged."}` },
      { button: "See your ads", href: `${siteUrl()}/campaigns` },
    ]);
  },
  bookingCancelled(to: string, title: string, screens: string[], from: string, toDate: string, unpaid = false) {
    return render(to, `Booking cancelled: ${oneLine(title, 80)}`, [
      { text: unpaid
        ? "An ad booked on your screens was cancelled before it was paid, so it never played. The slots are open for booking again."
        : "An ad booked on your screens was cancelled before it started. The slots are open for booking again." },
      { rows: [["Ad", oneLine(title, 80)], ["Screens", screens.join(", ").slice(0, 300)], ["Dates", `${from.slice(0, 10)} to ${toDate.slice(0, 10)}`]] },
      { button: "See your bookings", href: `${siteUrl()}/earnings` },
    ]);
  },
  /** The reviewer took an approved ad off the screens. bill: what happened to what the brand pays. */
  adPulled(to: string, title: string, reason: string, bill: "none" | "cancelled" | "refund_requested" | "nothing_left" | "payment_pending", submissionId: string, refund?: { amount: number; currency: string }) {
    const money = bill === "cancelled" ? "Its bill is cancelled, so there is nothing to pay."
      : bill === "refund_requested" ? `You already paid, so we asked the ORKIVA team to refund the days that didn't play${refund ? `: about ${aed(refund.amount, refund.currency)}, with fee and VAT` : ""}. They check it and email you.`
      : bill === "payment_pending" ? "We are checking with the payment company whether your last payment went through. If it did, we refund the days that didn't play. If not, the bill is cancelled and you pay nothing."
      : bill === "nothing_left" ? "No whole day was left to play, so there is nothing to refund. If you think that's wrong, ask from Bills."
      : "You haven't been charged.";
    return render(to, `Taken off the screens: ${oneLine(title, 80)}`, [
      { text: `${ReviewerName()} took your ad "${oneLine(title, 80)}" off the screens. It no longer plays anywhere.` },
      { rows: [["Reason given", oneLine(reason, 300)]] },
      { text: money },
      { text: "You can change the ad and send it as a new one." },
      { button: "See the ad", href: `${siteUrl()}/campaigns/${encodeURIComponent(submissionId)}` },
    ], countryOfCurrency(refund?.currency));
  },
  bookingPulled(to: string, title: string, screens: string[], reason: string) {
    return render(to, `Ad taken off your screens: ${oneLine(title, 80)}`, [
      { text: `${ReviewerName()} took an ad off your screens. You don't need to do anything on digital screens: they stop playing it by themselves. Take down a printed poster.` },
      { rows: [["Ad", oneLine(title, 80)], ["Screens", screens.join(", ").slice(0, 300)], ["Reason given", oneLine(reason, 300)]] },
      { text: "The slots are open for booking again. If the ad was paid, you keep your share for the days it ran." },
      { button: "See your bookings", href: `${siteUrl()}/earnings` },
    ]);
  },
  screensStopped(to: string, title: string, screens: string[], others: boolean) {
    return render(to, `Stopped on ${screens.length === 1 ? "one screen" : `${screens.length} screens`}: ${oneLine(title, 80)}`, [
      { text: `"${oneLine(title, 80)}" stopped on the ${screens.length === 1 ? "screen" : "screens"} below, because ${screens.length === 1 ? "it" : "they"} can't show ads any more.${others ? " It keeps playing on your other screens." : ""}` },
      { rows: [["Screens", screens.join(", ").slice(0, 300)]] },
      { text: "We asked the ORKIVA team to refund the days that don't play. They check it and email you." },
      { button: "See your bills", href: `${siteUrl()}/billing` },
    ]);
  },
  adNotPaid(to: string, title: string) {
    return render(to, `Not paid, so cancelled: ${oneLine(title, 80)}`, [
      { text: `The bill for "${oneLine(title, 80)}" wasn't paid in time, so the ad never played and its screens are open for others. The bill is cancelled and there is nothing to pay.` },
      { text: "If you already sent the money, tell us from Help and the ORKIVA team sends it back." },
      { text: "You can book it again with new dates." },
      { button: "See your ads", href: `${siteUrl()}/campaigns` },
    ]);
  },
  payoutAccountChanged(to: string, by: string, ending: string) {
    return render(to, "Your bank account for payouts was changed", [
      { text: `${oneLine(by, 80)} saved a bank account for your company's payouts. ORKIVA sends your payouts there from now on.` },
      { rows: [["Account", oneLine(ending, 30)]] },
      { text: "If nobody in your company did this, change your password straight away and tell ORKIVA support before you ask for a payout." },
      { button: "Check the account", href: `${siteUrl()}/earnings` },
    ]);
  },
  adApproved(to: string, title: string, invoice?: { number: string; totalAed: number; currency?: string; bank?: string[] | null; payOnline?: boolean }) {
    return render(to, `Approved: ${oneLine(title, 80)}`, [
      { text: `Your ad "${oneLine(title, 80)}" was approved by ${reviewerName()}.` },
      ...(invoice ? [
        { rows: [["Bill", invoice.number], ["Total with VAT", aed(invoice.totalAed, invoice.currency)]] as Array<[string, string]> },
        { text: "Your ad plays only after the bill is paid. Pay before the start date so it starts on time." },
        ...(invoice.bank?.length ? [
          { text: `${invoice.payOnline ? "You can also pay by bank transfer" : "Pay by bank transfer"}. Write ${invoice.number} as the reference:` },
          { text: invoice.bank.map((line) => oneLine(line, 200)).join("\n") },
        ] : invoice.payOnline ? [] : [{ text: "Pay by bank transfer. We'll send you the bank details. Ask from Help if you don't have them yet." }]),
        { button: invoice.payOnline ? "Pay the bill" : "See the bill", href: `${siteUrl()}/billing` },
      ] : [{ button: "See your ads", href: `${siteUrl()}/campaigns` }]),
    ], countryOfCurrency(invoice?.currency));
  },
  adNotReviewed(to: string, title: string) {
    return render(to, `Not reviewed in time: ${oneLine(title, 80)}`, [
      { text: `Your ad "${oneLine(title, 80)}" waited too long for ${reviewerName()}, so it was cancelled and the screens you picked were released.` },
      { text: "You haven't been charged. You can send it again with new dates." },
      { button: "See your ads", href: `${siteUrl()}/campaigns` },
    ]);
  },
  adChangesAsked(to: string, title: string, note: string, submissionId: string) {
    return render(to, `Changes asked: ${oneLine(title, 80)}`, [
      { text: `${reviewerName()} asked for changes to your ad "${oneLine(title, 80)}". Your screens and dates stay held and nothing is charged yet.` },
      { rows: [["What to change", oneLine(note, 400)]] },
      { text: "Change the ad and send it back. It goes straight back to the same review." },
      { button: "Change the ad", href: `${siteUrl()}/campaigns/${encodeURIComponent(submissionId)}` },
      { small: "طُلبت تعديلات على إعلانك. شاشاتك وتواريخك محجوزة. عدّل الإعلان وأرسله من جديد في ORKIVA." },
    ]);
  },
  adRefused(to: string, title: string, note: string) {
    return render(to, `Not approved: ${oneLine(title, 80)}`, [
      { text: `Your ad "${oneLine(title, 80)}" was not approved. The screens you picked have been released and you haven't been charged.` },
      { rows: [["Reason given", oneLine(note, 400)]] },
      { text: "You can fix the ad and send it again." },
      { button: "Send the ad again", href: `${siteUrl()}/send-ad` },
    ]);
  },
  screenBooked(to: string, title: string, screens: string[], from: string, toDate: string, earnedAed: number, currency = "AED") {
    return render(to, `Booked: ${oneLine(title, 80)} on your screens`, [
      { text: `An approved ad was booked on your screens.` },
      { rows: [["Ad", oneLine(title, 80)], ["Screens", screens.join(", ").slice(0, 300)], ["Dates", `${from.slice(0, 10)} to ${toDate.slice(0, 10)}`], ["Your share before VAT", aed(earnedAed, currency)]] },
      { text: "Once the brand pays, your share gets ready to pay out as each booked day runs." },
      { button: "See your earnings", href: `${siteUrl()}/earnings` },
    ], countryOfCurrency(currency));
  },
  printJob(to: string, title: string, boards: string[], from: string, toDate: string) {
    return render(to, `Print and put up: ${oneLine(title, 80)}`, [
      { text: "A brand paid for a poster on your printed billboards. Print it and put it up before the start date, then add a photo of the board as proof." },
      { rows: [["Ad", oneLine(title, 80)], ["Boards", boards.join(", ").slice(0, 300)], ["Dates", `${from.slice(0, 10)} to ${toDate.slice(0, 10)}`]] },
      { button: "Open print jobs", href: `${siteUrl()}/print-jobs` },
    ]);
  },
  posterUp(to: string, title: string, board: string, late: boolean) {
    return render(to, `Your poster is up: ${oneLine(title, 80)}`, [
      { text: `The owner of ${oneLine(board, 80)} put up your poster and added a photo as proof.${late ? " It went up after the start date." : ""}` },
      { button: "See the photo", href: `${siteUrl()}/campaigns` },
    ]);
  },
  /** invoiceNumber: the e-invoice number people see on the bill (invoiceNumberOf), not the internal id. */
  paymentReceipt(to: string, invoiceNumber: string, totalAed: number, reference: string, provider: string, currency = "AED") {
    return render(to, `Payment received for bill ${invoiceNumber}`, [
      { text: "Thank you, your payment was received." },
      { rows: [["Bill", invoiceNumber], ["Amount", aed(totalAed, currency)], ["Paid by", provider], ["Reference", oneLine(reference, 80)]] },
      { button: "See your bills", href: `${siteUrl()}/billing` },
    ], countryOfCurrency(currency));
  },
  creditNoteIssued(to: string, number: string, invoiceNumber: string, totalAed: number, reason: string, currency = "AED") {
    return render(to, `Credit note ${number}: ${aed(totalAed, currency)} back to you`, [
      { text: `We issued a credit note on bill ${invoiceNumber}. The ORKIVA team sends the money back the way you paid.` },
      { rows: [["Credit note", number], ["On bill", invoiceNumber], ["Amount, with VAT", aed(totalAed, currency)], ["Reason", oneLine(reason, 200)]] },
      { button: "See your bills", href: `${siteUrl()}/billing` },
    ], countryOfCurrency(currency));
  },
  payoutDecided(to: string, amountAed: number, paid: boolean, note: string, reference?: string, currency = "AED") {
    return render(to, paid ? `Payout sent: ${aed(amountAed, currency)}` : `Payout not sent: ${aed(amountAed, currency)}`, [
      { text: paid ? `Your payout of ${aed(amountAed, currency)} has been sent.` : `Your payout request of ${aed(amountAed, currency)} was not sent.` },
      ...(note ? [{ rows: [["Note", oneLine(note, 300)]] as Array<[string, string]> }] : []),
      ...(reference ? [{ rows: [["Reference", oneLine(reference, 80)]] as Array<[string, string]> }] : []),
      { button: "See your earnings", href: `${siteUrl()}/earnings` },
    ], countryOfCurrency(currency));
  },
  securityChanged(to: string, what: string) {
    return render(to, "A security setting on your ORKIVA VISION account changed", [
      { text: oneLine(what, 200) },
      { text: "If you didn't do this, reset your password straight away and contact ORKIVA support." },
      { button: "Reset my password", href: `${siteUrl()}/auth/forgot-password` },
    ]);
  },
  deletionRequested(to: string, dueAt: string) {
    return render(to, "We received your request to delete your ORKIVA VISION account", [
      { text: "You asked us to delete your account and the personal data we hold about you. Every device has been signed out." },
      { text: `Your account and personal data will be deleted by ${dueAt.slice(0, 10)}, and we'll email you when it's done. Invoices and the approval record are kept for as long as the law asks, without your contact details.` },
      { small: "If you didn't ask for this, reply to this email or contact ORKIVA support straight away." },
    ]);
  },
  deletionWaiting(to: string, accountId: string, dueAt: string) {
    return render(to, "Account deletion request received", [
      { text: "A person asked for their ORKIVA VISION account and personal data to be deleted. Their sessions have already ended." },
      { rows: [["Account", oneLine(accountId, 80)], ["Runs by itself on", dueAt.slice(0, 10)]] },
      { text: "The deletion runs by itself on that day. To run it sooner, use Deletion requests on the admin page." },
    ]);
  },
  deletionCompleted(to: string) {
    return render(to, "Your ORKIVA VISION account has been deleted", [
      { text: "We deleted your account and the personal data we held about you, as you asked. You can no longer sign in with this email address." },
      { text: "Invoices and the approval record are kept for as long as the law asks, under a reference number instead of your name and email." },
      { small: "This is the last email we'll send you about this account." },
    ]);
  },
  ticketReply(to: string, subject: string, reply: string) {
    return render(to, `Reply from ORKIVA support: ${oneLine(subject, 80)}`, [
      { text: oneLine(reply, 1200) },
      { button: "Open your support requests", href: `${siteUrl()}/help` },
    ]);
  },
  /** To the ORKIVA team: a new support ticket. */
  ticketOpened(to: string, ticketId: string, subject: string, organization: string, requester: string, message: string, context?: { page?: string; ref?: string }, chatLines = 0) {
    const rows: Array<[string, string]> = [["Ticket", oneLine(ticketId, 40)], ["Company", oneLine(organization, 120)], ["From", oneLine(requester, 80)]];
    if (context?.page) rows.push(["Asked from", oneLine(context.page, 120)]);
    if (context?.ref) rows.push(["About", oneLine(context.ref, 60)]);
    if (chatLines > 0) rows.push(["Help chat", `${chatLines} ${chatLines === 1 ? "message" : "messages"} before this ticket, in the support inbox`]);
    return render(to, `New support ticket: ${oneLine(subject, 80)}`, [
      { rows },
      { text: oneLine(message, 1200) },
      { button: "Open the support inbox", href: `${siteUrl()}/support-inbox` },
    ]);
  },
  /** To the ORKIVA team: the person who asked wrote again, or reopened their ticket. */
  ticketCustomerMessage(to: string, ticketId: string, subject: string, organization: string, requester: string, message: string, reopened: boolean) {
    return render(to, `${reopened ? "Ticket reopened" : "New reply"}: ${oneLine(subject, 80)}`, [
      { rows: [["Ticket", oneLine(ticketId, 40)], ["Company", oneLine(organization, 120)], ["From", oneLine(requester, 80)]] },
      ...(reopened ? [{ text: "The customer reopened this ticket." }] : []),
      ...(message ? [{ text: oneLine(message, 1200) }] : []),
      { button: "Open the support inbox", href: `${siteUrl()}/support-inbox` },
    ]);
  },
  /** To the person who asked: the team moved their ticket along. */
  ticketStatus(to: string, subject: string, status: string) {
    const line = status === "in_progress" ? "The ORKIVA team is working on your support request."
      : status === "resolved" ? "The ORKIVA team marked your support request as resolved. If something is still wrong, reopen it in Help and tell us what's left."
      : status === "closed" ? "Your support request is closed. You can still read it in Help, and send a new one any time."
      : status === "open" ? "Your support request is open again. The ORKIVA team will reply in Help."
      : null;
    if (!line) return null;
    return render(to, `Your support request: ${oneLine(subject, 80)}`, [
      { text: line },
      { button: "Open your support requests", href: `${siteUrl()}/help` },
    ]);
  },
  /** A workflow alert: only ever sent to people in the workflow's own company. */
  workflowNotice(to: string, workflowName: string, headline: string, rows: Array<[string, string]>) {
    return render(to, `${oneLine(workflowName, 80)}: ${oneLine(headline, 100)}`, [
      { text: oneLine(headline, 300) },
      ...(rows.length ? [{ rows: rows.map(([name, value]) => [name, oneLine(value, 200)] as [string, string]) }] : []),
      { button: "Open Workflows", href: `${siteUrl()}/workflows` },
      { small: `You get this because of the workflow "${oneLine(workflowName, 80)}" in your company. Managers can change it under Workflows.` },
    ]);
  },
  signoffWaiting(to: string, title: string, workflowName: string, amount: string, until: string) {
    return render(to, `Your sign-off is needed: ${oneLine(title, 80)}`, [
      { text: `"${oneLine(title, 80)}" waits for your sign-off before it goes on.` },
      { rows: [["Workflow", oneLine(workflowName, 80)], ["Amount", amount], ["Screens held until", until.slice(0, 16).replace("T", " ") + " UTC"]] },
      { button: "Approve or decline", href: `${siteUrl()}/workflows` },
      { small: "If nobody signs off in time, the ad is cancelled and its screens go back on sale. Nothing is charged." },
    ]);
  },
  signoffEnded(to: string, title: string, outcome: "declined" | "expired", note: string, byOrkiva: boolean) {
    const what = outcome === "expired"
      ? "Nobody signed it off in time, so it was cancelled."
      : byOrkiva ? "The ORKIVA team didn't clear it, so it was cancelled." : "Your team didn't sign it off, so it was cancelled.";
    return render(to, `Not sent on: ${oneLine(title, 80)}`, [
      { text: `"${oneLine(title, 80)}" didn't go to ${cachedApprovalMode() === "orkiva" ? "ORKIVA Verification" : "the regulator"}. ${what}` },
      ...(note ? [{ rows: [["Note", oneLine(note, 300)]] as Array<[string, string]> }] : []),
      { text: "The screens were released and nothing was charged. You can change the ad and send it again." },
      { button: "See your ads", href: `${siteUrl()}/campaigns` },
    ]);
  },
  emailTest(to: string, name: string) {
    return render(to, "ORKIVA email test", [
      { text: `Hi ${oneLine(name, 60)},` },
      { text: "Email is working. ORKIVA VISION can now send sign-up, password and notice emails." },
      { small: "You asked for this test on the admin page. You don't need to do anything." },
    ]);
  },
  /** Tells the ORKIVA team about a message from the website's contact form. The subject and heading name its topic. */
  contactAlert(to: string, request: ContactAlertRequest) {
    const topic = contactTopic(request.source, request.role);
    const paragraphs = request.message.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 40);
    return render(to, `${topic}: ${oneLine(request.organization, 120)}`.slice(0, 200), [
      { heading: topic },
      { text: `Sent from the ORKIVA VISION website${CONTACT_SOURCES[request.source] ? `, ${CONTACT_SOURCES[request.source]}` : ""}.` },
      { rows: [
        ["Name", oneLine(request.name, 120)],
        ["Email", oneLine(request.email, 254)],
        ["Company", oneLine(request.organization, 180)],
        ["Role", oneLine(request.role, 120) || "Not given"],
        ...(request.market ? [["Market", oneLine(request.market, 120)] as [string, string]] : []),
      ] },
      ...paragraphs.map((line) => ({ text: line })),
      { button: "Open Support inbox", href: `${siteUrl()}/support-inbox` },
      { small: `Reference: ${request.id}. Reply from your own mailbox, then mark it handled under Website messages.` },
    ]);
  },
};

export type ContactAlertRequest = { id: string; name: string; email: string; organization: string; role: string; market?: string; message: string; source: string };

/** Where on the website a contact message was sent from, for the team's email. */
const CONTACT_SOURCES: Record<string, string> = {
  "government-briefing": "on the government briefing form",
  "book-demo": "on the demo form",
  "site-chat": "from the help chat",
};

/**
 * The topic of a contact message: from the form it came from, else from the "I am a" choice,
 * which the Arabic website sends in Arabic.
 */
export function contactTopic(source: string, role: string): string {
  if (source === "government-briefing") return "Government briefing request";
  if (source === "book-demo") return "Demo request";
  const picked = role.trim();
  if (picked === "Security report" || picked === "بلاغ أمني") return "Security report";
  if (picked === "Privacy request" || picked === "طلب خصوصية") return "Privacy request";
  if (picked === "Complaint" || picked === "شكوى") return "Complaint";
  if (picked === "Government" || picked === "جهة حكومية") return "Message from a government office";
  return "Contact request";
}
