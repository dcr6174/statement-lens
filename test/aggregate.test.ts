import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { filterPeriod, monthlyTrend, parsePeriod, spendByCategory, summarise, topMerchants } from '../src/lib/aggregate';
import { categoriseAll } from '../src/lib/categorize';
import { applyMapping, guessMapping, readTable } from '../src/lib/mapping';
import { detectRecurring } from '../src/lib/recurring';
import { toCategorisedCsv } from '../src/lib/exportCsv';
import { parseCsv } from '../src/lib/csv';
import type { Transaction } from '../src/lib/types';

const t = (date: string, amount: number, description: string): Transaction => ({ id: date + description + amount, date, amount, description, source: 's' });
const sample = categoriseAll([
  t('2026-09-01', 100000, 'SALARY ACME'),
  t('2026-09-02', -25000, 'HOUSE RENT'),
  t('2026-09-05', -500, 'UPI-SWIGGY-a'),
  t('2026-09-06', -20000, 'IMPS-TO SELF'),
  t('2026-10-01', 100000, 'SALARY ACME'),
  t('2026-10-03', -1500, 'UPI-SWIGGY-b'),
  t('2026-10-04', -3000, 'AMAZON PAY'),
]);

describe('aggregation', () => {
  it('summarises income, spend, net and savings rate, excluding self-transfers', () => {
    const s = summarise(sample);
    expect(s).toMatchObject({ income: 200000, spend: 30000, net: 170000, transfersOut: 20000 });
    expect(s.savingsRate).toBeCloseTo(0.85);
    expect(summarise([]).savingsRate).toBeNull();
  });

  it('filters by month and by range', () => {
    expect(summarise(filterPeriod(sample, parsePeriod('2026-10'))).spend).toBe(4500);
    expect(filterPeriod(sample, parsePeriod('2026-09-02..2026-09-05'))).toHaveLength(2);
    expect(filterPeriod(sample, parsePeriod('all'))).toHaveLength(7);
  });

  it('groups spend by category, month and merchant', () => {
    expect(spendByCategory(sample).map((c) => [c.category, c.total])).toEqual([['Rent', 25000], ['Shopping', 3000], ['Food & Dining', 2000]]);
    expect(monthlyTrend(sample)).toEqual([
      { month: '2026-09', income: 100000, spend: 25500, net: 74500 },
      { month: '2026-10', income: 100000, spend: 4500, net: 95500 },
    ]);
    expect(topMerchants(sample, 2).map((m) => [m.label, m.total, m.count])).toEqual([['House Rent', 25000, 1], ['Amazon', 3000, 1]]);
  });

  it('exports a categorised CSV that round-trips', () => {
    const rows = parseCsv(toCategorisedCsv(sample));
    expect(rows[0]).toEqual(['Date', 'Description', 'Merchant', 'Category', 'Debit', 'Credit', 'Amount', 'Source']);
    expect(rows).toHaveLength(8);
    expect(rows[3]).toEqual(['2026-09-05', 'UPI-SWIGGY-a', 'swiggy', 'Food & Dining', '500.00', '', '-500.00', 's']);
  });

  it('end to end on the bundled sample: totals and recurring payments', () => {
    const text = readFileSync(new URL('../public/sample-statement.csv', import.meta.url), 'utf8');
    const table = readTable(text);
    const all = categoriseAll(applyMapping(table, guessMapping(table), 'sample').transactions);
    // Independent total straight from the Deposit / Withdrawal columns.
    const num = (s: string) => (s ? Number(s.replace(/,/g, '')) : 0);
    const dep = table.rows.reduce((a, r) => a + num(r[5]), 0);
    const wdl = table.rows.filter((r) => !/TO SELF/.test(r[1])).reduce((a, r) => a + num(r[4]), 0);
    const s = summarise(all);
    expect(s.income).toBeCloseTo(dep, 2);
    expect(s.spend).toBeCloseTo(wdl, 2);
    const rec = detectRecurring(all).map((r) => r.merchant);
    for (const m of ['netflix', 'spotify', 'ramesh kumar', 'bescom']) expect(rec.join('|')).toContain(m);
    expect(all.filter((x) => x.category === 'Other').length).toBeLessThan(15);
  });
});
