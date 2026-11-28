import { fail } from "@sveltejs/kit";
import type { Config } from "@sveltejs/adapter-vercel";
import { appraise, renderMarkdown, type Appraisal } from "../index.js";
import { SAMPLES, sampleBytes } from "#lib/server/samples.ts";
import { reportHtml } from "#lib/server/render.ts";
import type { Actions, PageServerLoad } from "./$types";

// Claude extraction of a long ledger can take a while.
export const config: Config = { maxDuration: 300 };

const MAX_BYTES = 10 * 1024 * 1024;

export const load: PageServerLoad = async () => ({
  samples: SAMPLES.map(({ id, title, format, blurb, fileName }) => ({ id, title, format, blurb, fileName })),
  claudeConfigured: !!process.env.ANTHROPIC_API_KEY && process.env.CLAUDE_EXTRACTION !== "off",
  companiesHouseLive: !!process.env.COMPANIES_HOUSE_API_KEY,
});

function result(a: Appraisal, label: string) {
  return {
    label,
    html: reportHtml(renderMarkdown(a, { pseudonymiseIndividuals: false })),
    summary: {
      decision: a.decision.kind,
      reasons: a.decision.reasons,
      offer: a.totals.suggestedOffer,
      face: a.totals.faceValue,
      expected: a.totals.expectedNetRecovery,
      pct: a.totals.offerAsPctOfFace,
      items: a.totals.lineCount,
      debtors: a.totals.debtorCount,
      method: a.extraction.method,
    },
  };
}

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

export const actions: Actions = {
  sample: async ({ request }) => {
    const f = await request.formData();
    const s = SAMPLES.find((x) => x.id === f.get("id"));
    if (!s) return fail(400, { error: "Unknown sample." });
    const a = await appraise({ ledger: { fileName: s.fileName, bytes: sampleBytes(s) }, caseAnswers: s.caseAnswers, forceStubCompaniesHouse: true });
    return result(a, `Sample: ${s.title}`);
  },
  upload: async ({ request }) => {
    const f = await request.formData();
    const file = f.get("ledger");
    if (!(file instanceof File) || file.size === 0) return fail(400, { error: "Choose a ledger file (.xlsx, .csv or .pdf)." });
    if (file.size > MAX_BYTES) return fail(400, { error: "File is over 10 MB." });
    const caseAnswers = {
      companyName: str(f, "companyName") ?? "Unnamed company",
      companyNumber: str(f, "companyNumber"),
      insolvencyType: str(f, "insolvencyType") ?? "other",
      appointmentDate: str(f, "appointmentDate"),
      ipName: str(f, "ipName"),
      ipFirm: str(f, "ipFirm"),
      chargeOverDebts: str(f, "chargeOverDebts") ?? "unknown",
      chargeHolder: str(f, "chargeHolder"),
      collectionAttempted: str(f, "collectionAttempted") ?? "none",
      recordsCompleteness: str(f, "recordsCompleteness") ?? "partial",
      knownDisputesOrSetOff: str(f, "knownDisputesOrSetOff"),
      connectedPartyDebtors: (str(f, "connectedPartyDebtors") ?? "").split(/\n|;/).map((s) => s.trim()).filter(Boolean),
      notes: str(f, "notes"),
    };
    try {
      const a = await appraise({ ledger: { fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, caseAnswers });
      return result(a, `Uploaded: ${file.name}`);
    } catch (e) {
      return fail(400, { error: `Couldn't appraise that file: ${(e as Error).message}` });
    }
  },
};
