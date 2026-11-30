// On a shared broker the live subscription (">") also receives what is sent to other clients — consumer deliveries and requests on UNS
// subjects, all with a reply subject, hundreds a second while others read the history. If the session keeps each as a topic, the topic
// count and memory grow without bound. A UNS publish carries no reply subject, so the reply subject tells the two apart.
//   L1 the live view takes a message without a reply subject
//   L2 a message with a reply subject (a delivery or a request meant for another client) is never taken into the live view
// Written BEFORE the code; never edit it to make it pass.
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

test('L1/L2 the live view takes UNS publishes, never what is sent to another client', async () => {
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  const url = `nats://127.0.0.1:${port}`;
  const c = createNatsConnector();
  await c.connect({ url });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  const other = await connect({ servers: url });
  other.publish('factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.temp', new TextEncoder().encode('{"value":1}'));
  other.publish('business.factory.werk1.erp.BdeConfirmation.C-1', new TextEncoder().encode('{"id":"C-1"}'), { reply: '_R_.abc.def' });
  other.publish('business.factory.werk1.erp.BdeConfirmation.C-2', new TextEncoder().encode('{"id":"C-2"}'), { reply: '_INBOX.xyz.1' });
  await other.flush();
  await wait(500);
  await other.close(); await c.close();
  const topics = got.map((m) => m.topic);
  assert.ok(topics.includes('factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.temp'), 'L1 the publish is taken');
  assert.ok(!topics.some((t) => t.startsWith('business.')), `L2 nothing with a reply subject: ${topics.join(', ')}`);
});
