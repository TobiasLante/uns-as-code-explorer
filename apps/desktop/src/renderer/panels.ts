// HTML of the topic detail panel. Every text from the broker or the model is escaped;
// charts and graphs are inline SVG with attributes only (the CSP allows no inline style).
import type { TopicDetail } from '@uns-explorer/views';

// finding 15 (security audit 0.2.14): total — anything that is no string becomes its text (or nothing), never a throw
const asText = (s: unknown): string => {
  if (typeof s === 'string') return s;
  if (s === null || s === undefined) return '';
  try { return String(s); } catch { return ''; }
};
export const esc = (s: unknown): string => asText(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** finding 15: a lookup table read with a name from the model or the broker — its own entries only ("constructor" is no key) */
export const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
// finding 15: a time as text — '' for a time that is none (NaN, infinite, out of Date's range), never a throw
const iso = (ms: unknown): string | undefined => {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
/** hh:mm:ss (UTC) */
export const hms = (t: number): string => iso(t)?.slice(11, 19) ?? '';
/** MM-DD hh:mm:ss (UTC) */
export const clock = (ms: number): string => iso(ms)?.replace('T', ' ').slice(5, 19) ?? '';
/** YYYY-MM-DD hh:mm:ss (UTC); 0 = no time */
export const dateTime = (ms: number): string => (ms ? iso(ms)?.replace('T', ' ').slice(0, 19) ?? '' : '');

// a line over the last 5 minutes: min and max on the left, first and last time below
function chartSvg(points: { t: number; v: number }[]): string {
  if (points.length === 0) return '<p class="hint">No numeric values in the last 5 minutes.</p>';
  const W = 560, H = 150, L = 52, R = 8, T = 8, B = 22;
  const t0 = points[0]!.t, t1 = Math.max(points.at(-1)!.t, t0 + 1);
  let lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
  if (lo === hi) { lo -= 1; hi += 1; }
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const dots = points.length <= 60 ? points.map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="2.2" class="dot"/>`).join('') : '';
  const num = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : String(Math.round(v * 100) / 100));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="values of the last 5 minutes">`
    + `<line x1="${L}" y1="${T}" x2="${W - R}" y2="${T}" class="grid"/><line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" class="grid"/>`
    + `<text x="${L - 6}" y="${T + 4}" class="ax" text-anchor="end">${esc(num(hi))}</text><text x="${L - 6}" y="${H - B + 4}" class="ax" text-anchor="end">${esc(num(lo))}</text>`
    + `<text x="${L}" y="${H - 6}" class="ax">${hms(t0)}</text><text x="${W - R}" y="${H - 6}" class="ax" text-anchor="end">${hms(points.at(-1)!.t)}</text>`
    + `<path d="${d}" class="line"/>${dots}</svg>`;
}

export function detailHtml(d: TopicDetail): string {
  const series = d.series.kind === 'numbers'
    ? `${chartSvg(d.series.points)}<p class="lvl">${d.series.points.length} values · last 5 minutes</p>`
    : (d.series.items.length === 0 ? '<p class="hint">No decoded value in the last 5 minutes.</p>'
      : `<table class="changes">${[...d.series.items].reverse().slice(0, 60).map((i) => `<tr><td class="lvl">${hms(i.t)}</td><td class="mono">${esc(i.text)}</td></tr>`).join('')}</table>`
        + `<p class="lvl">${d.series.items.length} changes · last 5 minutes</p>`);
  const payload = d.json !== undefined ? `<pre class="payload">${esc(d.json)}</pre>`
    : d.text !== undefined ? `<pre class="payload">${esc(d.text)}</pre>` : '<p class="bad">◆ not decodable — the bytes below</p>';
  const facts = d.facts.map(([k, v]) => `<div>${esc(k)}</div><div class="mono">${esc(v)}</div>`).join('');
  return `<div class="panel-head"><span class="mono">${esc(d.topic)}</span><button type="button" id="detail-close" title="close">✕</button></div>`
    + `<h3>History</h3>${series}<h3>Payload <span class="lvl">${d.bytes.toLocaleString('en')} bytes</span></h3>${payload}`
    + `<details><summary class="lvl">bytes (hex)</summary><pre class="payload hex">${esc(d.hex)}</pre></details>`
    + `<h3>Facts</h3><div class="kv">${facts}</div>`;
}
