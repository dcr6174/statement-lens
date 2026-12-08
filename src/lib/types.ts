export interface Transaction {
  /** Stable id within the session. */
  id: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  description: string;
  /** Signed amount: positive = money in (credit), negative = money out (debit). */
  amount: number;
  balance?: number;
  /** Name of the file the row came from. */
  source: string;
  /** Category chosen by the user for this one transaction, if any. */
  manualCategory?: string;
}

export interface CategorisedTransaction extends Transaction {
  category: string;
  merchant: string;
  /** Where the category came from. */
  categorySource: 'manual' | 'user-rule' | 'built-in' | 'fallback';
}
