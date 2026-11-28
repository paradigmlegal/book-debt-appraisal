#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { appraise, renderMarkdown } from "./index.js";

const HELP = `Usage: npm run appraise -- --ledger <file> --case <answers.json> [options]

  --ledger <file>     Aged debtor report (.xlsx, .csv or .pdf)
  --case <file>       IP's case answers (JSON, see samples/*.case.json)
  --out <dir>         Where to write the report (default: out/)
  --as-of <date>      Valuation date YYYY-MM-DD (default: today)
  --mode <m>          auto | rules | claude (default: auto)
  --stub              Use sample Companies House data even if a key is set
  --pseudonymise      Show individuals' names as initials in the report
`;

const { values } = parseArgs({
  options: {
    ledger: { type: "string" }, case: { type: "string" }, out: { type: "string", default: "out" },
    "as-of": { type: "string" }, mode: { type: "string", default: "auto" }, stub: { type: "boolean", default: false },
    pseudonymise: { type: "boolean", default: false }, help: { type: "boolean", short: "h" },
  },
});

if (values.help || !values.ledger || !values.case) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}

const bytes = new Uint8Array(await readFile(values.ledger));
const caseAnswers = JSON.parse(await readFile(values.case, "utf8"));
const appraisal = await appraise({
  ledger: { fileName: path.basename(values.ledger), bytes },
  caseAnswers,
  valuationDate: values["as-of"],
  extractionMode: values.mode as "auto" | "rules" | "claude",
  forceStubCompaniesHouse: values.stub,
});

await mkdir(values.out!, { recursive: true });
const base = path.join(values.out!, path.basename(values.ledger).replace(/\.[^.]+$/, ""));
await writeFile(`${base}.appraisal.json`, JSON.stringify(appraisal, null, 2));
await writeFile(`${base}.appraisal.md`, renderMarkdown(appraisal, { pseudonymiseIndividuals: values.pseudonymise }));
const t = appraisal.totals;
console.log(`${path.basename(values.ledger)}: ${t.lineCount} items, face £${t.faceValue.toFixed(2)}, expected £${t.expectedNetRecovery.toFixed(2)}, ${appraisal.decision.kind} £${t.suggestedOffer} (read by ${appraisal.extraction.method})`);
console.log(`  -> ${base}.appraisal.md`);
