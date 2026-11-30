// Bundles the main process, the preload script and the renderer with esbuild into dist/.
import { labelOf, buildTag } from './version-label.mjs';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { deflateRawSync } from 'node:zlib';

// 0.2.22 (21.11.2026, root cause of the flaky suite: 19 test files run this build at the same time, and the old build deleted dist/claude
// and wrote every file in place while other tests read them): every file is written to a temporary name and renamed over the old one —
// a reader sees the old or the new file, never a half or a missing one — and a file whose bytes did not change is not touched at all.
const written = new Set();
function publish(path, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  // 0.2.23-rc1 (owner 24.11.2026 on the Windows setup: "dist\claude\unsac-context\SKILL.md not found in app.asar"): kept in the
  // platform's own form — on Windows the clean-up below lists "dist\claude\…" and dropped every file published as "dist/claude/…"
  written.add(normalize(path));
  if (existsSync(path) && readFileSync(path).equals(buf)) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, buf);
  renameSync(tmp, path);
}
/** the files below a folder, relative paths */
function files(root, filter = () => true) {
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (!filter(p)) continue; if (e.isDirectory()) walk(p); else out.push(relative(root, p)); } };
  if (existsSync(root)) walk(root);
  return out;
}

mkdirSync('dist', { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'warning', write: false };
const bundle = async (o) => { for (const f of (await build({ ...common, ...o })).outputFiles) publish(relative(process.cwd(), f.path), Buffer.from(f.contents)); };
await bundle({ entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', external: ['electron'] });
await bundle({ entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] });
// the version in the head is the one of package.json — every delivery counts it up
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const label = labelOf(version, buildTag());   // 0.2.23-rc1: the head shows the release candidate (version-label.mjs)
await bundle({ entryPoints: ['src/renderer/renderer.ts'], outfile: 'dist/renderer.js', platform: 'browser', format: 'iife', define: { __APP_VERSION__: JSON.stringify(version), __APP_LABEL__: JSON.stringify(label), __CHANGELOG__: JSON.stringify(readFileSync('../../public/CHANGELOG.md', 'utf8')) } });   // 0.2.0 N1: the changes travel with the app
publish('dist/index.html', readFileSync('src/renderer/index.html'));
publish('dist/style.css', readFileSync('src/renderer/style.css'));
publish('dist/icon.png', readFileSync('icon/icon.png'));
publish('dist/icon.svg', readFileSync('icon/icon.svg'));
// the fonts travel with the app (OFL): it runs without internet
for (const f of readdirSync('src/renderer/fonts')) publish(`dist/fonts/${f}`, readFileSync(`src/renderer/fonts/${f}`));
// 0.2.19 rc4 (owner 18.11.2026 on Windows: "claude" not found — "dann passt die Anleitung nicht"): the app carries what Claude needs, the tab
// "MCP / Claude" saves it on request — the Claude Desktop extension (apps/claude-desktop) and the skill (skills/unsac-context: SKILL.md and
// references/*.md only, never its oracle or evals)
publish('dist/claude/uns-explorer.mcpb', zip([
  ['manifest.json', readFileSync('../claude-desktop/manifest.json')],
  ['server/index.js', readFileSync('../claude-desktop/server/index.js')],
]));
const skill = '../../skills/unsac-context';
// 0.2.21 (owner 18.11.2026: "du must die claude for manufacturing plug-ins verwenden"): Anthropic's plugin, vendored unmodified
// (vendor/claude-for-manufacturing, Apache-2.0) — Compare loads it in both sessions
const vendor = '../../vendor/claude-for-manufacturing';
for (const f of files(vendor, (p) => !p.endsWith('VENDORED.md'))) publish(join('dist/claude/claude-for-manufacturing', f), readFileSync(join(vendor, f)));
// 0.2.21: no recorded run travels with the app (owner 18.11.2026: "ich will claude code im desktop und kein video")
// 0.2.21: Compare puts the skill into its plant session's folder — the files as they are (SKILL.md and references/*.md)
const refs = readdirSync(`${skill}/references`).filter((f) => f.endsWith('.md')).sort();
publish('dist/claude/unsac-context/SKILL.md', readFileSync(`${skill}/SKILL.md`));
for (const f of refs) publish(`dist/claude/unsac-context/references/${f}`, readFileSync(`${skill}/references/${f}`));
publish('dist/claude/unsac-context.zip', zip([
  ['unsac-context/SKILL.md', readFileSync(`${skill}/SKILL.md`)],
  ...refs.map((f) => [`unsac-context/references/${f}`, readFileSync(`${skill}/references/${f}`)]),
]));
// 0.2.21: dist/claude holds exactly what this build made — a file dropped from the app must not stay behind and travel into a package
// (another build's temporary file is left alone: it is renamed away a moment later)
for (const f of files('dist/claude')) { const p = join('dist/claude', f); if (!written.has(p) && !/\.tmp-\d+$/.test(p)) rmSync(p, { force: true }); }
const pruneEmpty = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) pruneEmpty(join(d, e.name)); if (d !== 'dist/claude' && readdirSync(d).length === 0) try { rmdirSync(d); } catch { /* another build wrote into it meanwhile */ } };
pruneEmpty('dist/claude');

/** a zip file (deflate, fixed date 1980-01-01 so a build gives the same bytes) of [name, content] */
function zip(entries) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const local = [], central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name, 'utf8'), packed = deflateRawSync(data, { level: 9 }), crc = crc32(data);
    const head = (sig, size) => { const h = Buffer.alloc(size); h.writeUInt32LE(sig, 0); return h; };
    const l = head(0x04034b50, 30);
    l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(8, 8); l.writeUInt16LE(0, 10); l.writeUInt16LE(0x21, 12);
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26); l.writeUInt16LE(0, 28);
    const c = head(0x02014b50, 46);
    c.writeUInt16LE(0x0314, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(offset, 42);
    local.push(l, n, packed); central.push(c, n);
    offset += l.length + n.length + packed.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}
