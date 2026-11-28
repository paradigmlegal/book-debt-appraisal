/** Small, dependency-free parsers for the messy values found in ledgers. */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * Parse a date as it appears in a UK ledger. Day-first is assumed for
 * numeric dates (UK convention); ISO and "12 Mar 2026" style are also handled.
 */
export function parseDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    // Excel serial date (days since 1899-12-30)
    if (value > 20000 && value < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
      return dt.toISOString().slice(0, 10);
    }
    return null;
  }
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([A-Za-z]{3,9})[\s\-,]+(\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon) return iso(+m[3], mon, +m[1]);
  }
  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mon) return iso(+m[3], mon, +m[2]);
  }
  return null;
}

/**
 * Parse a money amount: "£1,234.50", "(123.45)", "-50", "1,000.00 CR", "1.2k".
 * Returns null when the cell isn't a number.
 */
export function parseMoney(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return isFinite(value) ? round2(value) : null;
  let s = String(value).trim();
  if (s === "-" || s === "–") return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/\bCR\b/i.test(s)) { neg = true; s = s.replace(/\bCR\b/i, ""); }
  s = s.replace(/\bDR\b/i, "").replace(/GBP/i, "").replace(/[£\s,]/g, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  let mult = 1;
  if (/k$/i.test(s)) { mult = 1000; s = s.slice(0, -1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s) * mult;
  return round2(neg ? -n : n);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const CO_NO = /\b(?:co(?:mpany)?\.?\s*(?:no\.?|number|reg\.?)\s*:?\s*)?((?:SC|NI|OC|SO|NC|R0|ZZ)\d{6}|\d{8})\b/i;

/** Pull a UK company number out of text such as "Acme Ltd (Co. No. 01234567)". */
export function extractCompanyNumber(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = String(text).match(CO_NO);
  return m ? m[1].toUpperCase() : null;
}

/** Remove a company number annotation from a debtor name. */
export function stripCompanyNumber(name: string): string {
  return name
    .replace(/\(\s*(?:co(?:mpany)?\.?\s*(?:no\.?|number|reg\.?)\s*:?\s*)?(?:(?:SC|NI|OC|SO|NC|R0|ZZ)\d{6}|\d{8})\s*\)/i, "")
    .replace(/\s*[-–,]?\s*co(?:mpany)?\.?\s*(?:no\.?|number)\s*:?\s*(?:(?:SC|NI|OC|SO|NC|R0|ZZ)\d{6}|\d{8})/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function normaliseCompanyNumber(n: string | null | undefined): string | null {
  if (!n) return null;
  const s = String(n).trim().toUpperCase().replace(/\s/g, "");
  if (/^\d{1,8}$/.test(s)) return s.padStart(8, "0");
  if (/^[A-Z]{2}\d{6}$/.test(s)) return s;
  return null;
}

const BUSINESS = /\b(ltd|limited|plc|llp|lp|inc|group|holdings|cic|co-?op|partnership|& co|and co|trust|council|nhs|school|academy|services|solutions|enterprises|uk)\b\.?$|\b(ltd|limited|plc|llp)\b/i;
const INDIVIDUAL = /(^|\()\s*(mr|mrs|ms|miss|dr|prof|sir|mx)\.?\s|\bt\/a\b|\btrading as\b/i;

/** Rough business-or-individual guess from the debtor name alone. */
export function guessDebtorType(name: string): "business" | "individual" | "unknown" {
  if (INDIVIDUAL.test(name)) return "individual";
  if (BUSINESS.test(name)) return "business";
  return "unknown";
}

const DISPUTE = /\b(disput\w*|quer(y|ied)|contest\w*|complain\w*|withh[eo]ld\w*|refus\w*|on hold|chargeback|faulty|defect\w*|set[- ]?off|counterclaim)\b/i;
export function looksDisputed(text: string | null | undefined): boolean {
  return !!text && DISPUTE.test(text);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
}

/** Normalise a company name for matching: lower case, drop suffixes and punctuation. */
export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(the|limited|ltd|plc|llp|uk|company|co)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(normaliseName(a).split(" ").filter(Boolean));
  const tb = new Set(normaliseName(b).split(" ").filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}
