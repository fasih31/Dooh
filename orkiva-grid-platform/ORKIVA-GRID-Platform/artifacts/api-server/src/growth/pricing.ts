/**
 * AED pricing for the self-serve buy flow. All money is integer fils
 * (1 AED = 100 fils) so every fee line is exact and adds up to the total.
 */

export type Localized = { en: string; ar: string };

export type BuyPackage = {
  id: string;
  name: Localized;
  description: Localized;
  screens: number;
  weeks: number;
  mediaFils: number;
  bestFor: Localized;
};

export const BUY_PACKAGES: readonly BuyPackage[] = [
  {
    id: "starter",
    name: { en: "Neighbourhood Starter", ar: "باقة الحي" },
    description: {
      en: "3 local venue screens for 7 days. The lowest-risk way to try screen advertising.",
      ar: "٣ شاشات في أماكن محلية لمدة ٧ أيام. أسهل طريقة لتجربة الإعلان على الشاشات.",
    },
    screens: 3,
    weeks: 1,
    mediaFils: 29_900,
    bestFor: { en: "A café, salon or clinic trying screens for the first time", ar: "مقهى أو صالون أو عيادة تجرب الشاشات لأول مرة" },
  },
  {
    id: "local-reach",
    name: { en: "Local Reach", ar: "الوصول المحلي" },
    description: {
      en: "8 venue screens for 14 days across gyms, cafés and coworking spaces in one area.",
      ar: "٨ شاشات لمدة ١٤ يومًا في النوادي الرياضية والمقاهي ومساحات العمل في منطقة واحدة.",
    },
    screens: 8,
    weeks: 2,
    mediaFils: 99_000,
    bestFor: { en: "A new branch opening or a two-week offer", ar: "افتتاح فرع جديد أو عرض لمدة أسبوعين" },
  },
  {
    id: "district",
    name: { en: "District Takeover", ar: "تغطية المنطقة" },
    description: {
      en: "20 venue screens for 28 days with weekly proof-of-play reports.",
      ar: "٢٠ شاشة لمدة ٢٨ يومًا مع تقارير أسبوعية موثقة لعرض الإعلانات.",
    },
    screens: 20,
    weeks: 4,
    mediaFils: 349_000,
    bestFor: { en: "A brand building awareness across a whole district", ar: "علامة تجارية تبني حضورها في منطقة كاملة" },
  },
] as const;

/** Rates in basis points (1 bp = 0.01%). */
export const FEE_RATES = {
  platformFeeBps: 1_000, // 10% ORKIVA platform fee on media
  measurementFeeBps: 300, // 3% signed proof-of-play verification
  measurementMinimumFils: 1_000, // at least AED 10.00
  paymentFeeBps: 250, // 2.5% card processing on the pre-tax amount
  paymentFixedFils: 100, // + AED 1.00 per payment
  vatBps: 500, // UAE VAT, 5%
} as const;

export type FeeLine = {
  key: "media" | "platform" | "measurement" | "payment" | "vat";
  label: Localized;
  basis: Localized;
  amountFils: number;
};

export type FeeBreakdown = {
  currency: "AED";
  lines: FeeLine[];
  subtotalFils: number;
  taxFils: number;
  totalFils: number;
};

function applyBps(amountFils: number, bps: number): number {
  // Round half up on an integer product so results are reproducible.
  return Math.floor((amountFils * bps + 5_000) / 10_000);
}

export function calculateFees(mediaFils: number): FeeBreakdown {
  if (!Number.isSafeInteger(mediaFils) || mediaFils < 0)
    throw new RangeError("Media cost must be a non-negative whole number of fils");
  const platform = applyBps(mediaFils, FEE_RATES.platformFeeBps);
  const measurement = mediaFils === 0 ? 0 : Math.max(FEE_RATES.measurementMinimumFils, applyBps(mediaFils, FEE_RATES.measurementFeeBps));
  const beforePayment = mediaFils + platform + measurement;
  const payment = beforePayment === 0 ? 0 : applyBps(beforePayment, FEE_RATES.paymentFeeBps) + FEE_RATES.paymentFixedFils;
  const subtotal = beforePayment + payment;
  const vat = applyBps(subtotal, FEE_RATES.vatBps);
  const lines: FeeLine[] = [
    { key: "media", label: { en: "Screen media", ar: "تكلفة الشاشات" }, basis: { en: "Venue screen time", ar: "وقت العرض على الشاشات" }, amountFils: mediaFils },
    { key: "platform", label: { en: "ORKIVA platform fee", ar: "رسوم منصة أوركيفا" }, basis: { en: "10% of media", ar: "١٠٪ من تكلفة الشاشات" }, amountFils: platform },
    { key: "measurement", label: { en: "Proof-of-play verification", ar: "توثيق عرض الإعلان" }, basis: { en: "3% of media, minimum AED 10", ar: "٣٪ من تكلفة الشاشات، بحد أدنى ١٠ دراهم" }, amountFils: measurement },
    { key: "payment", label: { en: "Card payment processing", ar: "رسوم معالجة الدفع" }, basis: { en: "2.5% + AED 1", ar: "٢٫٥٪ + درهم واحد" }, amountFils: payment },
    { key: "vat", label: { en: "VAT", ar: "ضريبة القيمة المضافة" }, basis: { en: "5% UAE VAT", ar: "٥٪ ضريبة القيمة المضافة في الإمارات" }, amountFils: vat },
  ];
  return { currency: "AED", lines, subtotalFils: subtotal, taxFils: vat, totalFils: subtotal + vat };
}

export function findPackage(id: string): BuyPackage | undefined {
  return BUY_PACKAGES.find((item) => item.id === id);
}

/** Media cost for a custom selection: each screen's weekly price times the weeks booked. */
export function customMediaFils(weeklyPricesFils: number[], weeks: number): number {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new RangeError("Weeks must be between 1 and 52");
  return weeklyPricesFils.reduce((sum, price) => sum + price * weeks, 0);
}

export function formatAed(fils: number): string {
  const sign = fils < 0 ? "-" : "";
  const absolute = Math.abs(fils);
  const dirhams = Math.floor(absolute / 100).toLocaleString("en-US");
  return `${sign}AED ${dirhams}.${String(absolute % 100).padStart(2, "0")}`;
}
