# Data protection notes

Ledgers can include individuals (sole traders, consumers, directors), so the
engine is built to make UK GDPR compliance straightforward later. This is a
design note, not legal advice; a DPIA should be done before real ledgers are
processed.

**What the engine does now**

- Holds data in memory only. `appraise()` returns JSON; the CLI writes reports
  where you tell it (`out/` is git-ignored). Nothing is logged.
- Never commits real ledgers: `ledgers/`, `uploads/`, `out/` and `.env` are git-ignored.
- Doesn't credit-check or look up individuals. Companies House is only queried
  for company debtors.
- Flags individual debtors in every report (personal data, and possible FCA
  debt-collecting permission issues for consumer debts).
- `--pseudonymise` replaces individuals' names with initials for reports shared
  outside the review team.
- Claude extraction can be switched off (`CLAUDE_EXTRACTION=off`). When on, the
  ledger is sent to Anthropic's API, so Anthropic acts as a processor: check its
  commercial terms, data retention options and transfer safeguards before use.

**For the front end (later)**

- Store uploads and results in a UK/EU region (planned: Supabase EU/UK), encrypted, with row-level access.
- Delete uploaded ledgers after a set period (say 90 days if no deal), keep only the appraisal summary.
- Privacy notice for IPs; controller/processor terms in the engagement terms.
- Record each lawful basis: legitimate interests for appraising; contract once a deal is done.
- Allow individuals to be excluded from a purchase entirely.
