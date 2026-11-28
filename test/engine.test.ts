import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appraise, ROOT_DIR } from "../src/index.js";
import { parseDate, parseMoney, extractCompanyNumber, guessDebtorType } from "../src/util/parse.js";

const sample = async (stem: string, ext: string) => ({
  ledger: { fileName: `${stem}.${ext}`, bytes: new Uint8Array(await readFile(path.join(ROOT_DIR, "samples", `${stem}.${ext}`))) },
  caseAnswers: JSON.parse(await readFile(path.join(ROOT_DIR, "samples", `${stem}.case.json`), "utf8")),
  valuationDate: "2026-11-28",
  forceStubCompaniesHouse: true,
  extractionMode: "rules" as const,
});

describe("parsers", () => {
  it("reads UK money formats", () => {
    expect(parseMoney("£1,234.50")).toBe(1234.5);
    expect(parseMoney("(350.00)")).toBe(-350);
    expect(parseMoney("1,000.00 CR")).toBe(-1000);
    expect(parseMoney("n/a")).toBeNull();
  });
  it("reads UK dates day-first", () => {
    expect(parseDate("03/04/26")).toBe("2026-04-03");
    expect(parseDate("3rd March 2026")).toBe("2026-03-03");
    expect(parseDate("As of")).toBeNull();
  });
  it("finds company numbers and debtor types", () => {
    expect(extractCompanyNumber("Seaview Hotels Ltd (Co No ZZ000114)")).toBe("ZZ000114");
    expect(guessDebtorType("The Crown & Anchor (Mr P Treloar)")).toBe("individual");
    expect(guessDebtorType("D. Okoro t/a Okoro Photography")).toBe("individual");
    expect(guessDebtorType("Fernlea Retail Parks Limited")).toBe("business");
  });
});

describe("sample ledgers", () => {
  const cases: [string, string, number, number][] = [
    ["northbank-signage-xero", "xlsx", 13, 37668],
    ["pennine-joinery-sage", "csv", 12, 61599],
    ["coastline-events-messy", "xlsx", 11, 38880.5],
    ["brightwater-digital-quickbooks", "pdf", 6, 60280],
  ];
  for (const [stem, ext, count, total] of cases) {
    it(`reads ${stem} completely and matches the printed total`, async () => {
      const a = await appraise(await sample(stem, ext));
      expect(a.lines).toHaveLength(count);
      expect(a.totals.faceValue).toBeCloseTo(total, 2);
      expect(a.extraction.printedTotal).toBeCloseTo(total, 2);
      expect(a.lines.every((l) => l.ageBand)).toBe(true);
    });
  }

  it("refuses to offer when a charge over the debts isn't released", async () => {
    const a = await appraise(await sample("brightwater-digital-quickbooks", "pdf"));
    expect(a.decision.kind).toBe("no-offer");
    expect(a.totals.suggestedOffer).toBe(0);
  });

  it("values dissolved, statute-barred and director's loan items at nil", async () => {
    const x = await appraise(await sample("northbank-signage-xero", "xlsx"));
    expect(x.lines.find((l) => l.debtorName === "Brackwater Leisure Ltd")!.expectedRecovery).toBe(0);
    const s = await appraise(await sample("pennine-joinery-sage", "csv"));
    expect(s.lines.find((l) => l.debtorName === "Lister Mill Lofts Ltd")!.expectedRecovery).toBe(0);
    const m = await appraise(await sample("coastline-events-messy", "xlsx"));
    expect(m.lines.find((l) => /loan/i.test(l.debtorName))!.expectedRecovery).toBe(0);
  });

  it("refers to Chris when the charge position is unknown", async () => {
    const input = await sample("northbank-signage-xero", "xlsx");
    input.caseAnswers.chargeOverDebts = "unknown";
    const a = await appraise(input);
    expect(a.decision.kind).toBe("refer-to-chris");
  });
});
