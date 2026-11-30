// Packs the built app (dist/) with electron-builder. The bundles carry every package, so the packaged app has no node_modules:
// a staging folder gets dist/ and a package.json without dependencies.   node package.mjs [--linux] [--win]
import { Arch, build, Platform } from 'electron-builder';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builderConfig } from './builder-config.mjs';

const here = resolve('.');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const electronVersion = pkg.devDependencies.electron;
const stage = join(here, 'release', 'stage');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(here, 'dist'), join(stage, 'dist'), { recursive: true });
writeFileSync(join(stage, 'package.json'), JSON.stringify({
  name: 'uns-as-code-explorer', productName: 'UNS-as-Code Explorer', version: pkg.version, description: pkg.description,
  license: 'Apache-2.0', author: 'Tobias Lante', main: 'dist/main.cjs',
}, null, 2));
const args = process.argv.slice(2);
const targets = new Map();
// 0.2.0 I1 (owner 27.10.: no admin rights to install): Linux also as tar.gz (no FUSE, no root); Windows also as a per-user installer
if (args.includes('--linux') || args.length === 0) targets.set(Platform.LINUX, ['dir', 'AppImage', 'tar.gz']);
if (args.includes('--win')) targets.set(Platform.WINDOWS, ['zip']);
// the per-user installer needs wine on Linux: it is built on a Windows runner (.github/workflows/windows.yml) with --win-setup
if (args.includes('--win-setup')) targets.set(Platform.WINDOWS, ['zip', 'nsis']);
for (const [platform, target] of targets) {
  await build({
    projectDir: stage,
    targets: platform.createTarget(target, Arch.x64),
    // the configuration and the Electron fuses (finding 13): builder-config.mjs
    config: builderConfig({ here, linux: platform === Platform.LINUX, electronVersion, defaults: process.env['EXPLORER_DEFAULTS'] ? resolve(here, process.env['EXPLORER_DEFAULTS']) : undefined }),
  });
}
