<script lang="ts">
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "@sveltejs/kit";

  let { data, form } = $props();
  let busy = $state<string | null>(null);
  let resultEl = $state<HTMLElement | null>(null);

  const gbp = (n: number) => "£" + Math.round(n).toLocaleString("en-GB");

  const track = (label: string): SubmitFunction => () => {
    busy = label;
    return async ({ update }) => {
      await update({ reset: false });
      busy = null;
      requestAnimationFrame(() => resultEl?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
  };
</script>

<main>
  <header>
    <p class="eyebrow">Prototype · stage 1</p>
    <h1>Book debt appraisal</h1>
    <p class="lede">
      Upload an insolvent company's aged debtor report and answer a few questions. The engine reads the ledger,
      checks each debtor on Companies House, prices every debt and suggests an offer for review.
    </p>
    <p class="notice">
      Demo only. The samples are invented. Please don't upload real ledgers here yet: files are processed in memory
      and not stored, but the data protection setup for real cases isn't in place.
      {#if !data.companiesHouseLive} Companies House checks use sample data.{/if}
      {#if !data.claudeConfigured} Claude reading of messy or scanned files is switched off.{/if}
    </p>
  </header>

  <section>
    <h2>Try a sample ledger</h2>
    <div class="cards">
      {#each data.samples as s (s.id)}
        <form method="POST" action="?/sample" use:enhance={track(s.id)} class="card">
          <input type="hidden" name="id" value={s.id} />
          <span class="format">{s.format}</span>
          <h3>{s.title}</h3>
          <p>{s.blurb}</p>
          <button type="submit" disabled={!!busy}>{busy === s.id ? "Appraising…" : "Appraise"}</button>
        </form>
      {/each}
    </div>
  </section>

  <section>
    <h2>Or upload a ledger</h2>
    <form method="POST" action="?/upload" enctype="multipart/form-data" use:enhance={track("upload")} class="upload">
      <label class="wide">Aged debtor report (.xlsx, .csv or .pdf)
        <input type="file" name="ledger" accept=".xlsx,.csv,.pdf" required />
      </label>
      <label>Company in insolvency<input name="companyName" required placeholder="Example Ltd" /></label>
      <label>Company number<input name="companyNumber" placeholder="12345678" /></label>
      <label>Insolvency process
        <select name="insolvencyType">
          <option value="CVL">Creditors' voluntary liquidation</option>
          <option value="compulsory liquidation">Compulsory liquidation</option>
          <option value="administration">Administration</option>
          <option value="CVA">CVA</option>
          <option value="MVL">MVL</option>
          <option value="bankruptcy">Bankruptcy</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label>Appointment date<input type="date" name="appointmentDate" /></label>
      <label>Office holder<input name="ipName" /></label>
      <label>Firm<input name="ipFirm" /></label>
      <label>Does a lender or invoice financier have a charge over the debts?
        <select name="chargeOverDebts">
          <option value="no">No</option>
          <option value="yes-released">Yes, and it's been released</option>
          <option value="yes-not-released">Yes, not released</option>
          <option value="unknown">Don't know</option>
        </select>
      </label>
      <label>Charge holder<input name="chargeHolder" /></label>
      <label>Collection attempted since appointment?
        <select name="collectionAttempted">
          <option value="none">None</option>
          <option value="letters-sent">Letters sent</option>
          <option value="agent-instructed">Collection agent instructed</option>
          <option value="legal-action-started">Legal action started</option>
        </select>
      </label>
      <label>Records available
        <select name="recordsCompleteness">
          <option value="full">Full: invoices, contracts, delivery notes</option>
          <option value="partial" selected>Partial</option>
          <option value="ledger-only">Ledger only</option>
        </select>
      </label>
      <label class="wide">Known disputes, retentions or set-off<textarea name="knownDisputesOrSetOff" rows="2"></textarea></label>
      <label class="wide">Connected-party debtors (one per line, as named on the ledger)<textarea name="connectedPartyDebtors" rows="2"></textarea></label>
      <div class="wide"><button type="submit" disabled={!!busy}>{busy === "upload" ? "Appraising…" : "Appraise my upload"}</button></div>
    </form>
  </section>

  <div bind:this={resultEl}>
    {#if form && "error" in form && form.error}
      <p class="error">{form.error}</p>
    {:else if form && "summary" in form && form.summary}
      <section class="result">
        <p class="eyebrow">{form.label}</p>
        <div class="headline {form.summary.decision}">
          {#if form.summary.decision === "offer"}
            <span class="big">{gbp(form.summary.offer)}</span>
            <span>suggested offer, {form.summary.pct}% of {gbp(form.summary.face)} owed</span>
          {:else if form.summary.decision === "refer-to-chris"}
            <span class="big">Refer for review</span>
            <span>calculated offer {gbp(form.summary.offer)} on {gbp(form.summary.face)} owed</span>
          {:else}
            <span class="big">No offer</span>
            <span>{gbp(form.summary.face)} owed, {gbp(form.summary.expected)} expected to be recoverable</span>
          {/if}
        </div>
        <article class="report">{@html form.html}</article>
      </section>
    {/if}
  </div>
</main>

<style>
  :global(:root) {
    --bg: #f7f6f2; --surface: #ffffff; --text: #1d1d1b; --muted: #5f5e58; --border: #dddbd2;
    --accent: #1f5f4a; --accent-text: #ffffff; --warn-bg: #fff4d6; --warn: #7a5a00; --bad: #8a1c1c; --bad-bg: #fbe9e9;
    color-scheme: light;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme="light"])) {
      --bg: #151514; --surface: #1f1f1d; --text: #ecebe6; --muted: #a5a39b; --border: #34332f;
      --accent: #6fc2a1; --accent-text: #0e1a15; --warn-bg: #3a3218; --warn: #f0d58a; --bad: #f2a3a3; --bad-bg: #3a1e1e;
      color-scheme: dark;
    }
  }
  :global(body) { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1040px; margin: 0 auto; padding: 32px 16px 64px; }
  h1 { font-size: 2rem; margin: 0 0 8px; }
  h2 { font-size: 1.15rem; margin: 40px 0 12px; }
  h3 { font-size: 1rem; margin: 4px 0 6px; }
  .eyebrow { text-transform: uppercase; letter-spacing: .06em; font-size: .75rem; color: var(--muted); margin: 0; }
  .lede { max-width: 68ch; color: var(--muted); }
  .notice { background: var(--warn-bg); color: var(--warn); padding: 10px 14px; border-radius: 8px; font-size: .9rem; max-width: 80ch; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; }
  .card p { color: var(--muted); font-size: .9rem; flex: 1; margin: 0 0 12px; }
  .format { font-size: .75rem; color: var(--accent); font-weight: 600; }
  button { background: var(--accent); color: var(--accent-text); border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 600; cursor: pointer; }
  button:disabled { opacity: .6; cursor: progress; }
  .upload { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px 16px; }
  .upload label { display: flex; flex-direction: column; gap: 4px; font-size: .85rem; color: var(--muted); }
  .wide { grid-column: 1 / -1; }
  input, select, textarea { font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: 7px 9px; }
  .error { background: var(--bad-bg); color: var(--bad); padding: 12px 14px; border-radius: 8px; margin-top: 32px; }
  .result { margin-top: 40px; }
  .headline { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; padding: 18px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border); border-left: 6px solid var(--accent); margin: 8px 0 16px; }
  .headline.no-offer { border-left-color: var(--bad); }
  .headline.refer-to-chris { border-left-color: var(--warn); }
  .big { font-size: 1.8rem; font-weight: 700; }
  .report { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 18px 18px; overflow-x: auto; }
  .report :global(h1) { font-size: 1.3rem; }
  .report :global(h2) { font-size: 1.05rem; margin-top: 28px; }
  .report :global(table) { border-collapse: collapse; font-size: .85rem; width: 100%; }
  .report :global(th), .report :global(td) { border-bottom: 1px solid var(--border); padding: 6px 8px; vertical-align: top; }
  .report :global(blockquote) { margin: 0; padding: 8px 12px; background: var(--warn-bg); color: var(--warn); border-radius: 6px; }
  .report :global(th:not([align])) { text-align: left; }
  .report :global(summary) { cursor: pointer; color: var(--accent); }
</style>
