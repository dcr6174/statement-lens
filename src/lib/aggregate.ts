/** Summaries for the dashboard. Pure. */
import type { CategorisedTransaction } from './types';
import { NEUTRAL_CATEGORIES, prettyMerchant } from './categorize';

export type Period = { kind: 'all' } | { kind: 'month'; month: string } | { kind: 'range'; from: string; to: string };

export function parsePeriod(v: string): Period {
  if (/^\d{4}-\d{2}$/.test(v)) return { kind: 'month', month: v };
  const m = v.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
  if (m) return { kind: 'range', from: m[1], to: m[2] };
  return { kind: 'all' };
}

export function inPeriod(date: string, p: Period): boolean {
  if (p.kind === 'all') return true;
  if (p.kind === 'month') return date.startsWith(p.month);
  return date >= p.from && date <= p.to;
}

export function filterPeriod<T extends { date: string }>(ts: T[], p: Period): T[] {
  return ts.filter((t) => inPeriod(t.date, p));
}

export function monthsIn(ts: { date: string }[]): string[] {
  return [...new Set(ts.map((t) => t.date.slice(0, 7)))].sort();
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Summary {
  income: number;
  spend: number;
  net: number;
  /** net / income, or null when there is no income. */
  savingsRate: number | null;
  transfersIn: number;
  transfersOut: number;
  count: number;
}

/** Income = money in, spend = money out; transfers between own accounts are excluded from both. */
export function summarise(ts: CategorisedTransaction[]): Summary {
  let income = 0, spend = 0, tin = 0, tout = 0;
  for (const t of ts) {
    const neutral = NEUTRAL_CATEGORIES.has(t.category);
    if (t.amount > 0) neutral ? (tin += t.amount) : (income += t.amount);
    else neutral ? (tout -= t.amount) : (spend -= t.amount);
  }
  income = r2(income); spend = r2(spend);
  const net = r2(income - spend);
  return { income, spend, net, savingsRate: income > 0 ? net / income : null, transfersIn: r2(tin), transfersOut: r2(tout), count: ts.length };
}

export interface CategoryTotal { category: string; total: number; count: number; share: number }

/** Spend (money out) per category. Income and transfers are excluded. */
export function spendByCategory(ts: CategorisedTransaction[]): CategoryTotal[] {
  const m = new Map<string, { total: number; count: number }>();
  for (const t of ts) {
    if (t.category === 'Income' || NEUTRAL_CATEGORIES.has(t.category)) continue;
    if (t.amount > 0) continue;
    const e = m.get(t.category) ?? { total: 0, count: 0 };
    e.total -= t.amount; e.count++;
    m.set(t.category, e);
  }
  const sum = [...m.values()].reduce((a, b) => a + b.total, 0);
  return [...m.entries()]
    .map(([category, e]) => ({ category, total: r2(e.total), count: e.count, share: sum ? e.total / sum : 0 }))
    .sort((a, b) => b.total - a.total);
}

export interface MonthTotal { month: string; income: number; spend: number; net: number }

export function monthlyTrend(ts: CategorisedTransaction[]): MonthTotal[] {
  return monthsIn(ts).map((month) => {
    const s = summarise(ts.filter((t) => t.date.startsWith(month)));
    return { month, income: s.income, spend: s.spend, net: s.net };
  });
}

export interface MerchantTotal { merchant: string; label: string; category: string; total: number; count: number }

export function topMerchants(ts: CategorisedTransaction[], limit = 10): MerchantTotal[] {
  const m = new Map<string, MerchantTotal>();
  for (const t of ts) {
    if (t.amount >= 0 || NEUTRAL_CATEGORIES.has(t.category)) continue;
    const e = m.get(t.merchant) ?? { merchant: t.merchant, label: prettyMerchant(t.merchant), category: t.category, total: 0, count: 0 };
    e.total = r2(e.total - t.amount); e.count++;
    m.set(t.merchant, e);
  }
  return [...m.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}
