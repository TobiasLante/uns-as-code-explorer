// Finding 13 oracle (security audit 0.2.14), the static part: index.html carries one CSP that allows exactly what the page needs (no
// inline code), and builder-config.mjs flips the Electron fuses when electron-builder packs (package.mjs uses it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

test('index.html: one CSP — default none, exactly what the page needs, no inline code', () => {
  const html = readFileSync(join(import.meta.dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)];
  assert.equal(metas.length, 1);
  const csp = Object.fromEntries(metas[0]![1]!.split(';').map((d) => d.trim()).filter((d) => d !== '').map((d) => { const [k, ...v] = d.split(/\s+/); return [k!, v.join(' ')]; }));
  assert.deepEqual(csp, {
    'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'font-src': "'self'", 'img-src': "'self' data:",
    'base-uri': "'none'", 'form-action': "'none'", 'object-src': "'none'", 'frame-src': "'none'",
  });
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link') && html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'the CSP comes before any resource');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'no inline script');
  assert.doesNotMatch(html, /\sstyle="|<style[\s>]|\son[a-z]+="/i, 'no inline style or handler');
});

test('builder-config.mjs: the Electron fuses (runAsNode off, NODE_OPTIONS off, --inspect off, only the asar, asar integrity, no extra file:// privileges, cookie encryption)', async () => {
  const cfg = await import(pathToFileURL(join(import.meta.dirname, '..', 'builder-config.mjs')).href) as { FUSES: Record<string, boolean>; builderConfig: (o: { here: string; linux: boolean; electronVersion: string }) => Record<string, unknown> };
  const want = {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true,
    enableEmbeddedAsarIntegrityValidation: true, grantFileProtocolExtraPrivileges: false, enableCookieEncryption: true,
  };
  assert.deepEqual(cfg.FUSES, want);
  for (const linux of [true, false]) {
    const c = cfg.builderConfig({ here: '/x/apps/desktop', linux, electronVersion: '45.3.1' });
    assert.deepEqual(c['electronFuses'], want);
    assert.equal(c['asar'], true);
    assert.equal(c['electronVersion'], '45.3.1');
  }
  // the names are electron-builder 26's (a typo would be ignored silently)
  const dts = readFileSync(join(createRequire(import.meta.url).resolve('app-builder-lib/package.json'), '..', 'out', 'configuration.d.ts'), 'utf8');
  const fuseOptions = /export interface FuseOptionsV1 \{([\s\S]*?)\n\}/.exec(dts)?.[1] ?? '';
  for (const k of Object.keys(want)) assert.match(fuseOptions, new RegExp(`\\b${k}\\?: boolean`), k);
  assert.match(readFileSync(join(import.meta.dirname, '..', 'package.mjs'), 'utf8'), /builderConfig\(/, 'package.mjs packs with it');
});
