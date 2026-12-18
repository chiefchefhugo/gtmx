/** Import targets and automatic column matching (English, Finnish, Swedish headers). */

export type ImportKind = "accounts" | "contacts";
export type TargetField = { key: string; label: string; required?: boolean; synonyms: string[] };

/** Special mapping values: "" ignores a column, "extra" keeps it as free-form data on the record. */
export const IGNORE = "";
export const EXTRA = "extra";

export const ACCOUNT_FIELDS: TargetField[] = [
  { key: "name", label: "Company name", required: true, synonyms: ["company", "company name", "account", "account name", "organisation", "organization", "name", "yritys", "yrityksen nimi", "nimi", "asiakas", "företag", "bolag"] },
  { key: "website", label: "Website or domain", synonyms: ["website", "web", "url", "domain", "site", "homepage", "www", "verkkosivu", "verkkosivut", "kotisivu", "kotisivut", "domain name", "webbplats", "hemsida"] },
  { key: "businessId", label: "Business ID (Y-tunnus)", synonyms: ["business id", "y-tunnus", "ytunnus", "y tunnus", "vat", "vat id", "vat number", "company id", "registration number", "org nr", "organisationsnummer", "alv-tunnus"] },
  { key: "industry", label: "Industry", synonyms: ["industry", "sector", "vertical", "toimiala", "ala", "bransch", "segment"] },
  { key: "employeeCount", label: "Employees", synonyms: ["employees", "employee count", "headcount", "number of employees", "staff", "henkilöstö", "henkilöstömäärä", "työntekijät", "työntekijöitä", "anställda", "company size", "size"] },
  { key: "revenueBand", label: "Revenue", synonyms: ["revenue", "turnover", "annual revenue", "liikevaihto", "omsättning", "sales"] },
  { key: "hqCountry", label: "HQ country", synonyms: ["country", "hq country", "headquarters", "hq", "maa", "kotimaa", "land", "headquarter country"] },
  { key: "countries", label: "Subsidiary countries", synonyms: ["subsidiaries", "subsidiary countries", "countries", "operating countries", "locations", "tytäryhtiöt", "toimintamaat", "maat", "dotterbolag", "entities", "presence"] },
  { key: "description", label: "Description", synonyms: ["description", "about", "what they do", "kuvaus", "business description", "beskrivning", "summary"] },
  { key: "owner", label: "Account owner (email or name)", synonyms: ["owner", "account owner", "ae", "account executive", "omistaja", "vastuuhenkilö", "myyjä", "ägare", "sales rep"] },
  { key: "status", label: "Status", synonyms: ["status", "stage", "tila", "vaihe"] },
  { key: "tags", label: "Tags", synonyms: ["tags", "labels", "tunnisteet", "segment tags", "list"] },
  { key: "notes", label: "Notes", synonyms: ["notes", "comments", "comment", "muistiinpanot", "huomiot", "kommentit", "anteckningar"] },
];

export const CONTACT_FIELDS: TargetField[] = [
  { key: "fullName", label: "Full name", synonyms: ["name", "full name", "contact", "contact name", "person", "nimi", "koko nimi", "henkilö", "namn"] },
  { key: "firstName", label: "First name", synonyms: ["first name", "firstname", "given name", "etunimi", "förnamn"] },
  { key: "lastName", label: "Last name", synonyms: ["last name", "lastname", "surname", "family name", "sukunimi", "efternamn"] },
  { key: "email", label: "Email", synonyms: ["email", "e-mail", "email address", "mail", "sähköposti", "sähköpostiosoite", "s-posti", "e-post", "work email"] },
  { key: "title", label: "Job title", synonyms: ["title", "job title", "position", "role", "titteli", "tehtävä", "asema", "nimike", "befattning", "titel"] },
  { key: "phone", label: "Phone", synonyms: ["phone", "phone number", "mobile", "telephone", "tel", "puhelin", "puhelinnumero", "matkapuhelin", "gsm", "telefon", "mobil", "direct dial"] },
  { key: "linkedinUrl", label: "LinkedIn URL", synonyms: ["linkedin", "linkedin url", "linkedin profile", "li", "profile url"] },
  { key: "company", label: "Company name", synonyms: ["company", "company name", "account", "account name", "organisation", "organization", "yritys", "yrityksen nimi", "företag", "employer"] },
  { key: "companyDomain", label: "Company website or domain", synonyms: ["website", "company website", "domain", "company domain", "url", "verkkosivu", "verkkosivut"] },
  { key: "startedAt", label: "Started in role", synonyms: ["start date", "started", "tenure start", "in role since", "aloitus", "aloittanut", "since"] },
  { key: "language", label: "Language", synonyms: ["language", "kieli", "språk", "preferred language"] },
  { key: "function", label: "Function", synonyms: ["function", "department", "osasto", "toiminto", "avdelning", "team"] },
];

export function fieldsFor(kind: ImportKind): TargetField[] {
  return kind === "accounts" ? ACCOUNT_FIELDS : CONTACT_FIELDS;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-.:/()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** header -> field key. Exact synonym matches win; then "contains" matches. Each field is used once. */
export function suggestMapping(headers: string[], kind: ImportKind): Record<string, string> {
  const fields = fieldsFor(kind);
  const out: Record<string, string> = Object.fromEntries(headers.map((h) => [h, EXTRA]));
  const used = new Set<string>();
  const pass = (match: (h: string, syn: string) => boolean) => {
    for (const h of headers) {
      if (out[h] !== EXTRA) continue;
      const nh = norm(h);
      const f = fields.find((f) => !used.has(f.key) && (norm(f.label) === nh || f.synonyms.some((s) => match(nh, norm(s)))));
      if (f) {
        out[h] = f.key;
        used.add(f.key);
      }
    }
  };
  pass((h, s) => h === s);
  pass((h, s) => s.length >= 4 && (h.startsWith(s + " ") || h.endsWith(" " + s)));
  // If both a full name and first/last were found, prefer first/last only when no full name column exists.
  return out;
}
