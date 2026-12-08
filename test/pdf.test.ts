import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStatementText } from '../src/lib/pdfText';

describe('PDF text parser (beta)', () => {
  const text = readFileSync(new URL('./fixtures/pdf-statement.txt', import.meta.url), 'utf8');
  const r = parseStatementText(text, 'oct.pdf');

  it('reads every transaction row across pages and ignores headers and footers', () => {
    expect(r.transactions).toHaveLength(8);
    expect(r.unparsed).toEqual([]);
  });

  it('infers debit/credit from the running balance', () => {
    expect(r.transactions.map((t) => t.amount)).toEqual([125000, -456, -649, -12450, 1299, -2104.3, -15000, 312.4]);
    expect(r.guessedDirection).toBe(0);
    expect(r.transactions[0]).toMatchObject({ date: '2026-10-01', balance: 170210.5 });
  });

  it('cleans narrations: drops value dates and reference numbers, joins wrapped lines', () => {
    expect(r.transactions[0].description).toBe('NEFT CR-ACME TECHNOLOGIES PVT LTD-SALARY OCT');
    expect(r.transactions[1].description).toBe('UPI-SWIGGY-swiggy@axisbank-412345678901 -ORDER 88123');
    expect(r.transactions[7].description).toBe('INT.PD 01-07-2026 TO 30-09-2026');
  });

  it('handles Dr/Cr suffixed amounts and DD MMM YYYY dates', () => {
    const r2 = parseStatementText([
      '05 Oct 2026   POS AMAZON PAY INDIA   1,299.00 Dr   1,68,455.50 Cr',
      '06 Oct 2026   NEFT CR-SAMPLE CLIENT   20,000.00 Cr   1,88,455.50 Cr',
    ].join('\n'));
    expect(r2.transactions.map((t) => [t.date, t.amount, t.balance])).toEqual([
      ['2026-10-05', -1299, 168455.5],
      ['2026-10-06', 20000, 188455.5],
    ]);
  });

  it('falls back to keywords when there is no balance to compare against', () => {
    const r3 = parseStatementText('2026-10-01 SALARY ACME 50000.00\n2026-10-02 UPI ZOMATO 300.00');
    expect(r3.transactions.map((t) => t.amount)).toEqual([50000, -300]);
    expect(r3.guessedDirection).toBe(2);
  });
});
