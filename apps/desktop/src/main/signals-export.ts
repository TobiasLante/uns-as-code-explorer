// 0.2.22 SX (owner's 8D review 20.11.2026: „Maschinensignale werden weiterhin nicht gelesen … genau dort entscheidet sich D4“; „gleiche
// daten“): before an 8D run, the order's machine signals over the order's window as ONE file for both lanes — from UNSaC's signals query
// (machine_signals with from/to), never read here record by record. A machine without an answer and UNSaC's notes are named.
import { csv } from './compare.ts';
import type { ExportFile } from './compare.ts';

type Sig = { attribute: string; kind: 'numeric' | 'state'; unit?: string | null; numeric?: { count: number; min: number; max: number; avg: number } | null; atFrom?: { value: unknown; at: string } | null; buckets?: { from: string; to: string; count: number; min: number | null; max: number | null; avg: number | null }[]; stretches?: { value: unknown; from: string; to: string }[] };
type MsAnswer = { result?: { elementId: string; window?: { from: string; to: string; complete: boolean; scanned?: number; signals: Sig[] } }; unknown: { reason: string }[] };
type Oc = { responses?: { byMachine?: Record<string, number>; ids?: string[] }[] };

/** what the preparation says of the machine signals: how many rows came, and what of them is missing and why (in short, the notes file has it all) */
export const signalsStepDetail = (rows: number, missing: readonly string[]): string => `${rows.toLocaleString('en')} rows${missing.length > 0 ? ` — ${missing.map(shortReason).join('; ')}` : ''}`;
// "sgm-001: not complete: Act_A: no message in the window; Act_B: no message …; Act_C: stretches cut at 3016 to fit 261120 bytes" named every
// signal in the line above the answers (7 lines of it, QA #667): the line counts them, machine-signals-window-notes.txt names them
function shortReason(note: string): string {
  const m = /^([^:]+): not complete: (.+)$/s.exec(note);
  if (m === null) return `not complete: ${note}`;
  const of = m[2]!.split('; '), silent = of.filter((x) => /: no message in the window$/.test(x)).length, rest = of.length - silent;
  const n = (k: number) => `${k} signal${k === 1 ? '' : 's'}`;
  return `${m[1]!}: ${[silent > 0 ? `${n(silent)} without a message in this time` : '', rest > 0 ? `${n(rest)} not complete` : ''].filter((x) => x !== '').join(', ')}`;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const MAX_WINDOW_MS = 48 * 3600e3;

export async function signalsExport(oc: Oc, recordOf: (id: string) => { data: Record<string, unknown> } | undefined, machineSignals: (machine: string, o: { from: number; to: number; bucketMin?: number }) => Promise<MsAnswer>): Promise<{ file: ExportFile; notes: string[] }> {
  const head = ['machine', 'attribute', 'kind', 'unit', 'value', 'from', 'to', 'count', 'min', 'max', 'avg'];
  const notes: string[] = [];
  const machines = new Set<string>();
  const times: number[] = [];
  for (const r of oc.responses ?? []) {
    for (const m of Object.keys(r.byMachine ?? {})) if (!m.includes('(')) machines.add(m);
    for (const id of r.ids ?? []) for (const v of Object.values(recordOf(id)?.data ?? {})) if (typeof v === 'string' && ISO.test(v)) { const t = Date.parse(v); if (!Number.isNaN(t)) times.push(t); }
  }
  const rows: unknown[][] = [];
  if (machines.size === 0 || times.length === 0) {
    notes.push('machine-signals-window.csv: the order\'s records name no machine of the model or no time — no signals asked');
    return { file: { name: 'machine-signals-window.csv', rows: 0, text: csv(head, rows) }, notes };
  }
  const to = Math.max(...times);
  const from = Math.max(Math.min(...times), to - MAX_WINDOW_MS);
  if (from > Math.min(...times)) notes.push(`machine-signals-window.csv: the order's window is longer than 48 h — the signals cover the last 48 h, from ${new Date(from).toISOString()}`);
  // X5: 15-minute buckets (at most 48; a longer window the next size that fits)
  const bucketMin = Math.max(15, Math.ceil((to - from) / 60000 / 48 / 15) * 15);
  for (const m of [...machines].sort()) {
    const a = await machineSignals(m, { from, to, bucketMin });
    const w = a.result?.window;
    for (const u of a.unknown) notes.push(`machine-signals-window.csv: ${m}: ${u.reason}`);
    if (w === undefined) continue;
    for (const s of w.signals) {
      // X4: unchanged in the window (the edges send on change) — the value held since its time
      if (s.kind === 'numeric' && (s.numeric === null || s.numeric === undefined) && s.atFrom) rows.push([a.result!.elementId, s.attribute, s.kind, s.unit ?? '', s.atFrom.value, s.atFrom.at, w.to, '', '', '', '']);
      if (s.kind === 'numeric' && Array.isArray(s.buckets) && s.buckets.length > 0) { for (const b of s.buckets) rows.push([a.result!.elementId, s.attribute, s.kind, s.unit ?? '', '', b.from, b.to, b.count, b.min ?? '', b.max ?? '', b.avg ?? '']); continue; }
      if (s.kind === 'numeric' && s.numeric !== undefined && s.numeric !== null) rows.push([a.result!.elementId, s.attribute, s.kind, s.unit ?? '', '', w.from, w.to, s.numeric.count, s.numeric.min, s.numeric.max, s.numeric.avg]);
      for (const st of s.stretches ?? []) rows.push([a.result!.elementId, s.attribute, s.kind, s.unit ?? '', st.value, st.from, st.to, '', '', '', '']);
    }
  }
  return { file: { name: 'machine-signals-window.csv', rows: rows.length, text: csv(head, rows) }, notes };
}
