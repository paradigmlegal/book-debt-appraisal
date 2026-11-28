import { marked } from "marked";

/** Markdown report to HTML. Ledger text is untrusted, so all HTML is escaped except our own details/summary tags. */
export function reportHtml(md: string): string {
  const safe = md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/&lt;(\/?)details>/g, "<$1details>")
    .replace(/&lt;details><summary>/g, "<details><summary>")
    .replace(/&lt;(\/?)summary>/g, "<$1summary>");
  return marked.parse(safe, { async: false }) as string;
}
