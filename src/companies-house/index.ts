import { readFile, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import stubFixture from "../../fixtures/companies-house/companies.json" with { type: "json" };
import type { DebtorCheck, DebtorStatus, NormalisedLine } from "../types.js";
import { nameSimilarity, normaliseCompanyNumber, normaliseName } from "../util/parse.js";

/**
 * Companies House lookups for company debtors.
 *
 * - Live mode: uses the free Companies House Public Data API. Needs
 *   COMPANIES_HOUSE_API_KEY in the environment (https://developer.company-information.service.gov.uk/).
 *   Responses are cached on disk in .cache/companies-house so repeat runs don't hit the rate limit.
 * - Stub mode: reads made-up company profiles from fixtures/companies-house/companies.json, in the
 *   same shape the real API returns. Used for the sample ledgers and whenever no key is set.
 */

/** Subset of the Companies House company profile resource that we use. */
export interface ChCompanyProfile {
  company_number: string;
  company_name: string;
  company_status: string; // active, dissolved, liquidation, administration, receivership, voluntary-arrangement, insolvency-proceedings, converted-closed, ...
  company_status_detail?: string; // e.g. active-proposal-to-strike-off
  type?: string;
  date_of_creation?: string;
  date_of_cessation?: string;
  has_insolvency_history?: boolean;
  has_charges?: boolean;
  accounts?: { overdue?: boolean; last_accounts?: { type?: string; made_up_to?: string } };
  confirmation_statement?: { overdue?: boolean };
}

export interface CompanyLookup {
  readonly source: DebtorCheck["source"];
  getByNumber(n: string): Promise<ChCompanyProfile | null>;
  searchByName(name: string): Promise<{ company_number: string; title: string }[]>;
}

export class StubCompaniesHouse implements CompanyLookup {
  readonly source = "stub" as const;
  constructor(private data: ChCompanyProfile[] = stubFixture.companies as ChCompanyProfile[]) {}
  private async load(): Promise<ChCompanyProfile[]> {
    return this.data;
  }
  async getByNumber(n: string) {
    return (await this.load()).find((c) => c.company_number === n) ?? null;
  }
  async searchByName(name: string) {
    const all = await this.load();
    return all
      .map((c) => ({ c, s: nameSimilarity(name, c.company_name) }))
      .filter((x) => x.s > 0.3)
      .sort((a, b) => b.s - a.s)
      .slice(0, 5)
      .map((x) => ({ company_number: x.c.company_number, title: x.c.company_name }));
  }
}

export class LiveCompaniesHouse implements CompanyLookup {
  readonly source = "companies-house-api" as const;
  private base = "https://api.company-information.service.gov.uk";
  constructor(private apiKey: string, private cacheDir: string, private cacheDays = 7) {}

  private async get<T>(urlPath: string): Promise<T | null> {
    const key = urlPath.replace(/[^a-z0-9]+/gi, "_").slice(0, 150);
    const file = path.join(this.cacheDir, `${key}.json`);
    try {
      const cached = JSON.parse(await readFile(file, "utf8"));
      if (Date.now() - cached.fetchedAt < this.cacheDays * 86400000) return cached.body as T;
    } catch { /* not cached */ }
    const res = await fetch(this.base + urlPath, {
      headers: { Authorization: "Basic " + Buffer.from(this.apiKey + ":").toString("base64") },
    });
    if (res.status === 404) return null;
    if (res.status === 429) throw new Error("Companies House rate limit hit (600 requests per 5 minutes). Try again shortly.");
    if (!res.ok) throw new Error(`Companies House API error ${res.status} for ${urlPath}`);
    const body = (await res.json()) as T;
    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(file, JSON.stringify({ fetchedAt: Date.now(), body }));
    return body;
  }
  async getByNumber(n: string) {
    return this.get<ChCompanyProfile>(`/company/${encodeURIComponent(n)}`);
  }
  async searchByName(name: string) {
    const r = await this.get<{ items?: { company_number: string; title: string }[] }>(
      `/search/companies?q=${encodeURIComponent(name)}&items_per_page=5`,
    );
    return r?.items ?? [];
  }
}

export function makeLookup(opts: { stub?: boolean; cacheDir?: string } = {}): CompanyLookup {
  const key = process.env.COMPANIES_HOUSE_API_KEY;
  // Serverless hosts (Vercel) only allow writes under the temp directory.
  const cacheDir = opts.cacheDir ?? (process.env.VERCEL ? path.join(os.tmpdir(), "companies-house") : path.join(process.cwd(), ".cache", "companies-house"));
  if (!opts.stub && key) return new LiveCompaniesHouse(key, cacheDir);
  return new StubCompaniesHouse();
}

const INSOLVENT = new Set(["liquidation", "administration", "receivership", "voluntary-arrangement", "insolvency-proceedings"]);
const CLOSED = new Set(["dissolved", "converted-closed", "removed", "closed"]);

export function classify(p: ChCompanyProfile, valuationDate: string): { status: DebtorStatus; signals: string[] } {
  const signals: string[] = [];
  const st = p.company_status;
  if (CLOSED.has(st)) {
    signals.push(`Dissolved${p.date_of_cessation ? ` on ${p.date_of_cessation}` : ""}; would need restoring to the register before suing.`);
    return { status: "dissolved", signals };
  }
  if (INSOLVENT.has(st)) {
    signals.push(`In ${st}; likely only a dividend, if anything.`);
    return { status: "in-insolvency", signals };
  }
  let warn = false;
  if (p.company_status_detail?.includes("strike-off")) { signals.push("Proposal to strike off."); warn = true; }
  if (p.accounts?.overdue) { signals.push("Accounts overdue."); warn = true; }
  if (p.confirmation_statement?.overdue) { signals.push("Confirmation statement overdue."); warn = true; }
  if (p.has_insolvency_history) { signals.push("Has insolvency history."); warn = true; }
  const t = p.accounts?.last_accounts?.type;
  if (t) signals.push(`Last accounts: ${t}${p.accounts?.last_accounts?.made_up_to ? ` to ${p.accounts.last_accounts.made_up_to}` : ""}.`);
  if (t === "dormant") { signals.push("Files dormant accounts, yet owes a trade debt: check the right entity."); warn = true; }
  if (p.date_of_creation) {
    const ageY = (Date.parse(valuationDate) - Date.parse(p.date_of_creation)) / (365.25 * 86400000);
    if (ageY < 2) signals.push(`Young company (incorporated ${p.date_of_creation}).`);
  }
  if (p.has_charges) signals.push("Has registered charges (secured lender ranks ahead if it fails).");
  return { status: warn ? "active-warning" : "active", signals };
}

/** Check each distinct company debtor once. */
export async function checkDebtors(lines: NormalisedLine[], lookup: CompanyLookup, valuationDate: string): Promise<DebtorCheck[]> {
  const seen = new Map<string, DebtorCheck>();
  for (const l of lines) {
    const key = normaliseName(l.debtorName);
    if (seen.has(key)) continue;
    const base: DebtorCheck = {
      debtorName: l.debtorName, status: "unchecked", companyNumber: l.companyNumber, registeredName: null,
      companyStatus: null, accountsType: null, accountsOverdue: null, confirmationStatementOverdue: null,
      hasInsolvencyHistory: null, incorporatedOn: null, matchedBy: "none", source: lookup.source, signals: [],
    };
    if (l.debtorType === "individual") {
      seen.set(key, { ...base, status: "not-a-company", source: "none", signals: ["Individual or sole trader: not on Companies House. No credit check run (data protection: only add one if needed)."] });
      continue;
    }
    let profile: ChCompanyProfile | null = null;
    const n = normaliseCompanyNumber(l.companyNumber);
    if (n) {
      profile = await lookup.getByNumber(n);
      if (profile) base.matchedBy = "company-number";
      if (profile && nameSimilarity(profile.company_name, l.debtorName) < 0.5) {
        base.signals.push(`Company number ${n} is registered to "${profile.company_name}", not "${l.debtorName}": check.`);
      }
    }
    if (!profile) {
      const hits = await lookup.searchByName(l.debtorName);
      const scored = hits.map((h) => ({ h, s: nameSimilarity(l.debtorName, h.title) })).sort((a, b) => b.s - a.s);
      const top = scored[0];
      if (top && top.s >= 0.99) base.matchedBy = "exact-name";
      else if (top && top.s >= 0.6) {
        base.matchedBy = "fuzzy-name";
        base.signals.push(`Matched by similar name to "${top.h.title}": confirm it's the right company.`);
      }
      if (base.matchedBy !== "none") profile = await lookup.getByNumber(top!.h.company_number);
      if (scored.filter((x) => x.s >= 0.6).length > 1) base.signals.push("More than one similar company name on the register.");
    }
    if (!profile) {
      const isBiz = l.debtorType === "business";
      seen.set(key, { ...base, status: isBiz ? "not-found" : "not-a-company", signals: [...base.signals, isBiz ? "No matching company found on Companies House." : "Doesn't look like a registered company (partnership, sole trader or unincorporated body?)."] });
      continue;
    }
    const c = classify(profile, valuationDate);
    seen.set(key, {
      ...base,
      status: c.status,
      companyNumber: profile.company_number,
      registeredName: profile.company_name,
      companyStatus: profile.company_status_detail ?? profile.company_status,
      accountsType: profile.accounts?.last_accounts?.type ?? null,
      accountsOverdue: profile.accounts?.overdue ?? null,
      confirmationStatementOverdue: profile.confirmation_statement?.overdue ?? null,
      hasInsolvencyHistory: profile.has_insolvency_history ?? null,
      incorporatedOn: profile.date_of_creation ?? null,
      signals: [...base.signals, ...c.signals],
    });
  }
  return [...seen.values()];
}

export function checkFor(name: string, checks: DebtorCheck[]): DebtorCheck | undefined {
  const k = normaliseName(name);
  return checks.find((c) => normaliseName(c.debtorName) === k);
}
