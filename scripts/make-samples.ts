/**
 * Generates the synthetic sample ledgers, case answers and Companies House
 * stub data. Every company, person and number here is invented. Company
 * numbers use the "ZZ" prefix, which Companies House doesn't issue, so they
 * can never match a real company.
 *
 *   npm run samples
 */
import { mkdir, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { ROOT_DIR } from "../src/index.js";
import type { ChCompanyProfile } from "../src/companies-house/index.js";

const SAMPLES = path.join(ROOT_DIR, "samples");
const FIXTURES = path.join(ROOT_DIR, "fixtures", "companies-house");

// ---------- Companies House stub data ----------
const co = (n: number, name: string, status: string, extra: Partial<ChCompanyProfile> = {}): ChCompanyProfile => ({
  company_number: `ZZ${String(n).padStart(6, "0")}`,
  company_name: name.toUpperCase(),
  company_status: status,
  type: "ltd",
  date_of_creation: "2012-04-02",
  has_insolvency_history: false,
  has_charges: false,
  accounts: { overdue: false, last_accounts: { type: "total-exemption-full", made_up_to: "2025-12-31" } },
  confirmation_statement: { overdue: false },
  ...extra,
});
const micro = { accounts: { overdue: false, last_accounts: { type: "micro-entity", made_up_to: "2025-09-30" } } };
const full = { accounts: { overdue: false, last_accounts: { type: "full", made_up_to: "2025-12-31" } }, has_charges: true };

const COMPANIES: ChCompanyProfile[] = [
  // Northbank Signage (Xero) debtors
  co(101, "Fernlea Retail Parks Limited", "active", full),
  co(102, "Quillon Dental Group Ltd", "active"),
  co(103, "Marrow & Finch Estate Agents Ltd", "active", micro),
  co(104, "Holloway Street Gym Ltd", "active", { company_status_detail: "active-proposal-to-strike-off", accounts: { overdue: true, last_accounts: { type: "micro-entity", made_up_to: "2023-03-31" } }, confirmation_statement: { overdue: true } }),
  co(105, "Tarnside Motor Company Limited", "liquidation", { has_insolvency_history: true }),
  co(106, "Brackwater Leisure Ltd", "dissolved", { date_of_cessation: "2026-06-17" }),
  co(107, "Kestrel Lane Pharmacy Ltd", "active", { date_of_creation: "2025-08-11", accounts: { overdue: false } }),
  co(108, "Oakmere Property Management Ltd", "active", micro),
  // Pennine Joinery (Sage) debtors
  co(201, "Calder Valley Homes Limited", "active", full),
  co(202, "Stannard Build Ltd", "active"),
  co(203, "Ribblesdale Construction Ltd", "administration", { has_insolvency_history: true }),
  co(204, "Moorcroft Developments Ltd", "active", { accounts: { overdue: true, last_accounts: { type: "small", made_up_to: "2024-06-30" } } }),
  co(205, "Pennine Joinery Holdings Ltd", "active", { accounts: { overdue: false, last_accounts: { type: "dormant", made_up_to: "2025-12-31" } } }),
  co(206, "Hebden Interiors Ltd", "active", micro),
  // Coastline Events (messy) debtors
  co(114, "Seaview Hotels Ltd", "active"),
  co(301, "Harrowgate Wedding Venues Ltd", "active", micro),
  co(302, "Saltmarsh Brewing Co Ltd", "active", { date_of_creation: "2025-01-20" }),
  co(303, "Penhallow Golf Club Limited", "active", full),
  co(304, "Gullrock Festivals Ltd", "liquidation", { has_insolvency_history: true }),
  // Brightwater Digital (PDF) debtors
  co(401, "Arden Vale Logistics Ltd", "active", full),
  co(402, "Mistral Software Holdings Ltd", "active"),
  co(403, "Pebblestone Insurance Brokers Ltd", "active"),
  co(404, "Westmarch Clinics Ltd", "active", micro),
];

// ---------- helpers ----------
const AS_AT = "2026-10-31";
const d = (s: string) => new Date(s + "T00:00:00Z");
const ukDate = (s: string) => s.split("-").reverse().join("/");
const addDays = (s: string, n: number) => new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10);
const ageAt = (due: string, asAt = AS_AT) => Math.round((Date.parse(asAt) - Date.parse(due)) / 86400000);

// ---------- 1. Xero: Aged Receivables Detail (xlsx) ----------
type Inv = { contact: string; num: string; ref?: string; date: string; terms?: number; amount: number };
const NORTHBANK: Inv[] = [
  { contact: "Fernlea Retail Parks Limited", num: "INV-2291", ref: "Unit 4 fascia", date: "2026-08-14", amount: 8640.0 },
  { contact: "Fernlea Retail Parks Limited", num: "INV-2310", ref: "Car park totems", date: "2026-09-02", amount: 4212.0 },
  { contact: "Quillon Dental Group Ltd", num: "INV-2244", ref: "Reception signage x3 sites", date: "2026-06-19", amount: 5130.0 },
  { contact: "Marrow & Finch Estate Agents Ltd", num: "INV-2198", ref: "Window vinyls", date: "2026-04-03", amount: 1188.0 },
  { contact: "Marrow & Finch Estate Agents Ltd", num: "INV-2255", ref: "Board reprint", date: "2026-07-01", amount: 396.0 },
  { contact: "Holloway Street Gym Ltd", num: "INV-2103", ref: "Illuminated sign", date: "2025-11-20", amount: 3420.0 },
  { contact: "Tarnside Motor Company Limited", num: "INV-2150", ref: "Showroom graphics", date: "2026-01-28", amount: 6018.0 },
  { contact: "Brackwater Leisure Ltd", num: "INV-1987", ref: "Wayfinding", date: "2025-03-11", amount: 2604.0 },
  { contact: "Kestrel Lane Pharmacy Ltd", num: "INV-2318", ref: "Projecting sign", date: "2026-09-25", amount: 1476.0 },
  { contact: "Oakmere Property Management Ltd", num: "INV-2276", ref: "Site boards (disputed - wrong colour)", date: "2026-07-22", amount: 2280.0 },
  { contact: "Oakmere Property Management Ltd", num: "CN-0144", ref: "Credit - fitting delay", date: "2026-08-05", amount: -300.0 },
  { contact: "The Crown & Anchor (Mr P Treloar)", num: "INV-2264", ref: "Pub sign repaint", date: "2026-07-09", amount: 864.0 },
  { contact: "Vantage Print Partners", num: "INV-2299", ref: "Subcontract print", date: "2026-08-20", amount: 1740.0 },
];

function xeroBuckets(due: string): number {
  const a = ageAt(due);
  if (a <= 0) return 0; // Current
  if (a <= 30) return 1; // < 1 Month
  if (a <= 60) return 2;
  if (a <= 90) return 3;
  if (a <= 120) return 4;
  return 5; // Older
}

async function makeXero() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Aged Receivables Detail");
  ws.addRow(["Aged Receivables Detail"]);
  ws.addRow(["Northbank Signage Ltd"]);
  ws.addRow(["As at 31 October 2026"]);
  ws.addRow(["Ageing by due date"]);
  ws.addRow([]);
  ws.addRow(["Invoice Date", "Invoice Number", "Reference", "Contact", "Due Date", "Current", "< 1 Month", "1 Month", "2 Months", "3 Months", "Older", "Total"]);
  const contacts = [...new Set(NORTHBANK.map((i) => i.contact))];
  let grand = 0;
  for (const c of contacts) {
    let sub = 0;
    for (const inv of NORTHBANK.filter((i) => i.contact === c)) {
      const due = addDays(inv.date, 30);
      const buckets: (number | null)[] = [null, null, null, null, null, null];
      buckets[xeroBuckets(due)] = inv.amount;
      ws.addRow([d(inv.date), inv.num, inv.ref ?? "", c, d(due), ...buckets, inv.amount]);
      sub += inv.amount;
    }
    ws.addRow(["", "", "", `Total ${c}`, "", null, null, null, null, null, null, Math.round(sub * 100) / 100]);
    grand += sub;
  }
  ws.addRow([]);
  ws.addRow(["Total", "", "", "", "", null, null, null, null, null, null, Math.round(grand * 100) / 100]);
  ws.getColumn(1).numFmt = "dd mmm yyyy";
  ws.getColumn(5).numFmt = "dd mmm yyyy";
  await wb.xlsx.writeFile(path.join(SAMPLES, "northbank-signage-xero.xlsx"));
}

// ---------- 2. Sage 50: Aged Debtors Analysis (csv) ----------
const PENNINE = [
  ["CVH001", "Calder Valley Homes Limited", "SI", "2026-07-15", "14022", "Plot 12-18 staircases", 11880.0],
  ["CVH001", "Calder Valley Homes Limited", "SI", "2026-02-27", "13871", "Retention 5% Phase 1", 2450.0],
  ["STB002", "Stannard Build Ltd", "SI", "2026-08-08", "14040", "Doorsets Hall Lane", 6324.0],
  ["STB002", "Stannard Build Ltd", "SC", "2026-08-30", "CR221", "Credit - damaged doors", -612.0],
  ["RBC003", "Ribblesdale Construction Ltd", "SI", "2026-05-12", "13950", "Kitchens block B", 9150.0],
  ["MCD004", "Moorcroft Developments Ltd", "SI", "2025-12-04", "13702", "Windows - disputed snagging", 4870.0],
  ["MCD004", "Moorcroft Developments Ltd", "SI", "2026-03-19", "13899", "Retention 3% Ashby Rd", 1320.0],
  ["PJH005", "Pennine Joinery Holdings Ltd", "SI", "2026-06-30", "13999", "Management charge", 18000.0],
  ["HEB006", "Hebden Interiors Ltd", "SI", "2026-09-04", "14061", "Shopfit joinery", 3216.0],
  ["HEB006", "Hebden Interiors Ltd", "SI", "2026-09-18", "14066", "Extras", 486.0],
  ["GRE007", "Mr A Greenhalgh", "SI", "2026-04-22", "13920", "Bespoke wardrobes", 2940.0],
  ["OLD008", "Lister Mill Lofts Ltd", "SI", "2019-10-03", "11204", "Balance of account", 1575.0],
] as const;

function sageBucket(date: string, asAt: string): number {
  // Sage ages by invoice date in monthly periods: Current, Period 1, 2, 3, Older.
  const months = (Date.parse(asAt) - Date.parse(date)) / (30.4 * 86400000);
  if (months < 1) return 0;
  if (months < 2) return 1;
  if (months < 3) return 2;
  if (months < 4) return 3;
  return 4;
}

async function makeSage() {
  const asAt = "2026-09-30";
  const rows: (string | number)[][] = [
    ["Pennine Joinery Ltd"],
    ["Aged Debtors Analysis (Detailed)"],
    [`Date: ${ukDate(asAt)}`],
    ["Customer From: ", "Customer To: ZZZZZZZZ"],
    [],
    ["A/C", "Name", "Type", "Date", "Ref", "Details", "Balance", "Future", "Current", "Period 1", "Period 2", "Period 3", "Older"],
  ];
  let total = 0;
  for (const [ac, name, type, date, ref, details, bal] of PENNINE) {
    const b: (string | number)[] = ["0.00", "0.00", "0.00", "0.00", "0.00", "0.00"];
    b[1 + sageBucket(date, asAt)] = bal.toFixed(2);
    rows.push([ac, name, type, ukDate(date), ref, details, bal.toFixed(2), ...b]);
    total += bal;
  }
  rows.push([]);
  rows.push(["Totals:", "", "", "", "", "", total.toFixed(2)]);
  const csv = rows.map((r) => r.map((c) => (/[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");
  await writeFile(path.join(SAMPLES, "pennine-joinery-sage.csv"), csv);
}

// ---------- 3. Messy hand-made spreadsheet (xlsx) ----------
async function makeMessy() {
  const wb = new ExcelJS.Workbook();
  const notes = wb.addWorksheet("Notes");
  notes.addRow(["Sue's list - ask Dave about the Gullrock one"]);
  const ws = wb.addWorksheet("Debtors");
  ws.addRow(["COASTLINE EVENTS - money owed to us (updated by Sue, roughly end Aug)"]);
  ws.mergeCells("A1:G1");
  ws.addRow(["(not including deposits we're holding)"]);
  ws.addRow([]);
  ws.addRow(["Customer", "Inv no.", "Date", "Due", "Amount o/s", "Disputed?", "Comments"]);
  const data: (string | number | Date | null)[][] = [
    ["Seaview Hotels Ltd (Co No ZZ000114)", "1043", "3rd March 2026", "", "£3,450.00", "", "Spring conference AV"],
    ["Seaview Hotels Ltd (Co No ZZ000114)", "1078", d("2026-05-20"), d("2026-06-19"), 1980, "", ""],
    [null, null, null, null, null, null, null],
    ["Harrowgate Wedding Venues", "1052", "14/04/26", "14/05/26", "2,760", "Y", "Say marquee was late - complaint"],
    ["Harrowgate Wedding Venues", "1090", "06/06/26", "", "£1,140.00", "", "paid £200 on account in July"],
    ["Mrs J Pembury", "1061", "2 May 2026", "", "£985.00", "", "Wedding - balance"],
    ["D. Okoro t/a Okoro Photography", "1066", "11/05/2026", "", "420", "", ""],
    ["NB Sue to check the next ones", null, null, null, null, null, null],
    ["Saltmarsh Brewing Co", "1083", d("2026-06-02"), "", "£2,315.50", "", "Beer festival staging"],
    ["Penhallow Golf Club", "1097", d("2026-07-01"), d("2026-07-31"), "6,200.00", "", "Open day catering"],
    ["Penhallow Golf Club", "CR12", d("2026-07-15"), "", "(350.00)", "", "credit - short on staff"],
    ["Gullrock Festivals Ltd", "0998", "28/09/2025", "", "£12,480.00", "", "Main stage hire - they went bust?"],
    ["Coastline Events (Dave's loan acct)", "J-04", "01/01/2026", "", "£7,500.00", "", "director owes - check with accountant"],
    ["Subtotal", null, null, null, "£38,880.50", null, null],
    [null, null, null, null, null, null, null],
    ["TOTAL", null, null, null, "£38,880.50", null, null],
  ];
  for (const r of data) ws.addRow(r);
  ws.getColumn(3).numFmt = "dd/mm/yyyy";
  await wb.xlsx.writeFile(path.join(SAMPLES, "coastline-events-messy.xlsx"));
}

// ---------- 4. QuickBooks A/R Aging Detail (pdf) ----------
const BRIGHTWATER = [
  ["2026-09-30", "Invoice", "BW-6120", "Arden Vale Logistics Ltd", 14, 21600.0],
  ["2026-08-29", "Invoice", "BW-6088", "Arden Vale Logistics Ltd", 30, 21600.0],
  ["2026-07-17", "Invoice", "BW-6035", "Mistral Software Holdings Ltd", 30, 9870.0],
  ["2026-06-05", "Invoice", "BW-5990", "Pebblestone Insurance Brokers Ltd", 30, 4500.0],
  ["2026-03-12", "Invoice", "BW-5871", "Westmarch Clinics Ltd", 30, 3960.0],
  ["2026-09-10", "Credit Note", "BW-C114", "Mistral Software Holdings Ltd", 0, -1250.0],
] as const;

async function makePdf() {
  const file = path.join(SAMPLES, "brightwater-digital-quickbooks.pdf");
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
  const stream = createWriteStream(file);
  doc.pipe(stream);
  doc.font("Helvetica-Bold").fontSize(13).text("Brightwater Digital Ltd", 36, 36);
  doc.fontSize(11).text("A/R Aging Detail", 36, 54);
  doc.font("Helvetica").fontSize(9).text("As of 31 October 2026", 36, 70);
  const cols = [
    { h: "Date", x: 36, w: 70 }, { h: "Transaction Type", x: 110, w: 90 }, { h: "Num", x: 205, w: 60 },
    { h: "Customer", x: 270, w: 200 }, { h: "Due Date", x: 475, w: 70 }, { h: "Past Due", x: 550, w: 55, right: true },
    { h: "Amount", x: 610, w: 80, right: true }, { h: "Open Balance", x: 695, w: 90, right: true },
  ];
  let y = 100;
  doc.font("Helvetica-Bold");
  for (const c of cols) doc.text(c.h, c.x, y, { width: c.w, align: c.right ? "right" : "left", lineBreak: false });
  doc.font("Helvetica");
  y += 18;
  const money = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2 });
  const groups: [string, (age: number) => boolean][] = [
    ["Current", (a) => a <= 0], ["1 - 30 days past due", (a) => a > 0 && a <= 30], ["31 - 60 days past due", (a) => a > 30 && a <= 60],
    ["61 - 90 days past due", (a) => a > 60 && a <= 90], ["91 or more days past due", (a) => a > 90],
  ];
  let grand = 0;
  for (const [label, test] of groups) {
    const items = BRIGHTWATER.filter(([date, , , , terms]) => test(ageAt(addDays(date, terms))));
    if (!items.length) continue;
    doc.font("Helvetica-Bold").text(label, 36, y, { lineBreak: false }); doc.font("Helvetica");
    y += 14;
    let sub = 0;
    for (const [date, type, num, cust, terms, amt] of items) {
      const due = addDays(date, terms);
      const vals = [ukDate(date), type, num, cust, ukDate(due), String(Math.max(0, ageAt(due))), money(amt), money(amt)];
      cols.forEach((c, i) => doc.text(vals[i], c.x, y, { width: c.w, align: c.right ? "right" : "left", lineBreak: false }));
      y += 14;
      sub += amt;
    }
    doc.font("Helvetica-Bold").text(`Total for ${label}`, 36, y, { lineBreak: false });
    doc.text(money(sub), 695, y, { width: 90, align: "right", lineBreak: false }); doc.font("Helvetica");
    y += 20;
    grand += sub;
  }
  doc.font("Helvetica-Bold").text("TOTAL", 36, y, { lineBreak: false });
  doc.text(money(grand), 695, y, { width: 90, align: "right", lineBreak: false });
  doc.end();
  await new Promise<void>((res) => stream.on("finish", () => res()));
}

// ---------- case answers ----------
const CASES: Record<string, object> = {
  "northbank-signage-xero": {
    companyName: "Northbank Signage Ltd", companyNumber: "ZZ900001", insolvencyType: "CVL", appointmentDate: "2026-10-09",
    ipName: "Sample IP", ipFirm: "Example Recovery LLP", chargeOverDebts: "yes-released", chargeHolder: "Example Invoice Finance Ltd",
    collectionAttempted: "letters-sent", recordsCompleteness: "full",
    knownDisputesOrSetOff: "Oakmere say the boards were the wrong colour.", connectedPartyDebtors: [], notes: null,
  },
  "pennine-joinery-sage": {
    companyName: "Pennine Joinery Ltd", companyNumber: "ZZ900002", insolvencyType: "compulsory liquidation", appointmentDate: "2026-09-22",
    ipName: "Official Receiver (sample)", ipFirm: null, chargeOverDebts: "no", chargeHolder: null,
    collectionAttempted: "none", recordsCompleteness: "partial",
    knownDisputesOrSetOff: "Moorcroft claim snagging costs; retentions depend on defects periods.",
    connectedPartyDebtors: ["Pennine Joinery Holdings Ltd"], notes: "Holdings company is owned by the director.",
  },
  "coastline-events-messy": {
    companyName: "Coastline Events & Catering Ltd", companyNumber: "ZZ900003", insolvencyType: "CVL", appointmentDate: "2026-09-01",
    ipName: "Sample IP", ipFirm: "Example Insolvency Ltd", chargeOverDebts: "no", chargeHolder: null,
    collectionAttempted: "letters-sent", recordsCompleteness: "ledger-only",
    knownDisputesOrSetOff: null, connectedPartyDebtors: ["Coastline Events (Dave's loan acct)"], notes: "Director's loan account appears on the ledger.",
  },
  "brightwater-digital-quickbooks": {
    companyName: "Brightwater Digital Ltd", companyNumber: "ZZ900004", insolvencyType: "administration", appointmentDate: "2026-10-20",
    ipName: "Sample Administrator", ipFirm: "Example Advisory LLP", chargeOverDebts: "yes-not-released", chargeHolder: "Example Commercial Finance plc",
    collectionAttempted: "agent-instructed", recordsCompleteness: "full",
    knownDisputesOrSetOff: null, connectedPartyDebtors: [], notes: null,
  },
};

await mkdir(SAMPLES, { recursive: true });
await mkdir(FIXTURES, { recursive: true });
await writeFile(path.join(FIXTURES, "companies.json"), JSON.stringify({ _note: "Synthetic Companies House profiles for testing. Not real companies.", companies: COMPANIES }, null, 2));
await Promise.all([makeXero(), makeSage(), makeMessy(), makePdf()]);
for (const [name, answers] of Object.entries(CASES)) {
  await writeFile(path.join(SAMPLES, `${name}.case.json`), JSON.stringify(answers, null, 2));
}
console.log("Samples written to", SAMPLES);
