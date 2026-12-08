// End-to-end check against a running `vite preview` (default http://localhost:4173/).
// Needs Playwright with Chromium available: `node scripts/e2e.cjs [url]`.
// Loads the fictional sample, compares the overview with totals computed here
// straight from the CSV, recategorises a payee, exports, reads a generated PDF,
// and writes docs/screenshot-desktop.png and docs/screenshot-mobile.png.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const URL_ = process.argv[2] || 'http://localhost:4173/';
const root = path.join(__dirname, '..');
const errors = [];

// ---- independent totals from the CSV (no app code) ----
function splitCsv(line) {
  const out = []; let cur = ''; let q = false;
  for (const c of line) {
    if (c === '"') q = !q; else if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
const csv = fs.readFileSync(path.join(root, 'public/sample-statement.csv'), 'utf8').trim().split('\n');
const start = csv.findIndex((l) => l.startsWith('Date,Narration'));
const rows = csv.slice(start + 1).map(splitCsv);
const num = (s) => (s ? Number(s.replace(/,/g, '')) : 0);
function expected(monthFilter) {
  let income = 0, spend = 0;
  for (const r of rows) {
    const [dd, mm, yy] = r[0].split('/');
    if (monthFilter && `20${yy}-${mm}` !== monthFilter) continue;
    income += num(r[5]);
    if (!/TO SELF/.test(r[1])) spend += num(r[4]);
  }
  return { income: Math.round(income * 100) / 100, spend: Math.round(spend * 100) / 100 };
}
const money = (s) => Number(s.replace(/[^0-9.\-−]/g, '').replace('−', '-'));

// ---- tiny PDF writer for the fixture text ----
function makePdf(pages) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pagesId = objs.length + 1 + pages.length * 2; // placeholder computed below
  const kids = [];
  for (const lines of pages) {
    const body = lines.map((l, i) => `BT /F1 8 Tf 1 0 0 1 30 ${560 - i * 14} Tm (${l.replace(/[\\()]/g, (c) => '\\' + c)}) Tj ET`).join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  const p = add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  assert.equal(p, pagesId);
  const cat = add(`<< /Type /Catalog /Pages ${p} 0 R >>`);
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

(async () => {
  const browser = await chromium.launch();
  const watch = (page) => {
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => d.accept());
  };

  // ---------- desktop ----------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(URL_);
  await page.getByRole('button', { name: 'Try the sample' }).click();
  await page.locator('dialog#mapping[open]').waitFor();
  const importBtn = page.locator('dialog button[value="ok"]');
  console.log('mapping dialog:', await importBtn.textContent());
  await importBtn.click();
  await page.locator('[data-stat="income"]').waitFor();

  const exp = expected();
  const shown = { income: money(await page.textContent('[data-stat="income"]')), spend: money(await page.textContent('[data-stat="spend"]')) };
  console.log('all time expected', exp, 'shown', shown);
  assert.equal(shown.income, exp.income);
  assert.equal(shown.spend, exp.spend);
  assert.equal(money(await page.textContent('[data-stat="net"]')), Math.round((exp.income - exp.spend) * 100) / 100);
  const rate = ((exp.income - exp.spend) / exp.income * 100).toFixed(1) + '%';
  assert.equal((await page.textContent('[data-stat="savings"]')).trim(), rate);

  await page.selectOption('#period', '2026-10');
  const expOct = expected('2026-10');
  assert.equal(money(await page.textContent('[data-stat="income"]')), expOct.income);
  assert.equal(money(await page.textContent('[data-stat="spend"]')), expOct.spend);
  console.log('October ok', expOct);
  await page.selectOption('#period', 'all');

  const recurring = await page.locator('#recurring tbody tr').count();
  console.log('recurring rows', recurring);
  assert.ok(recurring >= 6);

  // Recategorise one Anand Veg Shop payment (Other), then apply to all similar.
  await page.fill('#search', 'anand veg');
  await page.waitForFunction(() => document.querySelectorAll('#tx-table tbody tr').length > 0 && [...document.querySelectorAll('#tx-table tbody tr')].every((r) => /ANAND VEG/.test(r.textContent)));
  const n = await page.locator('#tx-table tbody tr').count();
  await page.locator('#tx-table tbody tr select').first().selectOption('Groceries');
  await page.locator('[data-action="apply-similar"]').click();
  const cats = await page.locator('#tx-table tbody tr select').evaluateAll((els) => els.map((e) => e.value));
  console.log(`recategorised ${n} rows ->`, [...new Set(cats)]);
  assert.ok(n >= 2 && cats.every((c) => c === 'Groceries'));
  assert.equal(money(await page.textContent('[data-stat="spend"]')), exp.spend, 'spend unchanged by recategorising');
  await page.fill('#search', '');
  await page.waitForFunction((k) => document.querySelectorAll('#tx-table tbody tr').length > k, n);

  // Export
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="export"]')]);
  const exported = fs.readFileSync(await dl.path(), 'utf8').trim().split(/\r?\n/);
  console.log('export', dl.suggestedFilename(), exported.length - 1, 'rows');
  assert.equal(exported[0], 'Date,Description,Merchant,Category,Debit,Credit,Amount,Source');
  assert.equal(exported.length - 1, rows.length);
  assert.ok(exported.filter((l) => /ANAND VEG/.test(l)).every((l) => l.includes(',Groceries,')));

  await page.click('[data-action="dismiss-toast"]').catch(() => {});
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'docs/screenshot-desktop.png') });

  // Remember on this device: survives a reload (IndexedDB).
  await page.check('#remember');
  await page.waitForTimeout(300);
  await page.reload();
  await page.locator('[data-stat="income"]').waitFor();
  assert.equal(money(await page.textContent('[data-stat="income"]')), exp.income);
  console.log('remember-on-device reload ok');

  // Forget everything returns to the start screen.
  await page.click('[data-action="forget"]');
  await page.getByRole('button', { name: 'Try the sample' }).waitFor();
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sl.')).length), 0);
  await page.reload();
  await page.getByRole('button', { name: 'Try the sample' }).waitFor();
  console.log('forget everything ok');

  // ---------- PDF (beta) ----------
  const fixture = fs.readFileSync(path.join(root, 'test/fixtures/pdf-statement.txt'), 'utf8').split('\n');
  const cut = fixture.findIndex((l) => l.startsWith('Page 1'));
  const pdfPath = path.join(require('os').tmpdir(), 'statement-lens-fixture.pdf');
  fs.writeFileSync(pdfPath, makePdf([fixture.slice(0, cut + 1), fixture.slice(cut + 1).filter(Boolean)]));
  await page.setInputFiles('#file', pdfPath);
  await page.locator('[data-stat="income"]').waitFor();
  const toastText = await page.textContent('#toast');
  console.log('pdf toast:', toastText.replace(/\s+/g, ' ').trim());
  assert.match(toastText, /Read 8 rows/);
  assert.equal(money(await page.textContent('[data-stat="income"]')), 125000 + 1299 + 312.4);
  assert.equal(money(await page.textContent('[data-stat="spend"]')), 456 + 649 + 12450 + 2104.3);
  await ctx.close();

  // ---------- mobile ----------
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  watch(mp);
  await mp.goto(URL_);
  await mp.getByRole('button', { name: 'Try the sample' }).click();
  await mp.locator('dialog button[value="ok"]').click();
  await mp.locator('[data-stat="income"]').waitFor();
  await mp.waitForTimeout(400);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
  await mp.click('[data-action="dismiss-toast"]').catch(() => {});
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(root, 'docs/screenshot-mobile.png') });
  await m.close();

  await browser.close();
  if (errors.length) { console.error('Console errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('All end-to-end checks passed, no console errors.');
})().catch((e) => { console.error(e); console.error(errors.join('\n')); process.exit(1); });
