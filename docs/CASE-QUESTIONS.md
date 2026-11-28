# Questions for the insolvency practitioner

These are the case-level answers the engine takes (`CaseAnswers` in
`src/types.ts`). The future web form asks them alongside the upload.

| Field | Question | Why it matters |
|---|---|---|
| `companyName`, `companyNumber` | Which company is in insolvency? | Identifies the seller; lets us check its own charges register. |
| `insolvencyType` | CVL, compulsory liquidation, administration, CVA, MVL, bankruptcy, other | Who can sell, and how. |
| `appointmentDate` | When were you appointed? | Context for ageing and collection history. |
| `ipName`, `ipFirm` | Who is the office holder? | Who signs the assignment. |
| `chargeOverDebts` | Does an invoice financier or lender hold a charge over the book debts? No / Yes, released / Yes, not released / Don't know | If not released the debts are the lender's: usually nothing for the IP to sell. Unknown means check before offering. |
| `chargeHolder` | Who? | So we can approach them directly if needed. |
| `collectionAttempted` | Has anyone tried to collect since appointment? None / letters sent / agent instructed / legal action started | Debts already chased are worth less; live claims need assigning with notice. |
| `recordsCompleteness` | What records do you have? Full (invoices, contracts, delivery notes, correspondence) / partial / ledger only | Without paperwork, debts are hard to prove if challenged. |
| `knownDisputesOrSetOff` | Any disputes, retentions, warranty claims or set-off you know of? | Often the main reason debts don't pay. |
| `connectedPartyDebtors` | Are any debtors connected to the company or its directors? | Often better pursued as a claim than collected as trade debts. |
| `notes` | Anything else? | |
