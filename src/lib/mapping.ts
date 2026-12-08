/** Turning CSV rows into transactions via a user-correctable column mapping. */
import type { Transaction } from './types';
import { detectDateFormat, parseAmount, parseDate, type DateFormat } from './parse';
import { findHeaderRow, parseCsv, sniffDelimiter } from './csv';

export type AmountMode = 'signed' | 'split' | 'typed';

export interface ColumnMapping {
  /** Column indexes; -1 means "not present". */
  date: number;
  description: number;
  amountMode: AmountMode;
  /** signed / typed */
  amount: number;
  /** split */
  debit: number;
  credit: number;
  /** typed: a column holding Dr/Cr (or Debit/Credit) */
  type: number;
  balance: number;
  dateFormat: DateFormat;
  /** signed mode only: flip sign (some exports show spending as positive). */
  invert?: boolean;
}

export interface CsvTable {
  delimiter: string;
  headerIndex: number;
  headers: string[];
  rows: string[][];
}

export function readTable(text: string): CsvTable {
  const delimiter = sniffDelimiter(text);
  const all = parseCsv(text, delimiter);
  const headerIndex = findHeaderRow(all);
  const headers = (all[headerIndex] ?? []).map((h) => h.trim());
  const rows = all.slice(headerIndex + 1).filter((r) => r.some((c) => c !== ''));
  return { delimiter, headerIndex, headers, rows };
}

/** A stable key for "the same kind of export", used to remember mappings. */
export function headerSignature(headers: string[]): string {
  return headers.map((h) => h.toLowerCase().replace(/\s+/g, ' ').trim()).join('|');
}

function find(headers: string[], tests: RegExp[], exclude: number[] = []): number {
  for (const re of tests) {
    const i = headers.findIndex((h, idx) => !exclude.includes(idx) && re.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

export function guessMapping(table: CsvTable): ColumnMapping {
  const h = table.headers.map((x) => x.toLowerCase());
  const date = find(h, [/^(txn|transaction|tran|posting)\s*\.?\s*(date|dt)/, /^date$/, /(^|\s)date/, /\bdt\b/]);
  const description = find(h, [/narration/, /description/, /particulars/, /details/, /remarks/, /memo|payee/]);
  const debit = find(h, [/withdrawal/, /debit/, /paid out/, /^dr\.?$/, /money out/]);
  const credit = find(h, [/deposit/, /credit/, /paid in/, /^cr\.?$/, /money in/]);
  const balance = find(h, [/balance/]);
  const type = find(h, [/dr\s*\/\s*cr|cr\s*\/\s*dr/, /^(txn |transaction )?type$/, /debit\s*\/\s*credit/]);
  const amount = find(h, [/amount/, /^value$/], [debit, credit, balance]);

  let amountMode: AmountMode = 'signed';
  if (debit >= 0 && credit >= 0 && debit !== credit) amountMode = 'split';
  else if (amount >= 0 && type >= 0) amountMode = 'typed';

  const di = date >= 0 ? date : 0;
  const dateFormat = detectDateFormat(table.rows.slice(0, 50).map((r) => r[di] ?? '')) ?? 'DD/MM/YYYY';
  return {
    date: di,
    description: description >= 0 ? description : Math.min(1, table.headers.length - 1),
    amountMode,
    amount: amount >= 0 ? amount : -1,
    debit, credit, type, balance, dateFormat,
  };
}

export interface MapResult {
  transactions: Transaction[];
  skipped: number;
}

let counter = 0;
export function newId(): string {
  counter += 1;
  return `t${Date.now().toString(36)}${counter.toString(36)}`;
}

export function applyMapping(table: CsvTable, m: ColumnMapping, source: string): MapResult {
  const transactions: Transaction[] = [];
  let skipped = 0;
  for (const r of table.rows) {
    const date = parseDate(r[m.date] ?? '', m.dateFormat);
    let amount: number | null = null;
    if (m.amountMode === 'split') {
      const d = parseAmount(r[m.debit]);
      const c = parseAmount(r[m.credit]);
      if (d != null || c != null) amount = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
    } else if (m.amountMode === 'typed') {
      const a = parseAmount(r[m.amount]);
      if (a != null) {
        const t = (r[m.type] ?? '').trim().toLowerCase();
        amount = /^(d|dr|debit|withdrawal)/.test(t) ? -Math.abs(a) : /^(c|cr|credit|deposit)/.test(t) ? Math.abs(a) : a;
      }
    } else {
      const a = parseAmount(r[m.amount]);
      if (a != null) amount = m.invert ? -a : a;
    }
    const description = (r[m.description] ?? '').replace(/\s+/g, ' ').trim();
    if (!date || amount == null || amount === 0) { skipped++; continue; }
    const balance = m.balance >= 0 ? parseAmount(r[m.balance]) ?? undefined : undefined;
    transactions.push({ id: newId(), date, description, amount, balance, source });
  }
  return { transactions, skipped };
}

/** Does this mapping fit this table (all referenced columns exist)? */
export function mappingFits(table: CsvTable, m: ColumnMapping): boolean {
  const n = table.headers.length;
  const cols = [m.date, m.description];
  if (m.amountMode === 'split') cols.push(m.debit, m.credit);
  else cols.push(m.amount);
  if (m.amountMode === 'typed') cols.push(m.type);
  return cols.every((c) => c >= 0 && c < n);
}
