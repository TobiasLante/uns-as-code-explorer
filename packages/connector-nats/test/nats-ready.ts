import { spawnSync } from 'node:child_process';

const READY = /Server is ready/;
const PAUSE_MS = 100;
/** waits until the NATS server of a container says that it takes connections; throws with its log when it does not in time.
 *  The server writes its log to stderr: a wait that reads stdout alone never sees the line and is a fixed pause, too long on a quick host
 *  and no proof of readiness on a slow one. */
export async function natsReady(id: string, limitMs = 60_000): Promise<void> {
  const until = Date.now() + limitMs;
  for (;;) {
    const r = spawnSync('docker', ['logs', id], { encoding: 'utf8' });
    const log = `${r.stdout}${r.stderr}`;
    if (READY.test(log)) return;
    if (Date.now() > until) throw new Error(`the NATS server in ${id} is not ready after ${limitMs} ms:\n${log.slice(-2000)}`);
    await new Promise((ok) => setTimeout(ok, PAUSE_MS));
  }
}
