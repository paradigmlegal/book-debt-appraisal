import type { AgeBand, Appraisal, CaseAnswers, DebtorCheck, NormalisedLine, PricedLine } from "../types.js";
import { AGE_BANDS } from "../types.js";
import { checkFor } from "../companies-house/index.js";
import { normaliseName, round2 } from "../util/parse.js";

export interface PricingRules {
  version: string;
  baseRecoveryByAgeBand: Record<AgeBand | "unknown", number>;
  debtorStatusMultiplier: Record<string, number>;
  accountsTypeMultiplier: Record<string, number>;
  debtorBalanceBands: { bands: { upTo: number | null; multiplier: number }[] };
  lineFlags: { disputed: number; retention: number; connectedParty: number; individualDebtor: number; youngCompany: number; directorLoan: number };
  statuteBarredYears: number;
  caseMultipliers: {
    collectionAttempted: Record<CaseAnswers["collectionAttempted"], number>;
    recordsCompleteness: Record<CaseAnswers["recordsCompleteness"], number>;
  };
  collectionCosts: { percentOfRecovery: number; perDebtor: number };
  offer: { offerShare: number; roundDownTo: number; minimumOffer: number; referToChrisAbove: number };
}

const RETENTION = /\bretention\b/i;
const DIRECTOR_LOAN = /\b(director'?s?|loan\s*a\/?c(count)?|dla)\b/i;

function balanceMultiplier(rules: PricingRules, balance: number): number {
  for (const b of rules.debtorBalanceBands.bands) if (b.upTo == null || balance <= b.upTo) return b.multiplier;
  return 1;
}

export function priceLedger(
  lines: NormalisedLine[],
  checks: DebtorCheck[],
  caseAnswers: CaseAnswers,
  rules: PricingRules,
  valuationDate: string,
): Pick<Appraisal, "lines" | "totals" | "decision" | "caseFlags" | "byAgeBand"> {
  const connected = new Set(caseAnswers.connectedPartyDebtors.map(normaliseName));
  const balances = new Map<string, number>();
  for (const l of lines) {
    const k = normaliseName(l.debtorName);
    balances.set(k, (balances.get(k) ?? 0) + l.amountOutstanding);
  }

  const priced: PricedLine[] = lines.map((l) => {
    const factors: { rule: string; multiplier: number }[] = [];
    const flags: string[] = [];
    const check = checkFor(l.debtorName, checks);
    const status = check?.status ?? "unchecked";
    const k = normaliseName(l.debtorName);

    if (l.amountOutstanding < 0) {
      // Credit notes reduce what the debtor owes; value them at the same rate as that debtor's invoices.
      flags.push("Credit note or unallocated payment: nets off the debtor's balance.");
    }

    const band = l.ageBand ?? "unknown";
    let rate = rules.baseRecoveryByAgeBand[band];
    factors.push({ rule: `Age band ${band}`, multiplier: rate });
    if (!l.ageBand) flags.push("No invoice or due date: age unknown.");
    if (l.ageDays != null && l.ageDays > rules.statuteBarredYears * 365) {
      flags.push(`Over ${rules.statuteBarredYears} years past due: probably statute barred unless acknowledged or part paid in writing.`);
    }

    const sm = rules.debtorStatusMultiplier[status] ?? 1;
    factors.push({ rule: `Debtor status: ${status}`, multiplier: sm });
    rate *= sm;

    if (check?.accountsType) {
      const am = rules.accountsTypeMultiplier[check.accountsType] ?? rules.accountsTypeMultiplier.default ?? 1;
      if (am !== 1) { factors.push({ rule: `Accounts type: ${check.accountsType}`, multiplier: am }); rate *= am; }
    }
    if (check?.incorporatedOn && (Date.parse(valuationDate) - Date.parse(check.incorporatedOn)) / (365.25 * 86400000) < 2) {
      factors.push({ rule: "Young company (<2 years)", multiplier: rules.lineFlags.youngCompany });
      rate *= rules.lineFlags.youngCompany;
    }

    const bal = balances.get(k) ?? l.amountOutstanding;
    if (bal > 0) {
      const bm = balanceMultiplier(rules, bal);
      if (bm !== 1) { factors.push({ rule: `Debtor balance £${Math.round(bal).toLocaleString("en-GB")}`, multiplier: bm }); rate *= bm; }
    }

    if (l.disputed) {
      factors.push({ rule: "Marked as disputed", multiplier: rules.lineFlags.disputed });
      rate *= rules.lineFlags.disputed;
      flags.push("Disputed on the ledger: need the paperwork to assess.");
    }
    if (RETENTION.test(l.notes ?? "")) {
      factors.push({ rule: "Retention", multiplier: rules.lineFlags.retention });
      rate *= rules.lineFlags.retention;
      flags.push("Retention: usually only payable after practical completion or defects period; check the contract.");
    }
    if (DIRECTOR_LOAN.test(`${l.debtorName} ${l.notes ?? ""}`)) {
      factors.push({ rule: "Looks like a director's loan account", multiplier: rules.lineFlags.directorLoan });
      rate *= rules.lineFlags.directorLoan;
      flags.push("Looks like a director's loan account, not a trade debt: left out of the book debt price. Value it separately as a claim against the director (OPP-01 claims angle).");
    }
    if (connected.has(k)) {
      factors.push({ rule: "Connected party", multiplier: rules.lineFlags.connectedParty });
      rate *= rules.lineFlags.connectedParty;
      flags.push("Connected party: may be better pursued as part of a wider claim (e.g. director's loan or transaction at undervalue).");
    }
    if (l.debtorType === "individual") {
      if (rules.lineFlags.individualDebtor !== 1) {
        factors.push({ rule: "Individual debtor", multiplier: rules.lineFlags.individualDebtor });
        rate *= rules.lineFlags.individualDebtor;
      }
      flags.push("Individual debtor: personal data; check whether consumer credit / FCA debt-collecting rules apply.");
    }
    if (l.notes && /paid|on account|part/i.test(l.notes)) flags.push(`Ledger note: "${l.notes}". Check the balance is net of any part payment.`);

    rate = Math.max(0, Math.min(1, rate));
    return {
      ...l,
      debtorStatus: status,
      recoveryRate: round2(rate * 100) / 100,
      expectedRecovery: round2(l.amountOutstanding * rate),
      factors,
      flags,
    };
  });

  // Don't let negative lines on a debtor with nothing collectable create negative value.
  const byDebtor = new Map<string, PricedLine[]>();
  for (const p of priced) {
    const k = normaliseName(p.debtorName);
    byDebtor.set(k, [...(byDebtor.get(k) ?? []), p]);
  }
  let gross = 0;
  for (const group of byDebtor.values()) gross += Math.max(0, group.reduce((s, p) => s + p.expectedRecovery, 0));
  gross = round2(gross);

  const face = round2(priced.reduce((s, p) => s + p.amountOutstanding, 0));
  const caseM =
    rules.caseMultipliers.collectionAttempted[caseAnswers.collectionAttempted] *
    rules.caseMultipliers.recordsCompleteness[caseAnswers.recordsCompleteness];
  const net = round2(gross * caseM);
  const debtorsWithValue = [...byDebtor.values()].filter((g) => g.reduce((s, p) => s + p.expectedRecovery, 0) > 0).length;
  const costs = round2(net * rules.collectionCosts.percentOfRecovery + debtorsWithValue * rules.collectionCosts.perDebtor);
  const raw = Math.max(0, (net - costs) * rules.offer.offerShare);
  let offer = Math.floor(raw / rules.offer.roundDownTo) * rules.offer.roundDownTo;

  const caseFlags: string[] = [];
  const reasons: string[] = [];
  let kind: Appraisal["decision"]["kind"] = "offer";

  switch (caseAnswers.chargeOverDebts) {
    case "yes-not-released":
      kind = "no-offer";
      reasons.push(`${caseAnswers.chargeHolder ?? "A lender or invoice financier"} holds a charge over the book debts that hasn't been released. The debts (or their proceeds) belong to the charge holder, so there may be nothing for the IP to sell. Ask whether the charge holder will release or sell to us directly.`);
      break;
    case "unknown":
      kind = "refer-to-chris";
      reasons.push("IP doesn't know whether a lender or invoice financier has a charge over the debts. Check the charges register on Companies House before offering.");
      break;
    case "yes-released":
      caseFlags.push(`Charge over debts said to be released${caseAnswers.chargeHolder ? ` by ${caseAnswers.chargeHolder}` : ""}: get a copy of the release (or deed of release / reassignment).`);
  }
  if (caseAnswers.collectionAttempted === "legal-action-started") caseFlags.push("Legal action already started on some debts: the assignment needs to cover the claims, and notice given to the court and defendants.");
  if (caseAnswers.recordsCompleteness === "ledger-only") caseFlags.push("Ledger only, no invoices or contracts: proving debts will be harder; priced down.");
  if (caseAnswers.knownDisputesOrSetOff) caseFlags.push(`IP mentions: ${caseAnswers.knownDisputesOrSetOff}`);
  if (caseAnswers.connectedPartyDebtors.length) caseFlags.push(`Connected-party debtors: ${caseAnswers.connectedPartyDebtors.join(", ")}.`);
  const individuals = new Set(priced.filter((p) => p.debtorType === "individual").map((p) => p.debtorName)).size;
  if (individuals) caseFlags.push(`${individuals} debtor(s) are individuals: personal data, and consumer debt collection may need FCA permission. Consider excluding them.`);
  const barred = priced.filter((p) => p.ageBand === "6y+").length;
  if (barred) caseFlags.push(`${barred} line(s) over 6 years old valued at nil (likely statute barred).`);

  if (kind === "offer" && offer < rules.offer.minimumOffer) {
    kind = "no-offer";
    reasons.push(`Calculated offer (£${offer.toLocaleString("en-GB")}) is below our £${rules.offer.minimumOffer} minimum: not worth the cost of an assignment.`);
  }
  if (kind === "offer" && offer > rules.offer.referToChrisAbove) {
    kind = "refer-to-chris";
    reasons.push(`Offer above £${rules.offer.referToChrisAbove.toLocaleString("en-GB")} exposure limit: needs extra review.`);
  }
  if (kind === "no-offer" && offer >= rules.offer.minimumOffer) {
    reasons.push(`If that were resolved, the offer on these numbers would be about £${offer.toLocaleString("en-GB")}.`);
  }
  if (kind === "no-offer") offer = 0;

  const byAgeBand = [...AGE_BANDS, "unknown" as const].map((band) => {
    const ls = priced.filter((p) => (p.ageBand ?? "unknown") === band);
    return { band, count: ls.length, faceValue: round2(ls.reduce((s, p) => s + p.amountOutstanding, 0)), expectedRecovery: round2(ls.reduce((s, p) => s + p.expectedRecovery, 0)) };
  }).filter((b) => b.count > 0);

  return {
    lines: priced,
    totals: {
      lineCount: priced.length,
      debtorCount: byDebtor.size,
      faceValue: face,
      expectedGrossRecovery: gross,
      caseAdjustment: round2(caseM),
      expectedNetRecovery: net,
      collectionCosts: costs,
      suggestedOffer: offer,
      offerAsPctOfFace: face > 0 ? round2((offer / face) * 100) : 0,
    },
    decision: { kind, reasons },
    caseFlags,
    byAgeBand,
  };
}
