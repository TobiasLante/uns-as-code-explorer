// A kept message's bytes used to be a view into the client's receive buffer, so each kept view held the
// whole buffer alive (hundreds of MB outside the heap with ~200 k records), which could block the computer.
//   P1 a message handed on by the live view holds exactly its own bytes (its buffer is no larger than the payload)
// Written before the fix; do not edit it to make it pass.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine']);
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('P1 a kept message holds only its own bytes', async () => {
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  const url = `nats://127.0.0.1:${port}`;
  const c = createNatsConnector();
  await c.connect({ url });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  const other = await connect({ servers: url });
  for (let i = 0; i < 50; i++) other.publish(`factory.werk1.sgm.m${i}.temp`, new TextEncoder().encode(`{"value":${i}}`));
  await other.flush(); await wait(500);
  await other.close(); await c.close();
  assert.ok(got.length >= 50);
  const loose = got.filter((m) => m.payload.buffer.byteLength > m.payload.byteLength);
  assert.equal(loose.length, 0, `${loose.length} of ${got.length} messages hold a larger buffer (e.g. ${loose[0]?.payload.buffer.byteLength} bytes for ${loose[0]?.payload.byteLength})`);
});
