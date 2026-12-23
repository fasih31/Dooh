/**
 * The countries, cities and areas ORKIVA starts with: the UAE, Saudi Arabia
 * and Qatar, with every city and area the platform already knew about. They
 * are written to the database the first time the server starts, and never
 * overwritten after that: from then on the ORKIVA Super Admin changes them
 * under Admin settings, Countries.
 *
 * The tax facts below were checked against the tax authorities' own pages in
 * December 2026 (see the sources the team keeps with this release). They are
 * settings, not advice: confirm each with a tax adviser before invoicing in a
 * country, and change the setting when the law changes.
 *
 * Fields that only the business can fill (ORKIVA's legal entity, licence and
 * tax registration numbers in each country) start empty on purpose.
 */

export type CountryStatus = "live" | "pilot" | "off";
export type EInvoiceScheme = "zatca" | "pint-ae" | "none";
/** Who reviews ads in the country: "default" follows the platform-wide switch in Admin settings. */
export type CountryApprovalMode = "default" | "government" | "orkiva";
export type PaymentMethod = "card" | "bank_transfer" | "mada" | "apple_pay";
export const PAYMENT_METHODS: PaymentMethod[] = ["card", "bank_transfer", "mada", "apple_pay"];

export type LegalEntity = { nameEn: string; nameAr: string; licenceNumber: string; taxNumber: string; address: string };
export type PermitDocument = { en: string; ar: string };

export type CountrySettings = {
  code: string;
  iso3: string;
  nameEn: string;
  nameAr: string;
  /** How the name reads inside an English sentence: "in the UAE", "in Saudi Arabia". */
  inTextEn: string;
  /** The word before a noun: "a UAE number", "a Saudi number". */
  adjectiveEn: string;
  status: CountryStatus;
  currency: string;
  timeZone: string;
  /** 0 = Sunday ... 6 = Saturday. */
  weekendDays: number[];
  /** VAT as a fraction: 0.05 is 5%. */
  vatRate: number;
  taxAuthorityEn: string;
  taxAuthorityAr: string;
  taxIdLabelEn: string;
  taxIdLabelAr: string;
  /** A regular expression the whole tax number must match, after spaces and dashes are removed. Empty: any number. */
  taxIdPattern: string;
  taxIdHintEn: string;
  taxIdHintAr: string;
  einvoiceScheme: EInvoiceScheme;
  arabicInvoiceRequired: boolean;
  invoiceQrRequired: boolean;
  taxNoteEn: string;
  taxNoteAr: string;
  approvalMode: CountryApprovalMode;
  permitDocuments: PermitDocument[];
  /** The service fee added to brand bills here, in percent. Null: the platform-wide rate in Commission settings. */
  brandFeePercent: number | null;
  /** ORKIVA's share of what owners' screens earn here, in percent. Null: the platform-wide rate. */
  ownerCommissionPercent: number | null;
  paymentMethods: PaymentMethod[];
  dataLocationNoteEn: string;
  dataLocationNoteAr: string;
  legalEntity: LegalEntity;
  /** A box around the country, for map checks: [south, north] and [west, east]. */
  bounds: { lat: [number, number]; lng: [number, number] };
  /** The point the map and the weather start from when a screen has no pin. */
  centre: { latitude: number; longitude: number; label: string };
  createdAt: string;
  updatedAt: string;
  updatedBy: { name: string; at: string } | null;
};

export type PlaceStatus = "active" | "off";

export type CitySettings = {
  id: string;
  country: string;
  nameEn: string;
  nameAr: string;
  status: PlaceStatus;
  /** Optional map centre, and how far the city reaches from it, for grouping screens with a pin. */
  latitude: number | null;
  longitude: number | null;
  radiusKm: number | null;
  /** Districts and spellings that also mean this city, lower case ("jlt" means Dubai). */
  otherNames: string[];
  sort: number;
  createdAt: string;
  updatedAt: string;
};

export type AreaSettings = {
  id: string;
  cityId: string;
  country: string;
  nameEn: string;
  nameAr: string;
  status: PlaceStatus;
  createdAt: string;
  updatedAt: string;
};

const SEEDED_AT = "2026-12-23T00:00:00.000Z";
const noEntity = (): LegalEntity => ({ nameEn: "", nameAr: "", licenceNumber: "", taxNumber: "", address: "" });

const ADVISER_EN = "Confirm with a tax adviser before invoicing here.";
const ADVISER_AR = "تأكد من ذلك مع مستشار ضريبي قبل إصدار الفواتير هنا.";

export const SEED_COUNTRIES: CountrySettings[] = [
  {
    code: "AE", iso3: "ARE", nameEn: "United Arab Emirates", nameAr: "الإمارات العربية المتحدة", inTextEn: "the UAE", adjectiveEn: "UAE",
    status: "live", currency: "AED", timeZone: "Asia/Dubai", weekendDays: [0, 6], vatRate: 0.05,
    taxAuthorityEn: "Federal Tax Authority", taxAuthorityAr: "الهيئة الاتحادية للضرائب",
    taxIdLabelEn: "Tax registration number (TRN)", taxIdLabelAr: "رقم التسجيل الضريبي",
    taxIdPattern: "^\\d{15}$", taxIdHintEn: "15 digits", taxIdHintAr: "15 رقمًا",
    einvoiceScheme: "pint-ae", arabicInvoiceRequired: false, invoiceQrRequired: false,
    taxNoteEn: `VAT is 5%. E-invoices go through an accredited service provider in the PINT AE format. The Ministry of Finance moved the deadline for large businesses (revenue over AED 50 million) to appoint a provider to 30 October 2026, with e-invoicing from 1 January 2027; smaller businesses follow later. ${ADVISER_EN}`,
    taxNoteAr: `ضريبة القيمة المضافة 5%. تُرسل الفواتير الإلكترونية عبر مزود خدمة معتمد بصيغة PINT AE. مددت وزارة المالية موعد تعيين المزود للشركات الكبيرة (إيرادات تتجاوز 50 مليون درهم) إلى 30 أكتوبر 2026، على أن يبدأ إصدار الفواتير الإلكترونية في 1 يناير 2027، وتتبعها الشركات الأصغر لاحقًا. ${ADVISER_AR}`,
    approvalMode: "default",
    permitDocuments: [
      { en: "Outdoor advertising permit", ar: "تصريح إعلان خارجي" },
      { en: "Trade licence", ar: "رخصة تجارية" },
    ],
    brandFeePercent: null, ownerCommissionPercent: null, paymentMethods: ["card", "bank_transfer"],
    dataLocationNoteEn: "", dataLocationNoteAr: "",
    legalEntity: noEntity(),
    bounds: { lat: [22, 27], lng: [51, 57] }, centre: { latitude: 25.2048, longitude: 55.2708, label: "Dubai" },
    createdAt: SEEDED_AT, updatedAt: SEEDED_AT, updatedBy: null,
  },
  {
    code: "SA", iso3: "SAU", nameEn: "Saudi Arabia", nameAr: "المملكة العربية السعودية", inTextEn: "Saudi Arabia", adjectiveEn: "Saudi",
    status: "live", currency: "SAR", timeZone: "Asia/Riyadh", weekendDays: [5, 6], vatRate: 0.15,
    taxAuthorityEn: "Zakat, Tax and Customs Authority (ZATCA)", taxAuthorityAr: "هيئة الزكاة والضريبة والجمارك",
    taxIdLabelEn: "VAT registration number", taxIdLabelAr: "رقم التسجيل في ضريبة القيمة المضافة",
    taxIdPattern: "^3\\d{13}3$", taxIdHintEn: "15 digits, starting and ending with 3", taxIdHintAr: "15 رقمًا، يبدأ وينتهي بالرقم 3",
    einvoiceScheme: "zatca", arabicInvoiceRequired: true, invoiceQrRequired: true,
    taxNoteEn: `VAT is 15%. Tax invoices must carry Arabic and a ZATCA QR code. Phase 2 (integration with the FATOORA platform) runs in waves; the 25th wave covers businesses with VAT revenue over SAR 187,500 and must connect by 1 February 2027. ${ADVISER_EN}`,
    taxNoteAr: `ضريبة القيمة المضافة 15%. يجب أن تتضمن الفاتورة الضريبية اللغة العربية ورمز الاستجابة السريعة من الهيئة. تُطبق المرحلة الثانية (الربط مع منصة فاتورة) على موجات؛ وتشمل الموجة الخامسة والعشرون المنشآت التي تتجاوز إيراداتها الخاضعة للضريبة 187,500 ريال، وعليها الربط بحلول 1 فبراير 2027. ${ADVISER_AR}`,
    approvalMode: "default",
    permitDocuments: [
      { en: "Outdoor advertising licence", ar: "ترخيص إعلان خارجي" },
      { en: "Commercial registration", ar: "سجل تجاري" },
    ],
    brandFeePercent: null, ownerCommissionPercent: null, paymentMethods: ["card", "mada", "bank_transfer"],
    dataLocationNoteEn: "", dataLocationNoteAr: "",
    legalEntity: noEntity(),
    bounds: { lat: [16, 32.5], lng: [34.4, 55.7] }, centre: { latitude: 24.7136, longitude: 46.6753, label: "Riyadh" },
    createdAt: SEEDED_AT, updatedAt: SEEDED_AT, updatedBy: null,
  },
  {
    code: "QA", iso3: "QAT", nameEn: "Qatar", nameAr: "قطر", inTextEn: "Qatar", adjectiveEn: "Qatari",
    status: "live", currency: "QAR", timeZone: "Asia/Qatar", weekendDays: [5, 6], vatRate: 0,
    taxAuthorityEn: "General Tax Authority", taxAuthorityAr: "الهيئة العامة للضرائب",
    taxIdLabelEn: "Tax identification number (TIN)", taxIdLabelAr: "الرقم الضريبي",
    taxIdPattern: "^5\\d{9}$", taxIdHintEn: "10 digits, starting with 5", taxIdHintAr: "10 أرقام، يبدأ بالرقم 5",
    einvoiceScheme: "none", arabicInvoiceRequired: false, invoiceQrRequired: false,
    taxNoteEn: `Qatar has no VAT today, so VAT is set to 0% and invoices are normal invoices. VAT has been announced but no law or start date is in force; change the rate here when it takes effect. ${ADVISER_EN}`,
    taxNoteAr: `لا توجد ضريبة قيمة مضافة في قطر حاليًا، لذلك نسبتها 0% والفواتير عادية. أُعلن عن الضريبة لكن لم يصدر قانون أو موعد نافذ بعد؛ غيّر النسبة هنا عند تطبيقها. ${ADVISER_AR}`,
    approvalMode: "default",
    permitDocuments: [
      { en: "Advertising licence", ar: "ترخيص إعلان" },
      { en: "Commercial registration", ar: "سجل تجاري" },
    ],
    brandFeePercent: null, ownerCommissionPercent: null, paymentMethods: ["card", "bank_transfer"],
    dataLocationNoteEn: "", dataLocationNoteAr: "",
    legalEntity: noEntity(),
    bounds: { lat: [24.4, 26.3], lng: [50.7, 51.7] }, centre: { latitude: 25.2854, longitude: 51.531, label: "Doha" },
    createdAt: SEEDED_AT, updatedAt: SEEDED_AT, updatedBy: null,
  },
];

type CitySeed = [id: string, country: string, en: string, ar: string, centre: [number, number, number] | null, otherNames: string[], areas: Array<[en: string, ar: string]>];

/**
 * The first seven are the cities the website already grouped screens by, with the same centres,
 * reach and district names, so no screen moves to another city.
 */
const CITY_SEEDS: CitySeed[] = [
  ["dubai", "AE", "Dubai", "دبي", [25.13, 55.22, 26], ["dubai", "business bay", "jlt", "jbr", "difc", "al wasl", "jumeirah", "al quoz", "deira", "mirdif", "silicon oasis", "expo city", "al barsha", "creek harbour", "city walk", "bluewaters", "motor city", "arabian ranches", "world trade centre"], [
    ["Dubai Marina", "مرسى دبي"], ["JBR", "جميرا بيتش ريزيدنس"], ["JLT", "أبراج بحيرات جميرا"], ["Downtown Dubai", "وسط مدينة دبي"], ["Business Bay", "الخليج التجاري"],
    ["DIFC", "مركز دبي المالي العالمي"], ["Deira", "ديرة"], ["Bur Dubai", "بر دبي"], ["Al Barsha", "البرشاء"], ["Jumeirah", "جميرا"], ["Al Wasl", "الوصل"],
    ["Palm Jumeirah", "نخلة جميرا"], ["Al Quoz", "القوز"], ["Dubai Hills", "دبي هيلز"], ["Mirdif", "مردف"], ["Dubai Silicon Oasis", "واحة دبي للسيليكون"],
    ["Expo City Dubai", "مدينة إكسبو دبي"], ["Dubai Creek Harbour", "دبي كريك هاربر"], ["Dubai Design District", "حي دبي للتصميم"], ["City Walk", "سيتي ووك"],
    ["Dubai South", "دبي الجنوب"], ["Bluewaters Island", "جزيرة بلوواترز"], ["Dubai Festival City", "دبي فستيفال سيتي"], ["Dubai Internet City", "مدينة دبي للإنترنت"],
    ["Dubai Media City", "مدينة دبي للإعلام"], ["Motor City", "موتور سيتي"], ["Arabian Ranches", "المرابع العربية"], ["Jumeirah Village Circle", "قرية جميرا الدائرية"],
    ["Jumeirah Village Triangle", "قرية جميرا المثلثة"], ["Dubai International Airport", "مطار دبي الدولي"], ["Dubai World Trade Centre", "مركز دبي التجاري العالمي"],
    ["Dubai Academic City", "مدينة دبي الأكاديمية"], ["Al Rigga", "الرقة"], ["Al Karama", "الكرامة"], ["Al Satwa", "السطوة"], ["Al Garhoud", "القرهود"],
    ["Umm Suqeim", "أم سقيم"], ["Al Safa", "الصفا"], ["Al Qusais", "القصيص"], ["Al Mamzar", "الممزر"], ["Al Jaddaf", "الجداف"], ["Ras Al Khor", "رأس الخور"],
    ["Meydan", "ميدان"], ["Jebel Ali", "جبل علي"], ["Dubai Sports City", "مدينة دبي الرياضية"], ["Dubai Investments Park", "مجمع دبي للاستثمار"],
    ["International City", "المدينة العالمية"], ["Emirates Hills", "تلال الإمارات"], ["Dubailand", "دبي لاند"],
  ]],
  ["abu-dhabi", "AE", "Abu Dhabi", "أبوظبي", [24.45, 54.45, 45], ["abu dhabi"], [
    ["Yas Island", "جزيرة ياس"], ["Abu Dhabi Corniche", "كورنيش أبوظبي"], ["Saadiyat Island", "جزيرة السعديات"], ["Al Reem Island", "جزيرة الريم"],
    ["Al Maryah Island", "جزيرة الماريه"], ["Al Raha Beach", "شاطئ الراحة"], ["Al Khalidiyah", "الخالدية"], ["Al Wahda", "الوحدة"], ["Al Bateen", "البطين"],
    ["Al Zahiyah", "الزاهية"], ["Al Mushrif", "المشرف"], ["Khalifa City", "مدينة خليفة"], ["Mohammed Bin Zayed City", "مدينة محمد بن زايد"],
    ["Mussafah", "مصفح"], ["Masdar City", "مدينة مصدر"], ["Zayed International Airport", "مطار زايد الدولي"],
  ]],
  ["sharjah", "AE", "Sharjah", "الشارقة", [25.33, 55.42, 14], ["sharjah"], [
    ["Al Nahda", "النهدة"], ["University City", "المدينة الجامعية"], ["Al Majaz", "المجاز"], ["Al Khan", "الخان"], ["Al Taawun", "التعاون"],
    ["Muwaileh", "مويلح"], ["Al Qasba", "القصباء"], ["Khor Fakkan", "خورفكان"], ["Kalba", "كلباء"],
  ]],
  ["riyadh", "SA", "Riyadh", "الرياض", [24.75, 46.68, 45], ["riyadh"], [
    ["Al Malqa", "الملقا"], ["Al Aqiq", "العقيق"], ["Hittin", "حطين"], ["King Abdullah Financial District", "مركز الملك عبدالله المالي"], ["Olaya", "العليا"],
    ["Diriyah", "الدرعية"], ["Al Nakheel", "النخيل"], ["Al Yasmin", "الياسمين"], ["Al Sahafa", "الصحافة"], ["Al Murabba", "المربع"], ["Al Malaz", "الملز"],
    ["Al Wurud", "الورود"], ["Al Muruj", "المروج"], ["King Khalid International Airport", "مطار الملك خالد الدولي"],
  ]],
  ["jeddah", "SA", "Jeddah", "جدة", [21.55, 39.17, 35], ["jeddah"], [
    ["Al Rawdah", "الروضة"], ["Al Shati", "الشاطئ"], ["Al Naeem", "النعيم"], ["Al Andalus", "الأندلس"], ["Jeddah Corniche", "كورنيش جدة"], ["Al Balad", "البلد"],
    ["Al Zahra", "الزهراء"], ["Al Salamah", "السلامة"], ["Obhur", "أبحر"], ["Tahlia", "التحلية"], ["King Abdulaziz International Airport", "مطار الملك عبدالعزيز الدولي"],
  ]],
  ["eastern-province", "SA", "Eastern Province", "المنطقة الشرقية", [26.36, 50.12, 45], ["dammam", "khobar", "dhahran"], [
    ["Dammam", "الدمام"], ["Dammam Corniche", "كورنيش الدمام"], ["Al Khobar", "الخبر"], ["Dhahran", "الظهران"], ["Jubail", "الجبيل"], ["Al Ahsa", "الأحساء"],
  ]],
  ["doha", "QA", "Doha", "الدوحة", [25.29, 51.53, 30], ["doha"], [
    ["Doha Corniche", "كورنيش الدوحة"], ["West Bay", "الخليج الغربي"], ["The Pearl", "اللؤلؤة"], ["Al Sadd", "السد"], ["Msheireb", "مشيرب"],
    ["Education City", "المدينة التعليمية"], ["Hamad International Airport", "مطار حمد الدولي"],
  ]],
  // Cities the platform already knew by name (spreadsheet uploads, Arabic place names), with no map centre yet.
  ["ajman", "AE", "Ajman", "عجمان", null, [], [["Al Nuaimiya", "النعيمية"]]],
  ["ras-al-khaimah", "AE", "Ras Al Khaimah", "رأس الخيمة", null, [], [["Al Hamra", "الحمراء"], ["Al Marjan Island", "جزيرة المرجان"]]],
  ["fujairah", "AE", "Fujairah", "الفجيرة", null, [], [["Dibba", "دبا"]]],
  ["umm-al-quwain", "AE", "Umm Al Quwain", "أم القيوين", null, [], []],
  ["al-ain", "AE", "Al Ain", "العين", null, [], []],
  ["makkah", "SA", "Makkah", "مكة المكرمة", null, [], []],
  ["madinah", "SA", "Madinah", "المدينة المنورة", null, [], []],
  ["taif", "SA", "Taif", "الطائف", null, [], []],
  ["abha", "SA", "Abha", "أبها", null, [], []],
  ["tabuk", "SA", "Tabuk", "تبوك", null, [], []],
  ["neom", "SA", "NEOM", "نيوم", null, [], []],
  ["lusail", "QA", "Lusail", "لوسيل", null, [], []],
  ["al-wakrah", "QA", "Al Wakrah", "الوكرة", null, [], []],
  ["al-rayyan", "QA", "Al Rayyan", "الريان", null, [], []],
];

export const slugOf = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 60);

export const SEED_CITIES: CitySettings[] = CITY_SEEDS.map(([id, country, nameEn, nameAr, centre, otherNames], sort) => ({
  id: `${country.toLowerCase()}-${id}`, country, nameEn, nameAr, status: "active",
  latitude: centre?.[0] ?? null, longitude: centre?.[1] ?? null, radiusKm: centre?.[2] ?? null,
  otherNames, sort, createdAt: SEEDED_AT, updatedAt: SEEDED_AT,
}));

export const SEED_AREAS: AreaSettings[] = CITY_SEEDS.flatMap(([id, country, , , , , areas]) => areas.map(([nameEn, nameAr]) => ({
  id: `${country.toLowerCase()}-${id}--${slugOf(nameEn)}`, cityId: `${country.toLowerCase()}-${id}`, country, nameEn, nameAr, status: "active" as const,
  createdAt: SEEDED_AT, updatedAt: SEEDED_AT,
})));
