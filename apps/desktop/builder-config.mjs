// The electron-builder configuration of the app — package.mjs packs with it, test/csp-fuses.test.ts reads it.
import { join } from 'node:path';

// Finding 13 (security audit 0.2.14): the Electron fuses, flipped in the packaged binary. Nobody can run it as plain Node
// (ELECTRON_RUN_AS_NODE), hand it NODE_OPTIONS or --inspect, or make it load code from outside app.asar; the asar is checked against
// the hash in the binary (macOS, Windows — Electron has no asar integrity on Linux); file:// pages get no privileges beyond a browser's;
// Chromium's cookie store is encrypted (the app keeps no cookies, so nothing is migrated).
export const FUSES = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  onlyLoadAppFromAsar: true,
  enableEmbeddedAsarIntegrityValidation: true,
  grantFileProtocolExtraPrivileges: false,
  enableCookieEncryption: true,
};

/** here: apps/desktop; linux: packing for Linux (the Electron of this checkout); electronVersion: the exact one of package.json */
export function builderConfig({ here, linux, electronVersion, defaults }) {
  return {
    appId: 'io.github.tobiaslante.uns-as-code-explorer', productName: 'UNS-as-Code Explorer', electronVersion,
    // 0.1.4 (owner 27.10.: one link that always downloads the newest version): file names without version and spaces, so
    // https://github.com/TobiasLante/uns-as-code-explorer/releases/latest/download/<name> stays the same from release to release
    artifactName: 'UNS-as-Code-Explorer-${os}-${arch}.${ext}',
    directories: { output: join(here, 'release') }, files: ['dist/**/*', '!dist/**/*.map', 'package.json'], asar: true, npmRebuild: false,
    electronFuses: { ...FUSES },
    // 0.2.21: our licence and notices next to the app on every platform, and the licence of the plugin Compare carries (vendored
    // Claude for Manufacturing, Apache-2.0 — it has no NOTICE file of its own; public/NOTICE names it)
    extraFiles: [
      { from: join(here, '..', '..', 'public', 'LICENSE'), to: 'LICENSE' },
      { from: join(here, '..', '..', 'public', 'NOTICE'), to: 'NOTICE' },
      { from: join(here, '..', '..', 'vendor', 'claude-for-manufacturing', 'LICENSE'), to: join('licenses', 'claude-for-manufacturing-LICENSE') },
    ],
    // the Electron of this checkout for Linux; Windows downloads its own
    ...(linux ? { electronDist: join(here, '..', '..', 'node_modules', 'electron', 'dist') } : {}),
    icon: join(here, 'icon', 'icon.png'),
    // the unpacked folder gets the icon and the script that adds it to the desktop's app list
    linux: { category: 'Development', executableName: 'uns-as-code-explorer',
      extraFiles: [{ from: join(here, 'icon', 'icon.png'), to: 'icon.png' }, { from: join(here, 'linux', 'install-desktop-entry.sh'), to: 'install-desktop-entry.sh' }] },
    // 0.1.4 (owner 27.10.: Windows showed the Electron atom, not our logo): electron-builder 26 edits the exe's resources with resedit (no wine):
    // our icon and the version info go into the exe — and the asar integrity hash; no certificate is configured, so nothing is signed
    // owner 26.11.2026 (the public setup.exe had no demo, no e-mail): a build that names a defaults file (EXPLORER_DEFAULTS — the activation)
    // carries it next to the exe, the setup as the zip
    win: { signAndEditExecutable: true, ...(defaults ? { extraFiles: [{ from: defaults, to: 'explorer-defaults.json' }] } : {}) },
    // per user: into %LOCALAPPDATA%\\Programs, start menu + desktop shortcut, uninstall in Windows settings — never a UAC prompt
    // 0.2.21 (owner 18.11.2026): a status text next to the progress bar, step by step — installer/installer.nsh
    nsis: { include: join(here, 'installer', 'installer.nsh'), oneClick: false, perMachine: false, allowElevation: false, allowToChangeInstallationDirectory: true, runAfterFinish: true, createDesktopShortcut: true, createStartMenuShortcut: true, artifactName: 'UNS-as-Code-Explorer-win-x64-setup.${ext}' },
  };
}
