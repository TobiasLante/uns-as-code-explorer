// 0.2.21 (owner 19.11.2026: "mach C — teste es aber vorher … das muss rechnen, sonst ist das doch sinnfrei"): the bridge to the compute engine
// of Anthropic's Claude for Manufacturing. The morning pulse's engine recognises an export by its header (canonical names); the systems' raw
// exports carry their own names, so it recognised none. With the plant context the Explorer adds files the engine reads: the records of the
// model's profiles with their columns named as cfm-bridge.json declares, each machine resolved to the model's element_id. Only into the
// plant lane — the plain lane keeps the raw exports (the one difference). Every mapped attribute is checked against the model's profile.
import type { Session } from '@uns-explorer/session';
import type { Model } from '@uns-explorer/model-git';
import { elementIdOf, instanceAt } from '@uns-explorer/model-git';
import { decideJoinField, joinFields } from '@uns-explorer/views';
import bridge from './cfm-bridge.json' with { type: 'json' };
import { csv, csvAsync, elementOf } from './compare.ts';
import type { ExportFile } from './compare.ts';

// 0.3.0 (QA journey on rc1, live demo ~285 k topics: stalls up to 3 s while Compare prepared; profiled here: the rows of a spec, their sum
// to the grain and the CSV over ~140 k confirmations in one go, 1.5 s): every loop over the records lets the event loop through
const STEP = 2000;
const breathe = () => new Promise<void>((ok) => setImmediate(ok));
type Spec = { file: string; role: string; from: string; columns: Record<string, string>; grain?: string[]; sum?: string[] };

/** the bridge files and the notes (what the model lacks); resolve: a machine name → its element_id (the MCP context's resolve_name) */
/** historyOf: the broker's history of one subject (receivedAt, payload) — the run status over time; without it the session's own */
export async function cfmBridgeFiles(session: Session, model: Model, siteName: string, resolve: (name: string) => string | undefined, historyOf?: (subject: string) => Promise<{ receivedAt: number; payload: Uint8Array }[]>, windowOf?: (req: Record<string, unknown>) => Promise<unknown>): Promise<{ files: ExportFile[]; notes: string[] }> {
  const notes: string[] = [];
  const specs = (bridge as unknown as { files: Spec[] }).files;
  // 0.2.22 D (run 5: "124,337 good … 4.6 times all of 19 Nov" — 19 Nov was a part of a day): a summed spec (one with a grain) names a day
  // the records do not hold from its start as partial, with its window. SPEC CHANGE 20.11. (owner: robust, no workaround; window questions
  // are summed in UNSaC central): the bridge loads nothing — a day+ of raw records in the desktop process (81 s, +1.2 GB) is gone.
  const DAY_MS = 86400000;
  const dayAttrOf = (spec: Spec) => { const c = (spec.grain ?? []).find((g) => spec.columns[g]?.startsWith('@date:')); return c === undefined ? undefined : spec.columns[c]!.slice(6).split('|'); };
  const timeOf = (r: { data: Record<string, unknown> }, attrs: string[]) => { for (const x of attrs) { const t = Date.parse(String(r.data[x] ?? '')); if (!Number.isNaN(t)) return t; } return undefined; };
  await session.records()?.settle?.();
  const recs = session.records()?.all() ?? [];
  const machines = new Map<string, { name: string; line: string }>();
  const files: ExportFile[] = [];
  // 0.2.21 (README run 19.11.: the main process stalled 32 s with ~200 k records): the join fields per source, a name's element_id and an
  // element's instance asked once
  const fieldsOf = new Map<string, ReturnType<typeof joinFields>>();
  const fieldsFor = (sourceId: string) => { let f = fieldsOf.get(sourceId); if (f === undefined) { f = joinFields(model, siteName, sourceId); fieldsOf.set(sourceId, f); } return f; };
  const names = new Map<string, string | undefined>();
  const resolveOnce = (name: string) => { if (!names.has(name)) names.set(name, resolve(name)); return names.get(name); };
  const site0 = model.sites.find((x) => x.name === siteName);
  const parents = new Set((site0?.instances ?? []).map((i) => i['partOf']).filter((x): x is string => typeof x === 'string'));
  const inst = new Map<string, ReturnType<typeof instanceAt>>();
  // V: the Site instance (its timeZone, 0.7.6)
  const siteInst = (site0?.instances ?? []).find((i) => i['equipmentLevel'] === 'Site') as Record<string, unknown> | undefined;
  const instOnce = (e: string) => { if (!inst.has(e)) inst.set(e, instanceAt(model, siteName, e)); return inst.get(e); };
  const dateOf = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');
  for (const spec of specs.filter((s) => !s.from.startsWith('@'))) {
    // the profile of the records: its attributes, to check the mapping against
    const profile = model.profiles.find((p) => p.json['kgNodeLabel'] === spec.from);
    const attrs = new Set((profile?.properties ?? []).map((p) => p.name));
    if (profile === undefined) { notes.push(`${spec.file}: missing profile ${spec.from} in the model`); continue; }
    for (const [col, a] of Object.entries(spec.columns)) {
      if (a.startsWith('@due:')) { for (const x of a.split(':').slice(1)) if (!x.split('|').some((y) => attrs.has(y))) notes.push(`${spec.file}: missing attribute ${spec.from}.${x} (for ${col}) in ${profile.path}`); continue; }
      const attr = a.startsWith('@date:') ? a.slice(6) : a;
      if (!attr.startsWith('@') && !attr.split('|').some((x) => attrs.has(x))) notes.push(`${spec.file}: missing attribute ${spec.from}.${attr} (for ${col}) in ${profile.path}`);
    }
    // 0.2.22 V (owner 20.11.: robust; window figures summed in UNSaC central where the data is): a summed spec asks the window query —
    // from midnight of the day before (the site's zone) to now; one row per group; without it the records the session holds, said so
    if (spec.grain !== undefined && spec.sum !== undefined && windowOf !== undefined) {
      const pick = (x: string) => x.split('|').find((y) => attrs.has(y)) ?? x.split('|')[0]!;
      const head0 = Object.keys(spec.columns);
      const sumAttr = new Map(spec.sum.map((c) => [c, pick(spec.columns[c]!)]));
      const machineFields = [...new Set(site0?.sources.filter((x) => x.json['profileRef'] === profile.profileId).flatMap((x) => fieldsFor(x.sourceId)) ?? [])];
      const keyOf = (col: string) => { const a = spec.columns[col]!; return a.startsWith('@date:') ? `@day:${pick(a.slice(6))}` : a.startsWith('@') ? undefined : pick(a); };
      const groupBy = [...new Set([...head0.filter((c) => !sumAttr.has(c)).map(keyOf).filter((x): x is string => x !== undefined), ...machineFields.map((f) => f.field)])];
      const zone = typeof siteInst?.['timeZone'] === 'string' ? siteInst['timeZone'] : 'UTC';
      // the first time in a zone loads the zone's data: not in one piece with what the preparation did just before
      await breathe();
      const now0 = Date.now();
      // the window is placed by the attribute the days are bucketed by (UNSaC's default is the envelope time)
      const dayCol = spec.grain.find((g) => spec.columns[g]?.startsWith('@date:'));
      const time = dayCol !== undefined ? pick(spec.columns[dayCol]!.slice(6)) : undefined;
      const req = { class: spec.from, from: new Date(midnightBefore(now0, zone)).toISOString(), to: new Date(now0).toISOString(), ...(time !== undefined ? { time } : {}), sum: [...sumAttr.values()], groupBy };
      // paging (opt-81 20.11.): every page by { cursor } until next is null; an expired cursor → the whole request once again; never a part
      type WinReply = { groups?: { key: Record<string, unknown>; sums?: Record<string, { value: number }> }[]; groupsTotal?: number; next?: string | null; complete?: boolean; time?: string; zone?: string; scanned?: number; notes?: string[]; unavailable?: string; error?: string; why?: string };
      const ask = async (r: Record<string, unknown>): Promise<WinReply> => { const x = await windowOf(r).catch((e: unknown) => ({ unavailable: (e as Error).message })); return (typeof x === 'object' && x !== null ? x : {}) as WinReply; };
      const all = async (): Promise<WinReply> => {
        const first = await ask(req);
        if (!Array.isArray(first.groups)) return first;
        const groups = [...first.groups];
        for (let next = first.next, n = 0; typeof next === 'string' && n < 200; n++) {
          const p = await ask({ cursor: next });
          if (!Array.isArray(p.groups)) return { error: p.error ?? 'page failed', why: `page ${n + 2}: ${p.why ?? p.unavailable ?? p.error ?? 'no answer'}` };
          groups.push(...p.groups);
          next = p.next;
        }
        return { ...first, groups, next: null };
      };
      let wo = await all();
      if (!Array.isArray(wo.groups) && /cursor expired/.test(`${wo.error ?? ''} ${wo.why ?? ''}`)) wo = await all();
      if (Array.isArray(wo.groups)) {
        const groupRow = (g: NonNullable<WinReply['groups']>[number]): unknown[] => head0.map((col) => {
          const a = spec.columns[col]!;
          if (sumAttr.has(col)) return g.sums?.[sumAttr.get(col)!]?.value ?? '';
          if (a === '@element_id') {
            const d = decideJoinField(machineFields, g.key as Record<string, never>);
            const e = d !== undefined ? resolveOnce(d.v) ?? '' : '';
            if (e !== '' && !machines.has(e)) { const i = instOnce(e); machines.set(e, { name: typeof i?.['name'] === 'string' ? i['name'] : e.split('.').at(-1)!, line: e.split('.').slice(0, -1).join('.') }); }
            return e;
          }
          const k = keyOf(col);
          return k !== undefined ? g.key[k] ?? '' : '';
        });
        // the preparation makes the work record's files at the same time: this answer's rows are pieces of work of their own
        await breathe();
        const rows: unknown[][] = [];
        for (const g of wo.groups) { rows.push(groupRow(g)); if (rows.length % STEP === 0) await breathe(); }
        notes.push(`${spec.file}: summed by UNSaC (window query) over ${req.from} … ${req.to} by ${wo.time ?? 'its event time'} in zone ${wo.zone ?? zone}: ${wo.scanned ?? '?'} records scanned, ${wo.groups.length} groups, ${wo.complete === false ? 'NOT complete' : 'complete'}`);
        for (const n of wo.notes ?? []) notes.push(`${spec.file}: UNSaC: ${n}`);
        files.push({ name: spec.file, rows: rows.length, text: await csvAsync(head0, rows) });
        continue;
      }
      notes.push(`${spec.file}: the window query is not available (${wo.unavailable ?? ([wo.error, wo.why].filter(Boolean).join(': ') || 'no answer')}) — the rows below are only the records the Explorer holds, not summed by UNSaC`);
    }
    // 0.2.22 @due: the plan due by now — a record before its planned start is no row
    const due = Object.values(spec.columns).find((a) => a.startsWith('@due:'))?.split(':');
    const now = Date.now();
    let fullCount = 0;
    const dueOf = (r: (typeof recs)[number]): number | undefined => {
      if (due === undefined) return undefined;
      const [, q, st, en] = due;
      const qty = Number(r.data[q!]); const s0 = Date.parse(String(r.data[st!] ?? ''));
      const e0 = en!.split('|').map((x) => Date.parse(String(r.data[x] ?? ''))).find((t) => !Number.isNaN(t) && t > s0) ?? Number.NaN;
      if (Number.isNaN(qty) || Number.isNaN(s0)) return undefined;
      if (Number.isNaN(e0) || e0 <= s0) { fullCount++; return qty; }
      return Math.round(qty * Math.min(1, Math.max(0, (now - s0) / (e0 - s0))) * 100) / 100;
    };
    // 0.2.22: "a|b" — the first of the declared attributes the profile has
    const pickAttr = (x: string) => x.split('|').find((y) => attrs.has(y)) ?? x.split('|')[0]!;
    const mine: typeof recs = [];
    let k0 = 0;
    for (const r of recs) {
      if (++k0 % STEP === 0) await breathe();
      if (r.label === spec.from && (due === undefined || (Date.parse(String(r.data[due[2]!] ?? '')) <= now))) mine.push(r);
    }
    const head = Object.keys(spec.columns);
    const rows: unknown[][] = [];
    const rowOf = (r: (typeof recs)[number]) => head.map((col) => {
      const a = spec.columns[col]!;
      if (a === '@element_id') {
        // B6 (live run 19.11.2026: every row carried the site): the machine the record names first; the envelope's element_id only when it is
        // a machine itself (an instance nothing else is part of) — the IT edge stamps the site there when the envelope names no machine
        const named = elementOf(model, siteName, fieldsFor(r.sourceId), { ...r, elementId: undefined }, resolveOnce);
        const env = r.elementId !== undefined ? instOnce(r.elementId) : undefined;
        const leaf = env !== undefined && !parents.has(env.id);
        const e = named !== '' ? named : leaf ? r.elementId! : '';
        if (e !== '') {
          if (!machines.has(e)) { const i = instOnce(e); machines.set(e, { name: typeof i?.['name'] === 'string' ? i['name'] : e.split('.').at(-1)!, line: e.split('.').slice(0, -1).join('.') }); }
        }
        return e;
      }
      if (a.startsWith('@due:')) return dueOf(r);
      if (a.startsWith('@date:')) return dateOf(r.data[pickAttr(a.slice(6))]);
      return r.data[pickAttr(a)];
    });
    for (const r of mine) { rows.push(rowOf(r)); if (rows.length % STEP === 0) await breathe(); }
    // D: the first day the records hold is partial unless they start at its midnight — named with its window, rows kept
    const da = dayAttrOf(spec);
    if (da !== undefined) {
      const times: number[] = [];
      for (const r of mine) { const t = timeOf(r, da); if (t !== undefined) times.push(t); if (times.length % STEP === 0) await breathe(); }
      if (times.length > 0) {
        // a loop, not Math.min(...times): ~140 k confirmations overflowed the call stack (the bridge failed when the window query was not there)
        let first = Infinity, last = -Infinity;
        for (const t of times) { if (t < first) first = t; if (t > last) last = t; }
        const d0 = new Date(first).toISOString().slice(0, 10);
        if (first % DAY_MS !== 0) notes.push(`${spec.file}: ${d0} is partial — the loaded records hold it from ${new Date(first).toISOString()}${new Date(last).toISOString().slice(0, 10) === d0 ? ` to ${new Date(last).toISOString()}` : ''}; no whole day — never compare it with another day as a whole day`);
        const dl = new Date(last).toISOString().slice(0, 10);
        if (dl !== d0) notes.push(`${spec.file}: ${dl} holds records up to ${new Date(last).toISOString()} (the day so far)`);
      }
    }
    if (fullCount > 0) notes.push(`${spec.file}: ${fullCount} records have no valid planned end (missing or before the start) — their planned quantity counts in full`);
    // B7 (live run 19.11.2026): one row per the engine's grain, the quantities summed (declared in cfm-bridge.json)
    const out = spec.grain === undefined ? rows : await toGrain(head, rows, spec.grain, spec.sum ?? [], (col, n) => notes.push(`${spec.file}: ${col} differs within ${n} groups of ${spec.grain!.join(' × ')} — left empty there`));
    files.push({ name: spec.file, rows: out.length, text: await csvAsync(head, out) });
  }
  // 0.2.22: downtime DERIVED from the run status — the property whose code list holds RUNNING (as the breakdown question reads it); every
  // stretch it is not RUNNING is a row, the status its reason; an open stretch has no end
  const dts = specs.find((s) => s.from === '@status');
  if (dts !== undefined) {
    const head = Object.keys(dts.columns);
    const rows: unknown[][] = [];
    const valueOf = (v: unknown) => { const x = typeof v === 'object' && v !== null && !Array.isArray(v) && 'value' in v ? (v as { value: unknown }).value : v; return typeof x === 'string' ? x : undefined; };
    let k1 = 0;
    await session.settleTopics?.();
    for (const t of session.topics()) {
      if (++k1 % STEP === 0) await breathe();
      const r = t.resolution;
      if (r === undefined || r.previous !== undefined || (r.kind !== 'property' && r.kind !== 'moved')) continue;
      const prop = r.kind === 'property' ? r.property : model.profiles.find((p) => p.profileId === r.to)?.properties.find((x) => x.name === r.attribute);
      const codes = prop?.['enum'];
      if (!Array.isArray(codes) || !codes.includes('RUNNING')) continue;
      let hist: { at: number; v: string }[] = [];
      if (historyOf !== undefined) hist = (await historyOf(t.topic).catch(() => [])).flatMap((h) => { let v: string | undefined; try { v = valueOf(JSON.parse(new TextDecoder().decode(h.payload))); } catch { v = undefined; } return v !== undefined ? [{ at: h.receivedAt, v }] : []; });
      if (hist.length === 0) hist = t.history.flatMap((h) => { const v = valueOf(h.value); return v !== undefined ? [{ at: h.receivedAt, v }] : []; });
      hist.sort((a, b) => a.at - b.at);
      const asset = elementIdOf(model, siteName, r.instance.id) ?? r.instance.id;
      if (!machines.has(asset)) machines.set(asset, { name: typeof r.instance['name'] === 'string' ? r.instance['name'] : r.instance.id, line: asset.split('.').slice(0, -1).join('.') });
      let open: { at: number; v: string } | undefined;
      const close = (end: number | undefined) => { if (open === undefined) return; const row: Record<string, unknown> = { '@element_id': asset, '@from': new Date(open.at).toISOString(), '@to': end !== undefined ? new Date(end).toISOString() : '', '@minutes': end !== undefined ? Math.round(((end - open.at) / 60000) * 10) / 10 : '', '@value': open.v }; rows.push(head.map((c) => row[dts.columns[c]!])); open = undefined; };
      for (const h of hist) {
        if (h.v === 'RUNNING') close(h.at);
        else if (open === undefined || open.v !== h.v) { close(h.at); open = h; }
      }
      close(undefined);
    }
    files.push({ name: dts.file, rows: rows.length, text: await csvAsync(head, rows) });
    if (rows.length === 0) notes.push(`${dts.file}: no machine run status (a property whose code list holds RUNNING) with a history on the broker`);
  }
  // 0.2.22 (run 4a: „Scrap cost $…“ — the engine labels every amount USD): the currencies the articles carry, from their records
  const cur0 = new Set<string>();
  let k2 = 0;
  for (const r of recs) { if (++k2 % STEP === 0) await breathe(); const v = r.label === 'Article' ? r.data['currency'] : undefined; if (typeof v === 'string' && v !== '') cur0.add(v); }
  const curs = [...cur0];
  if (curs.length > 0) notes.push(`currency: the articles' costs (std_cost) are in ${curs.join(', ')} as the records carry it — the morning pulse engine labels every amount USD; report the amounts in ${curs.join(', ')}`);
  // the machines the records name, from the model: element_id, name, the line (the element path above it)
  const assets = specs.find((s) => s.from === '@machines');
  if (assets !== undefined) {
    const head = Object.keys(assets.columns);
    const rows = [...machines].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([id, m]) => head.map((col) => {
      const a = assets.columns[col]!;
      return a === '@element_id' ? id : a === '@name' ? m.name : a === '@line' ? m.line : '';
    }));
    files.push({ name: assets.file, rows: rows.length, text: csv(head, rows) });
  }
  // 0.2.22 C: the plant context from the model and the records (plant_setup.py find looks in plant-setup/, the engine in the drop)
  const pc = await plantContext(model, siteName, recs, notes);
  files.push({ name: 'plant-setup/plant-context.md', rows: 0, text: pc }, { name: 'plant-context.md', rows: 0, text: pc });
  return { files, notes };
}

/** C: the `## Plant context` block (Claude for Manufacturing, onboarding/reference/config-profile.md) from the model and the records */
async function plantContext(model: Model, siteName: string, recs: { label?: string; sourceId: string; data: Record<string, unknown> }[], notes: string[]): Promise<string> {
  const site = model.sites.find((x) => x.name === siteName);
  const insts = (site?.instances ?? []) as unknown as Record<string, unknown>[];
  const siteInst = insts.find((i) => i['equipmentLevel'] === 'Site');
  const top = insts.find((i) => i['partOf'] === null || i['partOf'] === undefined);
  const nameOf = (i: Record<string, unknown> | undefined, fb: string) => (typeof i?.['name'] === 'string' ? i['name'] : typeof i?.['id'] === 'string' ? i['id'] : fb);
  const today = new Date().toISOString().slice(0, 10);
  // per source: whether its time values carry a zone — read from the records (ISO date-times only)
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/;
  // a zone designator is UTC only as Z or a zero offset; any other offset is a zone, but not UTC
  const utc = /(Z|[+-]00:?00)$/;
  const bySrc = new Map<string, { aware: number; naive: number; offset: number }>();
  // 0.3.0 (QA compare runs 27.11.2026, profiled): every record's values read with the event loop let through every 2,000 records
  let n = 0;
  for (const r of recs) {
    if (++n % 2000 === 0) await new Promise<void>((ok) => setImmediate(ok));
    const c = bySrc.get(r.sourceId) ?? { aware: 0, naive: 0, offset: 0 };
    for (const v of Object.values(r.data)) if (typeof v === 'string' && iso.test(v)) { if (zoned.test(v)) { c.aware++; if (!utc.test(v)) c.offset++; } else c.naive++; }
    bySrc.set(r.sourceId, c);
  }
  const clockRows = [...bySrc].sort(([a], [b]) => (a < b ? -1 : 1)).map(([src, c]) => {
    const aware = c.aware + c.naive === 0 ? 'not checked (no time values)' : c.naive === 0 ? `yes (${c.aware} time values, all with a zone)` : c.aware === 0 ? `no, naive (${c.naive} time values)` : `mixed (${c.aware} with a zone, ${c.naive} without)`;
    return `| ${src} | ${c.naive === 0 && c.aware > 0 ? (c.offset === 0 ? 'UTC' : 'offset as in the values') : 'not set'} | ${aware} | not measured (one broker; no second clock compared) | ${today} |`;
  });
  // the shift pattern from the declared shift records
  const sh = (bridge as unknown as { plantContext?: { shifts?: Record<string, string> } }).plantContext?.shifts;
  let shifts = 'not set (no shift records in the session)';
  if (sh !== undefined) {
    const prof = model.profiles.find((p) => p.json['kgNodeLabel'] === sh['from']);
    const have = new Set((prof?.properties ?? []).map((p) => p.name));
    const lack = ['group', 'shift', 'day', 'start', 'end'].filter((k) => sh[k] !== undefined && !have.has(sh[k]!));
    if (prof === undefined || lack.length > 0) notes.push(`plant-context.md: the shift records ${sh['from']} lack ${prof === undefined ? 'a profile' : lack.map((k) => sh[k]).join(', ')} in the model`);
    const rs = recs.filter((r) => r.label === sh['from']);
    if (rs.length > 0) {
      const hm = (v: unknown) => String(v ?? '').slice(0, 5);
      const groups = new Map<string, Map<string, Set<string>>>();
      for (const r of rs) {
        const g = String(r.data[sh['group']!] ?? '—'), k = `${String(r.data[sh['shift']!] ?? '?')} ${hm(r.data[sh['start']!])}–${hm(r.data[sh['end']!])}`;
        const m = groups.get(g) ?? new Map<string, Set<string>>(); const d = m.get(k) ?? new Set<string>(); d.add(String(r.data[sh['day']!] ?? '')); m.set(k, d); groups.set(g, m);
      }
      shifts = [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([g, m]) => `${g}: ${[...m].map(([k, d]) => `${k} (days ${[...d].sort().join(',')})`).join(', ')}`).join(' - ');
    }
  }
  const tz = typeof siteInst?.['timeZone'] === 'string' ? siteInst['timeZone'] : 'not set in the model (every record time is UTC)';
  return [
    '## Plant context', '',
    '- **Profile version:** 2',
    `- **Configured:** ${today} (written by the UNS-as-Code Explorer from the plant's model and its records — not by onboarding)`,
    `- **Company:** ${nameOf(top, siteName)}`,
    `- **Sites:** ${nameOf(siteInst, siteName)} (default)`,
    '- **Report depth:** full', '',
    '### Source clocks', '',
    '| Source | Timezone | Zone-aware | Observed skew | Checked |', '|---|---|---|---|---|',
    ...clockRows, '',
    `### Site: ${nameOf(siteInst, siteName)} (default)`, '',
    `- **Timezone:** ${tz}`,
    `- **Shift pattern:** ${shifts}`,
    '- **Production day starts:** not set in the model',
    '- **Vocabulary:** job = production order - cell = work cell / work unit (machine) - area = area of the equipment model',
    '',
  ].join('\n');
}

/** B7: the rows summed to the grain columns — the sum columns added as numbers, another column kept when the group agrees, else empty */
async function toGrain(head: string[], rows: unknown[][], grain: string[], sum: string[], differs: (col: string, groups: number) => void): Promise<unknown[][]> {
  const gi = grain.map((c) => head.indexOf(c));
  const groups = new Map<string, unknown[][]>();
  let n = 0;
  for (const r of rows) { const k = JSON.stringify(gi.map((i) => r[i])); const g = groups.get(k); if (g === undefined) groups.set(k, [r]); else g.push(r); if (++n % STEP === 0) await breathe(); }
  const diff = new Map<string, number>();
  const out: unknown[][] = [];
  n = 0;
  for (const g of groups.values()) { out.push(grainRow(g)); n += g.length; if (n >= STEP) { n = 0; await breathe(); } }
  for (const [col, k] of diff) differs(col, k);
  return out;
  function grainRow(g: unknown[][]): unknown[] { return head.map((col, i) => {
    if (sum.includes(col)) { const ns = g.map((r) => r[i]).filter((v) => v !== undefined && v !== null && v !== '').map(Number).filter((v) => !Number.isNaN(v)); return ns.length === 0 ? '' : ns.reduce((a, b) => a + b, 0); }
    const vs = new Set(g.map((r) => JSON.stringify(r[i] ?? '')));
    if (vs.size <= 1) return g[0]![i];
    diff.set(col, (diff.get(col) ?? 0) + 1);
    return '';
  }); }
}

/** V: midnight of the day before `now`, in an IANA zone (DST-safe: the zone's offset at that moment, checked twice) */
export function midnightBefore(now: number, zone: string): number {
  const parts = (t: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)])); return p as Record<string, number>; };
  const p = parts(now);
  const guess = Date.UTC(p['year']!, p['month']! - 1, p['day']! - 1, 0, 0, 0);
  let t = guess;
  for (let i = 0; i < 2; i++) { const q = parts(t); const local = Date.UTC(q['year']!, q['month']! - 1, q['day']!, q['hour']!, q['minute']!, q['second']!); t = t - (local - guess); }
  return t;
}
