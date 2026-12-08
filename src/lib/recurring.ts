/** Spot repeating payments (subscriptions, rent, EMIs) from history. Pure. */
import type { CategorisedTransaction } from './types';
import { dayNumber, fromDayNumber, median } from './dates';
import { NEUTRAL_CATEGORIES } from './categorize';

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface RecurringPayment {
  merchant: string;
  category: string;
  cadence: Cadence;
  /** Typical (median) payment, positive number. */
  typicalAmount: number;
  annualCost: number;
  count: number;
  lastDate: string;
  nextExpected: string;
  transactionIds: string[];
}

const CADENCES: { cadence: Cadence; days: number; tolerance: number; perYear: number; minCount: number }[] = [
  { cadence: 'weekly', days: 7, tolerance: 2, perYear: 52, minCount: 4 },
  { cadence: 'monthly', days: 30.4, tolerance: 6, perYear: 12, minCount: 3 },
  { cadence: 'quarterly', days: 91, tolerance: 10, perYear: 4, minCount: 2 },
  { cadence: 'yearly', days: 365, tolerance: 15, perYear: 1, minCount: 2 },
];

export interface RecurringOptions {
  /** Allowed relative deviation from the median amount (default 0.15 = ±15%). */
  amountTolerance?: number;
}

/**
 * A payee is recurring when, among its debits of a similar amount (within ±15% of
 * the median), every gap between consecutive payments is close to one cadence.
 * Monthly needs 3+ payments; weekly 4+.
 */
export function detectRecurring(ts: CategorisedTransaction[], opts: RecurringOptions = {}): RecurringPayment[] {
  const tol = opts.amountTolerance ?? 0.15;
  const groups = new Map<string, CategorisedTransaction[]>();
  for (const t of ts) {
    if (t.amount >= 0 || NEUTRAL_CATEGORIES.has(t.category)) continue;
    const g = groups.get(t.merchant) ?? [];
    g.push(t);
    groups.set(t.merchant, g);
  }
  const out: RecurringPayment[] = [];
  for (const [merchant, all] of groups) {
    if (all.length < 2) continue;
    const med = median(all.map((t) => -t.amount));
    const similar = all.filter((t) => Math.abs(-t.amount - med) <= med * tol).sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
    // Collapse same-day duplicates (e.g. a retried payment) into one occurrence.
    const days: number[] = [];
    for (const t of similar) { const d = dayNumber(t.date); if (days[days.length - 1] !== d) days.push(d); }
    if (days.length < 2) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]);
    const gap = median(gaps);
    const c = CADENCES.find((c) => Math.abs(gap - c.days) <= c.tolerance);
    if (!c || days.length < c.minCount) continue;
    if (!gaps.every((g) => Math.abs(g - c.days) <= c.tolerance)) continue;
    const typical = Math.round(median(similar.map((t) => -t.amount)) * 100) / 100;
    const last = similar[similar.length - 1];
    out.push({
      merchant,
      category: last.category,
      cadence: c.cadence,
      typicalAmount: typical,
      annualCost: Math.round(typical * c.perYear * 100) / 100,
      count: days.length,
      lastDate: last.date,
      nextExpected: fromDayNumber(days[days.length - 1] + Math.round(c.days)),
      transactionIds: similar.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.annualCost - a.annualCost);
}
