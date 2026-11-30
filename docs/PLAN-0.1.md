# UNS-as-Code Explorer 0.1 — plan (draft for the owner, 22.10.2026)

Source: FLOWS-0.1.md (canvas v10, https://claude.ai/artifact/J28qmFdHMfB61d49wEc4qY) + ARCHITECTURE.md. Version 0.1.0.
Way of working (as in UNSaC): per packet the ORACLE first (tests, red), then the code until green; the oracle is written by the orchestrator,
the logic is coded by the worker (Qwen on .120, `qwen-coding`); the orchestrator checks the branch tip itself before the merge.

## Frame
- Repo: `/opt/uns-as-code-explorer`, remote GitHub `TobiasLante/unsac-reader` (PRIVATE, created by the owner 22.10.); public only when the owner releases it.
- TypeScript monorepo, npm workspaces, `node --test` via tsx; Electron + electron-builder only in `apps/desktop`.
- Test data = REAL, never invented, in the repo (owner 22.10.): `fixtures/model/osf-schemas.bundle` (the model git, all 92 tags) and
  `fixtures/hub/werk1-20261022T0634Z` (before the edge hotfix) and `werk1-20261022T1123Z` (after it: telemetry + all 18 IT sources) — read only. See fixtures/README.md. Before a fixture is committed: scan for
  customer names and secrets. Oracles assert what the RECORDING holds — the canvas instants (21.10. ~19:30) are not in it.
- Brokers for connector tests: local containers (nats with JetStream, mosquitto, redpanda) started by the test; the test publishes, the connector only reads.

## Packets (12) — order, dependencies, oracle

| # | Packet | Flow | Depends on | Oracle (red before code) | Who |
|---|---|---|---|---|---|
| P0 ✅ | Scaffold: workspaces, tsconfig, test runner, LICENSE Apache-2.0, README, typecheck | — | — | `test/scaffold.test.ts`: 16 packages, each with a test, Apache-2.0, no publish in connector-api | me |
| P1 ✅ | Fixtures: model git bundle (92 tags) + hub recordings before (1 149 msgs) / after the hotfix (7 909 msgs) + `tools/record` | all | P0 | `test/fixtures.test.ts`: tags + commits, every message in its stream's filter, no secrets / edge keys / names | me |
| P2 | `core` + `decoder-api` + `decoder-json`: topic tree, counts, rates, `×N` collapse, last N messages | E1 | P0 | tree from the recording = expected subjects / counts; non-JSON → ◆ not a crash | Qwen |
| P3 | `connector-api` + `connector-nats` (JetStream stream per subject) | E1 | P2 | against local nats: subscribe `>`, stream name per message, auth / TLS errors say why, no publish in the API | Qwen |
| P4 | `connector-mqtt` + `connector-kafka` | E1 | P3 | same oracle as P3 against mosquitto / redpanda (QoS, retained, key, compacted as hints) | Qwen |
| P5 | `classify` + `isa95-path` + `quality` (+ naming lint) | E1+ 1,2,3,5 | P2 | recording: classes with reason (NATS = stream from streams.json; MQTT "probably"), levels + pattern breaks, stale / type change / drift / not JSON, camel + snake finding on sgm-004 | Qwen |
| P6 | `model-git`: tags, read files at a tag (isomorphic-git), local folder + URL | E2 | P1 | fixture repo: 92 tags listed, newest = `unsac/10.3.0`; broken file → error names the file | Qwen |
| P7 | `model-match`: reverse the patterns, plant tree, "not in the model", "no data", payload schema check, rules + band origin + state per attribute | E2 | P5, P6 | recording × bundle at `unsac/10.3.0`: 1 of 12 machines, 1 of 18 sources, zz_probe_0520 not in the model (if in the recording), rules per attribute with the states the recording holds | Qwen |
| P8 | `records` + `relations` (E3a): record index by key, chain walk, ✓ / ✕ / field, chain table, timeline, order lists (running / finished / filters) | E3a | P7 | recording 1123Z: the four recorded orders (e.g. CO-2026-10-13-173246-6985) with every card the records reach, ✓ / ✕ as the keys resolve, and the orders without workorder say so | Qwen |
| P9 | `decisions` (E3b): DeviationResult → rule at its release tag, band origin, inputs at that instant, receipt, both releaseVersion forms | E3b | P7 | a recorded recipe_cycle_time_band decision (5 in the recording) → steps 1–5; release tag and receipt commit resolved in the bundle | Qwen |
| P10 | `gaps` (E4): the 10 gap kinds with evidence, closed gaps | E4 | P8, P9 | bundle + recording: the gaps this moment holds (17 of 18 sources silent, 11 of 12 machines silent, telemetry 0, …) | Qwen |
| P11 | `apps/desktop`: Electron shell, saved connections, keychain (safeStorage), views Connect · Topics · Semantic · Follow · Gaps, light theme | E1–E4 | P3–P10 | UI oracle: app starts on the recording (replay connector), each view rendered + screenshot compared with canvas v10 by eye; no publish anywhere | me + Qwen |
| P12 | Delivery: electron-builder (Win / macOS / Linux), about box, no phone-home | E5 | P11 | installers build; network check: no connection other than broker + git | me |

Parallel lanes once P2 is in: **A** connectors (P3 → P4) · **B** E1+ logic (P5) · **C** model (P6 → P7 → P8 / P9 → P10). P11 starts with the
views whose packages are green (Connect + Topics after P3 + P5).

## Acceptance 0.1
- Against the live hub of .99, read only, with the model git at the newest tag: every view shows what canvas v10 shows for the same moment
  (values differ by time, structure and gaps must match), and nothing is published.
- Precondition outside this repo (UNSaC 0.6.7 basin, not ours to fix here): ALL-PROPS (telemetry on the hub) and the werk1 IT sources
  rolled out. Without them the app is still correct — it then shows those as gaps (E4 #1, #2), and E3a ends after the customer order.

## Assessment
- Biggest packets: P7 (pattern reversal + rules) and P8 (key resolution over many sources). Highest risk: P11 (Electron + UI in one go) —
  so the logic packages come first and the UI only wires them.
- No UNSaC code is copied: the app reads only the published model files.

## Status 22.10.2026 evening
All logic packets merged (Qwen, own harness, oracle first): P2 tree, P2J JSON, P3 NATS, P4A MQTT, P4B Kafka, P5A classify, P5C quality,
P5D naming, P6A/B model git + load, P7A/B/C patterns, resolution, rules, P8A/B records + links, P9 decisions, P10A/B gaps, P11A session,
P11B/C/D view models, FIX1 (IT source), FIX2 (unsac.* platform subjects). The app (apps/desktop): Connect + model, Topics, Semantic,
Follow (work order, decision), Gaps; packed for Linux (dir, AppImage) and Windows (zip); running on the .99 desktop.
Not in 0.1 yet: saved connections with passwords in the OS keychain; a model from a git URL (only a local clone); an installer
(.deb / NSIS) and signing; ISA-95 levels without a model (deferred to 0.2 by the owner).

## Owner decisions 22.10. (evening)
- ISA-95 levels in the topic path WITHOUT a model (E1+ 2): deferred to 0.2 — without a model it would be guessing.
- The simulator customer names in the fixtures stay (no anonymisation).
- UNSaC platform subjects (unsac.receipt.*, unsac.feedback.*) are not "topics the model does not know".

## Open
- Push to `TobiasLante/unsac-reader`: the gh token (fine-grained) has no access to the new repo yet — the owner adds it to the token.
- P2–P10 are Qwen packets: they start when Qwen on .120 is free (owner 22.10.).
