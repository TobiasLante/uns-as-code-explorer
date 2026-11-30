// Answer-check probe (0.3.0, QA journey on v0.3.0-rc4: the main process froze 23,975 ms right when question 6 — "Machine rockwell-01 has
// stopped (status IDLE). Diagnose it" — ended; its work record had 7,577 entries): the check that runs in the main process once both
// answers are done — claimCheck and factCheck against the work record, machines resolved by the MCP context's resolve_name, exactly as
// startRun does — on the live demo broker's model and the machine's real work record, with the longest stall of the event loop.
// No scan, no browser, no Claude.
//   PROBE_PROFILE=<dir of a freeze-probe run: its 2-hour key> [PROBE_MACHINE=rockwell-01] node --import tsx smoke/answer-check-probe.ts
//   (the key is never printed)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebSocket as WsShim } from 'ws';
import type { Connector } from '@uns-explorer/connector-api';
import { createNatsConnector } from '@uns-explorer/connector-nats';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { BROKER_STATE, brokerRepo, loadModel } from '@uns-explorer/model-git';
import { createUnsContext } from '@uns-explorer/mcp';
import { createSession } from '@uns-explorer/session';
import { claimCheck, factCheck } from '../src/main/export-lane.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const machine = process.env['PROBE_MACHINE'] ?? 'rockwell-01';
const prof = process.env['PROBE_PROFILE'] ?? '';
const enc = (JSON.parse(readFileSync(join(prof, 'settings.json'), 'utf8')) as { activationKeyEnc?: string }).activationKeyEnc;
// the freeze probe's stand-in keychain: base64 of "k:" + the key
const key = enc !== undefined ? Buffer.from(enc, 'base64').toString().slice(2) : '';
if (key === '') { console.log('no key in the profile — run freeze-probe.ts first'); process.exit(2); }

let last = performance.now(), gap = 0;
setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last - 10); last = n; }, 10).unref();
const timed = async <T>(name: string, f: () => Promise<T> | T): Promise<T> => {
  gap = 0; last = performance.now();
  const t0 = performance.now();
  const r = await f();
  await new Promise((ok) => setTimeout(ok, 30));
  console.log(`STEP ${name}: ${Math.round(performance.now() - t0)} ms, longest stall ${Math.round(gap)} ms`);
  return r;
};

const conn: Connector = createNatsConnector();
await conn.connect({ url: 'wss://nats-demo.uns-as-code.com', accessKey: key });
// UNSaC's queries come up with the subscription; the broker's history is read and dropped (no session holds it here) — the checks are
// measured after that scan, on a quiet loop
void conn.subscribeAll(() => undefined);
for (let i = 0; i < 600 && conn.info().scan?.state !== 'done'; i++) await new Promise((ok) => setTimeout(ok, 500));
console.log('SCAN', conn.info().scan?.state);
const repo = brokerRepo(async (req) => conn.queryModel!(req));
const tag = (await repo.branch(BROKER_STATE))!;
const model = await loadModel(repo, tag);
const site = model.sites.length === 1 ? model.sites[0]!.name : 'werk1';
console.log('MODEL', model.tag.name, 'site', site, 'instances', model.sites.find((x) => x.name === site)?.instances.length);
const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
s.setModel(model, site);
const ctx = createUnsContext(s, { branch: model.tag.name, commit: model.tag.commit.slice(0, 7), standard: '' }, { record: (req) => conn.queryRecord!(req) });
const wr = await timed('work record', () => ctx.workRecord!({ spec: 'breakdown', anchor: { type: 'Machine', id: machine } }));
const rec = wr.result;
if (rec === undefined) { console.log('NO RECORD', JSON.stringify(wr.unknown).slice(0, 300)); process.exit(2); }
const entries = rec['entries'] as { informationObjectType?: string; object?: { id?: string } }[];
const types = new Map<string, number>(); for (const e of entries) types.set(e.informationObjectType ?? '?', (types.get(e.informationObjectType ?? '?') ?? 0) + 1);
console.log('RECORD entries', entries.length, JSON.stringify([...types]));
// an answer as the plant lane writes one: the machine, its last order and confirmations, a few IDs
const ids = entries.slice(0, 30).map((e) => e.object?.id ?? '').filter(Boolean);
const text = `rockwell-01 stopped (IDLE). Last confirmations: ${ids.join(', ')}. Machine RK-01 / sgm-001 / cnc-03 compared; 1,971 good parts, 12 scrap.`;
// as startRun does: the context's elementOf (resolve_name's element_id)
const machineOf = (raw: string) => ctx.elementOf(raw);
const anchorEl = machineOf(machine);
const exists = async (id: string): Promise<boolean | 'anchor'> => { const el = machineOf(id); return el !== undefined ? (el === anchorEl ? 'anchor' : true) : false; };
await timed('claimCheck', () => claimCheck(text, rec, exists));
const fc = await timed('factCheck', () => factCheck(text, rec, machineOf));
console.log('FACTS', JSON.stringify(fc).slice(0, 400));
// the check runs once per lane: the second answer
await timed('factCheck (second lane)', () => factCheck(text, rec, machineOf));
await conn.close();
process.exit(0);
