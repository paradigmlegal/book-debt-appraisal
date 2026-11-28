/** Appraises every sample ledger with the stub Companies House data and writes reports to samples/output/. */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { appraise, renderMarkdown, ROOT_DIR } from "../src/index.js";

const dir = path.join(ROOT_DIR, "samples");
const outDir = path.join(dir, "output");
await mkdir(outDir, { recursive: true });
const VALUATION_DATE = "2026-11-28"; // fixed so the sample reports are reproducible
for (const f of (await readdir(dir)).filter((f) => /\.(xlsx|csv|pdf)$/.test(f)).sort()) {
  const stem = f.replace(/\.[^.]+$/, "");
  const caseAnswers = JSON.parse(await readFile(path.join(dir, `${stem}.case.json`), "utf8"));
  const a = await appraise({
    ledger: { fileName: f, bytes: new Uint8Array(await readFile(path.join(dir, f))) },
    caseAnswers, valuationDate: VALUATION_DATE, forceStubCompaniesHouse: true,
    extractionMode: (process.env.EXTRACTION_MODE as "auto" | "rules" | "claude") ?? "auto",
  });
  a.generatedAt = `${VALUATION_DATE}T00:00:00.000Z`;
  await writeFile(path.join(outDir, `${stem}.appraisal.md`), renderMarkdown(a));
  await writeFile(path.join(outDir, `${stem}.appraisal.json`), JSON.stringify(a, null, 2));
  const t = a.totals;
  console.log(`${f.padEnd(36)} ${String(t.lineCount).padStart(3)} items  face £${t.faceValue.toFixed(2).padStart(10)}  expected £${t.expectedNetRecovery.toFixed(2).padStart(9)}  ${a.decision.kind.padEnd(14)} £${t.suggestedOffer}  [${a.extraction.method}]`);
  for (const w of a.extraction.warnings) console.log("    ! " + w);
}
