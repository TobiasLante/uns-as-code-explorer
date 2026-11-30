// The tablet page (0.2.12): the desktop renderer as it is (built by apps/desktop/build.mjs), plus bridge.js — the handlers for the
// WebView, with the Node parts replaced by the shims in src/shim. Output: dist/ (Capacitor's webDir).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const desktop = resolve('../desktop');
execFileSync(process.execPath, ['build.mjs'], { cwd: desktop, stdio: 'inherit' });

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
// the renderer without the line that points to its source map — no map goes into the APK (security audit 0.2.14, finding 19)
writeFileSync('dist/renderer.js', readFileSync(`${desktop}/dist/renderer.js`, 'utf8').replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n'));
for (const f of ['style.css', 'icon.png', 'icon.svg']) copyFileSync(`${desktop}/dist/${f}`, `dist/${f}`);
cpSync(`${desktop}/dist/fonts`, 'dist/fonts', { recursive: true });

// the page: the handlers run in it, so it may connect out — brokers over wss:// only (security audit 0.2.14, finding 16: no ws://, it
// would carry the access key in clear text), the model git over https; the desktop's CSP otherwise as it is, its connect-src (if it
// has one) replaced by the tablet's. No page zoom — two fingers zoom the map; bridge.js before renderer.js
const CONNECT = "connect-src 'self' https: wss:";
const CSP = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/;
const page = readFileSync(`${desktop}/dist/index.html`, 'utf8');
const policy = page.match(CSP)?.[2].split(';').map((d) => d.trim()).filter((d) => d !== '' && !/^connect-src\b/.test(d));
if (!policy || !policy.some((d) => /^default-src\b/.test(d))) throw new Error('index.html of the desktop changed: no CSP with default-src to extend');
policy.splice(policy.findIndex((d) => /^default-src\b/.test(d)) + 1, 0, CONNECT);
const html = page
  .replace(CSP, (_m, a, _p, b) => `${a}${policy.join('; ')}${b}`)
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">')
  .replace('<script src="renderer.js"></script>', '<script src="bridge.js"></script>\n  <script src="renderer.js"></script>');
if (!html.includes('<script src="bridge.js">') || !html.includes(CONNECT)) throw new Error('index.html of the desktop changed: bridge/CSP not placed');
writeFileSync('dist/index.html', html);

const shim = (f) => resolve('src/shim', f);
const swap = {
  'node:fs': shim('fs.ts'), fs: shim('fs.ts'), 'node:fs/promises': shim('fs-promises.ts'), 'node:os': shim('os.ts'), os: shim('os.ts'), 'node:net': shim('net.ts'), 'node:tls': shim('tls.ts'),
  'node:path': require.resolve('path-browserify'), path: require.resolve('path-browserify'),
  '@nats-io/transport-node': shim('nats-tcp.ts'), './compare-run.ts': shim('compare-run.ts'), 'isomorphic-git/http/node': shim('git-http.ts'), '@uns-explorer/connector-kafka': shim('kafka.ts'), '@uns-explorer/decoder-avro': shim('avro.ts'), crypto: shim('empty.ts'), util: shim('empty.ts'),
};
const version = JSON.parse(readFileSync(`${desktop}/package.json`, 'utf8')).version;
await build({
  // no source map: dist/ is what Capacitor copies into the APK (security audit 0.2.14, finding 19)
  entryPoints: ['src/bridge.ts'], outfile: 'dist/bridge.js', bundle: true, platform: 'browser', format: 'iife', sourcemap: false, logLevel: 'warning',
  target: 'chrome110', conditions: ['browser'], inject: [shim('globals.ts')],
  define: { __APP_VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  plugins: [{ name: 'tablet-shims', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (swap[a.path] ? { path: swap[a.path] } : undefined)); } }],
});
console.log(`tablet page ${version} → dist/`);
