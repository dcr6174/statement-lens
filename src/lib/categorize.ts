/** Rule-based categorisation. Pure: no storage, no DOM. */
import type { CategorisedTransaction, Transaction } from './types';

export const CATEGORIES = [
  'Income', 'Food & Dining', 'Groceries', 'Transport', 'Fuel', 'Shopping', 'Subscriptions',
  'Rent', 'Utilities', 'EMI & Loans', 'Insurance', 'Investments', 'Health', 'Entertainment',
  'Travel', 'Education', 'Cash', 'Fees & Charges', 'Transfers', 'Other',
] as const;
export type Category = (typeof CATEGORIES)[number] | string;

/** Categories that move money between your own pockets; excluded from income and spend. */
export const NEUTRAL_CATEGORIES = new Set<string>(['Transfers']);

export interface BuiltInRule {
  category: Category;
  pattern: RegExp;
  /** Only apply to money in / money out. */
  direction?: 'in' | 'out';
  /** Friendly merchant name when the pattern names one. */
  merchant?: string;
}

const w = (s: string) => new RegExp(`(^|[^a-z0-9])(${s})([^a-z0-9]|$)`, 'i');

/**
 * Order matters: specific merchants first, then generic patterns, then payment
 * channels. The first match wins.
 */
export const BUILT_IN_RULES: BuiltInRule[] = [
  // Transfers between own accounts (before anything that might match the bank name).
  { category: 'Transfers', pattern: /\b(self|own a\/?c|own account|to self|from self|sweep|fd booking|fd closure|transfer to sb|credit card payment|cc payment|card bill payment)\b/i },
  // Income
  { category: 'Income', pattern: /\b(salary|sal cr|payroll|stipend|wages)\b/i, direction: 'in' },
  { category: 'Income', pattern: /\b(int\.?\s*(pd|paid|cr|credit)|interest|dividend|div\b)/i, direction: 'in' },
  { category: 'Income', pattern: /\b(refund|reversal|cashback|cash back|chargeback|rev\b)/i, direction: 'in' },
  // Groceries
  { category: 'Groceries', pattern: w('bigbasket|bb now|blinkit|grofers|zepto|swiggy instamart|instamart|jiomart|dmart|d mart|avenue supermarts|more retail|reliance fresh|reliance smart|spencers|nature s basket|ratnadeep|kirana|tesco|sainsbury|walmart|whole foods|lidl|aldi') },
  // Food delivery & dining
  { category: 'Food & Dining', pattern: w('swiggy'), merchant: 'Swiggy' },
  { category: 'Food & Dining', pattern: w('zomato'), merchant: 'Zomato' },
  { category: 'Food & Dining', pattern: w('eatsure|dominos|domino s|mcdonald s?|mcdonalds|kfc|burger king|pizza hut|subway|starbucks|chaayos|cafe coffee day|ccd|haldiram s?|barbeque nation|box8|faasos|dunzo daily'), },
  { category: 'Food & Dining', pattern: /\b(restaurant|cafe|caf[eé]|bakery|hotel food|dhaba|biryani|tea stall)\b/i },
  // Transport
  { category: 'Transport', pattern: w('uber'), merchant: 'Uber' },
  { category: 'Transport', pattern: w('ola|olacabs|ani technologies'), merchant: 'Ola' },
  { category: 'Transport', pattern: w('rapido|namma yatri|blusmart|metro|bmrcl|dmrc|irctc|redbus|fastag|toll|parking|lyft|bolt') },
  // Fuel
  { category: 'Fuel', pattern: w('hpcl|bpcl|iocl|indian oil|bharat petroleum|hindustan petroleum|shell|nayara|petrol|diesel|fuel|filling station|petroleum') },
  // Subscriptions
  { category: 'Subscriptions', pattern: w('netflix'), merchant: 'Netflix' },
  { category: 'Subscriptions', pattern: w('spotify'), merchant: 'Spotify' },
  { category: 'Subscriptions', pattern: w('youtube premium|youtube|google one|google storage|icloud|apple com bill|apple services|amazon prime|prime video|primevideo|hotstar|disney|jiocinema|jio cinema|sonyliv|zee5|audible|kindle unlimited|microsoft 365|office 365|adobe|dropbox|chatgpt|openai|notion|github|linkedin premium|medium com') },
  // Shopping
  { category: 'Shopping', pattern: w('amazon|amzn|amazon pay'), merchant: 'Amazon' },
  { category: 'Shopping', pattern: w('flipkart|fkrt'), merchant: 'Flipkart' },
  { category: 'Shopping', pattern: w('myntra|ajio|nykaa|meesho|tata cliq|tatacliq|croma|reliance digital|vijay sales|decathlon|ikea|lifestyle|westside|pantaloons|shoppers stop|max fashion|h&m|zara|uniqlo|lenskart|firstcry|ebay|etsy') },
  // Utilities
  { category: 'Utilities', pattern: w('bescom|msedcl|mseb|tneb|tangedco|bses|tata power|adani electricity|cesc|kseb|apspdcl|tsspdcl|electricity|power bill|bwssb|water bill|indane|hp gas|bharat gas|gas bill|piped gas|igl|mgl|airtel|jio|vodafone|vi postpaid|vi prepaid|bsnl|act fibernet|hathway|broadband|recharge|dth|tata play|dish tv|postpaid|prepaid|mobile bill') },
  // Rent
  { category: 'Rent', pattern: /\b(rent|house rent|landlord|nobroker|nestaway|maintenance charges|society maintenance)\b/i },
  // Insurance
  { category: 'Insurance', pattern: w('insurance|lic of india|lic premium|policybazaar|acko|digit insurance|star health|hdfc ergo|icici lombard|max life|premium') },
  // Investments
  { category: 'Investments', pattern: w('sip|mutual fund|mf purchase|zerodha|groww|upstox|kuvera|coin by zerodha|indian clearing corp|iccl|nps|ppf|rd installment|smallcase|bse ltd|nse clearing'), direction: 'out' },
  // EMI / loans
  { category: 'EMI & Loans', pattern: /\b(emi|loan|ach d|nach|ecs|bajaj fin|bajaj finance|home loan|car loan|personal loan|hdfc ltd|lic housing)\b/i, direction: 'out' },
  // Health
  { category: 'Health', pattern: w('apollo|pharmacy|pharmeasy|1mg|tata 1mg|netmeds|medplus|practo|hospital|clinic|diagnostic|lab|dr lal|thyrocare|cult fit|cultfit|gym') },
  // Entertainment
  { category: 'Entertainment', pattern: w('bookmyshow|pvr|inox|cinepolis|steam|playstation|xbox|district') },
  // Travel
  { category: 'Travel', pattern: w('makemytrip|goibibo|cleartrip|yatra|ixigo|indigo|air india|vistara|akasa|spicejet|oyo|airbnb|booking com|agoda|taj hotels|marriott') },
  // Education
  { category: 'Education', pattern: w('school|college|university|tuition|coursera|udemy|byju s?|unacademy|upgrad|fees') },
  // Bank fees
  { category: 'Fees & Charges', pattern: /\b(charges?|chrg|chgs|fee|gst|penalty|annual fee|sms alert|min bal|non maintenance|dc annual)\b/i, direction: 'out' },
  // Cash
  { category: 'Cash', pattern: /\b(atm|nwd|cash wdl|cash withdrawal|atw|eaw)\b/i },
];

export interface UserRule {
  id: string;
  /** Normalised merchant key, matched exactly against merchantKey(description). */
  merchant: string;
  category: Category;
}

const CHANNEL_WORDS = new Set([
  'upi', 'neft', 'imps', 'rtgs', 'pos', 'ecom', 'ach', 'nach', 'ecs', 'dr', 'cr', 'p2a', 'p2m', 'p2p', 'mb', 'ib', 'inb',
  'billpay', 'bil', 'onl', 'vps', 'vin', 'mmt', 'txn', 'ref', 'payment', 'pay', 'paid', 'to', 'from', 'by', 'via', 'for', 'the',
  'transfer', 'trf', 'tfr', 'ft', 'debit', 'credit', 'card', 'purchase', 'pur', 'india', 'pvt', 'ltd', 'private', 'limited',
  'llp', 'inc', 'co', 'www', 'com', 'in', 'online', 'bank', 'sent', 'received', 'collect', 'request', 'upiintent', 'intent',
  'hdfc', 'icici', 'sbi', 'axis', 'kotak', 'yes', 'idfc', 'pnb', 'bob', 'canara', 'utib', 'hdfc0', 'icic', 'sbin', 'kkbk', 'yesb',
  'okhdfcbank', 'okicici', 'oksbi', 'okaxis', 'ybl', 'paytm', 'apl', 'ibl', 'axl', 'na', 'misc', 'other', 'others', 'note', 'order', 'ride', 'tickets', 'membership', 'subscription', 'bill', 'course', 'groceries', 'flight', 'emi', 'wdl', 'house', 'rent', 'sip', 'mf',
]);

/**
 * Reduce a bank narration to a short merchant key, e.g.
 * "UPI/412345678901/SWIGGY/swiggy@axis/Payment" → "swiggy",
 * "NEFT-N123456-ACME TECHNOLOGIES PVT LTD-SALARY" → "acme technologies salary".
 */
export function merchantKey(description: string): string {
  for (const r of BUILT_IN_RULES) if (r.merchant && r.pattern.test(description)) return r.merchant.toLowerCase();
  const cleaned = description
    .toLowerCase()
    .replace(/[a-z0-9._]+@[a-z0-9.]+/g, ' ') // UPI handles / emails
    .replace(/\b[a-z]{4}0[a-z0-9]{6}\b/g, ' ') // IFSC codes
    .replace(/[^a-z0-9]+/g, ' ');
  const words = cleaned.split(' ').filter((t) => t && !/\d/.test(t) && t.length > 1 && !CHANNEL_WORDS.has(t));
  return words.slice(0, 3).join(' ') || description.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 30);
}

export function prettyMerchant(key: string): string {
  return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function categorise(
  t: Transaction,
  userRules: UserRule[] = [],
): Pick<CategorisedTransaction, 'category' | 'merchant' | 'categorySource'> {
  const merchant = merchantKey(t.description);
  if (t.manualCategory) return { category: t.manualCategory, merchant, categorySource: 'manual' };
  // Later user rules override earlier ones for the same merchant.
  for (let i = userRules.length - 1; i >= 0; i--) {
    if (userRules[i].merchant === merchant) return { category: userRules[i].category, merchant, categorySource: 'user-rule' };
  }
  const dir = t.amount >= 0 ? 'in' : 'out';
  for (const r of BUILT_IN_RULES) {
    if (r.direction && r.direction !== dir) continue;
    if (r.pattern.test(t.description)) return { category: r.category, merchant, categorySource: 'built-in' };
  }
  return { category: t.amount > 0 ? 'Income' : 'Other', merchant, categorySource: 'fallback' };
}

export function categoriseAll(ts: Transaction[], userRules: UserRule[] = []): CategorisedTransaction[] {
  return ts.map((t) => ({ ...t, ...categorise(t, userRules) }));
}

/** "Apply to all similar": a user rule for this transaction's merchant. */
export function ruleFor(t: Transaction, category: Category): UserRule {
  const merchant = merchantKey(t.description);
  return { id: `r-${merchant}-${Date.now().toString(36)}`, merchant, category };
}

/** Add or replace the rule for a merchant (one rule per merchant). */
export function upsertRule(rules: UserRule[], rule: UserRule): UserRule[] {
  return [...rules.filter((r) => r.merchant !== rule.merchant), rule];
}
