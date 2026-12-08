import { describe, expect, it } from 'vitest';
import { categorise, categoriseAll, merchantKey, ruleFor, upsertRule, type UserRule } from '../src/lib/categorize';
import type { Transaction } from '../src/lib/types';

const t = (description: string, amount = -100, extra: Partial<Transaction> = {}): Transaction => ({ id: description, date: '2026-10-01', description, amount, source: 'x', ...extra });
const cat = (d: string, a = -100) => categorise(t(d, a)).category;

describe('built-in rules', () => {
  it('categorises common Indian merchants and channels', () => {
    expect(cat('UPI-SWIGGY-swiggy@axisbank-412345678901-Order')).toBe('Food & Dining');
    expect(cat('UPI/DR/4123/ZOMATO LTD/HDFC/zomato@hdfcbank')).toBe('Food & Dining');
    expect(cat('UPI-UBER INDIA-uber@paytm')).toBe('Transport');
    expect(cat('UPI-OLA-olacabs@ybl')).toBe('Transport');
    expect(cat('POS 4160XXXX AMAZON PAY INDIA')).toBe('Shopping');
    expect(cat('FLIPKART INTERNET PVT LTD')).toBe('Shopping');
    expect(cat('POS NETFLIX.COM')).toBe('Subscriptions');
    expect(cat('UPI-SPOTIFY INDIA')).toBe('Subscriptions');
    expect(cat('BILLPAY BESCOM ELECTRICITY')).toBe('Utilities');
    expect(cat('POS HPCL SRI LAKSHMI FUELS')).toBe('Fuel');
    expect(cat('ATM CASH WDL-INDIRANAGAR')).toBe('Cash');
    expect(cat('ACH D- BAJAJ FINANCE LTD-EMI 4402198')).toBe('EMI & Loans');
    expect(cat('ACH D- ZERODHA COIN MF SIP')).toBe('Investments');
    expect(cat('NEFT DR-RAMESH KUMAR-HOUSE RENT')).toBe('Rent');
    expect(cat('UPI-SWIGGY INSTAMART-swiggy@axis')).toBe('Groceries');
  });

  it('recognises income and transfers to self', () => {
    expect(cat('NEFT CR-ACME TECHNOLOGIES PVT LTD-SALARY SEP', 125000)).toBe('Income');
    expect(cat('INT.PD 01-07-2026 TO 30-09-2026', 312.4)).toBe('Income');
    expect(cat('AMAZON PAY INDIA REFUND ORDER 404', 1299)).toBe('Income');
    expect(cat('IMPS-TO SELF-ICICI BANK XX4567', -15000)).toBe('Transfers');
    expect(cat('CREDIT CARD PAYMENT XX1234', -8000)).toBe('Transfers');
  });

  it('respects direction: an outgoing "salary" payment is not income, unknown credits fall back to Income', () => {
    expect(cat('UPI-SALARY ADVANCE TO DRIVER', -2000)).not.toBe('Income');
    expect(categorise(t('IMPS CR-PRIYA DESIGN STUDIO', 18000))).toMatchObject({ category: 'Income', categorySource: 'fallback' });
    expect(categorise(t('UPI-MANJUNATH STORES-q12@ybl', -80))).toMatchObject({ category: 'Other', categorySource: 'fallback' });
  });
});

describe('merchant keys', () => {
  it('reduces narrations to a stable payee key', () => {
    expect(merchantKey('UPI-SWIGGY-swiggy@axisbank-412345678901-Order')).toBe('swiggy');
    expect(merchantKey('UPI-MANJUNATH STORES-q123@ybl-998877665544-UPI')).toBe('manjunath stores');
    expect(merchantKey('UPI-MANJUNATH STORES-q999@ybl-112233445566-UPI')).toBe('manjunath stores');
    expect(merchantKey('BILLPAY BESCOM ELECTRICITY 7731002')).toBe('bescom electricity');
  });
});

describe('precedence', () => {
  it('manual category > user rule > built-in rule', () => {
    const swiggy = t('UPI-SWIGGY-swiggy@axisbank-1-Order');
    const rules: UserRule[] = [ruleFor(swiggy, 'Groceries')];
    expect(categorise(swiggy, rules)).toMatchObject({ category: 'Groceries', categorySource: 'user-rule' });
    expect(categorise({ ...swiggy, manualCategory: 'Entertainment' }, rules)).toMatchObject({ category: 'Entertainment', categorySource: 'manual' });
    expect(categorise(swiggy, [])).toMatchObject({ category: 'Food & Dining', categorySource: 'built-in' });
  });

  it('"apply to all similar" covers every transaction from that payee and nothing else', () => {
    const list = [t('UPI-MANJUNATH STORES-q1@ybl-111111111111-UPI'), t('UPI-MANJUNATH STORES-q2@ybl-222222222222-UPI'), t('UPI-ANAND VEG SHOP-q3@ybl-3-UPI')];
    const rules = upsertRule([], ruleFor(list[0], 'Groceries'));
    expect(categoriseAll(list, rules).map((x) => x.category)).toEqual(['Groceries', 'Groceries', 'Other']);
  });

  it('upsertRule keeps one rule per merchant, the newest winning', () => {
    const x = t('UPI-ANAND VEG SHOP-q3@ybl');
    let rules = upsertRule([], ruleFor(x, 'Groceries'));
    rules = upsertRule(rules, ruleFor(x, 'Food & Dining'));
    expect(rules).toHaveLength(1);
    expect(categorise(x, rules).category).toBe('Food & Dining');
  });
});
