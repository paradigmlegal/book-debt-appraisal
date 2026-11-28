import { z } from "zod";

/**
 * Core data shapes for the engine. These are the contract a future
 * SvelteKit front end (or API route) will use, so keep them stable and
 * serialisable (plain JSON, ISO dates as strings).
 */

export const AGE_BANDS = ["current", "1-30", "31-60", "61-90", "91-180", "181-365", "1-2y", "2-6y", "6y+"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export const DebtorType = z.enum(["business", "individual", "unknown"]);
export type DebtorType = z.infer<typeof DebtorType>;

/** One normalised line of the ledger: usually one unpaid invoice. */
export const LedgerLine = z.object({
  debtorName: z.string(),
  /** UK company number if shown on the ledger (8 chars, e.g. 01234567 or SC123456). */
  companyNumber: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  /** ISO date YYYY-MM-DD */
  invoiceDate: z.string().nullable(),
  /** ISO date YYYY-MM-DD */
  dueDate: z.string().nullable(),
  /** Amount still outstanding, in pounds. Credit notes are negative. */
  amountOutstanding: z.number(),
  disputed: z.boolean(),
  debtorType: DebtorType,
  /** Free-text notes copied from the ledger (e.g. "paid £200 on account", "retention"). */
  notes: z.string().nullable(),
});
export type LedgerLine = z.infer<typeof LedgerLine>;

/** A normalised line plus fields the engine derives. */
export interface NormalisedLine extends LedgerLine {
  lineId: string;
  ageDays: number | null;
  ageBand: AgeBand | null;
}

export type ExtractionMethod = "xero" | "sage" | "quickbooks" | "generic-table" | "pdf-text" | "claude";

export interface ExtractionResult {
  method: ExtractionMethod;
  sourceFile: string;
  /** "As at" date printed on the report, if found (ISO). */
  reportDate: string | null;
  /** Company the ledger belongs to, if printed on the report. */
  ledgerOwner: string | null;
  lines: NormalisedLine[];
  /** Totals printed on the report, used to check nothing was missed. */
  printedTotal: number | null;
  warnings: string[];
}

/** Case-level answers from the insolvency practitioner. */
export const CaseAnswers = z.object({
  companyName: z.string(),
  companyNumber: z.string().nullable(),
  insolvencyType: z.enum(["CVL", "compulsory liquidation", "MVL", "administration", "CVA", "bankruptcy", "other"]),
  appointmentDate: z.string().nullable(),
  ipName: z.string().nullable(),
  ipFirm: z.string().nullable(),
  /** Does an invoice financier or lender hold a charge over the book debts? */
  chargeOverDebts: z.enum(["no", "yes-released", "yes-not-released", "unknown"]),
  chargeHolder: z.string().nullable(),
  /** Has anyone already tried to collect these debts since appointment? */
  collectionAttempted: z.enum(["none", "letters-sent", "agent-instructed", "legal-action-started"]),
  /** How complete are the records (invoices, contracts, delivery notes, correspondence)? */
  recordsCompleteness: z.enum(["full", "partial", "ledger-only"]),
  knownDisputesOrSetOff: z.string().nullable(),
  /** Debtors connected to the company or its directors (names as on the ledger). */
  connectedPartyDebtors: z.array(z.string()),
  notes: z.string().nullable(),
});
export type CaseAnswers = z.infer<typeof CaseAnswers>;

export type DebtorStatus =
  | "active"
  | "active-warning" // active but overdue filings, proposal to strike off, etc.
  | "in-insolvency"
  | "dissolved"
  | "not-found"
  | "not-a-company" // individuals, sole traders, partnerships
  | "unchecked";

export interface DebtorCheck {
  debtorName: string;
  status: DebtorStatus;
  companyNumber: string | null;
  registeredName: string | null;
  companyStatus: string | null;
  accountsType: string | null;
  accountsOverdue: boolean | null;
  confirmationStatementOverdue: boolean | null;
  hasInsolvencyHistory: boolean | null;
  incorporatedOn: string | null;
  /** How the match was made, so a reviewer can sanity check it. */
  matchedBy: "company-number" | "exact-name" | "fuzzy-name" | "none";
  source: "companies-house-api" | "stub" | "none";
  signals: string[];
}

export interface PricedLine extends NormalisedLine {
  debtorStatus: DebtorStatus;
  recoveryRate: number;
  expectedRecovery: number;
  /** Which rule factors were applied, readable by a human. */
  factors: { rule: string; multiplier: number }[];
  flags: string[];
}

export interface Appraisal {
  generatedAt: string;
  engineVersion: string;
  rulesVersion: string;
  caseAnswers: CaseAnswers;
  valuationDate: string;
  extraction: Omit<ExtractionResult, "lines">;
  lines: PricedLine[];
  debtorChecks: DebtorCheck[];
  totals: {
    lineCount: number;
    debtorCount: number;
    faceValue: number;
    expectedGrossRecovery: number;
    caseAdjustment: number;
    expectedNetRecovery: number;
    collectionCosts: number;
    suggestedOffer: number;
    offerAsPctOfFace: number;
  };
  /** "offer" or "no-offer" with the blocking reason. */
  decision: { kind: "offer" | "no-offer" | "refer-to-chris"; reasons: string[] };
  caseFlags: string[];
  byAgeBand: { band: AgeBand | "unknown"; faceValue: number; expectedRecovery: number; count: number }[];
}
