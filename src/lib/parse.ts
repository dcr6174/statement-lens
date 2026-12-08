/** Date and amount parsing for bank statements. Pure functions. */

export const DATE_FORMATS = [
  'DD/MM/YYYY', 'DD-MM-YYYY', 'DD.MM.YYYY', 'DD/MM/YY', 'DD-MM-YY',
  'YYYY-MM-DD', 'YYYY/MM/DD', 'DD MMM YYYY', 'DD-MMM-YYYY', 'DD MMM YY', 'DD-MMM-YY',
  'MM/DD/YYYY',
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string { return String(n).padStart(2, '0'); }

function valid(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function year(y: string): number {
  const n = Number(y);
  return y.length === 2 ? (n < 70 ? 2000 + n : 1900 + n) : n;
}

/** Parse a date string in a given format to ISO YYYY-MM-DD, or null. Ignores a trailing time. */
export function parseDate(input: string, format: DateFormat): string | null {
  const s = input.trim().replace(/[T ,]+\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i, '').trim();
  let m: RegExpMatchArray | null;
  switch (format) {
    case 'DD/MM/YYYY': m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m && valid(+m[3], +m[2], +m[1]);
    case 'DD-MM-YYYY': m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/); return m && valid(+m[3], +m[2], +m[1]);
    case 'DD.MM.YYYY': m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/); return m && valid(+m[3], +m[2], +m[1]);
    case 'DD/MM/YY': m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/); return m && valid(year(m[3]), +m[2], +m[1]);
    case 'DD-MM-YY': m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{2})$/); return m && valid(year(m[3]), +m[2], +m[1]);
    case 'YYYY-MM-DD': m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); return m && valid(+m[1], +m[2], +m[3]);
    case 'YYYY/MM/DD': m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/); return m && valid(+m[1], +m[2], +m[3]);
    case 'MM/DD/YYYY': m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m && valid(+m[3], +m[1], +m[2]);
    case 'DD MMM YYYY': case 'DD MMM YY': case 'DD-MMM-YYYY': case 'DD-MMM-YY': {
      const sep = format.includes('-') ? '-' : '[ ]+';
      const yl = format.endsWith('YYYY') ? 4 : 2;
      m = s.match(new RegExp(`^(\\d{1,2})${sep}([A-Za-z]{3,4})[a-z]*\\.?,?${sep}(\\d{${yl}})$`));
      if (!m) return null;
      const mon = MONTHS[m[2].toLowerCase()];
      return mon ? valid(year(m[3]), mon, +m[1]) : null;
    }
  }
}

/**
 * Pick the format that parses every non-empty sample. Day-first formats are
 * tried before MM/DD/YYYY, so ambiguous dates are read the Indian/UK way.
 */
export function detectDateFormat(samples: string[]): DateFormat | null {
  const vals = samples.map((s) => s.trim()).filter(Boolean);
  if (!vals.length) return null;
  for (const f of DATE_FORMATS) if (vals.every((v) => parseDate(v, f))) return f;
  // Fall back to the format that parses the most samples (>= 80%).
  let best: DateFormat | null = null;
  let bestN = 0;
  for (const f of DATE_FORMATS) {
    const n = vals.filter((v) => parseDate(v, f)).length;
    if (n > bestN) { bestN = n; best = f; }
  }
  return bestN >= vals.length * 0.8 ? best : null;
}

/**
 * Parse an amount such as "1,23,456.78", "₹ 500", "1,200.00 Dr", "(250)", "-75.5", "300 CR".
 * Dr / parentheses / leading minus make it negative. Returns null for blanks and non-numbers.
 */
export function parseAmount(input: string | undefined | null): number | null {
  if (input == null) return null;
  let s = String(input).trim();
  if (!s || s === '-' || s === '--') return null;
  let sign = 1;
  const suffix = s.match(/\s*(dr|cr|debit|credit)\.?$/i);
  if (suffix) {
    if (/^d/i.test(suffix[1])) sign = -1;
    s = s.slice(0, suffix.index).trim();
  }
  if (/^\(.*\)$/.test(s)) { sign = -sign; s = s.slice(1, -1).trim(); }
  s = s.replace(/^(₹|rs\.?|inr|\$|€|£|usd|eur|gbp)\s*/i, '');
  if (s.startsWith('-')) { sign = -sign; s = s.slice(1).trim(); }
  else if (s.startsWith('+')) s = s.slice(1).trim();
  s = s.replace(/^(₹|rs\.?|inr|\$|€|£)\s*/i, '');
  if (s.endsWith('-')) { sign = -sign; s = s.slice(0, -1).trim(); }
  // Thousands separators: Indian (1,23,456.78) or Western (123,456.78); spaces too.
  if (!/^\d{1,3}([, ]\d{2,3})*(\.\d+)?$|^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s.replace(/[, ]/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(sign * n * 100) / 100;
}
