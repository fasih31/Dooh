import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { legalDetails, missingLegalSettings, supportEmail } from "../legal-details";

const web = path.resolve(process.cwd(), "../orkiva-vision");
const read = (file: string) => readFileSync(path.join(web, file), "utf8");
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full) : /\.(tsx?|json|html|txt|xml|md)$/.test(name) ? [full] : [];
  });
}

test("the notice's controller and hosting details come from settings, and are null until set", () => {
  assert.deepEqual(legalDetails({}), {
    controller: { legalName: null, address: null, privacyEmail: null },
    company: { licence: null, vatNumber: null, phone: null, supportEmail: null }, hostingLocation: null,
  });
  assert.deepEqual(missingLegalSettings({}), ["CONTROLLER_LEGAL_NAME", "CONTROLLER_ADDRESS", "PRIVACY_CONTACT_EMAIL", "COMPANY_LICENCE", "SUPPORT_EMAIL", "DATA_HOSTING_LOCATION"]);
  const details = legalDetails({
    CONTROLLER_LEGAL_NAME: "  Example Holdings FZ-LLC ", CONTROLLER_ADDRESS: "Office 1, Example Tower\nDubai",
    PRIVACY_CONTACT_EMAIL: "Privacy@Example.com", DATA_HOSTING_LOCATION: "Example City, Example Country", DATA_HOSTING_LOCATION_AR: "مدينة المثال",
  });
  assert.deepEqual(details.controller.legalName, { en: "Example Holdings FZ-LLC", ar: "Example Holdings FZ-LLC" }, "without an Arabic setting the Arabic notice shows the English value");
  assert.equal(details.controller.address?.en, "Office 1, Example Tower Dubai");
  assert.equal(details.controller.privacyEmail, "privacy@example.com");
  assert.deepEqual(details.hostingLocation, { en: "Example City, Example Country", ar: "مدينة المثال" });
  assert.equal(legalDetails({ PRIVACY_CONTACT_EMAIL: "not an address" }).controller.privacyEmail, null);
  assert.equal(legalDetails({ DATA_HOSTING_LOCATION: "   " }).hostingLocation, null, "a blank setting counts as unset");
  assert.deepEqual(missingLegalSettings({ DATA_HOSTING_LOCATION: "x", CONTROLLER_LEGAL_NAME: "y", CONTROLLER_ADDRESS: "z", PRIVACY_CONTACT_EMAIL: "p@example.com", COMPANY_LICENCE: "l", SUPPORT_EMAIL: "s@example.com" }), []);
});

test("the company block takes only well-formed settings, each one optional", () => {
  const { company } = legalDetails({
    COMPANY_LICENCE: "Trade licence 123456", COMPANY_LICENCE_AR: "رخصة تجارية 123456", COMPANY_VAT_NUMBER: " 100123456700003 ",
    COMPANY_PHONE: "+971 4 000 0000", SUPPORT_EMAIL: "Help@Example.com",
  });
  assert.deepEqual(company, { licence: { en: "Trade licence 123456", ar: "رخصة تجارية 123456" }, vatNumber: "100123456700003", phone: "+971 4 000 0000", supportEmail: "help@example.com" });
  assert.equal(legalDetails({ COMPANY_PHONE: "call us" }).company.phone, null);
  assert.equal(supportEmail({ SUPPORT_EMAIL: "help" }), null);
  assert.equal(legalDetails({ CONTROLLER_LEGAL_NAME: "<company-legal-name>" }).controller.legalName, null, "a template line that was never filled in is not shown");
});

test("the Privacy Notice shows the configured values or a link to ask, never a setting's name or a fixed location", () => {
  const pages = read("src/pages/site-pages.tsx");
  const notice = pages.slice(pages.indexOf("function PrivacyPage()"), pages.indexOf("function DisclosurePage()"));
  for (const value of ["controller.legalName", "controller.address", "controller.privacyEmail", "hostingLocation"])
    assert.ok(notice.includes(value), `the notice shows ${value}`);
  assert.match(notice, /useLegalDetails\(\)/);
  assert.doesNotMatch(notice, /Frankfurt|Germany|Central US|Azure/i, "no hosting place is written into the notice");
  assert.doesNotMatch(notice, /It is run by ORKIVA/, "the controller is not written into the notice");
  const shared = read("src/components/legal-details.tsx");
  assert.match(shared, /t\("Ask us for this detail"\)/);
  assert.match(shared, /\/api\/public\/legal-details/);
  const arabic = JSON.parse(read("src/lib/site-ar.json")) as Record<string, string>;
  assert.ok(arabic["Ask us for this detail"], "the fallback has Arabic wording");
  for (const file of filesUnder(path.join(web, "src"))) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /Frankfurt|فرانكفورت|Central US/i, `no fixed hosting place in ${path.relative(web, file)}`);
    assert.doesNotMatch(text, /To be completed|CONTROLLER_LEGAL_NAME/, `no placeholder in ${path.relative(web, file)}`);
  }
});

test("the government pages say the platform is private and not endorsed by any authority", () => {
  const pages = read("src/pages/site-pages.tsx");
  const government = pages.slice(pages.indexOf("const PITCH"), pages.indexOf("export function SitePageContent"));
  const line = "ORKIVA VISION is a private platform. It is not affiliated with or endorsed by any government body.";
  assert.ok(read("src/components/legal-details.tsx").includes(line));
  assert.ok(government.includes("<NotGovernment"), "both government pages show it");
  assert.ok(read("src/pages/premium-public.tsx").includes("<NotGovernment"), "the footer shows it");
  assert.ok(government.includes("Until an authority takes part, ORKIVA's own team reviews ads."));
  const arabic = JSON.parse(read("src/lib/site-ar.json")) as Record<string, string>;
  assert.ok(arabic[line]);
  for (const text of [government, read("src/lib/public-seo.json")]) assert.doesNotMatch(text, /Vision 2030|digital government agenda|How (UAE|Saudi) authorities check/);
});

test("the website makes no claim to meet a cybersecurity standard or certification, in English or Arabic", () => {
  const claims = [
    /Essential Cybersecurity Controls/i, /\bNCA\s+ECC\b/i, /\bISO(\/IEC)?\s*2700[12]\b/i, /\bSOC\s*2\b/i,
    /Information Assurance (standards|Regulation|rules)/i, /Cyber Security Council/i, /\bNIA\b/, /\bNESA\b/,
    /الضوابط الأساسية للأمن السيبراني/, /الهيئة الوطنية للأمن السيبراني/, /ضمان (أمن )?المعلومات/, /مجلس الأمن السيبراني/, /مبني وفق/,
  ];
  const files = [...filesUnder(path.join(web, "src")), ...filesUnder(path.join(web, "public")), path.join(web, "index.html")];
  assert.ok(files.length > 50);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const claim of claims) assert.doesNotMatch(text, claim, `${path.relative(web, file)} makes a standards claim (${claim})`);
  }
});
