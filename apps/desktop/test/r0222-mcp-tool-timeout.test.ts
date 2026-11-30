// opt-b3 24.11.2026, own runs on PROD: order_context and model_gaps "timed out" in the lanes — Claude Code gives an MCP tool 60 s by default,
// while UNSaC's work record walks up to 60 s (0.7.11 U2, 120 s on request). T1: each lane's Claude Code runs with MCP_TOOL_TIMEOUT above it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = await import('../src/main/compare-run.ts');
const dir = mkdtempSync(join(tmpdir(), 'r0222-tt-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('T1 the lanes give an MCP tool longer than UNSaC\'s longest walk (120 s)', async () => {
  const fake = join(dir, 'claude-env');
  writeFileSync(fake, `#!${process.execPath}
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: 'T=' + process.env.MCP_TOOL_TIMEOUT }) + '\\n'));
`);
  chmodSync(fake, 0o755);
  const lanes = { plain: mkdtempSync(join(dir, 'a-')), plant: mkdtempSync(join(dir, 'b-')) };
  const st = await run.startCompare({ claude: fake, question: 'q', check: [], lanes, spawn }).done;
  for (const l of ['plain', 'plant'] as const) {
    const t = Number(/T=(\d+)/.exec(st.lanes[l].text)?.[1]);
    assert.ok(t > 120_000, `${l}: ${st.lanes[l].text}`);
  }
});
