// Sample ledgers bundled into the server build (all invented data).
import northbank from "../../../samples/northbank-signage-xero.xlsx?inline";
import pennine from "../../../samples/pennine-joinery-sage.csv?inline";
import coastline from "../../../samples/coastline-events-messy.xlsx?inline";
import brightwater from "../../../samples/brightwater-digital-quickbooks.pdf?inline";
import northbankCase from "../../../samples/northbank-signage-xero.case.json";
import pennineCase from "../../../samples/pennine-joinery-sage.case.json";
import coastlineCase from "../../../samples/coastline-events-messy.case.json";
import brightwaterCase from "../../../samples/brightwater-digital-quickbooks.case.json";

export interface Sample {
  id: string;
  fileName: string;
  title: string;
  format: string;
  blurb: string;
  dataUrl: string;
  caseAnswers: unknown;
}

export const SAMPLES: Sample[] = [
  { id: "northbank", fileName: "northbank-signage-xero.xlsx", title: "Northbank Signage Ltd", format: "Xero Excel export", blurb: "Clean ledger, CVL, financier's charge released. Includes a dissolved and an insolvent debtor.", dataUrl: northbank, caseAnswers: northbankCase },
  { id: "pennine", fileName: "pennine-joinery-sage.csv", title: "Pennine Joinery Ltd", format: "Sage 50 CSV", blurb: "Construction debts with retentions, a dormant connected company and a 2019 invoice.", dataUrl: pennine, caseAnswers: pennineCase },
  { id: "coastline", fileName: "coastline-events-messy.xlsx", title: "Coastline Events & Catering Ltd", format: "Messy hand-made spreadsheet", blurb: "Mixed date formats, individuals, a disputed invoice and a director's loan account.", dataUrl: coastline, caseAnswers: coastlineCase },
  { id: "brightwater", fileName: "brightwater-digital-quickbooks.pdf", title: "Brightwater Digital Ltd", format: "QuickBooks PDF", blurb: "Administration, financier's charge NOT released, so no offer.", dataUrl: brightwater, caseAnswers: brightwaterCase },
];

export function sampleBytes(s: Sample): Uint8Array {
  return new Uint8Array(Buffer.from(s.dataUrl.slice(s.dataUrl.indexOf(",") + 1), "base64"));
}
