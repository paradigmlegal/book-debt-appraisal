# Architecture

## Stage 1 (this repo now): the engine

TypeScript on Node 22, so the same language runs in the planned SvelteKit app
and the engine can be imported straight into its server routes.

```
ledger file + case answers
   │
   ▼
src/ingest/        readers.ts  CSV (papaparse), Excel (exceljs), PDF text layer (unpdf) → rows
                   table.ts    rule-based column mapping for Xero / Sage / QuickBooks / generic layouts,
                               totals check, confidence score
                   claude.ts   Claude structured-output extraction when rules aren't confident
   ▼  normalised lines (debtor, company no., invoice, dates, amount, age band, dispute, business/individual)
src/companies-house/  live API (cached) or stub fixtures → debtor status and signals
   ▼
src/pricing/       rules from config/pricing-rules.json → expected recovery per line, totals, offer, decision
   ▼
src/report/        Markdown report (JSON is the appraisal object itself)
```

Entry point: `appraise()` in `src/index.ts`. CLI: `src/cli.ts`.

## Later stages (not built)

1. **SvelteKit front end**: public page with the case questions and upload;
   private review dashboard where Chris adjusts lines, overrides rules and
   approves an offer. Server routes call `appraise()`.
2. **Supabase (UK/EU region)**: Postgres for cases and appraisals, auth for the
   dashboard, storage for uploads with an automatic deletion policy.
3. **PDF appraisal by email** once approved.
4. **Learning loop**: record actual collections per debt and recalibrate the
   rule values from outcomes.

## Open technical points

- Very long ledgers (hundreds of lines) may need chunked Claude extraction.
- Old `.xls` files aren't read; ask for `.xlsx` or CSV.
- Name matching to Companies House is token-based; fuzzy matches are flagged for a human to confirm.
