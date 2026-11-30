// UX-P16A review: a contract with malformed edges or nodes never breaks profileGraph — the well-formed ones still count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Model } from '@uns-explorer/model-git';
import { profileGraph } from '../src/index.ts';

test('malformed edges (no to, to not a list, null, a string, no from) and odd to entries are skipped', () => {
  const m: Model = {
    tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
    contract: { path: 'c', json: { nodes: { A: { profile: 'P-A' }, B: { profile: 'P-B' }, C: 'x' }, edges: [
      { type: 'NO_TO', from: 'A' }, { type: 'TO_STR', from: 'A', to: 'B' }, null, 'edge', { type: 'NO_FROM', to: ['A'] },
      { type: 'OK', from: 'A', to: ['B', 7, null] }, { from: 'B', to: ['A'] },
    ] } },
    profiles: [{ path: 'a', profileId: 'P-A', json: { profileId: 'P-A' }, properties: [], constraints: [] }],
    sites: [], payloads: [], problems: [],
  };
  assert.deepEqual(profileGraph(m, 's', 'P-A')!.neighbors, [
    { kind: 'contract-out', label: 'B', relation: 'OK', profileId: 'P-B' },
    { kind: 'contract-in', label: 'B', relation: '', profileId: 'P-B' },
  ]);
});
