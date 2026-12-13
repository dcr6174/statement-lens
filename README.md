# Statement Lens

See spending by merchant and category using a statement on your device. Start with **Try the sample**, check the column mapping and accept the import. Compare the income and spending cards, then change a merchant’s category. Total spending should stay the same.

Use a signed amount column or separate debit and credit columns. A negative sign and a debit suffix together still identify one debit. For example, `-₹ 125.50 Dr` counts as 125.50 spent.

Drop in a bank statement (CSV, or PDF in beta) and Statement Lens shows your income, spending, savings rate, spend by category, a monthly trend, top merchants and the subscriptions and EMIs that quietly repeat every month.

Everything runs in your browser. There is no server, no account and no analytics. The page's Content Security Policy blocks connections to other sites, so the statement has nowhere to go.

![Statement Lens dashboard with the fictional sample loaded](docs/screenshot-desktop.png)

## Privacy

- Files are read by JavaScript in the open tab. Nothing is uploaded.
- Transactions are **not stored** unless you tick *Remember on this device*. Then they are kept in this browser's IndexedDB until you untick it or press *Forget everything*.
- Column mappings (header names) and your category rules (payee names and the category you chose, no amounts) are kept in `localStorage` so they apply to your next import. *Forget everything* removes them too.
- The sample statement is fictional. No real person, account or employer.

## What it does

| Area | Details |
| --- | --- |
| CSV import | Detects the delimiter (`,` `;` tab `\|`), skips the account details banks put above the table, and finds the header row. Dates: DD/MM/YYYY, DD-MM-YY, YYYY-MM-DD, DD MMM YYYY and more. Amounts: one signed column, separate Debit/Credit (Withdrawal/Deposit) columns, or an amount plus a Dr/Cr column. Reads Indian grouping (`1,23,456.78`), `Dr`/`Cr` suffixes, `(250.00)`, `₹`, `Rs.` and `INR`. |
| Column mapping | A preview step you can correct. The mapping is remembered per header signature, so the next export from the same bank imports in one click. |
| PDF import (beta) | Text is extracted with `pdfjs-dist` in the browser, then table-like lines are read by a regex row parser. Debit or credit is worked out from the running balance, then from `Dr`/`Cr`, then from wording. Wrapped narrations are joined. Password-protected PDFs are opened with a password you type in. Always check the result. |
| Merging | Import several files at once or one after another. Rows already present (same date, amount and description) are skipped. Two identical coffees on the same day in one file are both kept. |
| Categories | About 30 ordered rules for Indian and global merchants and channels: Swiggy/Zomato, Uber/Ola, Amazon/Flipkart, Netflix/Spotify, BESCOM and other utilities, fuel, rent, EMI/NACH, SIPs, insurance, ATM, bank charges, salary, interest, refunds, transfers to self. |
| Your rules | Change a transaction's category in the table, then press *Apply to all from this payee*. That creates a rule that beats the built-in ones and is used for future imports. |
| Recurring payments | Same payee, similar amount (within 15%), regular gaps (weekly, monthly, quarterly or yearly). Shows the usual amount, the yearly cost and the next expected date. |
| Views | Overview tiles, spend by category, monthly income and spend, top merchants, recurring payments and a searchable, filterable, sortable transactions table. Pick a month or all time. Export the categorised CSV. |

Transfers between your own accounts (to self, sweeps, credit card bill payments) are left out of income and spend, so moving money around does not look like spending.

Charts are hand-made SVG. Every bar has a text label and a tooltip, each chart has a *Show as table* view, the spend series is hatched as well as coloured, and colours follow light and dark mode.

## Develop

Use Node.js 22 and npm. From the project root, run the following commands.

```bash
npm ci
npm run dev      # local server
npm test         # unit tests covering CSV sniffing, dates, amounts, mapping, dedupe,
                 # categorisation precedence, recurring detection, aggregation, PDF text parser
npm run build    # static site in dist/
```

The parsing and analysis code in [`src/lib/`](src/lib) has no DOM dependencies:

- `csv.ts`: delimiter sniffing, quoted CSV, header row detection
- `parse.ts`: date formats and amounts (Indian grouping, Dr/Cr)
- `mapping.ts`: guessing and applying column mappings
- `dedupe.ts`: merging files without duplicates
- `categorize.ts`: built-in rules, merchant keys, user rules
- `recurring.ts`: subscription and EMI detection
- `aggregate.ts`: totals, categories, months, merchants
- `pdfText.ts`: row parser for text extracted from PDF statements (`pdfExtract.ts` does the pdf.js part)

`scripts/make-sample.mjs` regenerates the fictional sample. `scripts/e2e.cjs` is an end-to-end check that needs Playwright with Chromium. Run it against `npx vite preview`: it loads the sample, compares the overview with totals it computes from the CSV itself, recategorises a payee, exports, imports a generated PDF and writes the screenshots in `docs/`.

## Limits

- PDF layouts vary a lot between banks. Scanned (image-only) PDFs have no text to read. Prefer your bank's CSV or Excel-to-CSV export when you can.
- European number format (`1.234,56`) is not supported yet. Those rows are skipped rather than misread.
- Categories come from keyword rules, so some payments will land in *Other* until you teach it.

## Ideas

- XLSX import
- Budgets per category
- Split a transaction across categories

## License

MIT
