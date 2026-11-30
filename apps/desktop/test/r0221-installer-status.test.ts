// Desktop oracle 0.2.21 "the installer says what it does" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 (direct): "neben den balken den status text, was gerade gemacht wird" — the Windows setup.exe (NSIS, assisted) showed
// its progress bar with no text: electron-builder's install section switches the detail text off (SetDetailsPrint none).
//   I1 the NSIS configuration includes our script (nsis.include), and the file exists
//   I2 four steps, each a status text next to the bar, in the order the installer runs them: the install page opens (closing check and
//      the previous version), the app files are unpacked (the long step), shortcuts and uninstall entry, done — each "Step n of 4 · …"
//      via electron-builder's hooks: customPageAfterChangeDir (MUI show callback of the install page), customUnInstallCheck, customFiles_x64,
//      customInstall
//   I3 customUnInstallCheck replaces electron-builder's check of the old version's uninstaller: it keeps that check (a failed uninstall
//      stops the setup with $(uninstallFailed) and Quit) — the status text adds, it does not take away
//   I4 inside the install section the text is shown with SetDetailsPrint textonly and switched off again (none) — no detail list appears
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const here = join(import.meta.dirname, '..');
// oracle fix before green (opt-b3): the .mjs config is imported by URL like csp-fuses.test.ts (a static import had no types for tsc)
const { builderConfig } = await import(pathToFileURL(join(here, 'builder-config.mjs')).href) as { builderConfig: (o: { here: string; linux: boolean; electronVersion: string }) => unknown };
const cfg = builderConfig({ here, linux: false, electronVersion: '0' }) as { nsis: { include?: string } };
const script = (): string => readFileSync(cfg.nsis.include!, 'utf8');
const macro = (s: string, name: string): string => {
  const m = new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`).exec(s);
  assert.ok(m, `macro ${name}`);
  return m![1]!;
};

test('I1 the installer script is included', () => {
  assert.ok(typeof cfg.nsis.include === 'string' && existsSync(cfg.nsis.include), String(cfg.nsis.include));
});

test('I2 four steps, in order, each a status text', () => {
  const s = script();
  const steps = ['customPageAfterChangeDir', 'customUnInstallCheck', 'customFiles_x64', 'customInstall'].map((n, i) => {
    const body = n === 'customPageAfterChangeDir' ? s : macro(s, n);
    const t = new RegExp(`Step ${i + 1} of 4 · [^"\\n]{8,}`).exec(body);
    assert.ok(t, `${n}: Step ${i + 1} of 4`);
    return t![0];
  });
  assert.ok(/MUI_PAGE_CUSTOMFUNCTION_SHOW/.test(macro(s, 'customPageAfterChangeDir')), 'the install page shows step 1 when it opens');
  assert.equal(new Set(steps).size, 4);
});

test('I3 the old version check stays', () => {
  const b = macro(script(), 'customUnInstallCheck');
  assert.ok(/\$\(uninstallFailed\)/.test(b) && /\bQuit\b/.test(b) && /\$R0 != 0/.test(b), b);
});

test('I4 the text only, no detail list', () => {
  const s = script();
  for (const n of ['customUnInstallCheck', 'customFiles_x64', 'customInstall']) {
    const b = macro(s, n);
    assert.ok(/SetDetailsPrint textonly[\s\S]*DetailPrint[\s\S]*SetDetailsPrint none/.test(b), n);
  }
});
