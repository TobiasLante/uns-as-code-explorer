// QA #514: two connect calls that overlap (autoconnect and a click on Connect) must leave ONE open session; the one that lost is stopped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { createHandlers } from '../src/main/handlers.ts';

test('overlapping connects: the first session is stopped, not overwritten', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ux-qa514c-'));
  try {
    const opened: number[] = [], closed: number[] = [];
    const gates: (() => void)[] = [];
    let n = 0;
    const connectorFor = () => {
      const id = ++n;
      return { kind: 'nats', connect: () => new Promise<void>((r) => { opened.push(id); gates.push(r); }), async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [] }), async close() { closed.push(id); } } as Connector;
    };
    const h = createHandlers({ settingsFile: join(d, 'settings.json'), connectorFor } as never) as unknown as { connect(r: unknown): Promise<{ ok: boolean }>; status(): Promise<{ connected: boolean }> };
    const req = { kind: 'nats', url: 'nats://127.0.0.1:4222' };
    const a = h.connect(req), b = h.connect(req);
    while (gates.length < 2) await new Promise((r) => setTimeout(r, 5));
    gates[0]!(); gates[1]!();
    await Promise.all([a, b]);
    assert.deepEqual(opened.sort(), [1, 2]);
    assert.equal((await h.status()).connected, true);
    assert.deepEqual(closed, [1], 'the older connection is closed, the newer one stays open');
  } finally { rmSync(d, { recursive: true, force: true }); }
});
