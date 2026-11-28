# Book debt appraisal (stage 1 engine)

Reads an insolvent company's aged debtor report, checks each debtor on
Companies House, prices each debt with simple rules, and writes a short
appraisal with a suggested offer for review. This is the engine only; the
public upload form and review dashboard come later (see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

**Everything in `samples/` and `fixtures/` is invented.** Company numbers there
start with `ZZ`, which Companies House never issues.

## Demo website

A small SvelteKit page (`src/routes/`) lets you run the sample ledgers or upload
one and see the report. Locally: `npm run dev`. On Vercel: import this repo at
vercel.com/new (it detects SvelteKit; no settings needed), and every push to
`main` redeploys. Optional environment variables in Vercel: `DEMO_PASSWORD`
(asks visitors for a password), `COMPANIES_HOUSE_API_KEY`, `ANTHROPIC_API_KEY`.

## Try it

```bash
npm install
npm run demo          # appraises the four sample ledgers into samples/output/
npm test              # checks the samples read completely and the rules behave
```

Appraise one file:

```bash
npm run appraise -- --ledger path/to/aged-debtors.xlsx --case path/to/answers.json --out out/
```

Options: `--as-of 2026-11-28` (valuation date), `--mode auto|rules|claude`,
`--stub` (sample Companies House data even if a key is set), `--pseudonymise`
(individuals shown as initials).

## What it does

1. **Reads the ledger** (`src/ingest/`). Excel, CSV and text PDFs exported from
   Xero, Sage, QuickBooks or made by hand are read by rules first. If the rules
   aren't confident (no header found, or the lines don't add up to the report's
   own total) and a Claude API key is set, the file goes to Claude for
   extraction instead. Scanned PDFs always need Claude.
2. **Checks debtors** (`src/companies-house/`): status (active, dissolved, in
   insolvency, strike-off proposed), overdue filings, accounts type as a size
   signal, company age, registered charges. Live API with a key, sample data
   without.
3. **Prices** (`src/pricing/`, values in `config/pricing-rules.json`): each debt
   gets a recovery rate from its age band, multiplied by factors for debtor
   status, size, balance, disputes, retentions, connected parties and director's
   loan accounts. Case answers (collection already tried, records) adjust the
   total. Less collection costs, times an offer share, gives the offer.
   **The numbers in the rules file are starting assumptions to tune.**
4. **Decides**: no offer if a lender's charge over the debts isn't released or
   the offer is below the minimum; refer for review if the charge position is
   unknown or the offer is above the exposure limit.
5. **Reports** (`src/report/`): Markdown and JSON.

## Keys

Copy `.env.example` to `.env` and fill in what you have. Keys are never committed.

- `ANTHROPIC_API_KEY`: Claude reads messy and scanned ledgers (model `claude-opus-5-5`).
- `COMPANIES_HOUSE_API_KEY`: free from the Companies House developer hub.

## For the future front end

`appraise()` in `src/index.ts` takes the file bytes and the IP's answers and
returns a plain JSON appraisal; it writes nothing to disk except the Companies
House cache. A SvelteKit server route can call it directly.

See also [docs/CASE-QUESTIONS.md](docs/CASE-QUESTIONS.md) and
[docs/DATA-PROTECTION.md](docs/DATA-PROTECTION.md).
