import type { ExtractionMethod, LedgerLine } from "../types.js";
import {
  extractCompanyNumber, guessDebtorType, looksDisputed, normaliseCompanyNumber,
  parseDate, parseMoney, round2, stripCompanyNumber,
} from "../util/parse.js";

/**
 * Rule-based reader for aged debtor reports laid out as a table (CSV, Excel,
 * or a PDF turned into rows). Handles the common Xero / Sage / QuickBooks
 * layouts and simple hand-made spreadsheets. Anything it can't make sense of
 * is reported in `warnings` so the caller can fall back to Claude.
 */

export type Cell = string | number | Date | null;
export type Grid = Cell[][];

type Field =
  | "debtorName" | "accountCode" | "companyNumber" | "invoiceNumber" | "invoiceDate" | "dueDate"
  | "amount" | "bucket" | "notes" | "disputed" | "type";

// Order matters: the first alias list a header matches wins.
const ALIASES: [Field, RegExp][] = [
  ["companyNumber", /^(company|co\.?|reg(istration)?|crn)\s*(no\.?|number|#)?$|^crn$/i],
  ["accountCode", /^(a\/c|acc(ount)?\s*(code|ref|no\.?)?|cust(omer)?\s*(code|ref|id))$/i],
  ["debtorName", /^(contact|customer|customer name|name|debtor|debtor name|client|account name|company|company name)$/i],
  ["invoiceNumber", /^(invoice\s*(number|no\.?|#|ref)?|inv\.?\s*(no\.?|#)?|ref(erence)?|num|no\.?|number|doc(ument)?\s*(no\.?)?|transaction\s*(no\.?|number))$/i],
  ["invoiceDate", /^(invoice\s*date|inv\.?\s*date|date|transaction\s*date|txn\s*date|issued)$/i],
  ["dueDate", /^(due\s*date|due|date\s*due|payment\s*due)$/i],
  ["amount", /^(open\s*balance|balance|balance\s*due|outstanding|amount\s*(due|outstanding|o\/s)|o\/s|total|total\s*due|amount|value|gross)(\s*\(?£\)?)?$/i],
  ["bucket", /^(current|future|not\s*(yet\s*)?due|<\s*1\s*month|\d+\s*months?|older|period\s*\d|\d+\s*-\s*\d+(\s*days)?|\d+\s*(and|\+)\s*(over|days)?|over\s*\d+(\s*days)?|\d+\+?\s*days?)$/i],
  ["notes", /^(notes?|comments?|details|memo|description|remarks)$/i],
  ["disputed", /^(disputed?|in\s*dispute|query|queried)\??$/i],
  ["type", /^(type|transaction\s*type|trans\.?\s*type)$/i],
];

const AMOUNT_PRIORITY = [/open\s*balance/i, /^balance/i, /outstanding|o\/s/i, /amount\s*due|balance\s*due/i, /^total/i, /amount|value|gross/i];

function cellText(c: Cell): string {
  if (c == null) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).trim();
}

function matchField(header: string): Field | null {
  const h = header.replace(/[:*]+$/, "").trim();
  if (!h) return null;
  for (const [f, re] of ALIASES) if (re.test(h)) return f;
  return null;
}

export interface TableReadResult {
  method: ExtractionMethod;
  reportDate: string | null;
  ledgerOwner: string | null;
  printedTotal: number | null;
  lines: LedgerLine[];
  warnings: string[];
  /** 0 to 1: how sure the rule-based reader is that it understood the file. */
  confidence: number;
}

export interface TableReadOptions {
  /** Used when the ledger has no due date column (Sage often doesn't). */
  defaultPaymentTermsDays: number;
}

export function detectFormat(topText: string): ExtractionMethod {
  if (/aged receivables/i.test(topText)) return "xero";
  if (/aged debtors|sage/i.test(topText)) return "sage";
  if (/a\/r aging|ar aging|accounts receivable aging|quickbooks/i.test(topText)) return "quickbooks";
  return "generic-table";
}

function findHeaderRow(grid: Grid): number {
  let best = -1, bestScore = 0;
  for (let r = 0; r < Math.min(grid.length, 40); r++) {
    const fields = grid[r].map((c) => (typeof c === "string" ? matchField(c) : null));
    const set = new Set(fields.filter(Boolean));
    let score = set.size;
    if (!set.has("amount") && !set.has("bucket")) score -= 2;
    if (!set.has("debtorName") && !set.has("accountCode")) score -= 1;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return bestScore >= 2 ? best : -1;
}

function findReportDate(rows: string[]): string | null {
  for (const t of rows) {
    const m = t.match(/\b(?:as\s+(?:at|of)|date\s*:|report\s+date\s*:?|ageing\s+date\s*:?|aged\s+as\s+at)\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}|[A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
    if (m) {
      const d = parseDate(m[1].trim());
      if (d) return d;
    }
  }
  return null;
}

export function readTable(grid: Grid, opts: TableReadOptions): TableReadResult {
  const warnings: string[] = [];
  const headerRow = findHeaderRow(grid);
  const topRows = grid.slice(0, Math.max(headerRow, 0) + 1).map((r) => r.map(cellText).filter(Boolean).join(" "));
  const method = detectFormat(topRows.join("\n"));
  const reportDate = findReportDate(topRows);
  const ledgerOwner = headerRow > 0 ? guessOwner(topRows.slice(0, headerRow)) : null;

  if (headerRow < 0) {
    return { method, reportDate, ledgerOwner, printedTotal: null, lines: [], warnings: ["Could not find a header row (columns such as customer name and amount)."], confidence: 0 };
  }

  const headers = grid[headerRow].map(cellText);
  const col: Partial<Record<Field, number>> = {};
  const bucketCols: number[] = [];
  const amountCandidates: number[] = [];
  headers.forEach((h, i) => {
    const f = matchField(h);
    if (!f) return;
    if (f === "bucket") bucketCols.push(i);
    else if (f === "amount") amountCandidates.push(i);
    else if (col[f] == null) col[f] = i;
  });
  // A second "date" header after the invoice date is usually the due date.
  if (col.dueDate == null) {
    const dateCols = headers.map((h, i) => (/date/i.test(h) ? i : -1)).filter((i) => i >= 0 && i !== col.invoiceDate);
    if (dateCols.length) col.dueDate = dateCols[0];
  }
  for (const re of AMOUNT_PRIORITY) {
    const hit = amountCandidates.find((i) => re.test(headers[i]));
    if (hit != null) { col.amount = hit; break; }
  }
  if (col.amount == null && bucketCols.length === 0) {
    warnings.push("No amount, balance or ageing columns found.");
  }
  if (col.amount == null && bucketCols.length) warnings.push("No total column; summed the ageing columns instead.");
  if (col.debtorName == null && col.accountCode == null) warnings.push("No customer name column; relying on group headings.");
  if (col.dueDate == null) warnings.push(`No due date column; assumed ${opts.defaultPaymentTermsDays}-day terms from invoice date.`);

  const lines: LedgerLine[] = [];
  let currentDebtor: string | null = null;
  let printedTotal: number | null = null;
  let lastTotal: number | null = null;
  let skippedNoDebtor = 0;

  const amountOf = (row: Cell[]): number | null => {
    if (col.amount != null) return parseMoney(row[col.amount]);
    if (!bucketCols.length) return null;
    let sum = 0, any = false;
    for (const i of bucketCols) {
      const v = parseMoney(row[i]);
      if (v != null) { sum += v; any = true; }
    }
    return any ? round2(sum) : null;
  };

  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r];
    const texts = row.map(cellText);
    if (texts.every((t) => !t)) continue;
    // Repeated header (page breaks in PDFs and printed reports)
    if (texts.filter((t) => matchField(t)).length >= 3) continue;

    const amount = amountOf(row);
    const joined = texts.filter(Boolean).join(" ");
    const isTotalRow = /\b(sub-?)?totals?\b/i.test(joined) && !(col.invoiceNumber != null && texts[col.invoiceNumber] && /\d/.test(texts[col.invoiceNumber]) && !/total/i.test(texts[col.invoiceNumber]));
    if (isTotalRow) {
      if (amount != null) {
        lastTotal = amount;
        if (/^(grand\s+)?totals?:?$|^report\s+total|^total\s+(aged|debtors|receivables|outstanding|a\/r|ar)|^grand total/i.test(texts.find(Boolean) ?? "")) printedTotal = amount;
      }
      continue;
    }

    const nameCell = col.debtorName != null ? texts[col.debtorName] : "";
    const codeCell = col.accountCode != null ? texts[col.accountCode] : "";
    const hasDate = (col.invoiceDate != null && parseDate(row[col.invoiceDate]) != null) || (col.dueDate != null && parseDate(row[col.dueDate]) != null);

    if (amount == null || (amount === 0 && !hasDate)) {
      // Probably a group heading such as "Customer: Acme Ltd" or "ACME01 Acme Ltd".
      const heading = nameCell || texts.find((t) => t && !parseMoney(t) && !parseDate(t)) || "";
      if (heading && !/^(page\s+\d|printed|continued|notes?:)/i.test(heading)) {
        currentDebtor = heading.replace(/^(customer|client|debtor|account)\s*[:\-]\s*/i, "").trim();
      }
      continue;
    }
    if (amount === 0) continue;

    let debtor = nameCell || currentDebtor || codeCell;
    if (!debtor) { skippedNoDebtor++; continue; }
    debtor = debtor.replace(/^(customer|client|debtor)\s*[:\-]\s*/i, "").trim();

    const typeText = col.type != null ? texts[col.type] : "";
    const typeNote = /^(inv(oice)?|si|sales invoice)?$/i.test(typeText) ? "" : /^(sc|cr|cn|credit\s*note|credit)$/i.test(typeText) ? "Credit note" : /^(sa|payment|pmt)$/i.test(typeText) ? "Payment on account" : typeText;
    const notes = [col.notes != null ? texts[col.notes] : "", typeNote].filter(Boolean).join("; ") || null;
    const disputeCell = col.disputed != null ? texts[col.disputed] : "";
    const disputed = /^(y|yes|true|1|x|disputed)$/i.test(disputeCell) || looksDisputed(notes);
    const coNo = normaliseCompanyNumber(col.companyNumber != null ? texts[col.companyNumber] : null) ?? extractCompanyNumber(debtor);
    const cleanName = stripCompanyNumber(debtor);

    const invoiceDate = col.invoiceDate != null ? parseDate(row[col.invoiceDate]) : null;
    let dueDate = col.dueDate != null ? parseDate(row[col.dueDate]) : null;
    if (!dueDate && invoiceDate) {
      const d = new Date(Date.parse(invoiceDate) + opts.defaultPaymentTermsDays * 86400000);
      dueDate = d.toISOString().slice(0, 10);
    }

    lines.push({
      debtorName: cleanName,
      companyNumber: coNo,
      invoiceNumber: col.invoiceNumber != null ? texts[col.invoiceNumber] || null : null,
      invoiceDate,
      dueDate,
      amountOutstanding: amount,
      disputed,
      debtorType: guessDebtorType(cleanName),
      notes,
    });
  }

  if (printedTotal == null) printedTotal = lastTotal;
  if (skippedNoDebtor) warnings.push(`${skippedNoDebtor} row(s) had an amount but no customer, and were skipped.`);

  // Confidence: did we find the basics, and does our sum match the printed total?
  let confidence = 0.4;
  if (lines.length) confidence += 0.2;
  if (col.debtorName != null || col.accountCode != null) confidence += 0.1;
  if (col.invoiceDate != null || col.dueDate != null) confidence += 0.1;
  const sum = round2(lines.reduce((s, l) => s + l.amountOutstanding, 0));
  if (printedTotal != null) {
    if (Math.abs(sum - printedTotal) <= Math.max(1, Math.abs(printedTotal) * 0.001)) confidence += 0.2;
    else {
      confidence -= 0.3;
      warnings.push(`Extracted lines sum to £${sum.toFixed(2)} but the report total is £${printedTotal.toFixed(2)}.`);
    }
  } else {
    warnings.push("No report total found to check the extraction against.");
  }
  return { method, reportDate, ledgerOwner, printedTotal, lines, warnings, confidence: Math.max(0, Math.min(1, confidence)) };
}

function guessOwner(rows: string[]): string | null {
  for (const t of rows) {
    if (/\b(ltd|limited|plc|llp)\b/i.test(t) && !/aged|report|as at|as of/i.test(t)) return t.replace(/\s*\(.*$/, "").trim();
  }
  return null;
}
