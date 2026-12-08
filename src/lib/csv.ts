/** Small RFC 4180-style CSV reader with delimiter sniffing. Pure, no DOM. */

export const DELIMITERS = [',', ';', '\t', '|'] as const;
export type Delimiter = (typeof DELIMITERS)[number];

/** Split one line into cells, honouring double quotes ("" escapes a quote). */
function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += c;
    } else if (c === '"' && cur.trim() === '') { cur = ''; inQ = true; }
    else if (c === delim) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Split text into logical lines, keeping newlines that are inside quotes. */
export function logicalLines(text: string): string[] {
  const src = text.replace(/^﻿/, '');
  const lines: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') inQ = !inQ;
    if (!inQ && (c === '\n' || c === '\r')) {
      if (c === '\r' && src[i + 1] === '\n') i++;
      lines.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur.length) lines.push(cur);
  return lines;
}

/**
 * Guess the delimiter: the candidate that splits the most lines into the same
 * number (>1) of cells wins. Ties go to the more common column count.
 */
export function sniffDelimiter(text: string): Delimiter {
  const lines = logicalLines(text).filter((l) => l.trim()).slice(0, 40);
  let best: Delimiter = ',';
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = new Map<number, number>();
    for (const l of lines) {
      const n = splitLine(l, d).length;
      if (n > 1) counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    let score = 0;
    for (const [cols, freq] of counts) score = Math.max(score, freq * 1000 + cols);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function parseCsv(text: string, delimiter?: string): string[][] {
  const d = delimiter ?? sniffDelimiter(text);
  return logicalLines(text)
    .filter((l) => l.trim() !== '')
    .map((l) => splitLine(l, d).map((c) => c.trim()));
}

const HEADER_WORDS =
  /^(txn |transaction |tran |value |posting |post )?(date|dt\.?)$|narration|description|particulars|details|remarks|debit|credit|withdrawal|deposit|amount|balance|chq|cheque|ref|type|dr\s*\/\s*cr|cr\s*\/\s*dr|memo|payee/i;

/**
 * Banks often put account details above the table. The header row is the first
 * row (in the first 30) with at least two cells that look like column names.
 */
export function findHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i++) {
    const hits = rows[i].filter((c) => c && c.length < 40 && HEADER_WORDS.test(c)).length;
    if (hits >= 2) return i;
  }
  return 0;
}

export function toCsvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
