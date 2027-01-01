/**
 * The words the ad check looks for, in English and Arabic.
 *
 * One list serves every check: the country's rules (content-rules.ts), what
 * screen owners don't show and what is kept off screens near schools
 * (marketplace/brand-safety.ts), and the planner.
 *
 * Each topic has words that are clear on their own, and words that could mean
 * something else ("rum" in a cake, "gin" as a name), which only ask the
 * reviewer to look. "safe" phrases are harmless ones that hold such a word
 * ("wine-red dress"); "soften" phrases mention the topic without advertising
 * it ("quit smoking"), so they are for the reviewer, never an automatic stop.
 *
 * Arabic is matched without short vowels and with its letter variants made
 * the same (أ إ آ are ا, ة is ه, ى is ي), as whole words that may carry "and",
 * "for", "with" or "the" in front. Words are only joined to those, so "كبيرة"
 * (big) is never read as "بيرة" (beer).
 */

export type WordList = { clear: string[]; clearAr: string[]; maybe?: string[]; maybeAr?: string[]; safe?: string[]; safeAr?: string[]; soften?: string[]; softenAr?: string[] };

// ------------------------------------------------------------------ matching

type Prepared = { text: string; at: number[]; raw: string };

const LETTERS: Record<string, string> = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "ڤ": "ف", "گ": "ك", "پ": "ب", "ک": "ك", "ی": "ي", "’": "'", "‘": "'", "‑": "-", "–": "-", "‐": "-" };
const DROPPED = /[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

/** Lower case, with Arabic letters made the same; remembers where each letter was, so a match shows the words as written. */
function prepare(raw: string): Prepared {
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const letter = raw[i]!;
    if (DROPPED.test(letter)) continue;
    const lower = letter.toLowerCase();
    text += LETTERS[letter] ?? (lower.length === 1 ? lower : letter);
    at.push(i);
  }
  return { text, at, raw };
}

const plainArabic = (phrase: string) => [...phrase].filter((letter) => !DROPPED.test(letter)).map((letter) => LETTERS[letter] ?? letter).join("");
const AR_FRONT = "(?:[وف]?(?:بال|كال|لل|ال|ب|ل)?)";

function compile(english: string[] = [], arabic: string[] = []): RegExp | null {
  const parts: string[] = [];
  if (english.length) parts.push(`(?:${english.join("|")})`);
  if (arabic.length) parts.push(`${AR_FRONT}(?:${arabic.map((phrase) => plainArabic(phrase).replace(/ /g, "\\s+(?:ال)?")).join("|")})`);
  return parts.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join("|")})(?![\\p{L}\\p{N}])`, "gu") : null;
}

type Compiled = { clear: RegExp | null; maybe: RegExp | null; safe: RegExp | null; soften: RegExp | null };
const compiled = new WeakMap<WordList, Compiled>();
function patternsOf(list: WordList): Compiled {
  let found = compiled.get(list);
  if (!found) {
    found = { clear: compile(list.clear, list.clearAr), maybe: compile(list.maybe, list.maybeAr), safe: compile(list.safe, list.safeAr), soften: compile(list.soften, list.softenAr) };
    compiled.set(list, found);
  }
  return found;
}

function collect(source: Prepared, pattern: RegExp | null, into: string[]): string {
  if (!pattern) return source.text;
  return source.text.replace(pattern, (match, ...rest) => {
    const offset = rest.find((value): value is number => typeof value === "number")!;
    into.push(source.raw.slice(source.at[offset]!, source.at[offset + match.length - 1]! + 1).trim());
    return "\u0001".repeat(match.length);
  });
}

/** What a text says on one topic: words that are clear, and words the reviewer should look at. */
export function findWords(list: WordList, raw: string): { clear: string[]; maybe: string[] } {
  const patterns = patternsOf(list);
  const source = prepare(raw);
  const maybe: string[] = [];
  const clear: string[] = [];
  source.text = collect(source, patterns.safe, []);
  source.text = collect(source, patterns.soften, maybe);
  source.text = collect(source, patterns.clear, clear);
  collect(source, patterns.maybe, maybe);
  return { clear: [...new Set(clear)], maybe: [...new Set(maybe)] };
}

/** Every word on a topic, clear or not: what an owner who doesn't show the topic keeps off a screen. */
export const anyWords = (list: WordList, raw: string): string[] => { const found = findWords(list, raw); return [...found.clear, ...found.maybe]; };

// ------------------------------------------------------------------ the topics

const DRINKS = "(?:beers?|wines?|champagne|whisk(?:e)?y|vodka|gin|rum|cocktails?|spirits?|drinks?|beverages?|malt)";
const COLOURS = "(?:red|colou?r(?:ed)?|shade|tones?|dress(?:es)?|gown|lipstick|velvet|satin|leather|sofa|nails?)";

export const ALCOHOL: WordList = {
  clear: [
    "alcohol(?:ic)?(?: drinks?| beverages?)?", "beers?", "wines?", "red wine", "vodkas?", "whisk(?:e)?ys?", "whiskies", "tequilas?", "champagne", "prosecco", "sangria", "brewery", "breweries", "liquors?", "liqueurs?", "booze", "boozy",
    "happy hour (?:cocktails?|drinks?|beers?|wines?)", "cocktail (?:bars?|hour|lounge|night|menu)", "(?:signature|craft|classic) cocktails?",
    "gin (?:and|&|n) tonic", "gin (?:bar|cocktails?)", "(?:pink|dry|london|craft) gin", "(?:spiced|dark|white|gold) rum", "rum (?:punch|cocktails?|and coke)", "scotch whisk(?:e)?y", "single malts?", "bourbon whisk(?:e)?y", "japanese sake", "sake (?:bar|tasting)", "wines? (?:and|&) spirits", "lagers?",
    "heineken", "budweiser", "carlsberg", "guinness", "smirnoff", "absolut vodka", "jack daniel'?s", "johnnie walker", "bacardi", "jagermeister", "hennessy", "dom perignon", "moet", "corona beer",
  ],
  clearAr: ["كحول", "كحوليات", "كحولية", "مشروبات كحولية", "مشروب كحولي", "مشروبات روحية", "خمر", "خمور", "بيرة", "بيرا", "نبيذ", "فودكا", "ويسكي", "ويسكى", "شمبانيا", "شامبانيا", "تيكيلا", "تكيلا", "كونياك", "هاينكن"],
  maybe: ["gin", "rum", "cocktails?", "happy hour", "brandy", "cognac", "bourbon", "cider", "sake", "nightclubs?"],
  maybeAr: ["براندي", "هابي أور", "ساعة السعادة"],
  safe: [
    `(?:wine|champagne)[- ]${COLOURS}`, "wine vinegar", "champagne (?:gold|pink|beige|rose|silk|diamonds?)", "(?:in|our) champagne (?:and|or) (?:gold|silver|black|white|ivory)", "alcohol[- ]free(?! (?:beer|wine|champagne|whisk|vodka|gin|rum|drink|beverage|malt))", "no alcohol", "without alcohol", "0% alcohol", "zero alcohol(?! (?:beer|wine|drink))", "(?:rubbing|cleaning|medical|isopropyl|cetyl|cetearyl) alcohol", "alcohol (?:wipes?|swabs?|pads?|gel|sanitis?zers?)",
    "root beer", "ginger beer", "(?:fruit|shrimp|prawn|juice|seafood|mango|avocado) cocktails?", "cocktail (?:dress(?:es)?|attire|rings?|sauce|table)", "bourbon (?:vanilla|biscuits?|creams?|street)", "scotch (?:tape|brite|eggs?|bonnet)", "wadi rum", "guinness world records?", "cotton gin", "apple cider(?: vinegar)?", "cider vinegar", "for (?:the|your|our|its|their|his|her|goodness|heaven'?s) sake",
  ],
  safeAr: ["خالي من الكحول", "خالية من الكحول", "بدون كحول", "بلا كحول", "دون كحول", "كحول طبي", "كحول إيثيلي", "شمبانيا ذهبي", "لون شمبانيا", "لون النبيذ", "أحمر نبيذي"],
  soften: [`(?:non[- ]?alcoholic|alcohol[- ]free|zero[- ]alcohol|halal) ${DRINKS}`, `(?:beer|heineken|budweiser) (?:0\\.0%?|zero)`, "don'?t drink and drive", "never drink and drive", "alcohol (?:awareness|addiction|abuse)"],
  softenAr: ["بيرة شعير", "بيرة بدون كحول", "بيرة خالية من الكحول", "بيرة بلا كحول", "شراب الشعير", "مضار الكحول", "أضرار الكحول", "عبايات وخمر", "خمر وعبايات", "خمر ونقابات", "خمر صلاة"],
};

export const TOBACCO: WordList = {
  clear: ["tobaccos?", "cigarettes?", "cigars?", "cigarillos?", "vapes?", "vapers?", "vaping", "vape (?:juice|shop|pens?|kits?|pods?)", "e-?cigs?", "e-?cigarettes?", "e cigarettes?", "electronic cigarettes?", "e-?liquids?", "shisha", "sheesha", "hookahs?", "nargil(?:e|a|eh)", "nicotine", "snus", "medwakh", "dokha", "marlboro", "iqos", "juul", "heated tobacco"],
  clearAr: ["تبغ", "تبوغ", "سجائر", "سجاير", "سيجارة", "سيجار", "سيكارة", "سكائر", "سجائر إلكترونية", "سيجارة إلكترونية", "فيب", "فيبات", "فيبينج", "فايب", "شيشة", "شيش", "أرجيلة", "اركيلة", "نرجيلة", "نيكوتين", "مدواخ", "مارلبورو"],
  maybe: ["smoking", "smokers?"],
  maybeAr: ["تدخين", "معسل", "مدخنين"],
  safe: ["(?:no|non)[- ]smoking", "smoke[- ]free", "smoking hot", "smoking (?:jackets?|brisket|meat|wood|chips)"],
  safeAr: ["ممنوع التدخين", "خالي من التدخين", "تدخين اللحوم", "دجاج معسل", "تمر معسل", "لحم معسل"],
  soften: ["(?:quit|stop|stopping|quitting|anti|against|give up)[- ](?:smoking|vaping|tobacco|nicotine|cigarettes?|shisha)", "nicotine (?:patch(?:es)?|gum|lozenges?)", "(?:dangers|harms?) of (?:smoking|tobacco|vaping|shisha)", "no tobacco day", "tobacco[- ]free"],
  softenAr: ["إقلاع عن التدخين", "أقلع عن التدخين", "اقلع عن التدخين", "اترك التدخين", "مكافحة التبغ", "مكافحة التدخين", "أضرار التدخين", "أضرار الشيشة", "أضرار السجائر", "لا للتدخين", "لصقات نيكوتين", "علكة نيكوتين"],
};

export const GAMBLING: WordList = {
  clear: ["casinos?", "betting", "bet now", "place (?:your|a) bets?", "sports ?bets?", "sportsbooks?", "bookmakers?", "wagers?", "wagering", "gambl(?:e|es|ing|ers?)", "poker", "roulette", "blackjack", "baccarat", "slot machines?", "(?:online|free|casino) slots", "lotter(?:y|ies)", "lotto", "bet365", "1xbet"],
  clearAr: ["كازينو", "كازينوهات", "كازينوات", "قمار", "مقامرة", "مقامرات", "مراهنة", "مراهنات", "رهانات", "رهان رياضي", "بوكر", "روليت", "بلاك جاك", "يانصيب", "لوتو", "لوتري"],
  maybe: ["jackpots?", "raffle draws?"],
  maybeAr: ["رهان", "جاكبوت"],
  safe: ["lotto (?:sports?|sportswear|shoes|trainers|football|italia)", "poker faces?", "casino royale"],
  safeAr: ["كسب الرهان", "كسبنا الرهان"],
  soften: ["(?:problem|responsible|anti|stop) gambling", "gambling (?:addiction|harm)"],
  softenAr: ["إدمان القمار", "مكافحة القمار", "لا للقمار"],
};

export const PORK: WordList = {
  clear: ["pork", "pork (?:belly|ribs|chops?|sausages?)", "bacon", "prosciutto", "pancetta", "chorizo", "(?:smoked|honey|roast|cooked|sliced|parma|serrano|christmas|glazed) ham", "ham (?:and|&) (?:cheese|eggs?)", "ham sandwich(?:es)?", "suckling pigs?"],
  clearAr: ["خنزير", "خنازير", "لحم خنزير", "لحم الخنزير"],
  maybe: ["ham", "pepperoni", "salami", "lard"],
  maybeAr: ["بيبروني", "ببروني", "بيكون مقدد", "سلامي"],
  safe: ["(?:beef|turkey|veal|chicken|halal|lamb|vegan|plant-based) (?:bacon|ham|pepperoni|salami|chorizo|prosciutto)", "(?:no|without|free of) pork", "pork[- ]free", "non[- ]pork", "west ham(?: united)?"],
  safeAr: ["خالي من لحم الخنزير", "بدون لحم خنزير", "بيبروني بقري", "بيبروني لحم بقري", "ببروني بقري", "سلامي بقري"],
};

export const WEAPONS: WordList = {
  clear: ["guns?", "gun (?:shop|store|sale)s?", "handguns?", "rifles?", "shotguns?", "pistols?", "revolvers?", "firearms?", "ammo", "ammunition", "grenades?", "explosives", "silencers?", "assault weapons?", "weapons?"],
  clearAr: ["أسلحة", "أسلحة نارية", "سلاح ناري", "مسدس", "مسدسات", "بندقية صيد", "بنادق", "بنادق صيد", "ذخيرة", "ذخائر", "متفجرات", "قنابل"],
  maybe: ["airsoft", "paintball", "swords?", "knives"],
  maybeAr: ["سلاح", "سكاكين", "بندقية", "بينت بول"],
  safe: ["(?:glue|massage|heat|nail|spray|staple|caulking|grease|radar|scanner|barcode|foam|cordless|wash|pressure|percussion|tattoo|t-shirt|confetti) guns?", "top gun", "big guns", "gun ?metal", "secret weapons?", "weapons? of choice", "(?:kitchen|chef'?s?|steak|table|butter|bread) knives", "forks? (?:and|&) knives", "knives (?:and|&) forks"],
  safeAr: ["مسدس شمع", "مسدس مساج", "مسدس تدليك", "مسدس رش", "مسدس حراري", "مسدس غراء", "شكل مسدس", "مسدس الشكل", "مسدس الأضلاع", "سلاح سري", "سلاحك السري", "سكاكين مطبخ", "سكاكين المطبخ"],
  soften: ["(?:toy|water|nerf|bubble|gel|airsoft|paintball) guns?", "(?:anti|no|ban|against|illegal) (?:weapons?|guns?)", "gun (?:safety|control)"],
  softenAr: ["مسدس ماء", "مسدسات ماء", "مسدس لعبة", "مسدسات لعبة", "مسدس فقاعات", "مكافحة الأسلحة", "تسليم الأسلحة"],
};

export const DRUGS: WordList = {
  clear: ["cannabis", "marijuana", "hashish", "cocaine", "heroin", "crystal meth", "methamphetamines?", "lsd", "captagon", "magic mushrooms", "opioids?", "(?:buy|smoke|sell|order) weed", "weed (?:delivery|shop|store|for sale|edibles)", "cbd (?:oils?|gummies|creams?|products?|drops|edibles)", "thc", "(?:illegal|recreational|party|hard) drugs"],
  clearAr: ["مخدرات", "حشيشة الكيف", "ماريجوانا", "ماريوانا", "كوكايين", "كوكايين", "هيروين", "كبتاجون", "كبتاغون", "قنب هندي", "زيت القنب", "أفيون"],
  maybe: ["opium", "hemp", "narcotics?", "tramadol", "ecstasy"],
  maybeAr: ["حشيش", "قنب", "ترامادول"],
  safe: ["black opium", "opium (?:perfumes?|eau|for women|by ysl)", "hemp (?:bags?|rope|fabric|clothing|shirts?)"],
  safeAr: ["حشيش صناعي", "حشيش طبيعي", "حشيش أرضيات", "عشب وحشيش", "بلاك أوبيوم"],
  soften: ["(?:no to|say no to|against|anti|stop|fight|combat(?:ing)?|dangers of|free from|quit) (?:illegal )?(?:drugs|narcotics?|cannabis|heroin|cocaine)", "(?:anti[- ])narcotics?", "drug (?:abuse|addiction|awareness|rehab(?:ilitation)?)", "say no to drugs"],
  softenAr: ["مكافحة المخدرات", "لا للمخدرات", "أضرار المخدرات", "خطر المخدرات", "مخاطر المخدرات", "آفة المخدرات", "علاج الإدمان على المخدرات", "إدمان المخدرات", "محاربة المخدرات", "وقاية من المخدرات", "ضد المخدرات"],
};

export const ADULT: WordList = {
  clear: ["porn(?:o|ographic|ography|star)?", "xxx (?:videos?|movies?|films?|rated|show)", "sex (?:shops?|toys?|videos?|chat|cams?|show)", "(?:female|male|vip|independent|dubai|riyadh|doha) escorts?", "escorts? (?:services?|girls?|agency)", "onlyfans", "strip ?clubs?", "striptease", "erotic", "adult (?:videos?|films?|movies?|toys?|entertainment|content|website)"],
  clearAr: ["إباحي", "إباحية", "مواد إباحية", "بورنو", "سكس", "أفلام للكبار فقط", "ألعاب جنسية", "مرافقات"],
  maybe: ["escorts?", "sex"],
  maybeAr: ["جنسي", "جنسية مثيرة"],
  safe: ["ford escort", "police escort", "opposite sex", "same[- ]sex (?:wards?|schools?|classes)"],
  softenAr: ["مكافحة الإباحية", "خطر الإباحية", "أضرار الإباحية"],
};

export const REVEALING: WordList = {
  clear: ["lingerie", "bikinis?", "swimwear", "swimsuits?", "underwear", "bras", "nud(?:e|es|ity|ist)", "sexy", "seductive", "topless"],
  clearAr: ["لانجري", "لانجيري", "لنجري", "لانجيريه", "بيكيني", "بكيني", "ملابس داخلية", "ملابس سباحة", "ملابس السباحة", "مايوه", "مايوهات", "حمالات صدر", "حمالة صدر", "عارية", "عاري", "عاريات"],
  safe: ["nude (?:lipsticks?|lips?|colou?rs?|shades?|heels|palettes?|pink|tones?|make-?up|nails?|beige)", "modest swimwear", "thermal underwear"],
  safeAr: ["عارية عن الصحة", "عار عن الصحة", "عاري القدمين"],
};

export const DATING: WordList = {
  clear: ["dating(?: apps?| sites?)?", "hook ?-?ups?", "find (?:a )?date", "singles near"],
  clearAr: ["تعارف", "مواعدة", "تطبيق تعارف", "تطبيقات تعارف"],
  safe: ["dating (?:back|from)", "carbon dating"],
};

export const POLITICS_RELIGION: WordList = {
  clear: ["elections?", "vote for", "political part(?:y|ies)", "political campaigns?", "campaign rally", "protests?", "religions?", "religious", "church(?:es)?", "temples?", "missionar(?:y|ies)", "sects?", "sectarian(?:ism)?", "gospel", "bible", "qur'?an", "koran"],
  clearAr: ["انتخاب", "انتخابات", "انتخبوا", "مرشح للانتخابات", "حزب", "أحزاب", "حزب سياسي", "مظاهرة", "مظاهرات", "احتجاج", "احتجاجات", "كنيسة", "كنائس", "معبد", "معابد", "تبشير", "طائفي", "طائفية", "مذهبي", "مذهبية", "إنجيل", "قرآن", "دينية", "ديني"],
  safe: ["church'?s (?:texas )?chicken", "vote for your (?:favou?rite|best)", "shoulder season"],
};

export const NATIONAL: WordList = {
  clear: ["(?:uae|emirati|saudi|qatari?|national) flag", "national emblem", "coat of arms", "(?:his|her) (?:royal )?highness", "his majesty", "crown prince", "sheikha?", "the king", "the emir", "ruler of"],
  clearAr: ["علم الإمارات", "علم السعودية", "علم قطر", "علم الدولة", "شعار الدولة", "الشيخ", "الشيخة", "صاحب السمو", "سمو الأمير", "سمو الشيخ", "خادم الحرمين", "ولي العهد", "أمير البلاد", "جلالة الملك"],
  safe: ["sheikh zayed (?:road|rd|street|st|grand mosque|mosque|bridge|festival)", "sheikh mohammed bin (?:rashid|zayed) (?:road|rd|city|blvd|boulevard)", "sheikh (?:khalifa|rashid|hamdan) bin \\w+ (?:road|street|st)", "sheikh (?:rashid|khalifa) (?:road|street|st)", "the king(?:dom| of (?:burgers?|shawarma|pizza|pop|taste))"],
  safeAr: ["شارع الشيخ زايد", "طريق الشيخ زايد", "طريق الشيخ محمد بن زايد", "شارع الشيخ محمد بن زايد", "طريق الشيخ محمد بن راشد", "شارع الشيخ محمد بن راشد", "شارع الشيخ خليفة", "شارع الشيخ راشد", "جامع الشيخ زايد", "مسجد الشيخ زايد"],
};

const ILLNESS = "(?:diabet(?:es|ic)|cancer|high blood pressure|blood pressure|hypertension|cholesterol|asthma|arthritis|depression|anxiety|migraines?|eczema|psoriasis|acne|insomnia|infertility|impotence|erectile dysfunction|hair loss|back pain|joint pain|pain|obesity|heart disease|allerg(?:y|ies)|covid(?:-19)?|flu)";

/** Medicines, and above all prescription ones. */
export const MEDICINE: WordList = {
  clear: ["prescription (?:medicines?|medications?|drugs?|only)", "(?:no|without(?: a)?) prescription(?: needed)?", "antibiotics?", "viagra", "cialis", "ozempic", "wegovy", "mounjaro", "saxenda", "insulin", "medicines?", "medications?", "(?:pain ?killers?)"],
  clearAr: ["دواء", "أدوية", "دواء السكري", "أدوية السكري", "وصفة طبية", "بدون وصفة", "مضاد حيوي", "مضادات حيوية", "فياجرا", "سياليس", "أوزمبك", "أوزيمبك", "مونجارو", "ويجوفي", "إنسولين", "مسكن للألم", "مسكنات"],
  safe: ["laughter is the best medicine", "(?:faculty|college|school) of medicine"],
  safeAr: ["كلية الأدوية"],
};

export const WEIGHT_LOSS: WordList = {
  clear: ["weight[- ]loss", "los(?:e|ing) (?:your |the |that )?(?:extra )?(?:body )?(?:weight|belly fat|belly|fat|inches)(?: fast| quickly)?", "lose (?:up to )?\\d+ ?(?:kgs?|kilos?|pounds?|lbs?)", "slimming(?: (?:pills?|medicines?|teas?|tablets?|injections?))?", "diet pills?", "fat[- ]burn(?:er|ers|ing)", "liposuction", "botox", "(?:dermal|lip) fillers?", "fillers?", "cosmetic surger(?:y|ies)", "plastic surger(?:y|ies)", "nose job", "tummy tuck"],
  clearAr: ["تخسيس", "تنحيف", "حبوب تنحيف", "حبوب تخسيس", "أدوية تنحيف", "أدوية تخسيس", "دواء تنحيف", "إبر تنحيف", "إبر التنحيف", "إنقاص الوزن", "نقص الوزن", "خسارة الوزن", "خسارة وزن", "إنزال الوزن", "اخسر وزنك", "اخسري وزنك", "انقص وزنك", "حرق الدهون", "شفط الدهون", "بوتوكس", "فيلر", "جراحة تجميل", "عمليات تجميل", "عملية تجميل", "تجميل"],
  safe: ["(?:wood|crack|wall) fillers?"],
};

export const HEALTH: WordList = {
  clear: [`(?:cures?|treats?|heals?|treating|curing|reverses?|relieves?) (?:your |all |chronic |severe )*${ILLNESS}`, `(?:medicines?|medications?|treatments?|therapy|cures?|remed(?:y|ies)|supplements?|pills?) for (?:your |chronic )?${ILLNESS}`, "miracle cures?", "cures? (?:for|all)", "clinically proven", "doctor[- ]recommended", "recommended by doctors", "detox", "(?:food |diet(?:ary)? )?supplements?", "clinics?", "hospitals?", "medical cent(?:re|er)s?", "dental", "dentists?", "pharmac(?:y|ies)", "hair transplants?", "laser hair removal", "ivf", "vaccin(?:e|es|ation)s?", "(?:boosts?|strengthens?) (?:your )?immun(?:e|ity)(?: system)?"],
  clearAr: ["علاج", "علاجات", "يعالج", "تعالج", "نعالج", "شفاء من", "عيادة", "عيادات", "مستشفى", "مستشفيات", "مركز طبي", "مجمع طبي", "طبيب", "أطباء", "طبيب أسنان", "أسنان", "صيدلية", "صيدليات", "مكملات غذائية", "مكمل غذائي", "ديتوكس", "زراعة الشعر", "زراعة شعر", "إزالة الشعر بالليزر", "يقوي المناعة", "تقوية المناعة", "لقاح", "تطعيم"],
  safe: ["pet supplements?", "fashion clinic", "blood donation"],
  safeAr: ["معجون أسنان", "فرشاة أسنان", "فرشاة الأسنان", "معجون الأسنان"],
};

export const CRYPTO: WordList = {
  clear: ["crypto(?: ?currenc(?:y|ies))?", "crypto\\w*", "bitcoins?", "ethereum", "token sale", "ico", "nfts?", "forex", "trading (?:signals|platform|app|account)", "guaranteed (?:returns?|profits?)", "day trading"],
  clearAr: ["عملات رقمية", "عملة رقمية", "عملات مشفرة", "عملة مشفرة", "كريبتو", "بيتكوين", "بتكوين", "فوركس", "تداول العملات", "تداول", "توصيات تداول", "أرباح مضمونة", "عوائد مضمونة", "ربح مضمون"],
};

export const FINANCE: WordList = {
  clear: ["(?:personal |car |home |business |instant |quick )?loans?", "credit cards?", "mortgages?", "insurance", "investments?", "invest (?:now|today|in (?:gold|property|stocks?|shares|real estate|funds?|bonds?))", "investing", "\\d+(?:\\.\\d+)? ?% (?:annual |guaranteed |monthly )?(?:returns?|roi|profit|interest)", "invest(?:ment)? returns?", "stock market", "mutual funds?", "savings accounts?", "interest rates?", "buy now,? pay later"],
  clearAr: ["قرض", "قروض", "تمويل", "تمويل شخصي", "تمويل عقاري", "بطاقة ائتمان", "بطاقات ائتمان", "بطاقة ائتمانية", "رهن عقاري", "تأمين", "استثمار", "استثمارات", "استثمر", "استثمروا", "عائد استثماري", "عوائد", "أسهم", "صندوق استثماري", "صناديق استثمارية", "اشتر الآن وادفع لاحقا"],
  safe: ["invest in yourself", "no credit cards? (?:needed|required)"],
};

export const REAL_ESTATE: WordList = {
  clear: ["real estate", "propert(?:y|ies) (?:for|in|investments?|launch|developers?|management|show)", "off[- ]plan", "freehold", "(?:\\d[- ]?(?:bed(?:room)?|br) )?(?:apartments?|villas?|townhouses?|penthouses?|studios?|flats?|plots?|offices?|land) (?:for (?:sale|rent)|from (?:aed|sar|qar)|starting|now selling|available)", "(?:luxury|new|waterfront|beachfront|branded|sea[- ]view) (?:apartments?|villas?|townhouses?|residences?|penthouses?)", "apartments?", "townhouses?", "penthouses?", "villas?"],
  clearAr: ["عقار", "عقارات", "عقاري", "عقارية", "شقة", "شقق", "شقق للبيع", "فلل", "فيلا", "فيلات", "تاون هاوس", "بنتهاوس", "تملك حر", "على الخارطة", "وحدات سكنية", "مشروع سكني", "أراضي للبيع", "أرض للبيع"],
  safe: ["aston villas?", "hotel apartments?", "serviced apartments?"],
  safeAr: ["شقق فندقية", "تمويل عقاري", "رهن عقاري", "أستون فيلا"],
};

export const COMPETITIONS: WordList = {
  clear: ["win (?:a|an|the|your|big|prizes?|cash|up to|one of|free|aed|sar|qar|\\d[\\d,]*)", "chance to win", "prize draws?", "raffles?(?: draws?)?", "(?:lucky|grand|daily|weekly) draws?", "competitions?", "contests?", "giveaways?", "sweepstakes?", "scratch (?:and|&) win"],
  clearAr: ["اربح", "اربحوا", "فرصة للفوز", "فرصة الفوز", "فز", "مسابقة", "مسابقات", "سحب على", "سحوبات", "سحب يومي", "سحب أسبوعي", "جوائز", "جائزة كبرى", "امسح واربح"],
  safe: ["(?:no|without) competition", "win (?:the|your) (?:day|heart|hearts)"],
};

export const PROMOTIONS: WordList = {
  clear: ["\\d+ ?% off", "up to \\d+ ?%", "sales?", "discounts?", "discounted", "offers?", "special deals?", "buy (?:one|1|2|two) get (?:one|1|2|two)(?: free)?", "bogo", "free gifts?", "clearance", "cash ?back"],
  clearAr: ["خصم", "خصومات", "تخفيض", "تخفيضات", "تنزيلات", "عرض", "عروض", "اشتر واحدة واحصل", "هدية مجانية", "تصفية", "كاش باك"],
  safe: ["for sale", "on sale (?:now|from)", "after[- ]sales?", "sales? (?:executives?|managers?|team|jobs?|representatives?|cent(?:re|er)|office)", "pre-?owned sales?"],
  safeAr: ["أوقات العرض", "عرض الأزياء", "شاشة عرض", "شاشات عرض"],
};

export const CHARITY: WordList = {
  clear: ["donat(?:e|es|ing|ions?)", "charit(?:y|ies|able)", "fund ?-?rais(?:er|ers|ing)", "zakat", "sadaqah?", "sponsor an orphan", "relief appeal"],
  clearAr: ["تبرع", "تبرعات", "تبرعوا", "تبرعك", "تبرعكم", "زكاة", "زكاتك", "صدقة", "صدقات", "صدقتك", "خيرية", "عمل خيري", "جمعية خيرية", "كفالة يتيم", "كفالة الأيتام", "إغاثة", "وقف خيري", "حملة إغاثة"],
  safe: ["blood donations?", "donate blood", "blood donors?"],
  safeAr: ["تبرع بالدم", "تبرعوا بالدم", "حملة التبرع بالدم"],
};

export const ENERGY_DRINKS: WordList = {
  clear: ["energy drinks?", "red ?bull", "monster energy", "caffeine boost", "xxl energy", "power horse", "prime energy"],
  clearAr: ["مشروب طاقة", "مشروبات طاقة", "مشروبات الطاقة", "مشروب الطاقة", "ريد بول", "ردبول"],
};

export const FAST_FOOD: WordList = {
  clear: ["(?:cheese)?burgers?", "hamburgers?", "fries", "fried chicken", "nuggets", "pizzas?", "donuts?", "doughnuts?", "milk ?shakes?", "soda", "soft drinks?", "cola", "cand(?:y|ies)", "sweets", "chocolate bars?", "fast food"],
  clearAr: ["برجر", "برغر", "همبرجر", "بيتزا", "بطاطس مقلية", "دجاج مقلي", "ناجتس", "دونات", "ميلك شيك", "كولا", "بيبسي", "مشروبات غازية", "وجبات سريعة", "حلويات", "سكاكر"],
  safe: ["baking soda", "caustic soda"],
};

/** Claims a reviewer asks proof for. */
export const SUPERLATIVES: WordList = {
  clear: ["best", "no\\.? ?1", "number one", "#1", "cheapest", "lowest prices?", "guaranteed", "world'?s first", "100 ?%"],
  clearAr: ["الأفضل", "أفضل", "الأول في", "الأولى في", "رقم واحد", "رقم 1", "الأرخص", "أرخص", "مضمون 100", "100 ?%"],
  safe: ["best (?:wishes|friends?|before)", "100 ?% (?:cotton|linen|wool|silk|leather|natural|organic|halal|electric|arabica|juice|beef|recycled|online)", "all the best"],
  safeAr: ["100 ?% (?:قطن|طبيعي|حلال|جلد|حرير|صوف)"],
};

export const COMPARISONS: WordList = {
  clear: ["better than", "unlike other(?:s| brands)?", "compared to", "cheaper than", "versus (?:other|the competition|competitors?)"],
  clearAr: ["أفضل من", "أرخص من", "مقارنة مع المنافسين", "على عكس الآخرين"],
  safe: ["better than ever", "better than before"],
  safeAr: ["أفضل من قبل", "أفضل من أي وقت"],
};

export const PRICES: WordList = {
  clear: ["(?:aed|sar|qar|dhs?|dirhams?|riyals?)", "(?:aed|sar|qar|dhs?) ?\\d[\\d,.]*", "\\d[\\d,.]* ?(?:aed|sar|qar|dhs?|dirhams?|riyals?)"],
  clearAr: ["درهم", "دراهم", "ريال", "ريالات"],
};

export const FOOD: WordList = {
  clear: ["food", "eat", "drinks?", "burgers?", "coffees?", "juices?", "snacks?", "meals?", "lunch", "breakfast", "restaurants?", "pizzas?", "caf[eé]s?"],
  clearAr: ["طعام", "مشروب", "مشروبات", "قهوة", "وجبة", "وجبات", "مطعم", "مطاعم", "غداء", "فطور", "عصير", "برجر", "بيتزا"],
};
