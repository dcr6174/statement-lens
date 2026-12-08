import type { CategorisedTransaction } from './types';
import { toCsvCell } from './csv';

export function toCategorisedCsv(ts: CategorisedTransaction[]): string {
  const head = ['Date', 'Description', 'Merchant', 'Category', 'Debit', 'Credit', 'Amount', 'Source'];
  const rows = ts.map((t) => [
    t.date, t.description, t.merchant, t.category,
    t.amount < 0 ? (-t.amount).toFixed(2) : '', t.amount > 0 ? t.amount.toFixed(2) : '',
    t.amount.toFixed(2), t.source,
  ]);
  return [head, ...rows].map((r) => r.map(toCsvCell).join(',')).join('\r\n') + '\r\n';
}
