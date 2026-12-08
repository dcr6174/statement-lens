import { describe, expect, it } from 'vitest';
import { dedupeKey, mergeTransactions } from '../src/lib/dedupe';
import type { Transaction } from '../src/lib/types';

const tx = (description: string, id = 'a'): Transaction => ({ id, date: '2026-12-08', amount: -100, description, source: 'sample.csv' });

describe('Unicode transaction deduplication', () => {
  it('does not collapse distinct Telugu descriptions with equal date and amount', () => {
    const a = tx('పాలు');
    const b = tx('బియ్యం', 'b');
    expect(dedupeKey(a)).not.toBe(dedupeKey(b));
    expect(mergeTransactions([a], [b])).toMatchObject({added: 1, duplicates: 0});
  });
  it('preserves vowel signs that distinguish descriptions', () => {
    expect(dedupeKey(tx('కా'))).not.toBe(dedupeKey(tx('కి')));
  });
  it('matches canonically equivalent accents and exact Telugu repeats', () => {
    expect(dedupeKey(tx('Café'))).toBe(dedupeKey(tx('Cafe\u0301')));
    expect(mergeTransactions([tx('పాలు')], [tx('పాలు', 'b')])).toMatchObject({added: 0, duplicates: 1});
  });
  it('still preserves legitimate repeated rows in a single import', () => {
    expect(mergeTransactions([], [tx('Tea'), tx('Tea', 'b')])).toMatchObject({added: 2, duplicates: 0});
    expect(mergeTransactions([tx('Tea')], [tx('Tea', 'b'), tx('Tea', 'c')])).toMatchObject({added: 1, duplicates: 1});
  });
});
