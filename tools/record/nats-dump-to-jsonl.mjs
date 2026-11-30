#!/usr/bin/env node
// Turn nats-box `sub --dump` folders into one JSONL fixture, one message per line, ordered by stream time:
// { stream, seq, time, subject, headers, data, encoding }. The stream, its sequence and the time come from the
// JetStream ack subject ($JS.ACK.<stream>.<consumer>.<delivered>.<sseq>.<cseq>.<ts-ns>.<pending>).
// A message seen twice (last-per-subject and a window) is kept once.
// BUSINESS can be too large for a fixture: with --business-keys only business.* messages whose payload contains one of
// the keys (one per line, e.g. order numbers) are kept, plus every message of a source named with --business-all.
//   node nats-dump-to-jsonl.mjs [--exclude <subject-prefix>]... [--business-keys <file>] [--business-all <sourceId>]...
//     <dump-dir>... > recording.jsonl
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const exclude = [];
const dirs = [];
const businessAll = new Set();
let businessKeys = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--exclude') exclude.push(args[++i]);
  else if (args[i] === '--business-all') businessAll.add(args[++i]);
  else if (args[i] === '--business-keys') {
    businessKeys = readFileSync(args[++i], 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  } else dirs.push(args[i]);
}

// business.{enterprise}.{sourceId}.{entity}.{eventType}.{id}
function keepBusiness(subject, text) {
  if (!businessKeys || !subject.startsWith('business.')) return true;
  if (businessAll.has(subject.split('.')[2])) return true;
  return businessKeys.some((k) => text.includes(k));
}

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : f.endsWith('.json') ? [p] : [];
  });
}

function ackInfo(reply) {
  const t = (reply ?? '').split('.');
  if (t[0] !== '$JS' || t[1] !== 'ACK' || t.length < 9) return null;
  const n = t.length;
  const ns = BigInt(t[n - 2]);
  return { stream: t[n - 7], seq: Number(t[n - 4]), time: new Date(Number(ns / 1000000n)).toISOString(), ns };
}

const seen = new Map();
for (const f of dirs.flatMap(files)) {
  const m = JSON.parse(readFileSync(f, 'utf8'));
  if (exclude.some((p) => m.Subject.startsWith(p))) continue;
  const ack = ackInfo(m.Reply);
  if (!ack) throw new Error(`${f}: not a JetStream delivery (${m.Reply})`);
  const key = `${ack.stream}/${ack.seq}`;
  if (seen.has(key)) continue;
  const raw = Buffer.from(m.Data ?? '', 'base64');
  const text = raw.toString('utf8');
  const utf8 = Buffer.from(text, 'utf8').equals(raw);
  if (!keepBusiness(m.Subject, text)) continue;
  seen.set(key, {
    ns: ack.ns,
    rec: {
      stream: ack.stream, seq: ack.seq, time: ack.time, subject: m.Subject, headers: m.Header ?? {},
      data: utf8 ? text : raw.toString('base64'), encoding: utf8 ? 'utf8' : 'base64',
    },
  });
}
const out = [...seen.values()].sort((a, b) => (a.ns < b.ns ? -1 : a.ns > b.ns ? 1 : a.rec.seq - b.rec.seq));
for (const { rec } of out) process.stdout.write(JSON.stringify(rec) + '\n');
process.stderr.write(`${out.length} messages\n`);
