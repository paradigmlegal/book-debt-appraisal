import Papa from "papaparse";
import ExcelJS from "exceljs";
import { extractText, getDocumentProxy } from "unpdf";
import type { Cell, Grid } from "./table.js";

export type FileKind = "csv" | "xlsx" | "pdf";

export function detectKind(fileName: string, bytes: Uint8Array): FileKind {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "pdf"; // %PDF
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return "xlsx"; // zip container
  if (/\.pdf$/i.test(fileName)) return "pdf";
  if (/\.xlsx$/i.test(fileName)) return "xlsx";
  if (/\.xls$/i.test(fileName)) throw new Error("Old .xls files aren't supported yet; please save as .xlsx or CSV.");
  return "csv";
}

export function csvToGrid(bytes: Uint8Array): Grid {
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  const res = Papa.parse<string[]>(text, { skipEmptyLines: false });
  return res.data.map((r) => r.map((c) => (c === "" ? null : c)));
}

/** Reads every sheet's used range; the sheet with the most numeric cells is returned first. */
export async function xlsxToGrids(bytes: Uint8Array): Promise<Grid[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const grids: { grid: Grid; score: number }[] = [];
  wb.eachSheet((ws) => {
    const grid: Grid = [];
    let score = 0;
    ws.eachRow({ includeEmpty: true }, (row, rowNo) => {
      const out: Cell[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNo) => {
        let v: unknown = cell.value;
        if (v && typeof v === "object" && !(v instanceof Date)) {
          const o = v as { result?: unknown; richText?: { text: string }[]; text?: string };
          if ("result" in o) v = o.result; // formula
          else if (o.richText) v = o.richText.map((t) => t.text).join("");
          else if (o.text) v = o.text;
          else v = null;
        }
        if (typeof v === "number") score++;
        out[colNo - 1] = (v as Cell) ?? null;
      });
      grid[rowNo - 1] = out;
    });
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    grids.push({ grid, score });
  });
  return grids.sort((a, b) => b.score - a.score).map((g) => g.grid);
}

/**
 * Turns a text-based PDF into rows by grouping text fragments that share a
 * baseline, then splitting them into cells by horizontal position. Works for
 * reports printed from accounting software; scanned PDFs have no text layer
 * and need Claude.
 */
export async function pdfToGrid(bytes: Uint8Array): Promise<{ grid: Grid; text: string }> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  const grid: Grid = [];
  let headerXs: number[] | null = null;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    type Frag = { x: number; y: number; w: number; s: string };
    const frags: Frag[] = [];
    for (const it of content.items as { str: string; transform: number[]; width: number }[]) {
      if (!it.str || !it.str.trim()) continue;
      frags.push({ x: it.transform[4], y: Math.round(it.transform[5]), w: it.width, s: it.str });
    }
    // Group by baseline (within 2pt), top of page first.
    frags.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Frag[][] = [];
    for (const f of frags) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last[0].y - f.y) <= 2) last.push(f);
      else rows.push([f]);
    }
    for (const r of rows) {
      r.sort((a, b) => a.x - b.x);
      // Merge fragments separated by a small gap into one cell.
      const cells: { x: number; end: number; s: string }[] = [];
      for (const f of r) {
        const prev = cells[cells.length - 1];
        if (prev && f.x - prev.end < 6) { prev.s += (f.x - prev.end > 1 ? " " : "") + f.s; prev.end = f.x + f.w; }
        else cells.push({ x: f.x, end: f.x + f.w, s: f.s });
      }
      // Once we've seen a header row, snap cells to the nearest header column so columns line up.
      if (!headerXs && cells.length >= 4) {
        const looksHeader = cells.filter((c) => /date|customer|name|balance|amount|total|num|invoice|due/i.test(c.s)).length >= 3;
        if (looksHeader) headerXs = cells.map((c) => c.x);
      }
      if (headerXs) {
        const out: Cell[] = new Array(headerXs.length).fill(null);
        for (const c of cells) {
          // Right-aligned numbers: compare the cell's right edge too.
          let bi = 0, bd = Infinity;
          headerXs.forEach((hx, i) => {
            const nextX = headerXs![i + 1] ?? Infinity;
            const inside = c.x >= hx - 4 && c.x < nextX - 4 ? 0 : Math.min(Math.abs(c.x - hx), Math.abs(c.end - (nextX === Infinity ? c.end : nextX)));
            if (inside < bd) { bd = inside; bi = i; }
          });
          out[bi] = out[bi] ? `${out[bi]} ${c.s}` : c.s;
        }
        grid.push(out);
      } else {
        grid.push(cells.map((c) => c.s));
      }
    }
  }
  return { grid, text };
}

export function gridToCsv(grid: Grid): string {
  return Papa.unparse(grid.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c ?? ""))));
}
