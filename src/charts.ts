/** Hand-made, accessible SVG charts. Every bar carries a text label; colour is never the only cue. */
import type { CategoryTotal, MonthTotal } from './lib/aggregate';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Fmt = (n: number) => string;

function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}
export { monthLabel };

/** Horizontal bar chart: category name, bar, amount and share. One series, so no legend. */
export function categoryBars(data: CategoryTotal[], fmt: Fmt, compact: Fmt, w = 640): string {
  if (!data.length) return '<p class="muted">No spending in this period.</p>';
  const rowH = 30, labelW = w < 500 ? 108 : 120, valueW = w < 500 ? 104 : 120;
  const plotW = w - labelW - valueW;
  const max = Math.max(...data.map((d) => d.total));
  const h = data.length * rowH;
  const rows = data.map((d, i) => {
    const y = i * rowH;
    const bw = Math.max(2, (d.total / max) * plotW);
    const tip = `${d.category}: ${fmt(d.total)} (${Math.round(d.share * 100)}%, ${d.count} transactions)`;
    return `<g class="bar-row" data-tip="${esc(tip)}" tabindex="0" role="listitem" aria-label="${esc(tip)}">
      <rect class="hit" x="0" y="${y}" width="${w}" height="${rowH}" />
      <text class="axis-label" x="${labelW - 8}" y="${y + rowH / 2}" text-anchor="end" dominant-baseline="middle">${esc(d.category)}</text>
      <path class="bar s1" d="${roundedBar(labelW, y + 6, bw, rowH - 12)}" />
      <text class="value-label" x="${labelW + bw + 6}" y="${y + rowH / 2}" dominant-baseline="middle">${esc(compact(d.total))} · ${Math.round(d.share * 100)}%</text>
    </g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="list" aria-label="Spend by category">${rows}</svg>`;
}

/** Horizontal bar with a 4px rounded data end and a square baseline end. */
function roundedBar(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}
function roundedColumn(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Grouped columns per month: income vs spend, with a legend and net below each month. */
export function monthlyColumns(data: MonthTotal[], fmt: Fmt, compact: Fmt, w = 640): string {
  if (!data.length) return '<p class="muted">No data.</p>';
  const h = 260, top = 24, bottom = 48, left = 8;
  const plotH = h - top - bottom;
  const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.spend)));
  const groupW = (w - left * 2) / data.length;
  const colW = Math.min(44, groupW / 3);
  const showValues = data.length <= 6;
  const groups = data.map((d, i) => {
    const cx = left + groupW * i + groupW / 2;
    const ih = (d.income / max) * plotH, sh = (d.spend / max) * plotH;
    const base = top + plotH;
    const tip = `${monthLabel(d.month)} — income ${fmt(d.income)}, spend ${fmt(d.spend)}, net ${fmt(d.net)}`;
    return `<g class="col-group" data-tip="${esc(tip)}" tabindex="0" role="listitem" aria-label="${esc(tip)}">
      <rect class="hit" x="${cx - groupW / 2}" y="0" width="${groupW}" height="${h}" />
      <path class="bar s1" d="${roundedColumn(cx - colW - 1, base - ih, colW, ih)}" />
      <path class="bar s2 textured" d="${roundedColumn(cx + 1, base - sh, colW, sh)}" />
      ${showValues ? `<text class="value-label" x="${cx - colW / 2 - 1}" y="${base - ih - 6}" text-anchor="middle">${esc(compact(d.income))}</text>
      <text class="value-label" x="${cx + colW / 2 + 1}" y="${base - sh - 6}" text-anchor="middle">${esc(compact(d.spend))}</text>` : ''}
      <text class="axis-label" x="${cx}" y="${base + 18}" text-anchor="middle">${esc(monthLabel(d.month))}</text>
      <text class="axis-sub" x="${cx}" y="${base + 36}" text-anchor="middle">net ${esc(compact(d.net))}</text>
    </g>`;
  }).join('');
  const base = top + plotH;
  return `<div class="legend" aria-hidden="true"><span><i class="sw s1"></i>Income</span><span><i class="sw s2 textured"></i>Spend</span></div>
  <svg class="chart" viewBox="0 0 ${w} ${h}" role="list" aria-label="Monthly income and spend">
    <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" class="hatch-line"/></pattern></defs>
    <line class="baseline" x1="0" x2="${w}" y1="${base}" y2="${base}" />${groups}</svg>`;
}
