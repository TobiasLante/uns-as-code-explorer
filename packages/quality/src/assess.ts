import type { Value } from '@uns-explorer/decoder-api';
import type { QualityReport, Sample } from './types.ts';

const isObj = (v: unknown): v is Record<string, Value> => typeof v === 'object' && v !== null && !Array.isArray(v);

function median(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  if (s.length % 2) {
    const mid = s[m];
    return mid === undefined ? undefined : mid;
  }
  const left = s[m - 1];
  const right = s[m];
  if (left === undefined || right === undefined) return undefined;
  return (left + right) / 2;
}

function payloadTime(v: Value): number | undefined {
  if (!isObj(v)) return undefined;
  for (const k of ['timestamp', 'ts', 'time'] as const) {
    if (!(k in v)) continue;
    const x = v[k];
    if (typeof x === 'string') {
      const t = Date.parse(x);
      return Number.isNaN(t) ? undefined : t;
    }
    if (typeof x === 'number') return x < 1e11 ? x * 1000 : x;
    return undefined;
  }
  return undefined;
}

function typeName(x: Value): string {
  if (x === null) return 'null';
  if (Array.isArray(x)) return 'array';
  return typeof x;
}

function valueType(v: Value): string {
  return isObj(v) && 'value' in v ? typeName(v.value) : typeName(v);
}

export function assess(samples: readonly Sample[], now: number): QualityReport {
  const n = samples.length;
  const report: QualityReport = { messages: n, stale: false, gaps: 0, notJson: 0, timestampMissing: 0, outOfOrder: 0, typeChanges: 0, fieldSetChanges: 0 };

  const d: number[] = [];
  for (let k = 0; k + 1 < n; k++) {
    const cur = samples[k];
    const next = samples[k + 1];
    if (cur !== undefined && next !== undefined) {
      d.push(next.receivedAt - cur.receivedAt);
    }
  }
  const med = median(d);
  if (med !== undefined) report.medianIntervalMs = med;
  if (med !== undefined && med > 0) {
    const last = samples[n - 1];
    report.stale = n >= 3 && last !== undefined && now - last.receivedAt > 3 * med;
    for (const x of d) if (x > 3 * med) report.gaps++;
  }

  const times: (number | undefined)[] = [];
  const lat: number[] = [];
  for (const s of samples) {
    if (s.value === undefined) { report.notJson++; times.push(undefined); continue; }
    const t = payloadTime(s.value);
    times.push(t);
    if (t !== undefined) lat.push(s.receivedAt - t);
    else if (isObj(s.value)) report.timestampMissing++;
  }
  const lm = median(lat);
  if (lm !== undefined) report.latencyMs = lm;

  let unit: string | undefined;
  let good = 0, goodTotal = 0;
  for (const s of samples) {
    if (!isObj(s.value)) continue;
    if (typeof s.value.unit === 'string') unit = s.value.unit;
    if (typeof s.value.quality === 'string') {
      goodTotal++;
      if (s.value.quality.toLowerCase() === 'good') good++;
    }
  }
  if (unit !== undefined) report.unit = unit;
  if (goodTotal > 0) report.goodShare = good / goodTotal;

  for (let k = 1; k < n; k++) {
    const a = samples[k - 1];
    const b = samples[k];
    if (a === undefined || b === undefined) continue;
    const ta = times[k - 1];
    const tb = times[k];
    if (ta !== undefined && tb !== undefined && tb < ta) report.outOfOrder++;
    if (a.value !== undefined && b.value !== undefined && valueType(a.value) !== valueType(b.value)) report.typeChanges++;
    if (isObj(a.value) && isObj(b.value)) {
      const ka = Object.keys(a.value).sort().join('\u0000');
      const kb = Object.keys(b.value).sort().join('\u0000');
      if (ka !== kb) report.fieldSetChanges++;
    }
  }
  return report;
}
