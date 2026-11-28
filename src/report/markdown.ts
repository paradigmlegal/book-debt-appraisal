import type { Appraisal, PricedLine } from "../types.js";

const gbp = (n: number) => (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gbp0 = (n: number) => "£" + Math.round(n).toLocaleString("en-GB");
const pct = (n: number) => (n > 0 && n < 0.1 ? `${(n * 100).toFixed(1)}%` : `${Math.round(n * 100)}%`);

export interface ReportOptions {
  /** Replace individuals' names with initials, for sharing outside the review team. */
  pseudonymiseIndividuals?: boolean;
}

function displayName(l: { debtorName: string; debtorType: string }, opts: ReportOptions): string {
  if (!opts.pseudonymiseIndividuals || l.debtorType !== "individual") return l.debtorName;
  return l.debtorName.split(/\s+/).map((w) => (/^(mr|mrs|ms|miss|dr|t\/a)\.?$/i.test(w) ? w : w[0] + ".")).join(" ");
}

export function renderMarkdown(a: Appraisal, opts: ReportOptions = {}): string {
  const c = a.caseAnswers;
  const t = a.totals;
  const out: string[] = [];
  const decisionLine =
    a.decision.kind === "offer" ? `**Suggested offer: ${gbp0(t.suggestedOffer)}** (${t.offerAsPctOfFace}% of face value)`
    : a.decision.kind === "refer-to-chris" ? `**Refer to Chris before offering.** Calculated offer would be ${gbp0(t.suggestedOffer)} (${t.offerAsPctOfFace}% of face value)`
    : `**No offer.**`;

  out.push(`# Book debt appraisal: ${c.companyName}${c.insolvencyType ? ` (in ${c.insolvencyType})` : ""}`);
  out.push("");
  out.push(`> DRAFT for internal review. Not an offer until approved. Pricing rules ${a.rulesVersion} are starting assumptions.`);
  out.push("");
  out.push(`| | |`);
  out.push(`|---|---|`);
  out.push(`| Company | ${c.companyName}${c.companyNumber ? ` (${c.companyNumber})` : ""} |`);
  out.push(`| Process | ${c.insolvencyType}${c.appointmentDate ? `, appointed ${c.appointmentDate}` : ""} |`);
  if (c.ipName || c.ipFirm) out.push(`| Office holder | ${[c.ipName, c.ipFirm].filter(Boolean).join(", ")} |`);
  out.push(`| Ledger | ${a.extraction.sourceFile}${a.extraction.reportDate ? `, as at ${a.extraction.reportDate}` : ""} (read by: ${a.extraction.method}) |`);
  out.push(`| Valued as at | ${a.valuationDate} |`);
  out.push("");
  out.push(`## Result`);
  out.push("");
  out.push(decisionLine);
  for (const r of a.decision.reasons) out.push(`- ${r}`);
  out.push("");
  out.push(`| Step | Amount |`);
  out.push(`|---|---:|`);
  out.push(`| Face value (${t.lineCount} items, ${t.debtorCount} debtors) | ${gbp(t.faceValue)} |`);
  out.push(`| Expected recovery before case factors | ${gbp(t.expectedGrossRecovery)} |`);
  out.push(`| Case factors (collection history, records) | x ${t.caseAdjustment} |`);
  out.push(`| Expected recovery | ${gbp(t.expectedNetRecovery)} |`);
  out.push(`| Less our collection costs | ${gbp(-t.collectionCosts)} |`);
  out.push(`| Offer (share of net, rounded down) | ${gbp(t.suggestedOffer)} |`);
  out.push("");

  if (a.caseFlags.length) {
    out.push(`## Points to check`);
    out.push("");
    for (const f of a.caseFlags) out.push(`- ${f}`);
    out.push("");
  }

  out.push(`## By age`);
  out.push("");
  out.push(`| Age past due | Items | Face value | Expected recovery |`);
  out.push(`|---|---:|---:|---:|`);
  for (const b of a.byAgeBand) out.push(`| ${b.band} | ${b.count} | ${gbp(b.faceValue)} | ${gbp(b.expectedRecovery)} |`);
  out.push("");

  // Debtor summary
  const groups = new Map<string, PricedLine[]>();
  for (const l of a.lines) groups.set(l.debtorName, [...(groups.get(l.debtorName) ?? []), l]);
  const rows = [...groups.entries()].map(([name, ls]) => {
    const check = a.debtorChecks.find((d) => d.debtorName === name);
    return {
      name: displayName(ls[0], opts),
      items: ls.length,
      face: ls.reduce((s, l) => s + l.amountOutstanding, 0),
      exp: Math.max(0, ls.reduce((s, l) => s + l.expectedRecovery, 0)),
      status: check?.status ?? "unchecked",
      coNo: check?.companyNumber ?? "",
      notes: [...new Set([...(check?.signals ?? []), ...ls.flatMap((l) => l.flags)])],
    };
  }).sort((x, y) => y.face - x.face);

  out.push(`## Debtors`);
  out.push("");
  out.push(`| Debtor | Co. no. | Status | Items | Owed | Expected | Notes |`);
  out.push(`|---|---|---|---:|---:|---:|---|`);
  for (const r of rows) {
    out.push(`| ${r.name} | ${r.coNo} | ${r.status} | ${r.items} | ${gbp(r.face)} | ${gbp(r.exp)} | ${r.notes.join(" ").replace(/\|/g, "/")} |`);
  }
  out.push("");

  out.push(`## How each item was priced`);
  out.push("");
  out.push(`<details><summary>${a.lines.length} items</summary>`);
  out.push("");
  out.push(`| Debtor | Invoice | Due | Owed | Rate | Expected | Factors |`);
  out.push(`|---|---|---|---:|---:|---:|---|`);
  for (const l of a.lines) {
    out.push(`| ${displayName(l, opts)} | ${l.invoiceNumber ?? ""} | ${l.dueDate ?? ""} | ${gbp(l.amountOutstanding)} | ${pct(l.recoveryRate)} | ${gbp(l.expectedRecovery)} | ${l.factors.map((f) => `${f.rule} x${f.multiplier}`).join("; ")} |`);
  }
  out.push("");
  out.push(`</details>`);
  out.push("");

  out.push(`## Reading the ledger`);
  out.push("");
  const sum = a.lines.reduce((s, l) => s + l.amountOutstanding, 0);
  out.push(`- Read ${a.lines.length} items totalling ${gbp(sum)}${a.extraction.printedTotal != null ? `; the report's own total is ${gbp(a.extraction.printedTotal)}` : ""}.`);
  for (const w of a.extraction.warnings) out.push(`- ${w}`);
  const src = a.debtorChecks[0]?.source;
  out.push(`- Companies House data: ${a.debtorChecks.some((d) => d.source === "stub") ? "**sample data (stub), not live**" : src === "companies-house-api" ? "live API" : "not checked"}.`);
  out.push("");
  out.push(`---`);
  out.push(`Generated ${a.generatedAt} by book-debt-appraisal ${a.engineVersion}.`);
  return out.join("\n");
}
