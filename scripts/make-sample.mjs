// Generates public/sample-statement.csv: a FICTIONAL three-month savings account
// statement (Indian context, INR). Deterministic, so the file is reproducible.
// Every person, company and number in it is made up.
import { writeFileSync } from 'node:fs';

let seed = 20260901;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
const ref = () => String(Math.floor(100000000000 + rnd() * 899999999999));

const rows = []; // { day: 'YYYY-MM-DD', desc, amt } amt signed
const add = (y, m, d, desc, amt) => rows.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, desc, amt });
const MONTH = { 9: 'SEP', 10: 'OCT', 11: 'NOV' };

for (const m of [9, 10, 11]) {
  const y = 2026;
  add(y, m, 1, `NEFT CR-ACME TECHNOLOGIES PVT LTD-SALARY ${MONTH[m]} 2026`, 125000);
  add(y, m, 2, 'NEFT DR-RAMESH KUMAR-HOUSE RENT', -28000);
  add(y, m, 3, 'POS 416021XXXXXX4821 NETFLIX.COM', -649);
  add(y, m, 5, 'ACH D- BAJAJ FINANCE LTD-EMI 4402198', -12450);
  add(y, m, 7, 'ACH D- ZERODHA COIN MF SIP-8812', -10000);
  add(y, m, 10, `UPI-SPOTIFY INDIA-spotify@hdfcbank-${ref()}-Subscription`, -119);
  add(y, m, 12, 'BILLPAY BESCOM ELECTRICITY 7731002', -between(1650, 2350));
  add(y, m, 15, `UPI-AIRTEL POSTPAID-airtelpostpaid@icici-${ref()}-Bill`, -799);
  add(y, m, 20, 'IMPS-TO SELF-ICICI BANK XX4567', -15000);
  add(y, m, 27, `UPI-CULTFIT-cultfit@ybl-${ref()}-Membership`, -1999);

  const days = m === 9 || m === 11 ? 30 : 31;
  const day = () => 1 + Math.floor(rnd() * days);
  const many = (n, fn) => { for (let i = 0; i < n; i++) fn(day()); };
  many(10, (d) => add(y, m, d, `UPI-SWIGGY-swiggy@axisbank-${ref()}-Order`, -between(180, 650)));
  many(5, (d) => add(y, m, d, `UPI-ZOMATO LTD-zomato@hdfcbank-${ref()}-Order`, -between(220, 780)));
  many(6, (d) => add(y, m, d, `UPI-UBER INDIA-uber@paytm-${ref()}-Ride`, -between(140, 520)));
  many(3, (d) => add(y, m, d, `UPI-OLA-olacabs@ybl-${ref()}-Ride`, -between(120, 400)));
  many(3, (d) => add(y, m, d, `POS 416021XXXXXX4821 AMAZON PAY INDIA`, -between(399, 3499)));
  many(1, (d) => add(y, m, d, `POS 416021XXXXXX4821 FLIPKART INTERNET`, -between(599, 4999)));
  many(4, (d) => add(y, m, d, `UPI-${pick(['BIGBASKET', 'ZEPTO MARKETPLACE', 'BLINKIT'])}-pay@${pick(['ybl', 'axl', 'icici'])}-${ref()}-Groceries`, -between(450, 2400)));
  many(2, (d) => add(y, m, d, 'POS 416021XXXXXX4821 HPCL SRI LAKSHMI FUELS', -between(1800, 3000)));
  many(1, (d) => add(y, m, d, 'ATM CASH WDL-INDIRANAGAR BLR', -5000));
  many(1, (d) => add(y, m, d, 'POS 416021XXXXXX4821 STARBUCKS COFFEE', -between(310, 690)));
  many(3, (d) => add(y, m, d, `UPI-${pick(['SURESH TEA STALL', 'MANJUNATH STORES', 'ANAND VEG SHOP'])}-q${Math.floor(rnd() * 1e6)}@ybl-${ref()}-UPI`, -between(40, 320)));
}

// One-offs
add(2026, 9, 14, 'UPI-BOOKMYSHOW-bookmyshow@icici-' + ref() + '-Tickets', -840);
add(2026, 9, 18, 'POS 416021XXXXXX4821 APOLLO PHARMACY', -612.5);
add(2026, 9, 30, 'INT.PD 01-07-2026 TO 30-09-2026', 1312.4);
add(2026, 10, 4, 'UPI-MYNTRA DESIGNS-myntra@icici-' + ref() + '-Order', -2199);
add(2026, 10, 9, 'AMAZON PAY INDIA REFUND ORDER 404-1182', 1299);
add(2026, 10, 16, 'IMPS CR-PRIYA DESIGN STUDIO-INVOICE 14', 18000);
add(2026, 10, 22, 'UPI-MAKEMYTRIP-mmt@icici-' + ref() + '-Flight BLR-HYD', -6420);
add(2026, 10, 25, 'NACH DR-STAR HEALTH INSURANCE PREMIUM', -9800);
add(2026, 11, 3, 'SMS ALERT CHARGES INCL GST', -17.7);
add(2026, 11, 11, 'UPI-COURSERA-coursera@hdfcbank-' + ref() + '-Course', -3299);
add(2026, 11, 21, 'UPI-PVR INOX-pvrinox@ybl-' + ref() + '-Tickets', -760);
add(2026, 11, 26, 'NEFT CR-ACME TECHNOLOGIES PVT LTD-DIWALI BONUS', 20000);

rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

// Indian digit grouping: 1,23,456.78
function inr(n) {
  const [i, f] = Math.abs(n).toFixed(2).split('.');
  const last3 = i.slice(-3);
  const rest = i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (rest ? rest + ',' + last3 : last3) + '.' + f;
}
const ddmmyy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
const q = (s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

let bal = 84250.75;
const out = [
  'FICTIONAL SAMPLE STATEMENT - not a real person or account',
  'Account holder: Sample User,Account No: XXXXXXXX0000',
  'Statement period: 01/09/2026 to 30/11/2026',
  '',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
];
let n = 0;
for (const r of rows) {
  bal = Math.round((bal + r.amt) * 100) / 100;
  n++;
  out.push([
    ddmmyy(r.date), q(r.desc), String(7000000000 + n * 7919).slice(0, 10), ddmmyy(r.date),
    r.amt < 0 ? q(inr(-r.amt)) : '', r.amt > 0 ? q(inr(r.amt)) : '', q(inr(bal)),
  ].join(','));
}
writeFileSync(new URL('../public/sample-statement.csv', import.meta.url), out.join('\n') + '\n');
console.log(`${rows.length} rows, closing balance ${inr(bal)}`);
