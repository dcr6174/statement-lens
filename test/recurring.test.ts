import { describe, expect, it } from 'vitest';
import { detectRecurring } from '../src/lib/recurring';
import { categoriseAll } from '../src/lib/categorize';
import type { Transaction } from '../src/lib/types';

let n = 0;
const t = (date: string, amount: number, description: string): Transaction => ({ id: `x${n++}`, date, amount, description, source: 's' });

describe('recurring payments', () => {
  it('finds a monthly subscription and annualises it', () => {
    const r = detectRecurring(categoriseAll([
      t('2026-08-03', -649, 'POS NETFLIX.COM'), t('2026-09-03', -649, 'POS NETFLIX.COM'),
      t('2026-10-04', -649, 'POS NETFLIX.COM'), t('2026-11-03', -649, 'POS NETFLIX.COM'),
    ]));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ merchant: 'netflix', cadence: 'monthly', typicalAmount: 649, annualCost: 7788, count: 4, category: 'Subscriptions', nextExpected: '2026-12-03' });
  });

  it('tolerates small amount changes (electricity bill) but not irregular gaps', () => {
    const r = detectRecurring(categoriseAll([
      t('2026-09-12', -1800, 'BILLPAY BESCOM'), t('2026-10-12', -2050, 'BILLPAY BESCOM'), t('2026-11-13', -1920, 'BILLPAY BESCOM'),
      t('2026-09-01', -300, 'UPI-SWIGGY-x'), t('2026-09-04', -300, 'UPI-SWIGGY-x'), t('2026-10-20', -300, 'UPI-SWIGGY-x'),
    ]));
    expect(r.map((x) => x.merchant)).toEqual(['bescom']);
  });

  it('ignores one-off large payments from the same payee when judging the amount', () => {
    const r = detectRecurring(categoriseAll([
      t('2026-09-02', -28000, 'NEFT DR-RAMESH KUMAR-HOUSE RENT'), t('2026-10-02', -28000, 'NEFT DR-RAMESH KUMAR-HOUSE RENT'),
      t('2026-10-15', -90000, 'NEFT DR-RAMESH KUMAR-HOUSE RENT'), t('2026-11-02', -28000, 'NEFT DR-RAMESH KUMAR-HOUSE RENT'),
    ]));
    expect(r[0]).toMatchObject({ cadence: 'monthly', typicalAmount: 28000, count: 3, annualCost: 336000 });
  });

  it('needs at least three monthly payments, and skips income and self-transfers', () => {
    expect(detectRecurring(categoriseAll([t('2026-09-03', -649, 'NETFLIX'), t('2026-10-03', -649, 'NETFLIX')]))).toHaveLength(0);
    expect(detectRecurring(categoriseAll([
      t('2026-09-01', 125000, 'SALARY ACME'), t('2026-10-01', 125000, 'SALARY ACME'), t('2026-11-01', 125000, 'SALARY ACME'),
      t('2026-09-20', -15000, 'IMPS-TO SELF'), t('2026-10-20', -15000, 'IMPS-TO SELF'), t('2026-11-20', -15000, 'IMPS-TO SELF'),
    ]))).toHaveLength(0);
  });

  it('detects weekly cadence', () => {
    const days = ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29'];
    const r = detectRecurring(categoriseAll(days.map((d) => t(d, -500, 'UPI-SUNDAY MAID SERVICE'))));
    expect(r[0]).toMatchObject({ cadence: 'weekly', annualCost: 26000 });
  });
});
