// Publish a hub recording into a local NATS (streams from streams.json first), spread over the given seconds, then keep
// re-publishing the telemetry so rates stay alive. Test tool only — the Explorer itself never publishes.
//   node smoke/replay.mjs <nats-url> <recording dir> [seconds]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'nats';
const [url, dir, secs = '3'] = process.argv.slice(2);
const nc = await connect({ servers: url });
const jsm = await nc.jetstreamManager();
for (const s of JSON.parse(readFileSync(join(dir, 'streams.json'), 'utf8')).streams) await jsm.streams.add({ name: s.name, subjects: s.subjects }).catch(() => {});
const recs = readFileSync(join(dir, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const gap = (Number(secs) * 1000) / recs.length;
for (const r of recs) { nc.publish(r.subject, Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8')); if (gap >= 1) await new Promise((x) => setTimeout(x, gap)); }
await nc.flush();
const tel = recs.filter((r) => r.stream === 'FACTORY_TELEMETRY').slice(-200);
for (;;) { for (const r of tel) nc.publish(r.subject, Buffer.from(r.data, 'utf8')); await nc.flush(); await new Promise((x) => setTimeout(x, 1000)); }
