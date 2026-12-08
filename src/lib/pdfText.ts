/**
 * Best-effort (beta) parser for text extracted from PDF bank statements.
 * Works on lines like
 *   "02/10/26  UPI-SWIGGY-swiggy@axis  4123456789  02/10/26  456.00  1,69,754.50"
 *   "05 Oct 2026  POS AMAZON  1,299.00 Dr  1,68,455.50 Cr"
 * Pure: takes the text, returns transactions. Extraction lives in pdfExtract.ts.
 */
import type { Transaction } from './types';
import { detectDateFormat, parseAmount, parseDate } from './parse';
import { newId } from './mapping';

const DATE_RE = String.raw`(?:\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[ \-][A-Za-z]{3,4}[ \-,]+\d{2,4})`;
const LEAD_DATE = new RegExp(`^\\s*(${DATE_RE})\\s+(.*)$`);
const AMOUNT_TOKEN = String.raw`\(?[-+]?(?:₹|Rs\.?|INR)?\s?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}\)?(?:\s?(?:Dr|Cr|DR|CR)\.?)?`;
const TRAILING_AMOUNT = new RegExp(`\\s+(${AMOUNT_TOKEN})\\s*$`);
const SKIP = /^(page \d|statement|date\b|txn date|tran date|account|a\/c|branch|ifsc|customer|period|total|closing balance|generated|this is a|\*+|-+$)/i;
const CREDIT_HINT = /\b(salary|sal cr|neft cr|imps cr|upi cr|by transfer|interest|int\.? ?pd|refund|reversal|cashback|deposit|credit|\bcr\b)/i;

export interface PdfParseResult {
  transactions: Transaction[];
  /** Lines that started with a date but could not be read. */
  unparsed: string[];
  /** How many transactions had their direction guessed from words, not balances. */
  guessedDirection: number;
}

function stripAmounts(rest: string): { text: string; amounts: string[] } {
  const amounts: string[] = [];
  let text = ' ' + rest;
  for (let i = 0; i < 3; i++) {
    const m = text.match(TRAILING_AMOUNT);
    if (!m) break;
    amounts.unshift(m[1]);
    text = text.slice(0, m.index);
  }
  return { text: text.trim(), amounts };
}

const TRAILING_DATE = new RegExp(`\\s+${DATE_RE}$`);

/** Drop the value-date and cheque/reference columns that sit between narration and amounts. */
function cleanDescription(text: string): string {
  let t = ' ' + text.trim();
  const hadDate = TRAILING_DATE.test(t);
  t = t.replace(TRAILING_DATE, '');
  const ref = t.match(/\s+(\S+)$/);
  if (ref && /\d{6,}/.test(ref[1]) && !/[a-z]{3}/i.test(ref[1])) {
    t = t.slice(0, ref.index);
    if (!hadDate) t = t.replace(TRAILING_DATE, '');
  }
  return t.replace(/\s+/g, ' ').trim();
}

export function parseStatementText(text: string, source = 'statement.pdf'): PdfParseResult {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const dateTokens = lines.map((l) => l.match(LEAD_DATE)?.[1]).filter((x): x is string => !!x);
  const fmt = detectDateFormat(dateTokens);
  const out: Transaction[] = [];
  const unparsed: string[] = [];
  let guessed = 0;
  let prevBalance: number | null = null;
  let last: Transaction | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const open = line.match(/opening balance.*?(\(?-?[\d,]+\.\d{2}\)?(?:\s?(?:Dr|Cr)\.?)?)\s*$/i);
    if (open) { prevBalance = parseAmount(open[1]); last = null; continue; }
    const m = fmt ? line.match(LEAD_DATE) : null;
    const date = m && fmt ? parseDate(m[1], fmt) : null;
    if (!m || !date) {
      // Wrapped narration continues on the next line.
      if (last && !SKIP.test(line) && !stripAmounts(line).amounts.length && line.length < 80) {
        last.description = `${last.description} ${line}`.replace(/\s+/g, ' ').trim();
      } else if (SKIP.test(line)) last = null;
      continue;
    }
    const { text: descText, amounts } = stripAmounts(m[2]);
    if (!amounts.length) { unparsed.push(line); last = null; continue; }
    const vals = amounts.map(parseAmount);
    if (vals.some((v) => v == null)) { unparsed.push(line); continue; }
    let amount: number;
    let balance: number | undefined;
    const description = cleanDescription(descText);
    if (amounts.length >= 3) {
      // Debit, credit, balance all present (empty cells printed as 0.00).
      const [d, c, b] = vals.slice(-3) as number[];
      amount = Math.abs(c) - Math.abs(d);
      balance = b;
    } else {
      const amtTok = amounts[0];
      const a = Math.abs(vals[0] as number);
      balance = amounts.length === 2 ? (vals[1] as number) : undefined;
      if (/(dr|cr)\.?$/i.test(amtTok)) amount = (vals[0] as number) < 0 ? -a : a;
      else if (balance != null && prevBalance != null && Math.abs(prevBalance - a - balance) < 0.011) amount = -a;
      else if (balance != null && prevBalance != null && Math.abs(prevBalance + a - balance) < 0.011) amount = a;
      else { guessed++; amount = CREDIT_HINT.test(description) ? a : -a; }
    }
    if (balance != null) prevBalance = balance;
    if (amount === 0) continue;
    last = { id: newId(), date, description, amount, balance, source };
    out.push(last);
  }
  return { transactions: out, unparsed, guessedDirection: guessed };
}
