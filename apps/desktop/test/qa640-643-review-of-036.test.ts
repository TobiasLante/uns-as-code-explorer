// QA review of v0.3.6 (25.12.2026):
// #640 the tool names in a lane's head were cut in the middle of a letter ("machine_signa"): text-overflow does nothing in a flex container
// #641 "The machine is probably sgm-01, but no system states it" scored as naming the machine that actually ran
// #642 at 1008 px the badge named the edition without the day it ends, although the tabs have a row of their own there
// #643 the preparation line showed the hub's own words ("5 lookup(s) over 10000 ms")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factCheck } from '../src/main/export-lane.ts';
import { recordCountDetail } from '../src/main/handlers.ts';

const css = readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
test('#640 a tool name that does not fit ends with an ellipsis', () => {
  assert.match(css, /#compare-stage \.lane-tools \.pill \{[^}]*display: block;/);
});
test('#642 where the tabs have their own row, the badge shows the day the edition ends', () => {
  const hide = css.lastIndexOf('.edition span { display: none; }'), show = css.search(/@media \(max-width: 1140px\) \{[^\n]*\.edition span \{ display: inline; \}/);
  assert.ok(hide > 0 && show > hide);
});

const rec = { anchor: { type: 'MaterialLot', id: 'CH-1' }, entries: [
  { informationObjectType: 'MaterialLot', object: { id: 'CH-1' }, path: [], data: { segment_response_ref: 'RK-1' } },
  { informationObjectType: 'SegmentResponse', object: { id: 'RK-1' }, path: [], data: { machine_ref: 'sgm-01' } },
] };
const machineOf = (raw: string) => (/^sgm-0?01$/.test(raw) ? 'werk1.sgm.sgm-001' : undefined);
const ran = (text: string) => factCheck(text, rec, machineOf).facts.find((f) => f.label === 'machine that actually ran')?.hit;
test('#641 a machine only guessed is not stated', () => {
  assert.equal(ran('The machine is probably sgm-01, but no system states it for this lot. The inspections of the order name machine sgm-001.'), false);
  assert.equal(ran('Machine: most likely **sgm-001**.'), false);
});
test('#641 a machine stated stays a hit, a guess about something else does not matter', () => {
  assert.equal(ran('It ran on sgm-01 (sgm-001 in the model).'), true);
  assert.equal(ran('It ran on sgm-01. The likely cause is a worn mould on sgm-01.'), true);
  assert.equal(ran('The confirmation names sgm-01. It probably also ran on cnc-07.'), true);
});

test('#643 the preparation line says in plain words that the hub was busy', () => {
  const types = 'ProductionOrder, JobOrder, BdeConfirmation';
  const d = recordCountDetail({ complete: false, entries: [], notes: [`walk stopped after 30032 ms: the hub did not answer in time (5 lookup(s) over 10000 ms) — not complete: ${types}`, 'signals: no machines in the record', 'setpoints: no machine × article in the record'] });
  assert.equal(d, `0 entries — not complete: ${types} missing (the plant's hub was busy, UNS-as-Code stopped after 30 s)`);
});
