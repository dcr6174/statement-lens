import { describe, expect, it } from 'vitest';
import { detectDateFormat, parseAmount, parseDate } from '../src/lib/parse';
import { findHeaderRow, parseCsv, sniffDelimiter } from '../src/lib/csv';

describe('CSV sniffing', () => {
  it('detects comma, semicolon, tab and pipe delimiters', () => {
    expect(sniffDelimiter('a,b,c\n1,2,3\n4,5,6')).toBe(',');
    expect(sniffDelimiter('Date;Description;Amount\n01/02/2026;"Tea, coffee";-1,50\n02/02/2026;X;-2')).toBe(';');
    expect(sniffDelimiter('Date\tNarration\tAmount\n01/02/2026\tA, B, C, D\t-10')).toBe('\t');
    expect(sniffDelimiter('Date|Narration|Amount\n01/02/2026|A|-10\n02/02/2026|B|5')).toBe('|');
  });

  it('keeps quoted delimiters, escaped quotes and embedded newlines in one cell', () => {
    const rows = parseCsv('Date,Narration,Amount\n01/09/26,"Swiggy, ""late"" order\nline 2","1,23,456.78"\n');
    expect(rows).toEqual([['Date', 'Narration', 'Amount'], ['01/09/26', 'Swiggy, "late" order\nline 2', '1,23,456.78']]);
  });

  it('skips bank preamble lines to find the header row', () => {
    const rows = parseCsv('My Bank\nAccount: 1234,Branch: X\n\nTxn Date,Narration,Debit,Credit,Balance\n01/01/26,A,10,,90');
    expect(findHeaderRow(rows)).toBe(2);
  });

  it('strips a UTF-8 byte order mark', () => {
    expect(parseCsv('﻿Date,Amount\n2026-01-01,5')[0][0]).toBe('Date');
  });
});

describe('dates', () => {
  it('parses each supported format to ISO', () => {
    expect(parseDate('05/11/2026', 'DD/MM/YYYY')).toBe('2026-11-05');
    expect(parseDate('05-11-26', 'DD-MM-YY')).toBe('2026-11-05');
    expect(parseDate('2026-11-05', 'YYYY-MM-DD')).toBe('2026-11-05');
    expect(parseDate('05 Nov 2026', 'DD MMM YYYY')).toBe('2026-11-05');
    expect(parseDate('5-Sept-2026', 'DD-MMM-YYYY')).toBe('2026-09-05');
    expect(parseDate('05/11/2026 14:32:10', 'DD/MM/YYYY')).toBe('2026-11-05');
  });

  it('rejects impossible dates', () => {
    expect(parseDate('31/02/2026', 'DD/MM/YYYY')).toBeNull();
    expect(parseDate('13/13/2026', 'DD/MM/YYYY')).toBeNull();
    expect(parseDate('hello', 'YYYY-MM-DD')).toBeNull();
  });

  it('detects the format from a column, preferring day-first for ambiguous dates', () => {
    expect(detectDateFormat(['01/02/2026', '03/04/2026'])).toBe('DD/MM/YYYY');
    expect(detectDateFormat(['01-02-26', '28-02-26'])).toBe('DD-MM-YY');
    expect(detectDateFormat(['01 Feb 2026', '12 Mar 2026'])).toBe('DD MMM YYYY');
    expect(detectDateFormat(['02/13/2026', '02/14/2026'])).toBe('MM/DD/YYYY');
    expect(detectDateFormat(['2026-02-01', ''])).toBe('YYYY-MM-DD');
  });
});

describe('amounts', () => {
  it('reads Indian and Western digit grouping', () => {
    expect(parseAmount('1,23,456.78')).toBe(123456.78);
    expect(parseAmount('12,34,56,789.00')).toBe(123456789);
    expect(parseAmount('123,456.78')).toBe(123456.78);
    expect(parseAmount('500')).toBe(500);
  });

  it('handles Dr/Cr suffixes, minus signs, parentheses and currency symbols', () => {
    expect(parseAmount('1,200.00 Dr')).toBe(-1200);
    expect(parseAmount('1,200.00 CR')).toBe(1200);
    expect(parseAmount('450.5Dr.')).toBe(-450.5);
    expect(parseAmount('(250.00)')).toBe(-250);
    expect(parseAmount('-₹ 1,999')).toBe(-1999);
    expect(parseAmount('₹-75.25')).toBe(-75.25);
    expect(parseAmount('Rs. 300')).toBe(300);
    expect(parseAmount('INR 10,000.00')).toBe(10000);
  });

  it('returns null for blanks and non-numbers', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-')).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
    expect(parseAmount('N/A')).toBeNull();
    expect(parseAmount('12a')).toBeNull();
  });
});

it('keeps debits negative when the bank supplies two debit markers', () => {
  expect(parseAmount('-₹ 125.50 Dr')).toBe(-125.5);
  expect(parseAmount('(250) DEBIT')).toBe(-250);
  expect(parseAmount('125.50- Dr')).toBe(-125.5);
  expect(parseAmount('125.50 CR')).toBe(125.5);
});
