import { readFile } from "node:fs/promises";
import defaultRules from "../config/pricing-rules.json" with { type: "json" };
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkDebtors, makeLookup, type CompanyLookup } from "./companies-house/index.js";
import { ingestLedger, type ExtractionMode } from "./ingest/index.js";
import { priceLedger, type PricingRules } from "./pricing/index.js";
import { CaseAnswers, type Appraisal } from "./types.js";

export * from "./types.js";
export { renderMarkdown } from "./report/markdown.js";
export type { PricingRules } from "./pricing/index.js";

export const ENGINE_VERSION = "0.1.0";
/** Repo root when run from source (CLI, scripts, tests). Not meaningful inside a bundled server build. */
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Pricing rules: the bundled config/pricing-rules.json, or a file you pass. */
export async function loadRules(file?: string): Promise<PricingRules> {
  if (!file) return structuredClone(defaultRules) as unknown as PricingRules;
  return JSON.parse(await readFile(file, "utf8"));
}

export interface AppraiseInput {
  ledger: { fileName: string; bytes: Uint8Array };
  caseAnswers: unknown;
  /** Defaults to today (UTC). */
  valuationDate?: string;
  extractionMode?: ExtractionMode;
  rules?: PricingRules;
  /** Defaults to live Companies House if COMPANIES_HOUSE_API_KEY is set, else the stub. */
  companyLookup?: CompanyLookup;
  forceStubCompaniesHouse?: boolean;
}

/**
 * The one function a front end needs: ledger file + IP's answers in,
 * appraisal out. Nothing is written to disk except the Companies House cache.
 */
export async function appraise(input: AppraiseInput): Promise<Appraisal> {
  const caseAnswers = CaseAnswers.parse(input.caseAnswers);
  const valuationDate = input.valuationDate ?? new Date().toISOString().slice(0, 10);
  const rules = input.rules ?? (await loadRules());
  const extraction = await ingestLedger(input.ledger.fileName, input.ledger.bytes, {
    mode: input.extractionMode ?? "auto",
    valuationDate,
  });
  const lookup = input.companyLookup ?? makeLookup({ stub: input.forceStubCompaniesHouse });
  const debtorChecks = await checkDebtors(extraction.lines, lookup, valuationDate);
  const priced = priceLedger(extraction.lines, debtorChecks, caseAnswers, rules, valuationDate);
  const { lines: _l, ...extractionMeta } = extraction;
  return {
    generatedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    rulesVersion: rules.version,
    caseAnswers,
    valuationDate,
    extraction: extractionMeta,
    debtorChecks,
    ...priced,
  };
}
