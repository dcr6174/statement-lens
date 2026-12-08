/** Optional on-device persistence. Transactions go to IndexedDB only when the user opts in. */
import type { Transaction } from './lib/types';
import type { ColumnMapping } from './lib/mapping';
import type { UserRule } from './lib/categorize';

const DB = 'statement-lens';
const STORE = 'kv';
const LS = { remember: 'sl.remember', mappings: 'sl.mappings', rules: 'sl.rules', currency: 'sl.currency' };

export interface SavedState { transactions: Transaction[]; files: ImportedFile[] }
export interface ImportedFile { name: string; kind: 'csv' | 'pdf' | 'sample'; added: number; duplicates: number }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
    });
  } finally { db.close(); }
}

export const saveState = (s: SavedState) => tx('readwrite', (st) => st.put(s, 'state'));
export const loadState = () => tx<SavedState | undefined>('readonly', (st) => st.get('state'));
export const clearState = () => tx('readwrite', (st) => st.clear());

export const getRemember = () => localStorage.getItem(LS.remember) === '1';
export const setRemember = (on: boolean) => (on ? localStorage.setItem(LS.remember, '1') : localStorage.removeItem(LS.remember));

function readJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
}
export const getMappings = () => readJson<Record<string, ColumnMapping>>(LS.mappings, {});
export function saveMapping(sig: string, m: ColumnMapping) {
  localStorage.setItem(LS.mappings, JSON.stringify({ ...getMappings(), [sig]: m }));
}
export const getRules = () => readJson<UserRule[]>(LS.rules, []);
export const saveRules = (r: UserRule[]) => localStorage.setItem(LS.rules, JSON.stringify(r));
export const getCurrency = () => localStorage.getItem(LS.currency) ?? 'INR';
export const saveCurrency = (c: string) => localStorage.setItem(LS.currency, c);

/** Remove every trace: IndexedDB database and all of this app's localStorage keys. */
export async function forgetEverything(): Promise<void> {
  for (const k of Object.values(LS)) localStorage.removeItem(k);
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
