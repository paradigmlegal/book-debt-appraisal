import type { AgeBand, ExtractionResult, LedgerLine, NormalisedLine } from "../types.js";
import { daysBetween } from "../util/parse.js";
import { claudeAvailable, extractWithClaude } from "./claude.js";
import { csvToGrid, detectKind, gridToCsv, pdfToGrid, xlsxToGrids } from "./readers.js";
import { readTable, type TableReadResult } from "./table.js";

export type ExtractionMode = "auto" | "rules" | "claude";

export interface IngestOptions {
  /** auto: rules first, Claude if the rules aren't confident and a key is set. */
  mode?: ExtractionMode;
  /** Date ages are measured to (YYYY-MM-DD). */
  valuationDate: string;
  defaultPaymentTermsDays?: number;
  /** Below this, auto mode hands the file to Claude (when available). */
  minRuleConfidence?: number;
}

export function ageBand(days: number | null): AgeBand | null {
  if (days == null) return null;
  if (days <= 0) return "current";
  if (days <= 30) return "1-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  if (days <= 180) return "91-180";
  if (days <= 365) return "181-365";
  if (days <= 730) return "1-2y";
  if (days <= 6 * 365 + 1) return "2-6y";
  return "6y+";
}

function normalise(lines: LedgerLine[], valuationDate: string): NormalisedLine[] {
  return lines.map((l, i) => {
    const from = l.dueDate ?? l.invoiceDate;
    const ageDays = from ? daysBetween(from, valuationDate) : null;
    return { ...l, lineId: `L${String(i + 1).padStart(4, "0")}`, ageDays, ageBand: ageBand(ageDays) };
  });
}

export async function ingestLedger(fileName: string, bytes: Uint8Array, opts: IngestOptions): Promise<ExtractionResult> {
  const mode = opts.mode ?? "auto";
  const terms = opts.defaultPaymentTermsDays ?? 30;
  const minConf = opts.minRuleConfidence ?? 0.75;
  const kind = detectKind(fileName, bytes);

  let rules: TableReadResult | null = null;
  let csvForClaude = "";
  let pdfHasText = true;

  if (mode !== "claude") {
    if (kind === "csv") {
      const grid = csvToGrid(bytes);
      rules = readTable(grid, { defaultPaymentTermsDays: terms });
      csvForClaude = gridToCsv(grid);
    } else if (kind === "xlsx") {
      const grids = await xlsxToGrids(bytes);
      const attempts = grids.map((g) => ({ g, r: readTable(g, { defaultPaymentTermsDays: terms }) }));
      attempts.sort((a, b) => b.r.confidence - a.r.confidence);
      rules = attempts[0]?.r ?? null;
      csvForClaude = attempts[0] ? gridToCsv(attempts[0].g) : "";
      if (grids.length > 1) rules?.warnings.push(`Workbook has ${grids.length} sheets; used the one that read best.`);
    } else {
      const { grid, text } = await pdfToGrid(bytes);
      pdfHasText = text.trim().length > 50;
      rules = readTable(grid, { defaultPaymentTermsDays: terms });
      if (!pdfHasText) rules.warnings.push("PDF has no text layer (probably scanned); needs Claude to read it.");
      rules.method = rules.method === "generic-table" ? "pdf-text" : rules.method;
    }
  }

  const rulesGoodEnough = rules && rules.lines.length > 0 && rules.confidence >= minConf;
  const wantClaude = mode === "claude" || (mode === "auto" && !rulesGoodEnough);

  if (wantClaude && claudeAvailable()) {
    if (kind === "csv" && !csvForClaude) csvForClaude = gridToCsv(csvToGrid(bytes));
    if (kind === "xlsx" && !csvForClaude) csvForClaude = gridToCsv((await xlsxToGrids(bytes))[0] ?? []);
    const out = await extractWithClaude(kind === "pdf" ? { kind: "pdf", bytes } : { kind: "csv-text", text: csvForClaude });
    const warnings = [...out.warnings];
    if (rules) warnings.unshift(`Rule-based reader confidence was ${rules.confidence.toFixed(2)}; used Claude instead.`);
    return {
      method: "claude",
      sourceFile: fileName,
      reportDate: out.reportDate,
      ledgerOwner: out.ledgerOwner,
      printedTotal: out.printedTotal,
      lines: normalise(out.lines, opts.valuationDate),
      warnings,
    };
  }

  if (!rules) throw new Error("Claude extraction requested but no API key is configured (set ANTHROPIC_API_KEY).");
  const warnings = [...rules.warnings];
  if (wantClaude) warnings.push(`Rule-based reader confidence is only ${rules.confidence.toFixed(2)} and Claude isn't configured: check this extraction by hand.`);
  return {
    method: rules.method,
    sourceFile: fileName,
    reportDate: rules.reportDate,
    ledgerOwner: rules.ledgerOwner,
    printedTotal: rules.printedTotal,
    lines: normalise(rules.lines, opts.valuationDate),
    warnings,
  };
}
