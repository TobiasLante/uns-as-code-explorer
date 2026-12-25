// Smoke test: runs the real Electron main process against a broker whose company root CA is only in Chromium's store, not in Node's.
// It proves that the browser's verdict (net-route.ts useBrowserVerdict) lets Node connect, and that a different certificate for the same
// host stays refused. Prints:
//   before   the websocket before the browser saw the host: refused (Node's reason)
//   verify   Chromium's verdict for the host: net::OK
//   after    the websocket after: open
//   other    the same host name, another certificate (not the one Chromium validated): refused
// Run in a container with xvfb and certutil: smoke/corp-trust-electron.sh
import { app, net, session } from 'electron';
import { fingerprintOf, useBrowserVerdict } from '../src/main/net-route.ts';

const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
const ws = (label: string, url: string) => new Promise<void>((ok) => {
  const w = new WebSocket(url);
  const t = setTimeout(() => { out({ case: label, open: false, why: 'timeout' }); ok(); }, 10000);
  w.onopen = () => { clearTimeout(t); out({ case: label, open: true }); w.close(); ok(); };
  w.onerror = () => { clearTimeout(t); out({ case: label, open: false }); ok(); };
});
app.whenReady().then(async () => {
  const leaf = new Map<string, string>();
  session.defaultSession.setCertificateVerifyProc((req, done) => {
    if (req.verificationResult === 'net::OK') leaf.set(req.hostname, fingerprintOf(req.certificate.data));
    if (req.hostname.endsWith('corp-test')) out({ case: 'verify', host: req.hostname, result: req.verificationResult });
    done(-3);
  });
  useBrowserVerdict((h) => { const l = leaf.get(h); return l !== undefined ? { leaf: l } : undefined; });
  await ws('before', 'wss://broker.corp-test:8443/');
  const why = await fetch('https://broker.corp-test:8443/').then(() => 'ok', (e: { cause?: { code?: string } }) => e.cause?.code ?? 'error');
  out({ case: 'node-fetch-before', result: why });
  await net.fetch('https://broker.corp-test:8443/', { method: 'HEAD' }).catch(() => undefined);
  await ws('after', 'wss://broker.corp-test:8443/');
  await ws('other', 'wss://broker.corp-test:8444/');
  app.quit();
});
