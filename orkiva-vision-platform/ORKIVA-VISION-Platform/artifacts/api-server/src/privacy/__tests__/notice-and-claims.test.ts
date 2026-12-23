import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { legalDetails, missingLegalSettings } from "../legal-details";

const web = path.resolve(process.cwd(), "../orkiva-vision");
const read = (file: string) => readFileSync(path.join(web, file), "utf8");
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full) : /\.(tsx?|json|html|txt|xml|md)$/.test(name) ? [full] : [];
  });
}

test("the notice's controller and hosting details come from settings, and are null until set", () => {
  assert.deepEqual(legalDetails({}), { controller: { legalName: null, address: null, privacyEmail: null }, hostingLocation: null });
  assert.deepEqual(missingLegalSettings({}), ["CONTROLLER_LEGAL_NAME", "CONTROLLER_ADDRESS", "PRIVACY_CONTACT_EMAIL", "DATA_HOSTING_LOCATION"]);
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
  assert.deepEqual(missingLegalSettings({ DATA_HOSTING_LOCATION: "x", CONTROLLER_LEGAL_NAME: "y", CONTROLLER_ADDRESS: "z", PRIVACY_CONTACT_EMAIL: "p@example.com" }), []);
});

test("the Privacy Notice shows the configured values or a visible marker, never a fixed location or controller", () => {
  const pages = read("src/pages/site-pages.tsx");
  const notice = pages.slice(pages.indexOf("function PrivacyPage()"), pages.indexOf("function DisclosurePage()"));
  for (const setting of ["CONTROLLER_LEGAL_NAME", "CONTROLLER_ADDRESS", "PRIVACY_CONTACT_EMAIL", "DATA_HOSTING_LOCATION"])
    assert.match(notice, new RegExp(`setting="${setting}"`), `the notice shows ${setting}`);
  assert.match(notice, /useLegalDetails\(\)/);
  assert.doesNotMatch(notice, /Frankfurt|Germany|Central US|Azure/i, "no hosting place is written into the notice");
  assert.doesNotMatch(notice, /It is run by ORKIVA/, "the controller is not written into the notice");
  const marker = read("src/components/legal-details.tsx");
  assert.match(marker, /t\("To be completed"\)/);
  assert.match(marker, /\{\{\$\{setting\}\}\}/, "the marker names the setting to fill in");
  assert.match(marker, /\/api\/public\/legal-details/);
  const arabic = JSON.parse(read("src/lib/site-ar.json")) as Record<string, string>;
  assert.ok(arabic["To be completed"], "the marker has Arabic wording");
  for (const file of filesUnder(path.join(web, "src")))
    assert.doesNotMatch(readFileSync(file, "utf8"), /Frankfurt|فرانكفورت|Central US/i, `no fixed hosting place in ${path.relative(web, file)}`);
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
