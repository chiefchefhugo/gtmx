/** Writes fake import files to samples/ (accounts.xlsx, accounts.csv, contacts.csv). All data is invented. */
import ExcelJS from "exceljs";
import { writeFileSync } from "node:fs";

const stems = ["Kuusi", "Pohja", "Rauta", "Vesi", "Kallio", "Lumi", "Tähti", "Metsä", "Järvi", "Revon", "Kivi", "Halla", "Sampi", "Ilves", "Kaarna"];
const sectors = [["Logistiikka", "Logistics"], ["Energia", "Energy"], ["Rakennus", "Construction"], ["Teollisuus", "Manufacturing"], ["Kauppa", "Retail"], ["Palvelut", "Professional services"]];
const countries = ["Saksa", "Puola", "Ruotsi", "Viro", "Ranska", "Belgia"];
const first = ["Mikko", "Anna", "Jussi", "Päivi", "Sanna", "Jukka", "Tiina", "Antti"];
const last = ["Virtanen", "Korhonen", "Mäkinen", "Nieminen", "Hämäläinen", "Laine"];
const titles = ["Talousjohtaja", "CFO", "Head of Tax", "Financial Controller", "Ostoreskontran esihenkilö", "IT Director"];

const slug = (s: string) => s.toLowerCase().replace(/ä/g, "a").replace(/ö/g, "o").replace(/[^a-z]/g, "");
const N = Number(process.argv[2] ?? 300);
const accounts: string[][] = [["Yritys", "Verkkosivu", "Y-tunnus", "Toimiala", "Henkilöstö", "Maa", "Tytäryhtiöt", "Muistiinpanot"]];
const contacts: string[][] = [["Etunimi", "Sukunimi", "Sähköposti", "Titteli", "Yritys", "Puhelin"]];
let i = 0;
outer: for (const a of stems) for (const b of stems) for (const [fi, en] of sectors) {
  if (i >= N) break outer;
  if (a === b) continue;
  const name = `${a}${b.toLowerCase()} ${fi} Oy`;
  const domain = `${slug(a + b + fi)}.example`;
  const subs = countries.filter((_, k) => (i + k) % 4 === 0).join("; ");
  accounts.push([name, `https://www.${domain}`, `${String(3000000 + i).padStart(7, "0")}-${i % 10}`, en, String(50 + ((i * 37) % 4000)), "Suomi", subs, i % 7 === 0 ? "Met at a conference" : ""]);
  const f = first[i % first.length], l = last[(i * 3) % last.length];
  contacts.push([f, l, `${slug(f)}.${slug(l)}@${domain}`, titles[i % titles.length], name, `+358 40 555 ${String(1000 + i).slice(-4)}`]);
  i++;
}

const toCsv = (rows: string[][], sep = ";") => rows.map((r) => r.map((c) => (/[";\n,]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(sep)).join("\r\n");
writeFileSync("samples/accounts.csv", "\uFEFF" + toCsv(accounts));
writeFileSync("samples/contacts.csv", "\uFEFF" + toCsv(contacts));
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Accounts");
ws.addRow(["Fake target list (invented data)"]);
accounts.forEach((r) => ws.addRow(r));
wb.xlsx.writeFile("samples/accounts.xlsx").then(() => console.log(`wrote ${accounts.length - 1} accounts, ${contacts.length - 1} contacts`));
