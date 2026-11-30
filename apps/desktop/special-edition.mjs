// 0.2.21 (owner 18.11.2026: "special edition … sehr niederschwellig … wir verwenden den schlüssel bis 31.12. zum testen so lange wir keine
// schlüsselausgabe haben"): the Special Edition is the same app with an explorer-defaults.json next to it — EITHER the activation (a code
// and the issuing endpoints; the first start gets a personal key) OR, until the issuing runs, the shared demo key. The key or code is
// read from a file and written only into the packages; it is never printed, never committed, and the packages never go to GitHub.
//   node special-edition.mjs --key <file with the JWT>            → release/special/…-special-edition.{zip,tar.gz}
//   node special-edition.mjs --activation <code file> <endpoint>… → the same, with the activation
// It needs the normal packages first (npm run pack, node package.mjs --win).
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// 0.2.21: --suffix <name> names the packages (default special-edition; the activation test packages: activation-test)
const raw = process.argv.slice(2);
const si = raw.indexOf('--suffix');
const suffix = si >= 0 ? raw[si + 1] : 'special-edition';
const args = si >= 0 ? [...raw.slice(0, si), ...raw.slice(si + 2)] : raw;
if (!/^[a-z0-9-]+$/.test(suffix)) throw new Error('--suffix: lower-case letters, digits, dashes');
const firstLine = (f) => readFileSync(f, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
let defaults;
if (args[0] === '--key' && args[1]) {
  const key = firstLine(args[1]);
  if (key.split('.').length !== 3) throw new Error('--key: the file holds no JWT');
  defaults = { demoAccessKey: key };
} else if (args[0] === '--activation' && args[1] && args.length > 2) {
  const endpoints = args.slice(2);
  if (!endpoints.every((u) => /^https:\/\//.test(u))) throw new Error('--activation: endpoints over https only');
  defaults = { activation: { code: firstLine(args[1]), endpoints } };
} else {
  throw new Error('usage: node special-edition.mjs --key <file> | --activation <code file> <https endpoint>…');
}
const rel = resolve('release'), out = join(rel, 'special');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'ux-special-'));
try {
  const d = join(work, 'explorer-defaults.json');
  writeFileSync(d, JSON.stringify(defaults, null, 2) + '\n');
  chmodSync(d, 0o600);
  // Windows: the zip's files sit at its root (next to the .exe) — the defaults file joins them
  const win = join(rel, 'UNS-as-Code-Explorer-win-x64.zip');
  if (existsSync(win)) {
    const z = join(out, `UNS-as-Code-Explorer-win-x64-${suffix}.zip`);
    copyFileSync(win, z);
    execFileSync('zip', ['-q', '-j', z, d]);
    console.log(`→ ${z}`);
  }
  // Linux: the tar.gz holds one folder — the defaults file goes next to the executable in it
  const lin = join(rel, 'UNS-as-Code-Explorer-linux-x64.tar.gz');
  if (existsSync(lin)) {
    const x = join(work, 'x');
    mkdirSync(x);
    execFileSync('tar', ['xzf', lin, '-C', x]);
    copyFileSync(d, join(x, 'UNS-as-Code-Explorer-linux-x64', 'explorer-defaults.json'));
    const t = join(out, `UNS-as-Code-Explorer-linux-x64-${suffix}.tar.gz`);
    execFileSync('tar', ['czf', t, '-C', x, 'UNS-as-Code-Explorer-linux-x64']);
    console.log(`→ ${t}`);
  }
  for (const f of [`UNS-as-Code-Explorer-win-x64-${suffix}.zip`, `UNS-as-Code-Explorer-linux-x64-${suffix}.tar.gz`]) {
    const p = join(out, f);
    if (existsSync(p)) writeFileSync(p + '.sha256', execFileSync('sha256sum', [f], { cwd: out, encoding: 'utf8' }));
  }
} finally { rmSync(work, { recursive: true, force: true }); }
