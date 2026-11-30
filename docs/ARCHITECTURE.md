# UNS-as-Code Explorer — architecture (owner 21.10.: modular, no monolith)

TypeScript monorepo (npm workspaces). Each package has ONE job, its own tests, a small public API (index.ts), and depends only
downwards. The Electron app is a thin shell that wires packages together.

```
packages/
  core/          types: Message, TopicNode, Connection; the live topic tree (insert, counts, rates) — no I/O
  connector-api/ the interface every broker connector implements: connect, subscribeAll, onMessage, close, info
  connector-mqtt/   mqtt.js            (implements connector-api)
  connector-nats/   nats.js (+ JetStream stream info)
  connector-kafka/  kafkajs
  decoder-api/   the interface every payload decoder implements: canDecode(msg), decode(msg) → value tree
  decoder-json/  JSON (0.1)            decoder-sparkplug/ (0.2)     decoder-avro/ (0.2)
  classify/      telemetry vs transactional + its reason (per connector hints + heuristics)
  quality/       stale, gaps, latency, type change, schema drift, naming lint (0.1); health score (later)
  isa95-path/    ISA-95 levels in the topic path, pattern breaks (0.1)
  model-git/     read a UNS-as-Code model git at a release tag (isomorphic-git): convention, routes, instances, sources, profiles, contract, payload schemas
  model-match/   topic ↔ model (reverse the subject patterns), drift lists, payload schema validation
  records/       index of the business records on the broker by source + key (last per subject), for lookups — no I/O
  relations/     E3a: follow a work order along contract.json relations, key ✓/✕, field references, chain + timeline
  decisions/     E3b: DeviationResult → rule at its release tag, band origin (recipe / settings), inputs at that instant, receipt
  ontology/      the model as a graph: a profile with its parent, children, contract relations, sources, instances; source → model mappings
  gaps/          E4: compare model and broker (silent sources / machines, broken keys, unknown subjects, …) — evidence per gap
  session/       one broker session: connector → tree → decode → classify → quality samples → model resolution → records (no UI)
  snapshot/      save / diff (later)
apps/
  desktop/       Electron main (connections, secrets in the OS keychain) + renderer UI (views: Connect, Topics, Semantic, Follow, Gaps)
```

Rules
- No package imports apps/. Connectors and decoders are plug-ins behind their API (a new broker / format = a new package, nothing else changes).
- Pure logic (core, classify, quality, isa95-path, model-match, records, relations, decisions, gaps) has no I/O and runs in node tests without Electron.
- One file = one concern; a file over ~300 lines is a signal to split.
- Read only: no connector exposes publish in 0.1.
- No telemetry, no phone-home; credentials only in the OS keychain.
