# UNS-as-Code Explorer 0.1 — the flows before any UI (owner 21.10.2026, brought to canvas v10 on 22.10.2026)


CANVAS v10 (owner, 22.10.): https://claude.ai/artifact/J28qmFdHMfB61d49wEc4qY — 6 boards: E1 Connect · E1 Topics (broker only) ·
E2 Semantic · E3a Follow a work order · E3b Follow a decision · E4 Gaps. All boards LIGHT theme, all values REAL (see "Data rule").
Owner 21.10.: a separate project (not UNSaC), open source later (private repo first, Apache-2.0), desktop app as simple as MQTT Explorer,
TypeScript + Electron. Reads ONLY a broker (MQTT, NATS, Kafka) and, optionally, a UNS-as-Code model git. Order: flow → canvas → owner →
oracles → code. Each step: what the PERSON does, what the APP does, what it CHECKS.

## Data rule (owner 21.10.) — applies to every view
- Every name, count and value comes from the model git (at the tag read) or from the broker. Nothing is typed in, configured or invented.
- The app never calls UNSaC and contains no UNSaC compiler code: it reverses the published patterns of the model git.
- Every panel names where it read from (`GIT <tag> · <file>` or `BROKER <stream / subject>`), like the step headers on the canvas.
- The canvas shows werk1 (git tag `unsac/10.3.0`, hub of .99) under two assumptions: 0.6.7 ALL-PROPS (all properties of a machine reach
  the hub) and "the werk1 IT sources are rolled out". The app does not depend on them — without them it shows the gaps (E4).

## Navigation
One window, a header with connection + model tag, four tabs: **Topics · Semantic · Follow · Gaps**. Semantic, Follow and Gaps need a model;
without one they show "Add your UNS-as-Code model".

## E1 · First start: connect a broker (works with ANY UNS, no model needed)
1. Person starts the app → one screen "Connect": broker type (MQTT / NATS / Kafka), host, port, login (none / user + password /
   creds file (JWT)), optional CA file (TLS). Saved connections listed on the left (like MQTT Explorer).
   Model (optional) on the same screen: a git folder / URL and a tag picker ("92 tags in the repo · newest release unsac/10.3.0 (date, author)").
   Buttons: **Connect** and **Test only** (connects, reports, disconnects).
2. With a model picked, the left list also shows **"Found in your model"**: the connections of `sites/<site>/connections` at that tag, each with
   its use (e.g. "the broker the route of cnc-002 publishes to") — and a mark when it differs from the broker you connect to.
3. App connects and subscribes to everything it may read (MQTT `#`, NATS `>`, Kafka: all topics, from the latest offset).
4. The topic tree fills live: each level a node, a leaf shows CLASS, last value, rate and message count; sibling leaves that differ only by an index
   collapse to `name ×N` with a value range. Header: subject count + msg/s. Filters: Telemetry · Transactional · Findings (with count).
   Click → detail: full subject, stream + last time, last payload (JSON pretty), a small chart of the last 10 min for numbers,
   DATA QUALITY (rate, type / field set stable or not, quality share), NAMING findings of the subtree.
Checks: a failed connect says why (host unreachable, auth refused, TLS); nothing is ever published by the app (read only, no publish button
in 0.1); credentials only in the OS keychain.

## E1+ · What sets us apart from MQTT Explorer — UNS-specific, WITHOUT a model — OWNER 21.10.: **0.1 = 1, 2, 3, 5**; **0.2 = 6 (Sparkplug B)**; 4, 7, 8 later (not scheduled yet)
1. Telemetry vs transactional (owner example): per topic a class with its REASON — NATS: the JetStream stream (e.g. FACTORY_TELEMETRY;
   canvas: "CLASS = the stream it came from"); Kafka: key present / compacted topic; MQTT (hard, so a heuristic, always marked "probably"):
   steady rate vs sporadic, QoS 0 vs 1/2, retained, payload carries an id / msgId / eventType.
2. ISA-95 levels in the topic path: detect enterprise / site / area / line / cell / machine by depth + names; badge per level; a subtree
   that breaks the pattern (other depth, other order) is marked.
3. Data quality per topic: stale (expected rate vs last message), gaps, payload timestamp vs receive time (latency / clock skew),
   timestamp missing, out-of-order, type change (number ↔ string), field set changes (schema drift), unit present or not, payload not JSON (◆).
4. UNS health score per subtree: share of topics with timestamp, unit, consistent naming, JSON, quality field — one number + the reasons.
5. Naming lint: mixed casing (canvas: camelCase `mouldTempC` beside snake_case `qty_good` in one machine), spaces / special characters,
   same name in different case, depth outliers.
6. Sparkplug B decoding (MQTT UNS standard): BIRTH / DATA / DEATH, metric names + types, node / device online-offline.
7. Snapshot + diff: save the discovered tree to a file, compare later or with another broker ("what changed since last week").
8. "Make a model draft": export the discovered tree (levels, attributes, types, telemetry/transactional) as a starting UNS-as-Code model —
   the bridge to UNSaC (the advertising part).

## E2 · Add the model: the semantics light up
1. Person clicks "Add model" (Topics banner or Connect screen) → a git URL (https/ssh, token optional) or a local folder; the app lists the
   release tags `unsac/<version>` and takes the newest (or the one picked).
2. App reads from that tag: `standard/sync/uns-convention.json` + `sites/<site>/sync/*` (the subject/topic patterns),
   `sites/<site>/instances` (plant tree), `sites/<site>/sources`, `sites/<site>/connections`, `sites/<site>/recipes`, `sites/<site>/settings`,
   `sites/<site>/mappings`, `standard/profiles`, `standard/contract.json` (profiles, keys, relations), `standard/payloads` (message schemas).
3. App matches each incoming topic against the patterns (factory.{site}.{machine}.telemetry|event.{attr}, business.{enterprise}.{sourceId}.{entity}.{eventType}.{id},
   plus the routes) and shows the view "Semantic":
   - header: how many machines / IT sources of the model send ("1 of 12 machines · 1 of 18 IT sources send"); toggle OT · IT; Gaps count.
   - tree from `sites/<site>/instances`: enterprise → site → area → process cell → machine (instance name + display name), each with
     profile · ISA-95 object · instance level, its state and last time, or "no data"; under a machine its properties with delivery (T / E),
     unit (symbol + code), value or range, last time; a property moved between profiles says so ("SegmentResponse · moved in 3.0.0").
   - "IT sources · N in sites/<site>/sources/rest": each source with its entity, ISA-95 level, record count, last time — or "no data".
4. Detail of an attribute: profile + version, ISA-95 object (Part), unit, delivery + promotion, topic, source + address (e.g. OPC UA node id).
   **Rules on this attribute**: each rule of the profile with its band (and where the band comes from: profile / recipe / settings file),
   and its state from the broker: RAISED (severity, since, observed value) — or "no result on the broker" with the live value against the band
   (display only; the app never raises a decision). Link "Follow a decision of <machine> →".
5. Topics that match no pattern / no instance / no property are listed under **"Not in the model"** (drift; e.g. `…sgm-004.event.zz_probe_0520`,
   "no attribute, no rule"); modelled attributes without any message show "no data".
6. Payload check: a message is validated against its schema from `standard/payloads`; a mismatch is marked (red), with the field.
Checks: only data from the git tag is used (no UNSaC call); the release shown = the tag read; a broken / unreadable git says which file.

## E3 · Follow (owner 21.10. evening: BOTH stay, a toggle "a work order | a decision", same step style)
Common: each step is a numbered card with the object, its ISA-95 object (from the profile `isa95.objectModel` / part), a source badge
(GIT / BROKER), where it was read, the relation used and its key with ✓ (resolved) or ✕ (key finds nothing). A step reached only by a field
reference (no contract relation) says "field … — no contract relation". A modelled object without a source says "modelled, no source".
At the end: **the chain in ISA-95** (object · ISA-95 · found ✓ / ✓ field / ✕ key / —), a **timeline** of the broker messages, and one
sentence "What the chain shows" built from the found facts only.

### E3a · Follow a work order
1. Left panel "Find a work order": segments **Running · N / Finished / All**, filters article and finished period (e.g. last 30 days).
   Running = orders active on a machine now; Finished = "same article" first, newest first, with done time, qty done of planned and the
   job orders + machines they ran on; "Show N older →". A finished order that keeps only a pool as machine reference is marked, and its machine
   comes from its job orders.
2. Person picks an order → the app walks `standard/contract.json` from the work order, resolving each key in the records on the broker
   (business.* subjects of the IT sources): Workorder → ProductionOrder → (field) CustomerOrder → (field) Article (+ "recipe in the model":
   found / none) → JobOrders (PART_OF; REQUIRES_EQUIPMENT) → Machine (live: program, status, cycle time, open decision → "Follow this decision")
   → SegmentRequirement / SegmentResponse (FOR_PROCESS_SEGMENT) → BDE bookings (RESPONDS_TO) → MaterialLot / inspection lot.
3. Where a key breaks the card says which values were searched and what the model knows instead (canvas: job orders name `sgm-04`, the model
   keys `sgm-004`; a work centre `POOL-SGM` is no process segment).
Checks: only relations of the contract (+ marked field references); nothing invented; a record not found says so.

### E3b · Follow a decision
1. Left panel "Find a decision": the DeviationResults on the broker (rule, raised / cleared, time, machine or record id).
2. Person picks one → "Why did <rule> fire at <time>?":
   1. **The decision** (BROKER): subject, value, severity, time, ruleId · version, definedIn, releaseVersion, observed.
   2. **The rule as it was in that release** (GIT at the tag of releaseVersion, profile file): when, require, persistence, accountable.
   3. **Where the band came from** (GIT recipes + settings): the program / tool running (from the broker), the recipe for it or "none" (with the
      recipes that exist), so the band from `<machine>.settings.json` (version, owner, source).
   4. **The inputs at that moment** (BROKER): the attributes the rule reads, at the same instant.
   5. **The release that decided** (GIT tag + BROKER receipt): release = commit, who and why (change #, title), the edge's receipt
      "accepted commit …"; and whether a newer release changed this rule.
3. Timeline of the last minutes (inputs + decisions), counts raised / cleared in 24 h, and the programs on the machine with "recipe / none".
Checks: every step is read, not inferred — the message names rule, version and release; git shows that release; the receipt proves the edge ran it.
`releaseVersion` is read in both forms (`1.0.0` and `unsac/x.y.z`).

## E4 · Gaps: what the model promises and the broker does not deliver (owner 21.10.: idea 3)
One page, each gap a numbered card with its kind (**break / mismatch / note**), the two sides it compares (GIT file · BROKER stream / records),
the affected names, and a link where it can be followed. Closed gaps are listed as "Closed: …". Kinds found on werk1 (canvas v10):
1. IT sources of the model that send nothing (`sites/<site>/sources/rest` vs BUSINESS).
2. Machines of the model silent on the broker (`sites/<site>/instances` vs `factory.<site>.*`).
3. Following a work order: keys that break (contract relations resolving nothing) → "Follow it →".
4. Programs that ran without a recipe (broker program_ref 24 h vs `sites/<site>/recipes`; rules falling back to settings or resting).
5. The model's connection is not the broker connected to (`sites/<site>/connections` vs this connection).
6. Subjects the model does not know (incl. payload not JSON).
7. A release without a title (tag / commit subject "undefined").
8. Rule results naming their release in two formats.
9. Source records naming machines differently than the model (instances + `mappings/machine-identity.json` vs records).
10. Source id properties that are not unique / a foreign value used as key (e.g. process_segment_code, work_center as segment).
Checks: every gap is a comparison of git and broker, nothing is configured; a gap lists its evidence (file, subject, counts, time read).

## E5 · Delivery
- Installers for Windows, macOS, Linux (electron-builder); no server, no account.
- About box / footer: "UNS-as-Code Explorer · Apache-2.0" (the advertising line), version; each view's footer says what it reads
  ("read only · model from git tag … · values from the hub").
- No telemetry, no phone-home.

## Owner decisions 21.10. / 22.10.
- E3 (follow) is IN 0.1 — as E3a work order AND E3b decision (22.10.: the work order must stay; old finished orders selectable).
- E4 Gaps is IN 0.1 (idea 3); E3b is idea 1.
- Payloads: JSON in 0.1, Avro in 0.2.
- Without a model the app shows a hint "Add your UNS-as-Code model" (E1).
- MODULAR, no monolith (see ARCHITECTURE.md). Plan: PLAN-0.1.md.
- All boards light theme; everything from git + broker, real data, nothing hardcoded.
