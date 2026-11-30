// Owner 26.11.2026 testing the PUBLIC 0.2.23-rc3 setup.exe: "27. November", no e-mail, "uns-as-code: is no readable git repository: no
// UNS-as-Code model on this broker". The setup had no activation (only the zip did): it fell back to an old demo key in the profile and to the
// last broker, which has no model. Every public download gets the demo:
//   A1 the Windows build takes explorer-defaults.json next to the exe when the build names one (EXPLORER_DEFAULTS) — the setup and the zip alike
//   A2 without it nothing is added (a private build stays without the activation)
//   A3 a broker without a UNS-as-Code model is said in plain words: what it needs and what works instead — never "no readable git repository"
// Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builderConfig } from '../builder-config.mjs';
import { createHandlers } from '../src/main/handlers.ts';

const here = join(import.meta.dirname, '..');
test('A1 the Windows build carries the named defaults file next to the exe', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'ux-def-')), 'explorer-defaults.json');
  writeFileSync(f, '{"activation":{"code":"X","endpoints":["https://keys.example/v1/activate"]}}');
  const c = builderConfig({ here, linux: false, electronVersion: '1', defaults: f }) as { win?: { extraFiles?: { from: string; to: string }[] } };
  assert.deepEqual(c.win?.extraFiles?.find((x) => x.to === 'explorer-defaults.json'), { from: f, to: 'explorer-defaults.json' });
});
test('A2 without a defaults file nothing is added', () => {
  const c = builderConfig({ here, linux: false, electronVersion: '1' }) as { win?: { extraFiles?: { to: string }[] } };
  assert.equal((c.win?.extraFiles ?? []).some((x) => x.to === 'explorer-defaults.json'), false);
});
test('A3 a broker without a model: plain words, no "git repository"', async () => {
  const p = mkdtempSync(join(tmpdir(), 'ux-nomodel-'));
  const fake = { connect: async () => ({ topics: () => [], close: async () => {}, info: () => ({}), queryModel: async () => ({ unavailable: 'no responder on unsac.query.model' }) }) };
  const h = createHandlers({ settingsFile: join(p, 's.json'), cacheDir: join(p, 'm'), connectorFor: () => fake } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;
  await h['connect']!({ kind: 'nats', url: 'nats://127.0.0.1:1' }).catch(() => undefined);
  const r = await h['openModel']!('uns-as-code:');
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.message, /git repository/);
  assert.match(r.message, /no UNS-as-Code model/i);
  assert.match(r.message, /0\.8\.1/);
  assert.match(r.message, /demo/i);
});
