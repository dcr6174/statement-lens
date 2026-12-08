import type { Transaction } from './types';

export function dedupeKey(t: Pick<Transaction, 'date' | 'amount' | 'description'>): string {
  return `${t.date}|${t.amount.toFixed(2)}|${t.description.normalize('NFC').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()}`;
}

/**
 * Merge incoming transactions into existing ones, dropping rows already present
 * (same date + amount + description). Counting is multiset-aware: two identical
 * coffees on the same day in one file are both kept, and an overlapping second
 * statement only adds the copies that are not already there.
 */
export function mergeTransactions(existing: Transaction[], incoming: Transaction[]): { merged: Transaction[]; added: number; duplicates: number } {
  const have = new Map<string, number>();
  for (const t of existing) { const k = dedupeKey(t); have.set(k, (have.get(k) ?? 0) + 1); }
  const seenIncoming = new Map<string, number>();
  const merged = existing.slice();
  let duplicates = 0;
  for (const t of incoming) {
    const k = dedupeKey(t);
    const n = (seenIncoming.get(k) ?? 0) + 1;
    seenIncoming.set(k, n);
    if (n <= (have.get(k) ?? 0)) { duplicates++; continue; }
    merged.push(t);
  }
  merged.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { merged, added: merged.length - existing.length, duplicates };
}
