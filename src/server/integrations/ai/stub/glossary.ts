/**
 * Small Finnish glossary for the simulated writer: the invented demo products and account triggers,
 * plus the fixed vocabulary of the templates. Anything not listed is restructured around, never
 * quoted in English inside a Finnish draft.
 */
import { mandateDrivers } from "../../../drivers/presets/eu-einvoicing";

/** English product sentence -> Finnish. Keys are lower-cased and without the final full stop. */
const PRODUCT_FI: Record<string, string> = {
  "one connection for sending and receiving structured e-invoices across every country you operate in": "yksi yhteys rakenteisten verkkolaskujen lähettämiseen ja vastaanottamiseen kaikissa maissa, joissa toimitte",
  "real-time vat and tax code determination at the point of transaction, with an audit trail": "arvonlisäveron ja verokoodien määritys reaaliajassa jo tapahtuman hetkellä, tarkastusjäljen kanssa",
  "automated vat returns, ec sales lists and saf-t style reporting from your ledger data": "automaattiset arvonlisäveroilmoitukset, yhteisömyyntilistat ja SAF-T-tyyppinen raportointi pääkirjan tiedoista",
  "certified peppol access point for sending and receiving invoices and orders, hosted in the eu": "sertifioitu Peppol-yhteyspiste laskujen ja tilausten lähettämiseen ja vastaanottamiseen, isännöitynä EU:ssa",
  "a readiness assessment and phased delivery plan for upcoming e-invoicing mandates, country by country": "valmiusarvio ja vaiheistettu toteutussuunnitelma tuleviin verkkolaskuvelvoitteisiin, maa kerrallaan",
  "typical go-live for a new country in 6 to 8 weeks": "uuden maan käyttöönotto onnistuu tyypillisesti 6-8 viikossa",
  "reduces manual invoice handling by 60-80% in pilot groups": "pilottikonsernit ovat vähentäneet laskujen käsityötä 60-80 prosenttia",
  "one contract covers all connected countries": "yksi sopimus kattaa kaikki liitetyt maat",
  "rule updates delivered within days of legislative change": "sääntöpäivitykset toimitetaan päivissä lakimuutoksesta",
  "full decision log per invoice line": "täydellinen päätöshistoria jokaiselta laskurivilta",
  "return preparation time cut from days to hours": "ilmoitusten valmisteluaika lyhenee päivistä tunteihin",
  "reconciliation checks run before submission": "täsmäytystarkistukset ajetaan ennen lähettämistä",
  "onboarding in under two weeks": "käyttöönotto alle kahdessa viikossa",
  "99.9% monthly availability over the past year": "käytettävyys oli viime vuonna kuukausittain 99,9 prosenttia",
  "country-by-country readiness score in four weeks": "maakohtainen valmiusarvio neljässä viikossa",
  "includes erp gap analysis and cutover checklist": "mukana ERP-puutteiden kartoitus ja käyttöönottolista",
};
const norm = (s: string) => s.toLowerCase().replace(/[.\s]+$/, "").trim();

/** Finnish text for a product sentence, or null when unknown (the writer then drops it). */
export const productFi = (s: string): string | null => PRODUCT_FI[norm(s)] ?? null;

/** Account triggers (invented demo ones): English title -> Finnish sentence about "yhtiönne". */
const TRIGGER_FI: Record<string, string> = {
  "new cfo appointed": "Yhtiönne on hiljattain nimittänyt uuden talousjohtajan",
  "new head of shared services": "Yhtiönne on hiljattain nimittänyt uuden talouspalveluiden johtajan",
  "announced a growth investment": "Yhtiönne on ilmoittanut kasvuinvestoinnista",
  "opened a new distribution centre": "Yhtiönne on avannut uuden jakelukeskuksen",
  "announced an erp renewal programme": "Yhtiönne on käynnistänyt ERP-uudistusohjelman",
};
export const triggerFi = (name: string): string | null => TRIGGER_FI[norm(name)] ?? null;

/** The same triggers in English, as a sentence about the account. */
const TRIGGER_EN: Record<string, string> = {
  "new cfo appointed": "{acc} has recently appointed a new CFO",
  "new head of shared services": "{acc} has recently appointed a new head of shared services",
  "announced a growth investment": "{acc} has announced a growth investment",
  "opened a new distribution centre": "{acc} has opened a new distribution centre",
  "announced an erp renewal programme": "{acc} has launched an ERP renewal programme",
};
export const triggerEn = (name: string, acc: string): string | null => TRIGGER_EN[norm(name)]?.replace("{acc}", acc) ?? null;

let driverIndex: Map<string, { nameFi: string; descriptionFi: string | null }> | null = null;
/** Finnish name of a business driver from the preset data; null for user-made drivers. */
export function driverFi(name: string): string | null {
  if (!driverIndex) {
    driverIndex = new Map();
    for (const d of mandateDrivers()) if (d.nameFi) driverIndex.set(d.name.toLowerCase(), { nameFi: d.nameFi, descriptionFi: d.descriptionFi ?? null });
  }
  return driverIndex.get(name.trim().toLowerCase())?.nameFi ?? null;
}

/** Words that may appear in Finnish drafts although they are not Finnish: acronyms and product names. */
export const FI_ALLOWED = new Set(
  [
    "erp", "ap", "vat", "sap", "ifs", "visma", "peppol", "ksef", "vida", "sdi", "erac", "oy", "oyj", "ab", "gmbh", "as", "sia", "uab", "ltd", "inc", "sp", "zoo",
    "hub", "engine", "suite", "access", "point", "compliance", "pack", "e-factura", "mydata", "verifactu", "crea", "y", "crece", "s", "hana", "ecc", "dynamics", "oracle",
    "fusion", "infor", "m3", "nova", "microsoft", "eu", "pdf", "q1", "q2", "q3", "q4", "cfo", "saf", "t", "ec", "e", "invoicing", "tax", "determination", "reporting",
  ],
);
