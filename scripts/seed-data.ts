/**
 * Deterministic fake data for GTMx. Pure: no DB access. All companies, people,
 * domains (.example) and emails are invented.
 */
import { faker } from "@faker-js/faker";
import type * as S from "../src/server/db/schema";
import { makeClaim } from "../src/server/integrations/ai/stub/facts";

type Ins<T extends { $inferInsert: unknown }> = T["$inferInsert"];

export type SeedOpts = { accounts: number; now: Date; seed?: number };

const DAY = 86_400_000;

// ---------- helpers ----------
const pick = <T>(arr: readonly T[]): T => faker.helpers.arrayElement(arr as T[]);
const chance = (p: number) => faker.number.float({ min: 0, max: 1 }) < p;
const int = (min: number, max: number) => faker.number.int({ min, max });
const wpick = <T>(items: [T, number][]): T =>
  faker.helpers.weightedArrayElement(items.map(([value, weight]) => ({ value, weight })));
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[äå]/g, "a")
    .replace(/ö/g, "o")
    .replace(/é/g, "e")
    .replace(/[^a-z0-9]/g, "");
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

// ---------- vocab ----------
const STEMS = [
  "Kuusi", "Pohja", "Rauta", "Vesi", "Kallio", "Lumi", "Tähti", "Metsä", "Koivu", "Järvi", "Aalto", "Salmi",
  "Harju", "Niemi", "Kataja", "Vaara", "Laakso", "Saari", "Tuuli", "Kivi", "Selkä", "Ranta", "Mänty", "Honka",
  "Pilvi", "Revontuli", "Kaarna", "Lehto", "Suvanto", "Kultala", "Hopea", "Aurora", "Joki", "Peura", "Karhu",
  "Kotka", "Susi", "Hirvi", "Ahma", "Naava", "Tammi", "Pihlaja", "Vuori", "Kehrä", "Arkki", "Taiga", "Norja",
  "Polar", "Sisu", "Havu",
];
const SECTORS: { word: string; industry: string }[] = [
  { word: "Logistiikka", industry: "Logistics" },
  { word: "Kuljetus", industry: "Logistics" },
  { word: "Energia", industry: "Energy" },
  { word: "Voima", industry: "Energy" },
  { word: "Rakennus", industry: "Construction" },
  { word: "Talo", industry: "Construction" },
  { word: "Teollisuus", industry: "Manufacturing" },
  { word: "Metalli", industry: "Manufacturing" },
  { word: "Kone", industry: "Manufacturing" },
  { word: "Kauppa", industry: "Retail" },
  { word: "Market", industry: "Retail" },
  { word: "Rahoitus", industry: "Financial services" },
  { word: "Vakuutus", industry: "Financial services" },
  { word: "Terveys", industry: "Healthcare" },
  { word: "Hoiva", industry: "Healthcare" },
  { word: "Kunta", industry: "Public sector" },
  { word: "Palvelu", industry: "Public sector" },
  { word: "Digital", industry: "Technology" },
  { word: "Systems", industry: "Technology" },
  { word: "Ruoka", industry: "Food and beverage" },
  { word: "Juoma", industry: "Food and beverage" },
  { word: "Paperi", industry: "Forestry and paper" },
  { word: "Metsä", industry: "Forestry and paper" },
  { word: "Konsultointi", industry: "Professional services" },
  { word: "Partners", industry: "Professional services" },
  { word: "Group", industry: "" },
];
const INDUSTRY_WEIGHTS: Record<string, number> = {
  Manufacturing: 5, Retail: 3, Logistics: 3, Energy: 2, Construction: 3, "Financial services": 2, Healthcare: 2,
  "Public sector": 1, Technology: 3, "Food and beverage": 2, "Forestry and paper": 1.5, "Professional services": 2,
};
const INDUSTRIES = Object.keys(INDUSTRY_WEIGHTS);

const FIRST = [
  "Mikko", "Anna", "Jussi", "Päivi", "Sanna", "Jukka", "Tiina", "Antti", "Riikka", "Ville", "Hanna", "Juha", "Satu",
  "Pekka", "Minna", "Timo", "Leena", "Heikki", "Elina", "Matti", "Kaisa", "Tuomas", "Johanna", "Janne", "Laura",
  "Sami", "Marika", "Petri", "Outi", "Lauri", "Katja", "Olli", "Maria", "Markku", "Heidi", "Tommi", "Susanna",
];
const LAST = [
  "Virtanen", "Korhonen", "Mäkinen", "Nieminen", "Mäkelä", "Hämäläinen", "Laine", "Heikkinen", "Koskinen", "Järvinen",
  "Lehtonen", "Lehtinen", "Saarinen", "Salminen", "Heinonen", "Niemi", "Heikkilä", "Kinnunen", "Salonen", "Turunen",
  "Räsänen", "Ahonen", "Laitinen", "Tuominen", "Rantanen", "Karjalainen", "Jokinen", "Hakala", "Immonen", "Leinonen",
];

const ROLES: { title: string; function: string; seniority: Ins<typeof S.contacts>["seniority"]; w: number }[] = [
  { title: "CFO", function: "Finance", seniority: "c_level", w: 3 },
  { title: "Talousjohtaja", function: "Finance", seniority: "c_level", w: 3 },
  { title: "Head of Finance", function: "Finance", seniority: "head", w: 3 },
  { title: "Financial Controller", function: "Finance", seniority: "manager", w: 4 },
  { title: "Accounts Payable Manager", function: "Finance", seniority: "manager", w: 4 },
  { title: "Head of Tax", function: "Tax", seniority: "head", w: 2 },
  { title: "Tax Manager", function: "Tax", seniority: "manager", w: 3 },
  { title: "CIO", function: "IT", seniority: "c_level", w: 2 },
  { title: "IT Director", function: "IT", seniority: "director", w: 2 },
  { title: "ERP Manager", function: "IT", seniority: "manager", w: 3 },
  { title: "Procurement Director", function: "Procurement", seniority: "director", w: 2 },
  { title: "Shared Service Center Manager", function: "Finance", seniority: "manager", w: 2 },
];

const COUNTRY_MAP: Record<string, { suffix: string; w: number }> = {
  SE: { suffix: "AB", w: 6 }, NO: { suffix: "AS", w: 3 }, DK: { suffix: "A/S", w: 3 }, EE: { suffix: "OÜ", w: 6 },
  DE: { suffix: "GmbH", w: 9 }, PL: { suffix: "Sp. z o.o.", w: 6 }, FR: { suffix: "SAS", w: 2 }, BE: { suffix: "NV", w: 1.5 },
  NL: { suffix: "B.V.", w: 2 }, ES: { suffix: "S.L.", w: 1 }, IT: { suffix: "S.r.l.", w: 1 }, HR: { suffix: "d.o.o.", w: 1 },
  GR: { suffix: "S.A.", w: 0.5 }, LV: { suffix: "SIA", w: 1.5 }, LT: { suffix: "UAB", w: 1.5 }, GB: { suffix: "Ltd", w: 2 },
  US: { suffix: "Inc.", w: 2 },
};
/** Countries with a near e-invoicing deadline in the preset: drive the demo driver score and copy. */
const DRIVER_COUNTRIES = new Set(["DE", "FR", "PL", "BE", "HR", "LV"]);

// ---------- product / trigger / voice content ----------
const PRODUCTS: Omit<Ins<typeof S.products>, "id">[] = [
  {
    name: "E-Invoicing Hub",
    oneLiner: "One connection for sending and receiving structured e-invoices across every country you operate in.",
    whoItFits: "Groups with subsidiaries in several EU markets and an ERP landscape that is not uniform.",
    triggers: ["New national e-invoicing mandate in a subsidiary country", "ERP migration", "Shared service centre consolidation"],
    proofPoints: ["Typical go-live for a new country in 6 to 8 weeks", "Reduces manual invoice handling by 60-80% in pilot groups", "One contract covers all connected countries"],
    objections: [
      { objection: "We already have a Peppol provider", answer: "Peppol is one network. The Hub adds the national formats and clearance flows Peppol does not cover, and can sit alongside your existing access point." },
      { objection: "Our ERP vendor says they will handle it", answer: "ERP vendors usually cover the largest markets first. We fill the gaps for the countries you operate in and keep one reporting view." },
    ],
    countries: ["FI", "SE", "DE", "PL", "FR", "BE", "HR", "LV", "EE"],
    pricingNotes: "Annual platform fee plus volume tiers per document.",
  },
  {
    name: "Tax Determination Engine",
    oneLiner: "Real-time VAT and tax code determination at the point of transaction, with an audit trail.",
    whoItFits: "Finance and tax teams with cross-border sales or complex mixed supply.",
    triggers: ["VAT audit findings", "Expansion into new markets", "ViDA preparations"],
    proofPoints: ["Rule updates delivered within days of legislative change", "Full decision log per invoice line"],
    objections: [{ objection: "Our ERP already determines tax", answer: "Built-in determination is generally static tables. The Engine keeps rules current and logs why each code was chosen." }],
    countries: ["FI", "SE", "DE", "PL", "NL"],
    pricingNotes: "Per-entity subscription.",
  },
  {
    name: "VAT Reporting Suite",
    oneLiner: "Automated VAT returns, EC sales lists and SAF-T style reporting from your ledger data.",
    whoItFits: "Tax teams still compiling returns in spreadsheets across multiple entities.",
    triggers: ["New periodic reporting requirements", "Tax team headcount pressure"],
    proofPoints: ["Return preparation time cut from days to hours", "Reconciliation checks run before submission"],
    objections: [{ objection: "We have an in-house tax technology team", answer: "Most teams keep ownership of rules. The Suite removes the maintenance of filing formats, which change every year." }],
    countries: ["FI", "SE", "NO", "DK", "PL", "DE"],
    pricingNotes: "Priced per filing entity.",
  },
  {
    name: "Peppol Access Point",
    oneLiner: "Certified Peppol access point for sending and receiving invoices and orders, hosted in the EU.",
    whoItFits: "Companies that need Peppol connectivity quickly, including public sector suppliers.",
    triggers: ["Public sector customer requires Peppol", "Retiring a legacy EDI VAN"],
    proofPoints: ["Onboarding in under two weeks", "99.9% monthly availability over the past year"],
    objections: [{ objection: "Peppol volumes are small for us", answer: "Pricing starts with a low entry tier, and the same connection scales when customers start asking for it." }],
    countries: ["FI", "SE", "NO", "DK", "BE", "NL", "DE"],
    pricingNotes: "Low fixed fee plus per-document pricing.",
  },
  {
    name: "Mandate Compliance Pack",
    oneLiner: "A readiness assessment and phased delivery plan for upcoming e-invoicing mandates, country by country.",
    whoItFits: "Groups with subsidiaries in countries where a mandate takes effect within 24 months.",
    triggers: ["Mandate date announced", "Subsidiary reports a compliance gap"],
    proofPoints: ["Country-by-country readiness score in four weeks", "Includes ERP gap analysis and cutover checklist"],
    objections: [{ objection: "We will deal with it closer to the date", answer: "Lead times for ERP changes and testing are typically 9 to 12 months. A short assessment now avoids a rushed rollout." }],
    countries: ["DE", "FR", "PL", "BE", "HR", "LV"],
    pricingNotes: "Fixed-fee assessment, credited against implementation.",
  },
];

// Country-wide deadlines now come from the "EU e-invoicing mandates" business-driver preset
// (src/server/drivers/presets), installed by scripts/seed.ts. Account triggers below are invented.
const ACCOUNT_TRIGGERS: { type: "news" | "job_change" | "funding"; title: string }[] = [
  { type: "job_change", title: "New CFO appointed" },
  { type: "job_change", title: "New head of shared services" },
  { type: "funding", title: "Announced a growth investment" },
  { type: "news", title: "Opened a new distribution centre" },
  { type: "news", title: "Announced an ERP renewal programme" },
];

// ---------- interaction templates ----------
type Tpl = { subject: string; body: string };
const OUT_EN: Tpl[] = [
  { subject: "E-invoicing mandate in {country}: what it means for {account}", body: "Hi {first},\n\nThe {country} e-invoicing mandate takes effect on {date}, and {account} has a subsidiary there. We help groups like yours go live on time without touching the ERP core.\n\nWould a 20-minute call next week make sense?\n\nBest,\nHugo" },
  { subject: "Peppol connectivity for {account}", body: "Hi {first},\n\nMore public and private buyers are asking suppliers for Peppol invoices. We can have an access point running for you in about two weeks.\n\nHappy to share how others in {industry} approached it.\n\nBest,\nHugo" },
  { subject: "Accounts payable automation at {account}", body: "Hi {first},\n\nMost finance teams we speak to spend a large share of AP time on keying and exceptions. Structured e-invoices remove most of that.\n\nIs this on your roadmap for next year?\n\nBest,\nHugo" },
  { subject: "Following up: e-invoicing readiness", body: "Hi {first},\n\nFollowing up on my note last week. I can send a one-page readiness checklist for the mandates that affect {account}. Shall I?\n\nBest,\nHugo" },
  { subject: "VAT reporting across your entities", body: "Hi {first},\n\nI noticed {account} operates in several countries. Periodic VAT reporting rules are tightening in more of them from 2027.\n\nOpen to a short conversation?\n\nBest,\nHugo" },
];
const OUT_FI: Tpl[] = [
  { subject: "Verkkolaskuvelvoite: mitä se tarkoittaa yhtiölle {account}", body: "Hei {first},\n\nSaksan verkkolaskuvelvoite astuu voimaan {date}, ja {account}lla on siellä tytäryhtiö. Autamme konserneja siirtymään ajoissa ilman ERP-muutoksia.\n\nSopisiko 20 minuutin keskustelu ensi viikolla?\n\nYstävällisin terveisin,\nHugo" },
  { subject: "Peppol-yhteys yhtiölle {account}", body: "Hei {first},\n\nYhä useampi ostaja vaatii toimittajiltaan Peppol-laskuja. Pystymme avaamaan yhteyden noin kahdessa viikossa.\n\nKerron mielelläni, miten muut toimialalla ovat sen ratkaisseet.\n\nYstävällisin terveisin,\nHugo" },
  { subject: "Ostolaskujen automatisointi, {account}", body: "Hei {first},\n\nMonessa talousosastossa merkittävä osa ostoreskontran ajasta kuluu käsin syöttöön ja poikkeamiin. Rakenteinen verkkolasku poistaa suurimman osan siitä.\n\nOnko aihe teillä työn alla ensi vuonna?\n\nYstävällisin terveisin,\nHugo" },
];
const IN_REPLIES: { category: string; en: Tpl; fi: Tpl; outcome?: string }[] = [
  { category: "reply positive", en: { subject: "Re: {subject}", body: "Hi,\n\nThanks for reaching out. This is timely for us. Can you send a couple of slots next week?\n\n{first}" }, fi: { subject: "Vs: {subject}", body: "Hei,\n\nKiitos viestistä, aihe on ajankohtainen. Voisitko ehdottaa muutamaa aikaa ensi viikolle?\n\n{first}" }, outcome: "interested" },
  { category: "not now", en: { subject: "Re: {subject}", body: "Hi,\n\nInteresting, but we are in the middle of the budget round. Please come back in a few months.\n\n{first}" }, fi: { subject: "Vs: {subject}", body: "Hei,\n\nAihe on kiinnostava, mutta budjettikierros on kesken. Otetaan yhteyttä muutaman kuukauden päästä.\n\n{first}" }, outcome: "defer" },
  { category: "objection", en: { subject: "Re: {subject}", body: "Hi,\n\nWe already have a provider for this and our ERP vendor has a roadmap item. What would you add on top?\n\n{first}" }, fi: { subject: "Vs: {subject}", body: "Hei,\n\nMeillä on jo palveluntarjoaja, ja ERP-toimittajalla on asia tiekartalla. Mitä te toisitte lisää?\n\n{first}" }, outcome: "objection" },
  { category: "out of office", en: { subject: "Automatic reply: {subject}", body: "I am out of the office until further notice and will reply on my return.\n\n{first}" }, fi: { subject: "Automaattivastaus: {subject}", body: "Olen poissa toimistolta ja vastaan palattuani.\n\n{first}" } },
];
const OTHER_NOTES = {
  call: ["Short call about the {country} mandate. Agreed to send a one-pager.", "Left a voicemail, will try again next week.", "Spoke for 10 minutes; they are evaluating options for next year."],
  linkedin: ["Connected on LinkedIn and sent a short note about Peppol.", "Replied to their post about the shared service centre."],
  meeting: ["Intro meeting. Discussed mandate exposure in subsidiaries and ERP landscape.", "Walked through the Hub with finance and IT. Next step is a scoped proposal."],
};
const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

const KEY_DATE_REASONS = [
  "Asked to reconnect after budget round", "Back from parental leave", "New CFO starts, reintroduce", "ERP selection decision expected",
  "Asked to follow up after year-end close", "Back from summer holiday", "Mandate project kickoff", "Asked to call after board meeting",
];
const FACT_TEMPLATES: { category: string; source: "registry" | "web" | "import"; claim: string }[] = [
  { category: "registry", source: "registry", claim: "Registered in the Finnish trade register; employs {n} people according to the latest filing." },
  { category: "erp", source: "web", claim: "Careers page lists ERP roles mentioning {erp}." },
  { category: "news", source: "web", claim: "Announced an acquisition of a {country} distributor earlier this year." },
  { category: "driver", source: "import", claim: "Has a subsidiary in {country}, where an e-invoicing mandate takes effect in the next 24 months." },
  { category: "news", source: "web", claim: "Published its annual report with a stated focus on finance process automation." },
  { category: "erp", source: "import", claim: "Runs {erp} in the main entity per the customer list provided." },
];
const ERPS = ["SAP S/4HANA", "Microsoft Dynamics 365", "Oracle Fusion", "Visma", "IFS", "Infor M3"];

// ---------- generator ----------
export function generateSeed(opts: SeedOpts) {
  faker.seed(opts.seed ?? 20260101);
  const now = opts.now;
  const uuid = () => faker.string.uuid();
  const fakeTime = (daysAgoMax: number) => new Date(now.getTime() - faker.number.float({ min: 0, max: daysAgoMax }) * DAY);

  // --- teammates ---
  const teammates: Ins<typeof S.teammates>[] = [];
  const meId = uuid();
  teammates.push({ id: meId, name: "Hugo", email: "hugo@gtmx.example", role: "Business Development", isMe: true, isKeyPerson: false, calendarAccess: true });
  const aeNames: [string, string][] = [["Liisa", "Koskela"], ["Mika", "Hautala"], ["Noora", "Pesonen"], ["Eero", "Vainio"]];
  const aeIds: string[] = [];
  for (const [f, l] of aeNames) {
    const id = uuid();
    aeIds.push(id);
    teammates.push({ id, name: `${f} ${l}`, email: `${fold(f)}.${fold(l)}@gtmx.example`, role: "Account Executive", isMe: false, isKeyPerson: true, calendarAccess: true, requestLinkToken: faker.string.hexadecimal({ length: 32, casing: "lower", prefix: "" }) });
  }
  teammates.push({ id: uuid(), name: "Anneli Sorvari", email: "anneli.sorvari@gtmx.example", role: "Sales Manager", isMe: false, isKeyPerson: true, calendarAccess: false, requestLinkToken: faker.string.hexadecimal({ length: 32, casing: "lower", prefix: "" }) });

  // --- products / triggers ---
  const products: Ins<typeof S.products>[] = PRODUCTS.map((p) => ({ ...p, id: uuid() }));
  const triggers: Ins<typeof S.triggers>[] = [];
  // Country deadlines moved to the business-driver preset; draw the 8 ids they used so the rest of
  // the seeded data (and the e2e suite that relies on it) stays exactly the same.
  for (let i = 0; i < 8; i++) uuid();

  // --- accounts, locations, contacts ---
  const accounts: Ins<typeof S.accounts>[] = [];
  const locations: Ins<typeof S.accountLocations>[] = [];
  const contacts: Ins<typeof S.contacts>[] = [];
  const usedDomains = new Set<string>();
  const usedNames = new Set<string>();
  const usedBids = new Set<string>();
  const usedEmails = new Set<string>();
  const contactsByAccount = new Map<string, Ins<typeof S.contacts>[]>();
  const domainOf = new Map<string, string>();
  const stemOf = new Map<string, string>();

  for (let i = 0; i < opts.accounts; i++) {
    let name = "", domain = "", stem = "", sector = SECTORS[0];
    for (let tries = 0; ; tries++) {
      stem = chance(0.2) ? pick(STEMS) + pick(STEMS).toLowerCase() : pick(STEMS);
      sector = pick(SECTORS);
      const suffix = wpick([["Oy", 70], ["Oyj", 12], ["Ab", 18]]);
      const base = `${stem} ${sector.word}`;
      name = `${base} ${suffix}`;
      domain = `${fold(base)}.example`;
      if (tries > 50) { name = `${base} ${int(2, 99)} ${suffix}`; domain = `${fold(base)}${int(2, 99)}.example`; }
      if (!usedNames.has(name) && !usedDomains.has(domain)) break;
    }
    usedNames.add(name); usedDomains.add(domain);
    const industry = sector.industry || wpick(INDUSTRIES.map((k) => [k, INDUSTRY_WEIGHTS[k]] as [string, number]));
    const nameKey = name.toLowerCase().replace(/\b(oyj|oy|ab)\b\s*$/i, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

    const u = faker.number.float({ min: 0, max: 1 });
    const emp = u < 0.02 ? int(10, 49) : u < 0.05 ? int(5000, 20000) : u < 0.15 ? int(1000, 4999) : u < 0.5 ? int(250, 999) : int(50, 249);
    const sizeBand = emp < 50 ? "<50" : emp < 250 ? "50-249" : emp < 1000 ? "250-999" : emp < 5000 ? "1000-4999" : "5000+";
    const revenueBand = emp < 100 ? "EUR 10-50m" : emp < 500 ? "EUR 50-250m" : emp < 2000 ? "EUR 250m-1bn" : "EUR 1bn+";
    const hqCountry = wpick([["FI", 92], ["SE", 3], ["DE", 2], ["NO", 3]]);

    let businessId = "";
    do { businessId = `${int(1000000, 2999999)}-${int(0, 9)}`; } while (usedBids.has(businessId));
    usedBids.add(businessId);

    const status = wpick<NonNullable<Ins<typeof S.accounts>["status"]>>([["prospect", 78], ["engaged", 8], ["customer", 3], ["paused", 6], ["disqualified", 5]]);
    const owned = chance(0.85);
    const tags = chance(0.06) ? ["priority"] : chance(0.06) ? ["mandate-2027"] : [];
    const id = uuid();
    domainOf.set(id, domain); stemOf.set(id, stem);

    accounts.push({
      id, name, nameKey, domains: [domain], website: `https://www.${domain}`, industry, employeeCount: emp, sizeBand, revenueBand,
      hqCountry, businessId, status, ownerId: owned ? pick(aeIds) : null, tags, starred: chance(0.03), source: "seed",
      description: `${name.replace(/ (Oy|Oyj|Ab)$/, "")} is a ${emp > 1000 ? "large" : "mid-sized"} ${industry.toLowerCase()} company headquartered in ${hqCountry === "FI" ? "Finland" : hqCountry}, with about ${emp} employees.`,
      fitScore: Math.round(faker.number.float({ min: 0.2, max: 0.95 }) * 100) / 100,
      createdAt: addDays(now, -int(20, 400)),
    });

    // locations
    locations.push({ id: uuid(), accountId: id, country: hqCountry, entityName: name, type: "hq", source: "seed" });
    const subCountries: string[] = [];
    if (chance(0.45)) {
      const n = int(1, 5);
      for (let k = 0; k < n * 3 && subCountries.length < n; k++) {
        const c = wpick(Object.entries(COUNTRY_MAP).map(([cc, v]) => [cc, v.w] as [string, number]));
        if (c !== hqCountry && !subCountries.includes(c)) subCountries.push(c);
      }
      for (const c of subCountries) {
        const sfx = COUNTRY_MAP[c].suffix;
        locations.push({ id: uuid(), accountId: id, country: c, entityName: `${stem} ${c === "PL" ? "Polska" : c === "GB" ? "UK" : c === "US" ? "America" : ""} ${sfx}`.replace(/\s+/g, " "), type: "subsidiary", source: "seed" });
      }
    }
    const acc = accounts[accounts.length - 1];
    const hits = new Set(subCountries.filter((c) => DRIVER_COUNTRIES.has(c)));
    acc.mandateScore = Math.min(1, hits.size * 0.4 + (subCountries.length ? 0.1 : 0));

    // contacts
    const nC = int(2, 6);
    const list: Ins<typeof S.contacts>[] = [];
    for (let k = 0; k < nC; k++) {
      const role = wpick(ROLES.map((r) => [r, r.w] as [typeof r, number]));
      const first = pick(FIRST), last = pick(LAST);
      let email = `${fold(first)}.${fold(last)}@${domain}`;
      let n = 2;
      while (usedEmails.has(email)) email = `${fold(first)}.${fold(last)}${n++}@${domain}`;
      usedEmails.add(email);
      const cs = wpick<"active" | "left" | "bounced">([["active", 96], ["left", 3], ["bounced", 1]]);
      const c: Ins<typeof S.contacts> = {
        id: uuid(), accountId: id, firstName: first, lastName: last, fullName: `${first} ${last}`, title: role.title, function: role.function,
        seniority: role.seniority, email, phone: `+358 40 555 ${int(1000, 9999)}`,
        linkedinUrl: `https://www.linkedin.example/in/${fold(first)}-${fold(last)}-${int(100, 999)}`,
        startedAt: isoDate(addDays(now, -int(60, 365 * 9))),
        language: wpick<"fi" | "en" | "sv">([["fi", 70], ["en", 25], ["sv", 5]]), status: cs,
        doNotContact: chance(0.01), lastVerifiedAt: chance(0.4) ? fakeTime(300) : null, source: "seed",
      };
      list.push(c); contacts.push(c);
    }
    contactsByAccount.set(id, list);
  }

  // --- touched accounts and interactions ---
  const interactions: Ins<typeof S.interactions>[] = [];
  const interactionContacts: Ins<typeof S.interactionContacts>[] = [];
  const accountMemory: Ins<typeof S.accountMemory>[] = [];
  const touchedIdx = accounts.map((_, i) => i).filter(() => chance(0.3));
  const touchedSet = new Set(touchedIdx);
  const withInteractions = faker.helpers.shuffle(touchedIdx).slice(0, Math.min(600, touchedIdx.length));
  const interactionSet = new Set(withInteractions);
  const touchedAccounts = touchedIdx.map((i) => accounts[i]);

  for (const i of touchedIdx) {
    if (!interactionSet.has(i)) accounts[i].lastTouchAt = fakeTime(540);
  }

  const mandateCountryOf = (accId: string) => {
    const l = locations.find((x) => x.accountId === accId && x.type === "subsidiary" && DRIVER_COUNTRIES.has(x.country));
    return l?.country ?? "DE";
  };

  for (const i of withInteractions) {
    const acc = accounts[i];
    const cList = contactsByAccount.get(acc.id!)!;
    const usable = cList.filter((c) => c.status === "active" && !c.doNotContact);
    const pool = usable.length ? usable : cList;
    const contact = pool[int(0, pool.length - 1)];
    const lang = contact.language === "fi" ? "fi" : "en";
    const n = int(1, 6);
    const conv = `conv-${uuid()}`;
    let t = new Date(now.getTime() - int(n * 3, 540) * DAY);
    let lastOutSubject = "";
    let first = true;
    let maxT = t;
    const mem: string[] = [];
    const vars = { first: contact.firstName ?? "", account: acc.name.replace(/ (Oy|Oyj|Ab)$/, ""), industry: (acc.industry ?? "").toLowerCase(), country: mandateCountryOf(acc.id!), date: "2027-01-01" };
    for (let k = 0; k < n; k++) {
      if (k > 0) t = new Date(Math.min(now.getTime() - 3600_000, t.getTime() + int(2, 14) * DAY));
      const r = faker.number.float({ min: 0, max: 1 });
      const id = uuid();
      const base = { id, accountId: acc.id!, occurredAt: t, loggedById: meId, tags: [] as string[] };
      if (first || r < 0.6) {
        const tpl = pick(lang === "fi" ? OUT_FI : OUT_EN);
        const subject = fill(tpl.subject, vars);
        lastOutSubject = subject;
        interactions.push({ ...base, channel: "email", direction: "outbound", subject, body: fill(tpl.body, vars), language: lang, summary: `Sent note about ${subject.toLowerCase().includes("peppol") ? "Peppol connectivity" : subject.toLowerCase().includes("payable") || subject.toLowerCase().includes("ostolasku") ? "AP automation" : "e-invoicing mandate"} to ${contact.fullName}.`, sourceMessageId: `<seed-${uuid()}@gtmx.example>`, conversationId: conv });
        interactionContacts.push({ interactionId: id, contactId: contact.id!, role: "to" });
        mem.push(`${isoDate(t)}: emailed ${contact.fullName} (${contact.title}).`);
      } else if (r < 0.85 && !first) {
        const rep = pick(IN_REPLIES);
        const tpl = lang === "fi" ? rep.fi : rep.en;
        interactions.push({ ...base, channel: "email", direction: "inbound", subject: fill(tpl.subject, { ...vars, subject: lastOutSubject }), body: fill(tpl.body, vars), language: lang, summary: `${contact.fullName} replied: ${rep.category}.`, category: rep.category, outcome: rep.outcome ?? null, confidence: Math.round(faker.number.float({ min: 0.6, max: 0.99 }) * 100) / 100, objectionType: rep.category === "objection" ? "incumbent" : null, sourceMessageId: `<seed-${uuid()}@gtmx.example>`, conversationId: conv });
        interactionContacts.push({ interactionId: id, contactId: contact.id!, role: "from" });
        mem.push(`${isoDate(t)}: ${contact.fullName} replied (${rep.category}).`);
      } else {
        const ch = pick(["call", "linkedin", "meeting"] as const);
        const note = fill(pick(OTHER_NOTES[ch]), vars);
        interactions.push({ ...base, channel: ch, direction: "outbound", subject: null, body: note, summary: note, language: "en" });
        interactionContacts.push({ interactionId: id, contactId: contact.id!, role: ch === "meeting" ? "attendee" : "to" });
        mem.push(`${isoDate(t)}: ${ch} with ${contact.fullName}.`);
      }
      first = false;
      if (t > maxT) maxT = t;
    }
    acc.lastTouchAt = maxT;
    contact.lastTouchAt = maxT;
    const mid = interactions.filter((x) => x.accountId === acc.id);
    accountMemory.push({ id: uuid(), accountId: acc.id!, entry: `${n} touch${n > 1 ? "es" : ""} so far. ${mem.slice(0, 3).join(" ")}`, sourceInteractionId: mid[0].id, createdAt: maxT });
    if (chance(0.4)) accountMemory.push({ id: uuid(), accountId: acc.id!, entry: `Mandate exposure: subsidiary in ${vars.country}. Preferred language: ${lang === "fi" ? "Finnish" : "English"}.`, sourceInteractionId: mid[mid.length - 1].id, createdAt: addDays(maxT, 0) });
  }

  // unmatched mail for the Review tray
  const unmatched: [string, string, string][] = [
    ["Re: e-invoicing question", "Hi, can you tell me more about Peppol onboarding? We are a smaller supplier to one of your prospects.", "Peppol enquiry"],
    ["Meeting next week?", "Could we move our call to Thursday afternoon?", "Reschedule request"],
    ["Verkkolaskutuksen hinnoittelu", "Hei, voisitteko lähettää hinnoittelun verkkolaskupalvelusta?", "Pricing request"],
    ["Introduction", "Hello, a colleague suggested I contact you about VAT reporting automation.", "Inbound introduction"],
  ];
  for (let k = 0; k < 20; k++) {
    const [subject, body, summary] = unmatched[k % unmatched.length];
    const f = pick(FIRST), l = pick(LAST);
    interactions.push({ id: uuid(), accountId: null, channel: "email", direction: "inbound", occurredAt: fakeTime(30), subject, body: `${body}\n\n${f} ${l}`, summary: `${summary} from ${f} ${l} (unmatched sender).`, needsReview: true, category: chance(0.5) ? "reply positive" : null, confidence: Math.round(faker.number.float({ min: 0.3, max: 0.7 }) * 100) / 100, language: subject.startsWith("Verkko") ? "fi" : "en", sourceMessageId: `<seed-${uuid()}@gtmx.example>`, conversationId: `conv-${uuid()}`, loggedById: meId });
  }

  // --- facts ---
  const accountFacts: Ins<typeof S.accountFacts>[] = [];
  for (const acc of faker.helpers.shuffle(accounts).slice(0, Math.min(300, accounts.length))) {
    for (let k = 0, m = int(2, 4); k < m; k++) {
      const tpl = pick(FACT_TEMPLATES);
      const foundAt = fakeTime(200);
      accountFacts.push({
        id: uuid(), accountId: acc.id!, claim: fill(tpl.claim, { n: String(acc.employeeCount), erp: pick(ERPS), country: mandateCountryOf(acc.id!) }),
        category: tpl.category, source: tpl.source, sourceUrl: tpl.source === "web" ? `https://www.${domainOf.get(acc.id!)}/${pick(["news", "careers", "about", "investors"])}/${int(1, 999)}` : null,
        confidence: Math.round(faker.number.float({ min: 0.5, max: 0.98 }) * 100) / 100, foundAt, expiresAt: chance(0.7) ? addDays(foundAt, int(60, 365)) : addDays(now, -int(1, 60)),
      });
    }
  }

  // --- key dates ---
  const keyDates: Ins<typeof S.keyDates>[] = [];
  const kdPool = touchedAccounts.length >= 40 ? touchedAccounts : accounts;
  for (let k = 0; k < 44; k++) {
    const acc = pick(kdPool);
    const cl = contactsByAccount.get(acc.id!)!;
    keyDates.push({ id: uuid(), accountId: acc.id!, contactId: pick(cl).id!, date: isoDate(addDays(now, int(-7, 120))), reason: pick(KEY_DATE_REASONS), status: k < 40 ? "open" : "done" });
  }

  // --- tasks ---
  const tasks: Ins<typeof S.tasks>[] = [];
  const taskAcc = () => pick(touchedAccounts.length ? touchedAccounts : accounts);
  for (let k = 0; k < 45; k++) {
    const acc = taskAcc();
    const cl = contactsByAccount.get(acc.id!)!;
    const call = k % 4 === 0;
    const done = chance(0.12);
    const due = addDays(now, int(-10, 14));
    tasks.push({
      id: uuid(), type: call ? "call" : "follow_up", title: call ? `Call ${pick(cl).fullName} at ${acc.name}` : `Follow up with ${acc.name}`,
      context: call ? "Follow up on the mandate one-pager." : "No reply since the last email.", dueAt: due, accountId: acc.id, contactId: pick(cl).id,
      status: done ? "done" : "open", completedAt: done ? due : null, source: wpick([["app", 8], ["voice", 1], ["auto", 2]]),
    });
  }
  for (let k = 0; k < 15; k++) {
    const acc = taskAcc();
    const cl = contactsByAccount.get(acc.id!)!;
    const newCfo = k % 2 === 1;
    tasks.push({
      id: uuid(), type: "request", title: newCfo ? `Try the new CFO at ${acc.name}` : `Focus on ${acc.name} this week`,
      context: newCfo ? "Heard there is a new finance lead. Worth a fresh intro." : "Close to a decision on their ERP programme.", dueAt: addDays(now, int(0, 7)), accountId: acc.id, contactId: newCfo ? pick(cl).id : null,
      fromTeammateId: pick(aeIds), status: "open", source: pick(["app", "request_link"] as const),
    });
  }

  // --- opportunities ---
  const opportunities: Ins<typeof S.opportunities>[] = [];
  const stagePlan: [NonNullable<Ins<typeof S.opportunities>["stage"]>, number][] = [["booked", 10], ["held", 8], ["opportunity", 7], ["proposal", 5], ["won", 3], ["lost", 2]];
  const oppAccs = faker.helpers.shuffle(touchedAccounts.length >= 35 ? touchedAccounts : accounts).slice(0, 35);
  let oi = 0;
  const nextSteps = ["Send mandate readiness one-pager", "Schedule demo with IT", "Prepare scoped proposal", "Confirm budget owner", "Share reference call options", "Agree pilot scope for two countries"];
  for (const [st, count] of stagePlan) {
    for (let k = 0; k < count; k++) {
      const acc = oppAccs[oi++];
      const cl = contactsByAccount.get(acc.id!)!;
      let meetingAt: Date | null = null;
      if (st === "booked") { meetingAt = addDays(now, k < 4 ? faker.number.float({ min: 0.2, max: 4 }) : faker.number.float({ min: 5, max: 14 })); meetingAt.setUTCMinutes(0, 0, 0); }
      else if (st === "held") meetingAt = addDays(now, -int(1, 20));
      else meetingAt = addDays(now, -int(10, 120));
      if (st === "won") acc.status = "customer";
      else if (st !== "lost") acc.status = "engaged";
      opportunities.push({
        id: uuid(), accountId: acc.id!, contactId: pick(cl).id, ownerId: acc.ownerId ?? pick(aeIds), stage: st, meetingAt,
        productId: chance(0.7) ? pick(products).id : null, sizeEstimate: st === "booked" ? null : String(int(20, 400) * 1000), currency: "EUR",
        nextStep: st === "won" || st === "lost" ? null : pick(nextSteps),
        closedReason: st === "won" ? pick(["Mandate deadline drove urgency", "Won on multi-country coverage"]) : st === "lost" ? pick(["Went with incumbent ERP module", "Project postponed to next year"]) : null,
      });
    }
  }

  // --- voice profile ---
  const voiceProfiles: Ins<typeof S.voiceProfiles>[] = [{
    id: uuid(), teammateId: meId, defaultLanguage: "en", defaultFollowUpDays: 5, timezone: "Europe/London",
    rules: [
      { rule: "Lead with the point in the first sentence", example: "Germany's e-invoicing mandate starts on 1 January 2027 and you have a subsidiary there." },
      { rule: "Keep emails under 120 words" },
      { rule: "One clear ask, phrased as a question", example: "Would a 20-minute call next week make sense?" },
      { rule: "Use plain words, no jargon unless the reader is in IT", example: "Instead of 'leverage', say 'use'." },
      { rule: "Finnish emails are polite but direct; use 'Hei' and sign off 'Ystävällisin terveisin'" },
    ],
    examples: ["Hi Mikko,\n\nYour Polish subsidiary has to move to KSeF on 1 January 2027. We can have it ready in about eight weeks.\n\nWould a short call next week help?\n\nBest,\nHugo"],
    bannedPhrases: ["I hope this finds you well", "I wanted to reach out", "Just checking in", "circle back"],
    objectionStyles: [
      { objection: "We already have a provider", howIAnswer: "Acknowledge, then ask which countries they cover and what happens in the others.", example: "That makes sense. Which countries does it cover today?" },
      { objection: "Not a priority this year", howIAnswer: "Agree, then give the lead-time fact and offer to check in after the budget round.", example: "Understood. ERP changes usually need 9 months, so happy to come back in spring." },
      { objection: "Send me some information", howIAnswer: "Send a one-pager and propose a specific follow-up date.", example: "Sending the one-pager now. I will check in on Thursday." },
    ],
  }];

  // --- account triggers (generated last so the rest of the seed stays the same) ---
  for (const acc of accounts) {
    if (!chance(0.04)) continue;
    const t = pick(ACCOUNT_TRIGGERS);
    triggers.push({ id: uuid(), type: t.type, accountId: acc.id, date: addDays(now, -int(1, 40)).toISOString().slice(0, 10), title: t.title, description: null, sourceUrl: null });
  }


  // --- voice stream: richer invented context (generated last, own random stream, so everything above stays the same) ---
  faker.seed((opts.seed ?? 20260101) + 7919);
  const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const CITIES = ["Tallinn", "Gothenburg", "Warsaw", "Hamburg", "Riga", "Tampere", "Oulu", "Turku", "Vilnius"];
  const NEW_FACTS: { key: string; category: string; source: "registry" | "web" | "import"; path: string; params: () => Record<string, string> }[] = [
    { key: "ssc", category: "news", source: "web", path: "news", params: () => ({ city: pick(CITIES), k: String(int(3, 9)) }) },
    { key: "erp_migration", category: "erp", source: "web", path: "investors", params: () => ({ old: pick(["SAP ECC", "Oracle E-Business Suite", "Visma", "Infor M3"]), new: pick(["SAP S/4HANA", "Microsoft Dynamics 365", "Oracle Fusion"]), q: pick(["Q2", "Q3", "Q4"]), year: pick(["2027", "2028"]) }) },
    { key: "new_cfo", category: "news", source: "web", path: "about", params: () => ({}) },
    { key: "new_ssc_head", category: "news", source: "web", path: "about", params: () => ({}) },
    { key: "hiring_ap", category: "erp", source: "web", path: "careers", params: () => ({ k: String(int(2, 6)), city: pick(CITIES) }) },
    { key: "growth", category: "news", source: "web", path: "investors", params: () => ({ pct: String(int(6, 31)) }) },
    { key: "countries_invoiced", category: "driver", source: "import", path: "", params: () => ({ k: String(int(4, 12)) }) },
    { key: "peppol_terms", category: "driver", source: "web", path: "suppliers", params: () => ({}) },
    { key: "expansion", category: "news", source: "web", path: "news", params: () => ({ kind: pick(["distribution centre", "factory", "office"]), city: pick(CITIES) }) },
    { key: "funding", category: "news", source: "web", path: "news", params: () => ({ m: String(int(5, 60)) }) },
    { key: "invoice_volume", category: "registry", source: "import", path: "", params: () => ({ k: String(int(2, 40)) }) },
  ];
  const outlets = ["https://finance-news.example", "https://nordic-business.example", "https://trade-press.example"];
  const factAccountIds = [...new Set(accountFacts.map((f) => f.accountId))];
  for (const accountId of factAccountIds) {
    const acc = accounts.find((a) => a.id === accountId)!;
    for (const def of faker.helpers.shuffle(NEW_FACTS).slice(0, int(1, 3))) {
      const foundAt = fakeTime(120);
      const when = addDays(foundAt, -int(10, 200));
      const params = { month: MONTHS_EN[when.getUTCMonth()], year: String(when.getUTCFullYear()), ...def.params() };
      accountFacts.push({
        id: uuid(), accountId, claim: makeClaim(def.key, params), category: def.category, source: def.source,
        sourceUrl: def.source === "web" ? (chance(0.35) ? `${pick(outlets)}/${fold(acc.name)}-${int(100, 999)}` : `https://www.${domainOf.get(accountId)}/${def.path}/${int(1, 999)}`) : null,
        confidence: Math.round(faker.number.float({ min: 0.55, max: 0.97 }) * 100) / 100, foundAt, expiresAt: addDays(now, int(30, 300)),
      });
    }
  }

  // Memory lines and prior threads with a reply, on accounts that already have history.
  const THREADS: { kind: "positive" | "objection" | "not_now"; en: [string, string]; fi: [string, string]; memory: (m: string) => string }[] = [
    { kind: "positive", en: ["Thanks for the note. This is timely. Could you send two slots next week?", "Re: {subject}"], fi: ["Kiitos viestistä, aihe on ajankohtainen. Voisitko ehdottaa kahta aikaa ensi viikolle?", "Vs: {subject}"], memory: () => "Replied positively and asked for slots. Prefers a short call." },
    { kind: "objection", en: ["We already have a provider for this. What would you add on top of it?", "Re: {subject}"], fi: ["Meillä on tähän jo toimittaja. Mitä te toisitte sen päälle?", "Vs: {subject}"], memory: () => "Objection: already has a provider. Ask which countries it covers before pitching again." },
    { kind: "not_now", en: ["Not now, we are in the middle of the budget round. Please come back in {month}.", "Re: {subject}"], fi: ["Ei nyt, budjettikierros on kesken. Otetaan yhteyttä uudelleen {monthFi}.", "Vs: {subject}"], memory: (m) => `Asked to come back in ${m} after the budget round.` },
  ];
  const MONTHS_FI_INE = ["tammikuussa", "helmikuussa", "maaliskuussa", "huhtikuussa", "toukokuussa", "kesäkuussa", "heinäkuussa", "elokuussa", "syyskuussa", "lokakuussa", "marraskuussa", "joulukuussa"];
  const threadAccs = faker.helpers.shuffle(withInteractions).slice(0, Math.min(48, withInteractions.length));
  threadAccs.forEach((i, idx) => {
    const acc = accounts[i];
    const cl = contactsByAccount.get(acc.id!)!.filter((c) => c.status === "active" && !c.doNotContact);
    if (!cl.length) return;
    const contact = pick(cl);
    const lang = contact.language === "fi" ? "fi" : "en";
    const th = THREADS[idx % THREADS.length];
    const sentAt = addDays(now, -int(25, 80));
    const replyAt = addDays(sentAt, int(1, 4));
    const conv = `conv-${uuid()}`;
    const short = acc.name.replace(/ (Oy|Oyj|Ab)$/, "");
    const subject = lang === "fi" ? `Verkkolaskutus yhtiölle ${short}` : `Invoice process at ${short}`;
    const outId = uuid(), inId = uuid();
    const backMonth = new Date(now.getTime() + int(30, 120) * DAY).getUTCMonth();
    const tpl = lang === "fi" ? th.fi : th.en;
    const text = tpl[0].replace("{month}", MONTHS_EN[backMonth]).replace("{monthFi}", MONTHS_FI_INE[backMonth]);
    interactions.push({ id: outId, accountId: acc.id!, occurredAt: sentAt, loggedById: meId, tags: [], channel: "email", direction: "outbound", subject, body: lang === "fi" ? `Hei ${contact.firstName},\n\nYhtiönne tytäryhtiön verkkolaskuvelvoite lähestyy. Voisimmeko jutella 20 minuuttia?\n\nYstävällisin terveisin,\nHugo` : `Hi ${contact.firstName},\n\nAn e-invoicing deadline is approaching for one of your subsidiaries. Could we take 20 minutes?\n\nBest,\nHugo`, language: lang, summary: `Sent note about invoice process at ${short}.`, sourceMessageId: `<seed-${uuid()}@gtmx.example>`, conversationId: conv });
    interactionContacts.push({ interactionId: outId, contactId: contact.id!, role: "to" });
    const summary = th.kind === "not_now" ? `${contact.fullName} replied: not now, asked to come back in ${MONTHS_EN[backMonth]}.` : th.kind === "objection" ? `${contact.fullName} replied: objection, already has a provider.` : `${contact.fullName} replied: positive, asked for slots.`;
    interactions.push({ id: inId, accountId: acc.id!, occurredAt: replyAt, loggedById: meId, tags: [], channel: "email", direction: "inbound", subject: tpl[1].replace("{subject}", subject), body: `${lang === "fi" ? "Hei" : "Hi"},\n\n${text}\n\n${contact.firstName}`, language: lang, summary, category: th.kind === "positive" ? "reply positive" : th.kind === "objection" ? "objection" : "not now", outcome: th.kind === "positive" ? "interested" : th.kind === "not_now" ? "defer" : null, confidence: 0.9, objectionType: th.kind === "objection" ? "incumbent" : null, sourceMessageId: `<seed-${uuid()}@gtmx.example>`, conversationId: conv });
    interactionContacts.push({ interactionId: inId, contactId: contact.id!, role: "from" });
    accountMemory.push({ id: uuid(), accountId: acc.id!, entry: th.memory(MONTHS_EN[backMonth]), sourceInteractionId: inId, createdAt: replyAt });
    if (lang === "fi" && idx % 2 === 0) accountMemory.push({ id: uuid(), accountId: acc.id!, entry: "Writes in Finnish, formal register (Te). Keep it short.", sourceInteractionId: inId, createdAt: replyAt });
    if (replyAt > (acc.lastTouchAt ?? new Date(0))) acc.lastTouchAt = replyAt;
  });

  return { teammates, products, triggers, accounts, accountLocations: locations, contacts, interactions, interactionContacts, accountMemory, accountFacts, keyDates, tasks, opportunities, voiceProfiles };
}

export type SeedData = ReturnType<typeof generateSeed>;
