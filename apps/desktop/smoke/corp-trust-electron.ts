// 0.3.1 update — the REAL path (owner 02.12.2026: "die echte zertifizierung im test anzurufen ist dir wohl nicht in den sinn gekommen"):
// the Electron main process itself (not ELECTRON_RUN_AS_NODE), a company root only in the browser's certificate store (Chromium: NSS on
// Linux; the owner's laptop: Windows store) and NOT in Node's, a broker's websocket over wss. Prints JSON lines:
//   before: Node's WebSocket fails (as on the owner's laptop: "connection closed")
//   after:  the browser trust bridge (net-route.ts createBrowserTrust + the session's verify proc, as main.ts wires it) → the WebSocket opens
// Run in a container with xvfb and certutil: see corp-trust-electron.sh
import { app, net, session } from 'electron';
import { createBrowserTrust } from '../src/main/net-route.ts';

const URL_WS = process.env['CORP_WS'] ?? 'wss://broker.corp-test:8443/';
const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
const ws = (label: string) => new Promise<void>((ok) => {
  const w = new WebSocket(URL_WS);
  const t = setTimeout(() => { out({ case: label, open: false, why: 'timeout' }); ok(); }, 10000);
  w.onopen = () => { clearTimeout(t); out({ case: label, open: true }); w.close(); ok(); };
  w.onerror = (e) => { clearTimeout(t); out({ case: label, open: false, why: String((e as { message?: string }).message ?? 'error') }); ok(); };
});
app.whenReady().then(async () => {
  const validated = new Map<string, string[]>();
  session.defaultSession.setCertificateVerifyProc((req, done) => {
    if (req.verificationResult === 'net::OK') { const chain: string[] = []; for (let c: Electron.Certificate | undefined = req.validatedCertificate; c !== undefined && chain.length < 10; c = c.issuerCert === c ? undefined : c.issuerCert) chain.push(c.data); validated.set(req.hostname, chain); }
    out({ case: 'chromium-verify', host: req.hostname, result: req.verificationResult });
    done(-3);
  });
  await ws('before');
  const trust = createBrowserTrust((u) => net.fetch(u, { method: 'HEAD' }), (h) => validated.get(h));
  out({ case: 'bridge', added: await trust(URL_WS) });
  await ws('after');
  app.quit();
});
