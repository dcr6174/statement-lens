import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyMapping, guessMapping, headerSignature, mappingFits, readTable } from '../src/lib/mapping';
import { dedupeKey, mergeTransactions } from '../src/lib/dedupe';
import type { Transaction } from '../src/lib/types';

describe('column mapping', () => {
  it('guesses split Withdrawal/Deposit columns and merges them into one signed amount', () => {
    const t = readTable('Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
      '01/09/26,SALARY,1,01/09/26,,"1,25,000.00","1,30,000.00"\n02/09/26,RENT,2,02/09/26,"28,000.00",,"1,02,000.00"\n');
    const m = guessMapping(t);
    expect(m).toMatchObject({ date: 0, description: 1, amountMode: 'split', debit: 4, credit: 5, balance: 6, dateFormat: 'DD/MM/YY' });
    const { transactions } = applyMapping(t, m, 'a.csv');
    expect(transactions.map((x) => [x.date, x.amount, x.balance])).toEqual([
      ['2026-09-01', 125000, 130000],
      ['2026-09-02', -28000, 102000],
    ]);
  });

  it('prefers the transaction date over the value date and reads a signed amount column', () => {
    const t = readTable('Value Date;Transaction Date;Description;Amount (INR)\n2026-01-03;2026-01-02;Coffee;-1.234,00\n2026-01-03;2026-01-02;Tea;-120\n');
    const m = guessMapping(t);
    expect(m.date).toBe(1);
    expect(m.amountMode).toBe('signed');
    expect(m.amount).toBe(3);
    const r = applyMapping(t, m, 'b.csv');
    // "-1.234,00" (European) is not a supported format; the row is skipped, not misread.
    expect(r.skipped).toBe(1);
    expect(r.transactions[0]).toMatchObject({ date: '2026-01-02', amount: -120, description: 'Tea' });
  });

  it('supports an amount plus a Dr/Cr type column', () => {
    const t = readTable('Txn Date,Particulars,Amount,Dr/Cr\n05 Oct 2026,Uber,250.00,DR\n06 Oct 2026,Refund,99,CR\n');
    const m = guessMapping(t);
    expect(m.amountMode).toBe('typed');
    expect(applyMapping(t, m, 'c.csv').transactions.map((x) => x.amount)).toEqual([-250, 99]);
  });

  it('signs ignore case and whitespace; mappingFits rejects out-of-range columns', () => {
    expect(headerSignature([' Date ', 'Narration'])).toBe(headerSignature(['date', 'NARRATION']));
    const t = readTable('Date,Desc,Amount\n01/01/2026,x,1\n');
    expect(mappingFits(t, guessMapping(t))).toBe(true);
    expect(mappingFits(t, { ...guessMapping(t), amount: 9 })).toBe(false);
  });

  it('reads the whole bundled sample statement', () => {
    const text = readFileSync(new URL('../public/sample-statement.csv', import.meta.url), 'utf8');
    const t = readTable(text);
    const r = applyMapping(t, guessMapping(t), 'sample.csv');
    expect(r.skipped).toBe(0);
    expect(r.transactions.length).toBeGreaterThanOrEqual(140);
    // The running balance in the file must agree with the parsed amounts.
    const tx = r.transactions;
    for (let i = 1; i < tx.length; i++) {
      expect(Math.round((tx[i - 1].balance! + tx[i].amount) * 100) / 100).toBe(tx[i].balance);
    }
  });
});

const tx = (date: string, amount: number, description: string, source = 'a'): Transaction => ({ id: Math.random().toString(36), date, amount, description, source });

describe('merging and duplicate detection', () => {
  it('drops rows already imported from an overlapping statement', () => {
    const a = [tx('2026-09-01', -100, 'UPI-SWIGGY'), tx('2026-09-02', -50, 'UBER')];
    const b = [tx('2026-09-02', -50, 'uber ', 'b'), tx('2026-09-03', 1000, 'SALARY', 'b')];
    const r = mergeTransactions(a, b);
    expect(r.added).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.merged.map((t) => t.date)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
  });

  it('keeps genuine same-day repeats (multiset counting)', () => {
    const coffee = () => tx('2026-09-05', -180, 'STARBUCKS');
    const first = mergeTransactions([], [coffee(), coffee()]);
    expect(first.merged.length).toBe(2);
    const second = mergeTransactions(first.merged, [coffee(), coffee(), coffee()]);
    expect(second.added).toBe(1);
    expect(second.duplicates).toBe(2);
  });

  it('treats different amounts or dates as different', () => {
    expect(dedupeKey(tx('2026-01-01', -10, 'A'))).not.toBe(dedupeKey(tx('2026-01-01', -10.01, 'A')));
    expect(dedupeKey(tx('2026-01-01', -10, 'A'))).not.toBe(dedupeKey(tx('2026-01-02', -10, 'A')));
  });
});
