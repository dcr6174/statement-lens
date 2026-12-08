import './style.css';
import type { CategorisedTransaction, Transaction } from './lib/types';
import { applyMapping, guessMapping, headerSignature, mappingFits, readTable, type ColumnMapping, type CsvTable } from './lib/mapping';
import { DATE_FORMATS, type DateFormat } from './lib/parse';
import { mergeTransactions } from './lib/dedupe';
import { CATEGORIES, categoriseAll, merchantKey, prettyMerchant, ruleFor, upsertRule, type UserRule } from './lib/categorize';
import { detectRecurring } from './lib/recurring';
import { filterPeriod, monthlyTrend, monthsIn, parsePeriod, spendByCategory, summarise, topMerchants } from './lib/aggregate';
import { toCategorisedCsv } from './lib/exportCsv';
import { parseStatementText } from './lib/pdfText';
import { categoryBars, esc, monthLabel, monthlyColumns } from './charts';
import * as store from './store';

interface State {
  transactions: Transaction[];
  files: store.ImportedFile[];
  rules: UserRule[];
  period: string;
  currency: string;
  remember: boolean;
  search: string;
  filterCat: string;
  filterDir: '' | 'in' | 'out';
  sortKey: 'date' | 'amount' | 'description' | 'category';
  sortDir: 1 | -1;
}

const state: State = {
  transactions: [], files: [], rules: store.getRules(), period: 'all', currency: store.getCurrency(),
  remember: store.getRemember(), search: '', filterCat: '', filterDir: '', sortKey: 'date', sortDir: -1,
};

const app = document.getElementById('app')!;
const dialog = document.getElementById('mapping') as HTMLDialogElement;
const toastEl = document.getElementById('toast')!;
const tooltip = document.getElementById('tooltip')!;

// ---------- formatting ----------
const locale = () => (state.currency === 'INR' ? 'en-IN' : state.currency === 'USD' ? 'en-US' : state.currency === 'GBP' ? 'en-GB' : 'en-IE');
const fmt = (n: number) => new Intl.NumberFormat(locale(), { style: 'currency', currency: state.currency, maximumFractionDigits: 2 }).format(n);
const fmt0 = (n: number) => new Intl.NumberFormat(locale(), { style: 'currency', currency: state.currency, maximumFractionDigits: 0 }).format(n);
function compact(n: number): string {
  if (state.currency === 'INR') {
    const a = Math.abs(n), s = n < 0 ? '−' : '';
    if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
    if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
    if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)}k`;
    return `${s}₹${Math.round(a)}`;
  }
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: state.currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
}
const fmtDate = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

let toastTimer = 0;
function toast(html: string, ms = 6000) {
  toastEl.innerHTML = `<div class="toast-inner"><span class="toast-msg">${html}</span><button class="icon-btn" data-action="dismiss-toast" aria-label="Dismiss"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>`;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

// ---------- persistence ----------
async function persist() {
  if (!state.remember) return;
  try { await store.saveState({ transactions: state.transactions, files: state.files }); }
  catch (e) { console.warn('Could not save to IndexedDB', e); }
}

// ---------- import ----------
function categorised(): CategorisedTransaction[] { return categoriseAll(state.transactions, state.rules); }

function addTransactions(incoming: Transaction[], name: string, kind: store.ImportedFile['kind']) {
  const r = mergeTransactions(state.transactions, incoming);
  state.transactions = r.merged;
  state.files.push({ name, kind, added: r.added, duplicates: r.duplicates });
  void persist();
  return r;
}

async function importFiles(files: File[]) {
  for (const f of files) {
    try {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') await importPdf(f);
      else await importCsvText(await f.text(), f.name, 'csv');
    } catch (e) {
      console.warn(e);
      toast(`Could not read <strong>${esc(f.name)}</strong>: ${esc(e instanceof Error ? e.message : String(e))}`, 9000);
    }
  }
  render();
}

async function importPdf(f: File) {
  toast(`Reading <strong>${esc(f.name)}</strong> on this device…`, 0);
  const { extractPdfText } = await import('./lib/pdfExtract');
  let text: string;
  try { text = await extractPdfText(await f.arrayBuffer()); }
  catch (e) {
    if (e && typeof e === 'object' && 'name' in e && (e as Error).name === 'PasswordException') {
      const pw = prompt(`${f.name} is password-protected. Enter its password (used only in this tab):`);
      if (!pw) throw new Error('password required');
      text = await extractPdfText(await f.arrayBuffer(), pw);
    } else throw e;
  }
  const r = parseStatementText(text, f.name);
  if (!r.transactions.length) {
    toast(`No transaction rows found in <strong>${esc(f.name)}</strong>. PDF reading is beta; try your bank's CSV export instead.`, 10000);
    return;
  }
  const m = addTransactions(r.transactions, f.name, 'pdf');
  toast(`<span class="beta">beta</span> Read ${r.transactions.length} rows from <strong>${esc(f.name)}</strong> (${m.duplicates} duplicates skipped${r.guessedDirection ? `, ${r.guessedDirection} with direction guessed from wording` : ''}${r.unparsed.length ? `, ${r.unparsed.length} lines not understood` : ''}). Please check them in the table.`, 10000);
}

async function importCsvText(text: string, name: string, kind: store.ImportedFile['kind'], forceDialog = false) {
  const table = readTable(text);
  if (!table.headers.length || !table.rows.length) throw new Error('no rows found');
  const sig = headerSignature(table.headers);
  const saved = store.getMappings()[sig];
  let mapping: ColumnMapping | null = saved && mappingFits(table, saved) && !forceDialog ? saved : null;
  const remembered = !!mapping;
  if (!mapping) mapping = await askMapping(table, saved ?? guessMapping(table), name);
  if (!mapping) return;
  store.saveMapping(sig, mapping);
  const { transactions, skipped } = applyMapping(table, mapping, name);
  const r = addTransactions(transactions, name, kind);
  toast(`Imported ${r.added} transactions from <strong>${esc(name)}</strong>` +
    (r.duplicates ? `, skipped ${r.duplicates} duplicates` : '') +
    (skipped ? `, ignored ${skipped} rows without a date or amount` : '') +
    (remembered ? '. Used your saved column mapping.' : '.'), 7000);
}

// ---------- column mapping dialog ----------
function askMapping(table: CsvTable, initial: ColumnMapping, name: string): Promise<ColumnMapping | null> {
  return new Promise((resolve) => {
    let m: ColumnMapping = { ...initial };
    const colOptions = (sel: number, allowNone = false) =>
      (allowNone ? `<option value="-1"${sel === -1 ? ' selected' : ''}>(none)</option>` : '') +
      table.headers.map((h, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('');
    const field = (label: string, key: keyof ColumnMapping, allowNone = false) =>
      `<label>${label}<select data-map="${key}">${colOptions(m[key] as number, allowNone)}</select></label>`;
    const draw = () => {
      const preview = applyMapping({ ...table, rows: table.rows.slice(0, 6) }, m, name).transactions;
      const all = applyMapping(table, m, name);
      dialog.innerHTML = `<form method="dialog" class="map-form">
        <h2 id="mapping-title">Check the columns</h2>
        <p class="muted">${esc(name)} · ${table.rows.length} rows. Tell Statement Lens which column is which. This choice is remembered for files with the same headers.</p>
        <div class="map-grid">
          ${field('Date', 'date')}
          <label>Date format<select data-map="dateFormat">${DATE_FORMATS.map((f) => `<option${f === m.dateFormat ? ' selected' : ''}>${f}</option>`).join('')}</select></label>
          ${field('Description', 'description')}
          <fieldset class="modes"><legend>Amounts are in</legend>
            <label><input type="radio" name="mode" value="split"${m.amountMode === 'split' ? ' checked' : ''}> Separate debit and credit columns</label>
            <label><input type="radio" name="mode" value="signed"${m.amountMode === 'signed' ? ' checked' : ''}> One signed amount column</label>
            <label><input type="radio" name="mode" value="typed"${m.amountMode === 'typed' ? ' checked' : ''}> Amount plus a Dr/Cr column</label>
          </fieldset>
          ${m.amountMode === 'split' ? field('Debit / withdrawal', 'debit') + field('Credit / deposit', 'credit') : field('Amount', 'amount')}
          ${m.amountMode === 'typed' ? field('Dr/Cr column', 'type') : ''}
          ${m.amountMode === 'signed' ? `<label class="check"><input type="checkbox" data-map="invert"${m.invert ? ' checked' : ''}> Spending is shown as positive</label>` : ''}
          ${field('Balance (optional)', 'balance', true)}
        </div>
        <h3>Preview</h3>
        <div class="table-scroll"><table class="preview"><thead><tr><th>Date</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>
          ${preview.map((t) => `<tr><td>${t.date}</td><td>${esc(t.description)}</td><td class="num ${t.amount < 0 ? 'out' : 'in'}">${fmt(t.amount)}</td></tr>`).join('') || '<tr><td colspan="3">Nothing could be read with these settings.</td></tr>'}
        </tbody></table></div>
        <p class="muted">${all.transactions.length} of ${table.rows.length} rows readable${all.skipped ? `; ${all.skipped} will be skipped (no date or amount, e.g. totals)` : ''}.</p>
        <div class="row end">
          <button value="cancel" class="ghost">Cancel</button>
          <button value="ok" class="primary" ${all.transactions.length ? '' : 'disabled'}>Import ${all.transactions.length} transactions</button>
        </div>
      </form>`;
    };
    dialog.onchange = (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      if (el.name === 'mode') m.amountMode = el.value as ColumnMapping['amountMode'];
      const key = el.dataset.map as keyof ColumnMapping | undefined;
      if (key === 'dateFormat') m.dateFormat = el.value as DateFormat;
      else if (key === 'invert') m.invert = (el as HTMLInputElement).checked;
      else if (key) (m[key] as number) = Number(el.value);
      if (m.amountMode !== 'split' && m.amount < 0) m = { ...m, amount: Math.max(0, table.headers.findIndex((h) => /amount/i.test(h))) };
      if (m.amountMode === 'split' && (m.debit < 0 || m.credit < 0)) m = { ...m, debit: Math.max(0, m.debit), credit: Math.max(0, m.credit) };
      if (m.amountMode === 'typed' && m.type < 0) m = { ...m, type: 0 };
      draw();
    };
    dialog.onclose = () => resolve(dialog.returnValue === 'ok' ? m : null);
    dialog.returnValue = '';
    draw();
    dialog.showModal();
  });
}

// ---------- rendering ----------
function periodLabel(p: string) {
  return p === 'all' ? 'All time' : monthLabel(p);
}

function renderEmpty() {
  app.innerHTML = `
  <section class="intro">
    <h1>See where your money went.</h1>
    <p class="lede">Drop in a bank statement to see income, spending, categories and subscriptions. It is read on this device and never uploaded.</p>
  </section>
  <section class="hero">
    <div class="drop" id="drop">
      <span class="drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v5h5M12 11v6m-3-3 3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <p class="drop-title">Drop bank statements here</p>
      <p id="drop-help" class="muted">CSV from any bank, or PDF <span class="beta">beta</span>. Indian formats like 1,23,456.78 and Dr/Cr work. Several files are merged and de-duplicated.</p>
      <div class="row center">
        <button class="primary" data-action="choose">Choose files</button><input type="file" id="file" accept=".csv,.txt,.tsv,.pdf,text/csv,application/pdf" multiple hidden aria-hidden="true">
        <button class="ghost" data-action="sample">Try the sample</button>
      </div>
      <p class="muted small">The sample is a fictional three-month statement.</p>
    </div>
    <div class="privacy card">
      <h2>Your statement never leaves this device</h2>
      <ul class="checks">
        <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Read by this tab. There is no server, and the page blocks outside connections.</span></li>
        <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Nothing is saved unless you tick <em>Remember on this device</em>. <em>Forget everything</em> clears it.</span></li>
        <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Column mappings and category rules (no amounts) are kept so they apply next time.</span></li>
        <li><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>No analytics, no cookies, no account. Open source.</span></li>
      </ul>
    </div>
  </section>`;
  wireDrop();
}

function wireDrop() {
  const input = document.getElementById('file') as HTMLInputElement | null;
  input?.addEventListener('change', () => { if (input.files?.length) void importFiles([...input.files]); input.value = ''; });
}

function sortRows(rows: CategorisedTransaction[]) {
  const k = state.sortKey, d = state.sortDir;
  return rows.slice().sort((a, b) => {
    const va = k === 'amount' ? a.amount : k === 'date' ? a.date : k === 'category' ? a.category : a.description.toLowerCase();
    const vb = k === 'amount' ? b.amount : k === 'date' ? b.date : k === 'category' ? b.category : b.description.toLowerCase();
    return va < vb ? -d : va > vb ? d : 0;
  });
}

const MAX_ROWS = 400;
const ICON_PLUS = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_DOWNLOAD = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** Narrow viewBox on phones so chart text stays readable instead of being scaled down. */
const chartWidth = () => (window.innerWidth < 600 ? 360 : 640);
let lastChartWidth = chartWidth();
window.addEventListener('resize', () => {
  if (chartWidth() !== lastChartWidth) { lastChartWidth = chartWidth(); if (state.transactions.length) render(); }
});

function renderDashboard() {
  const all = categorised();
  const months = monthsIn(all);
  if (state.period !== 'all' && !months.includes(state.period)) state.period = 'all';
  const period = parsePeriod(state.period);
  const rows = filterPeriod(all, period);
  const s = summarise(rows);
  const cats = spendByCategory(rows);
  const trend = monthlyTrend(rows);
  const merchants = topMerchants(rows, 8);
  const recurring = detectRecurring(all);
  const recTotal = recurring.reduce((a, r) => a + r.annualCost, 0);
  const catList = [...new Set([...CATEGORIES, ...all.map((t) => t.category)])];

  const q = state.search.trim().toLowerCase();
  const visible = sortRows(rows.filter((t) =>
    (!q || t.description.toLowerCase().includes(q) || t.merchant.includes(q) || t.category.toLowerCase().includes(q)) &&
    (!state.filterCat || t.category === state.filterCat) &&
    (!state.filterDir || (state.filterDir === 'in' ? t.amount > 0 : t.amount < 0))));
  const sortBtn = (key: State['sortKey'], label: string, cls = '') => {
    const active = state.sortKey === key;
    return `<th class="${cls}" aria-sort="${active ? (state.sortDir === 1 ? 'ascending' : 'descending') : 'none'}"><button class="th-btn" data-sort="${key}">${label}${active ? (state.sortDir === 1 ? ' ▲' : ' ▼') : ''}</button></th>`;
  };
  const maxMerchant = merchants[0]?.total ?? 1;
  const first = all[0]?.date, last = all[all.length - 1]?.date;

  app.innerHTML = `
  <section class="toolbar card" aria-label="Controls">
    <div class="tb-group">
      <label>Period
        <select id="period">
          <option value="all"${state.period === 'all' ? ' selected' : ''}>All time</option>
          ${months.map((m) => `<option value="${m}"${state.period === m ? ' selected' : ''}>${monthLabel(m)}</option>`).join('')}
        </select>
      </label>
      <label>Currency
        <select id="currency">${['INR', 'USD', 'EUR', 'GBP'].map((c) => `<option${c === state.currency ? ' selected' : ''}>${c}</option>`).join('')}</select>
      </label>
    </div>
    <div class="tb-group tb-actions">
      <button class="ghost small" data-action="export">${ICON_DOWNLOAD}Export CSV</button>
      <button class="primary small" data-action="choose">${ICON_PLUS}Add files</button><input type="file" id="file" accept=".csv,.txt,.tsv,.pdf,text/csv,application/pdf" multiple hidden aria-hidden="true">
    </div>
    <div class="tb-storage">
      <label class="check switch"><input type="checkbox" id="remember"${state.remember ? ' checked' : ''}><span class="track" aria-hidden="true"></span> Remember on this device</label>
      <button class="danger-link small" data-action="forget">Forget everything</button>
    </div>
  </section>
  <p class="muted small sources">${all.length} transactions, ${first ? fmtDate(first) : ''} to ${last ? fmtDate(last) : ''} · from ${state.files.map((f) => `${esc(f.name)}${f.kind === 'pdf' ? ' <span class="beta">beta</span>' : ''}`).join(', ')}${state.remember ? ' · saved in this browser' : ' · not saved; closing the tab clears it'}</p>

  <section aria-labelledby="ov-h">
    <h2 id="ov-h" class="section-title">Overview <span class="muted">·</span> <span id="period-label">${esc(periodLabel(state.period))}</span></h2>
    <div class="tiles">
      <div class="tile"><span class="tile-label">Income</span><span class="tile-value" data-stat="income">${fmt(s.income)}</span></div>
      <div class="tile"><span class="tile-label">Spend</span><span class="tile-value" data-stat="spend">${fmt(s.spend)}</span></div>
      <div class="tile"><span class="tile-label">Net</span><span class="tile-value ${s.net < 0 ? 'neg' : ''}" data-stat="net">${fmt(s.net)}</span></div>
      <div class="tile"><span class="tile-label">Savings rate</span><span class="tile-value" data-stat="savings">${s.savingsRate == null ? '—' : `${(s.savingsRate * 100).toFixed(1)}%`}</span></div>
    </div>
    <p class="muted small">Transfers between your own accounts (${fmt0(s.transfersOut)} out, ${fmt0(s.transfersIn)} in) are left out of income and spend.</p>
  </section>

  <div class="grid2">
    <section class="card" aria-labelledby="cat-h">
      <h2 id="cat-h">Spend by category</h2>
      ${categoryBars(cats, fmt, compact, chartWidth())}
      <details><summary>Show as table</summary>
        <table class="data"><thead><tr><th>Category</th><th class="num">Spend</th><th class="num">Share</th><th class="num">Count</th></tr></thead>
        <tbody>${cats.map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${fmt(c.total)}</td><td class="num">${(c.share * 100).toFixed(1)}%</td><td class="num">${c.count}</td></tr>`).join('')}</tbody></table>
      </details>
    </section>
    <section class="card" aria-labelledby="trend-h">
      <h2 id="trend-h">Monthly trend</h2>
      ${monthlyColumns(trend, fmt, compact, chartWidth())}
      <details><summary>Show as table</summary>
        <table class="data"><thead><tr><th>Month</th><th class="num">Income</th><th class="num">Spend</th><th class="num">Net</th></tr></thead>
        <tbody>${trend.map((m) => `<tr><td>${monthLabel(m.month)}</td><td class="num">${fmt(m.income)}</td><td class="num">${fmt(m.spend)}</td><td class="num">${fmt(m.net)}</td></tr>`).join('')}</tbody></table>
      </details>
    </section>
  </div>

  <div class="grid2">
    <section class="card" aria-labelledby="merch-h">
      <h2 id="merch-h">Top merchants</h2>
      <ol class="merchants">${merchants.map((m) => `<li>
        <div class="m-row"><span class="m-name">${esc(m.label)}</span><span class="m-total">${fmt0(m.total)}</span></div>
        <div class="m-bar" aria-hidden="true"><span style="width:${Math.max(2, (m.total / maxMerchant) * 100).toFixed(1)}%"></span></div>
        <div class="muted small">${esc(m.category)} · ${m.count} payment${m.count === 1 ? '' : 's'}</div></li>`).join('') || '<li class="muted">No spending in this period.</li>'}</ol>
    </section>
    <section class="card" aria-labelledby="rec-h">
      <h2 id="rec-h">Recurring payments</h2>
      ${recurring.length ? `<p class="muted small">Same payee, similar amount, regular gaps, across all imported months. About <strong>${fmt0(recTotal)}</strong> a year.</p>
      <div class="table-scroll"><table class="data" id="recurring"><thead><tr><th>Payee</th><th>Every</th><th class="num">Usually</th><th class="num">Per year</th><th>Next around</th></tr></thead>
      <tbody>${recurring.map((r) => `<tr><td>${esc(prettyMerchant(r.merchant))}<div class="muted small">${esc(r.category)} · ${r.count}×</div></td><td>${r.cadence.replace(/ly$/, '')}</td><td class="num">${fmt0(r.typicalAmount)}</td><td class="num">${fmt0(r.annualCost)}</td><td>${fmtDate(r.nextExpected)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">No repeating payments found yet. Monthly ones need at least three months of history.</p>'}
    </section>
  </div>

  <section class="card" aria-labelledby="tx-h">
    <h2 id="tx-h">Transactions</h2>
    <div class="filters">
      <label class="grow">Search<input type="search" id="search" value="${esc(state.search)}" placeholder="Payee, narration or category"></label>
      <label>Category<select id="filter-cat"><option value="">All</option>${catList.map((c) => `<option${c === state.filterCat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label>Type<select id="filter-dir"><option value="">All</option><option value="out"${state.filterDir === 'out' ? ' selected' : ''}>Money out</option><option value="in"${state.filterDir === 'in' ? ' selected' : ''}>Money in</option></select></label>
    </div>
    <p class="muted small" id="tx-count">${visible.length} shown${visible.length > MAX_ROWS ? ` (first ${MAX_ROWS} listed; narrow the search to see more)` : ''}. Change a category to fix one transaction, then choose whether to apply it to all similar ones.</p>
    <div class="table-scroll"><table class="data tx" id="tx-table"><thead><tr>
      ${sortBtn('date', 'Date')}${sortBtn('description', 'Description')}${sortBtn('category', 'Category')}${sortBtn('amount', 'Amount', 'num')}
    </tr></thead><tbody>
      ${visible.slice(0, MAX_ROWS).map((t) => `<tr data-id="${t.id}">
        <td class="nowrap">${fmtDate(t.date)}</td>
        <td><span class="desc">${esc(t.description)}</span><span class="muted small block">${esc(prettyMerchant(t.merchant))}${t.categorySource === 'user-rule' ? ' · your rule' : t.categorySource === 'manual' ? ' · set by you' : ''}</span></td>
        <td><select class="cat-select" data-id="${t.id}" aria-label="Category for ${esc(t.description.slice(0, 60))}">${catList.map((c) => `<option${c === t.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
        <td class="num nowrap ${t.amount < 0 ? 'out' : 'in'}">${t.amount < 0 ? '−' : '+'}${fmt(Math.abs(t.amount))}</td>
      </tr>`).join('')}
    </tbody></table></div>
  </section>`;
  wireDrop();
}

function render() {
  const focusId = document.activeElement?.id;
  const caret = (document.activeElement as HTMLInputElement | null)?.selectionStart ?? null;
  if (state.transactions.length) renderDashboard(); else renderEmpty();
  if (focusId) {
    const el = document.getElementById(focusId) as HTMLInputElement | null;
    el?.focus();
    if (el && caret != null && 'setSelectionRange' in el && el.type === 'search') el.setSelectionRange(caret, caret);
  }
}

// ---------- events ----------
async function loadSample() {
  const res = await fetch('./sample-statement.csv');
  await importCsvText(await res.text(), 'sample-statement.csv (fictional)', 'sample');
  render();
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.addEventListener('click', async (e) => {
  const target = e.target as HTMLElement;
  const btn = target.closest<HTMLElement>('[data-action],[data-sort]');
  if (!btn) return;
  if (btn.dataset.sort) {
    const k = btn.dataset.sort as State['sortKey'];
    if (state.sortKey === k) state.sortDir = state.sortDir === 1 ? -1 : 1;
    else { state.sortKey = k; state.sortDir = k === 'date' || k === 'amount' ? -1 : 1; }
    render();
    return;
  }
  switch (btn.dataset.action) {
    case 'sample': await loadSample(); break;
    case 'choose': document.getElementById('file')?.click(); break;
    case 'dismiss-toast': toastEl.classList.remove('show'); break;
    case 'export': {
      const rows = filterPeriod(categorised(), parsePeriod(state.period));
      download(`statement-lens-${state.period}.csv`, toCategorisedCsv(rows));
      toast(`Exported ${rows.length} transactions. The file was created in this tab.`);
      break;
    }
    case 'forget': {
      if (!confirm('Forget everything? This clears loaded transactions, saved data, column mappings and category rules from this browser.')) return;
      await store.forgetEverything();
      Object.assign(state, { transactions: [], files: [], rules: [], period: 'all', remember: false, search: '', filterCat: '', filterDir: '' });
      render();
      toast('Everything was cleared from this browser.');
      break;
    }
    case 'apply-similar': {
      const t = state.transactions.find((x) => x.id === btn.dataset.id);
      if (!t || !t.manualCategory) return;
      const rule = ruleFor(t, t.manualCategory);
      state.rules = upsertRule(state.rules, rule);
      store.saveRules(state.rules);
      let n = 0;
      for (const x of state.transactions) if (merchantKey(x.description) === rule.merchant) { delete x.manualCategory; n++; }
      void persist();
      render();
      toast(`All ${n} transactions from <strong>${esc(prettyMerchant(rule.merchant))}</strong> are now <strong>${esc(rule.category)}</strong>. New imports will follow this rule too.`);
      break;
    }
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (el.closest('dialog')) return;
  if (el.id === 'period') { state.period = el.value; render(); }
  else if (el.id === 'currency') { state.currency = el.value; store.saveCurrency(el.value); render(); }
  else if (el.id === 'filter-cat') { state.filterCat = el.value; render(); }
  else if (el.id === 'filter-dir') { state.filterDir = el.value as State['filterDir']; render(); }
  else if (el.id === 'remember') {
    state.remember = (el as HTMLInputElement).checked;
    store.setRemember(state.remember);
    if (state.remember) { await persist(); toast('Transactions are now saved in this browser (IndexedDB). Use <em>Forget everything</em> to remove them.'); }
    else { await store.clearState(); toast('Saved transactions were removed from this browser.'); }
    render();
  } else if (el.classList.contains('cat-select')) {
    const t = state.transactions.find((x) => x.id === el.dataset.id);
    if (!t) return;
    t.manualCategory = el.value;
    const key = merchantKey(t.description);
    const similar = state.transactions.filter((x) => x !== t && merchantKey(x.description) === key).length;
    void persist();
    render();
    toast(`Changed to <strong>${esc(el.value)}</strong>.` + (similar
      ? ` <button class="secondary small" data-action="apply-similar" data-id="${t.id}">Apply to all ${similar + 1} from ${esc(prettyMerchant(key))}</button>`
      : ''), 12000);
  }
});

let searchTimer = 0;
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id !== 'search') return;
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => { state.search = el.value; render(); }, 150);
});

// Drag and drop anywhere on the page.
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) void importFiles(files);
});

// Chart tooltips (hover and keyboard focus).
function showTip(el: Element | null, x?: number, y?: number) {
  const g = el?.closest<SVGGElement>('[data-tip]');
  if (!g) { tooltip.hidden = true; return; }
  tooltip.textContent = g.dataset.tip ?? '';
  tooltip.hidden = false;
  const r = g.getBoundingClientRect();
  const px = x ?? r.left + r.width / 2, py = y ?? r.top;
  const tw = tooltip.offsetWidth;
  tooltip.style.left = `${Math.min(window.innerWidth - tw - 8, Math.max(8, px - tw / 2))}px`;
  tooltip.style.top = `${Math.max(8, py - tooltip.offsetHeight - 12)}px`;
}
document.addEventListener('pointermove', (e) => showTip(e.target as Element, e.clientX, e.clientY));
document.addEventListener('focusin', (e) => showTip(e.target as Element));
document.addEventListener('scroll', () => (tooltip.hidden = true), { passive: true });

// ---------- start ----------
(async () => {
  if (state.remember) {
    try {
      const saved = await store.loadState();
      if (saved) { state.transactions = saved.transactions; state.files = saved.files; }
    } catch (e) { console.warn('Could not load saved data', e); }
  }
  render();
})();
