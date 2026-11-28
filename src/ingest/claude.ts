import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { LedgerLine } from "../types.js";

/**
 * Claude-based extraction for ledgers the rule-based reader can't handle
 * (scanned PDFs, odd layouts, hand-made spreadsheets). The key comes from
 * the environment (ANTHROPIC_API_KEY) and is never stored in the repo.
 *
 * Data protection: the ledger content is sent to Anthropic's API. Ledgers
 * can contain individuals' names, so this path should only be used once the
 * DPIA and Anthropic's commercial terms have been checked (see
 * docs/DATA-PROTECTION.md). Set CLAUDE_EXTRACTION=off to disable it.
 */

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";

const ExtractionSchema = z.object({
  reportDate: z.string().nullable().describe("The 'as at' date of the report, YYYY-MM-DD, or null"),
  ledgerOwner: z.string().nullable().describe("The company whose ledger this is, if printed on it"),
  printedTotal: z.number().nullable().describe("The grand total printed on the report, or null"),
  lines: z.array(LedgerLine),
  warnings: z.array(z.string()).describe("Anything ambiguous, illegible or possibly missed"),
});
export type ClaudeExtraction = z.infer<typeof ExtractionSchema>;

const SYSTEM = `You extract unpaid invoices from UK aged debtor (aged receivables) reports for an insolvency book-debt appraisal.

Return one line per outstanding invoice or credit note. Rules:
- amountOutstanding is the unpaid balance in pounds, not the original invoice value. Credit notes and unallocated payments are negative.
- Ignore subtotal, total, heading and page-furniture rows; report the grand total separately as printedTotal.
- Dates are UK day-first unless clearly otherwise. Output YYYY-MM-DD. Use null when a date isn't shown; don't invent due dates.
- companyNumber only if a UK company number is actually written on the ledger. Never guess one.
- disputed is true if the ledger marks the item as disputed, queried, on hold, withheld, or subject to set-off or complaint.
- debtorType: "business" for companies, LLPs, public bodies and other organisations; "individual" for named people, including sole traders ("t/a"); "unknown" if you can't tell.
- notes: copy short relevant remarks (part payments, retentions, promises to pay) or null.
- If the document isn't an aged debtor report, return no lines and say so in warnings.`;

export function claudeAvailable(): boolean {
  if (process.env.CLAUDE_EXTRACTION === "off") return false;
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export async function extractWithClaude(input: { kind: "pdf"; bytes: Uint8Array } | { kind: "csv-text"; text: string }): Promise<ClaudeExtraction> {
  const client = new Anthropic({ timeout: 10 * 60 * 1000 });
  const content: Anthropic.Beta.BetaContentBlockParam[] =
    input.kind === "pdf"
      ? [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.bytes).toString("base64") } },
          { type: "text", text: "Extract the outstanding items from this aged debtor report." },
        ]
      : [{ type: "text", text: `Extract the outstanding items from this aged debtor report (spreadsheet converted to CSV):\n\n<ledger>\n${input.text}\n</ledger>` }];

  const response = await client.beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "medium", format: betaZodOutputFormat(ExtractionSchema) },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") throw new Error("Claude declined to process this file.");
  if (response.stop_reason === "max_tokens") throw new Error("Ledger too long for a single extraction call; chunking isn't built yet.");
  if (!response.parsed_output) throw new Error("Claude's response could not be parsed into the ledger schema.");
  return response.parsed_output;
}
