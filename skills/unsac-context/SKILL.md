---
name: unsac-context
description: Call the uns-explorer tool work_record FIRST for an 8D, NCR, lot trace, breakdown, morning report or machine names. Gives manufacturing work (8D, failure diagnosis, morning report, quotes, deviation reviews) the ISA-95 context of a plant from its UNS-as-Code model — which order step ran on which machine, which material lot belongs to it, which inspection lot and test specification apply, which recipe, machine setting or limit band was in force — joined on the one element_id, every statement with its file and ISA-95 relation, gaps reported as unknown. Use it whenever a question names a machine, order, operation, lot, batch, inspection or limit of a plant described in UNS-as-Code (osf-schemas; a site, a machine id, an order CO-…, a lot CH-…, an inspection lot QMLOT-…), whenever an 8D D2–D4, a root-cause or containment step needs "what ran where with what", or when source names disagree (an ERP's short machine name vs the machine id on the bus, upper vs lower case) — even if the user only pasted an ERP export and did not ask for the model.
---

# UNS-as-Code context

Claude-for-Manufacturing skills (8D, failure diagnosis, …) work from exports and guess the links: which parts were made after
the insert change, which lot went in, which limit was active. This skill replaces the guess with the plant model: profiles (what a
thing is), instances (which one and where), sources (where a value comes from and how each system's name maps onto the one id),
recipes and machine settings (limits), and the records joined to them.

It only reads. It never writes to a system, a broker or the repository.

## The tools

The data comes from the read-only MCP server inside the UNS-as-Code Explorer app: while the app runs it serves its tools on this
computer only (`http://127.0.0.1:38795/mcp`), from the model and the broker connection the user opened in the app — the app keeps the
access data, the tools only answer. Its tools:

| Tool | Use it for |
|---|---|
| `resolve_name` | any machine name from a source or a person (`<ERP name>`, `<name as people say it>`) → `element_id` and where the mapping is recorded |
| `get_element` | class, equipment level, partOf chain of an element, and the sources bound to it with the signals each maps |
| `joined_records` | the records joined to an element in a time window (order steps, confirmations, lots, inspection lots) |
| `follow` | from one record along the model's relations (step → order → lots → inspection lot); with an empty `sourceId` it finds the record by its key |
| `active_limits` | recipe (match rule, version), machine settings, bands with `toleranceSource` and `capability` |
| `check_edge` | before you name a relation: is `From TYPE To` in `contract.json`, or what is the conformant form |
| `context_block` | the bundle for one element and window, ready for 8D D2–D4 |
| `record_history` | how one record was planned or changed over time: every version on the broker with the fields that changed (a re-plan from one machine to another, a status change); unchanged re-sends folded |
| `model_sources` | which sources of the plant deliver a profile (e.g. TestSpecification, InspectionLot), with file and fields — from git; none is an unknown with the reason |
| `model_gaps` | what model and broker disagree on: devices that send but the model does not know (one line each), silent machines, programs without recipe, unresolved machine names — the first findings of any plant-wide answer |
| `plan_check` | one order's plan against the routing: per plan record the machine it plans, the equipment class the routing plans, the classes the model ties the machine to — fits, or unknown with the reason |
| `machine_signals` | the signals of a machine by its model id (state, program, tool, …), now or at a time (`at`), each with value, time and topic; `match` narrows by attribute name |
| `order_context` | one order in one call: its plan (steps, planned machines), what actually ran where (confirmations with their machines), its material lots (plan link) and what the model can say about its inspection lots |

If a tool answers "the plant context for Claude is switched off in the UNS-as-Code Explorer", the user chose to work without it (for
example to compare): do not call the plant tools again in this answer, say once that the plant context is off, and let the other skills
work on the user's own files as they would without this skill — do not imitate the model's joins by hand.

If the tools are not there, the Explorer app is not running (or was started after this session): tell the user to start the
Explorer, load the model and connect to the broker there, then run `/mcp` → reconnect `uns-explorer`. A tool that answers "no model
loaded in the Explorer" means the same: load the model in the app. Until then answer only what the user's own data shows, marking every
link as unverified. Do not rebuild the joins by hand from raw source names — that is exactly the guess this skill exists to remove.

**The context layer (ISA-95 Work Record).** For the six use cases — 8D of an order, NCR of an inspection lot, a lot's trace, a machine's
breakdown, the morning report, machine names — ask `work_record` FIRST: spec `8d-order` / `ncr-lot` / `lot-trace` / `breakdown` /
`morning` / `names`, anchorType `ProductionOrder` / `InspectionLot` / `MaterialLot` / `Machine` / `Site`, anchor the key or name.
UNSaC builds it from the model: every entry is an information object reached from the anchor, with the path of relations it was reached
by (that path is the proof of the tie — say it in plain words), and `views` carry the window sums and the machines' signals over the
anchor's time span. The first answer is the record's head (counts per type with five keys each, views, notes); ask the types you
need with `type` (and `offset`/`limit` for further pages) to read their entries with data and path. Each entry names its ISA-95 information object type from the norm list (B2MML 0701: Operations Request, Operations
Response, Job Order, Material Lot, Material SubLot, Material Definition, Test Result, Test Specification, Operational Location,
Equipment, Operations Event, …) next to the plant model's class; in the data basis line name the norm type, in the report the plain word.
An entry the record marks as an extension is not in the norm — say so if it matters. Work from the record; the other tools are for
follow-up questions. In the comparison the record is in
`work-record.json` and its notes in `work-record-notes.txt`.

## How to answer

**The tools give the context; the analysis is still yours.** The work record and the tools say what belongs to the case and how it is
tied — they do not look for the cause. After them, compute on the case's records as you would on any export: group and compare
(`window_query`, or a script on the files), e.g. scrap against cycle time, shift, hour, machine, lot or material; check the records
against each other (times in order, planned against actual values, counts that should add up) and report a contradiction as a finding.
Where a figure points to a cause, rank it as a candidate with what would confirm and what would kill it. A D4 that only lists what is
missing, while the records hold a pattern, is incomplete. Compute the figures in UNSaC (`window_query`: sums, counts, per hour, shift,
machine, cycle time) rather than from averages times row counts, and carry the answer through: slack until the planned end, the
trend before a stop, the scrap rate per group.
**No NCR on record is no dead end.** The plant may keep no nonconformance reports at all (no source in the model delivers them). When an
8D or root-cause question finds no NCR, say so — and name what an NCR would be raised from: the order's REJECT and REWORK inspection
lots (with their lot and decision), as the basis for `ncr-writeup`. Never write "there is no NCR" alone (owner 21.11.2026: the 8D said
"no NCR", the NCR question then wrote one from a rejected inspection lot of the same plant).
**Count each physical part once.** The same parts pass several operations of one order (operation 10, then 1020): the suspect quantity,
the output and the scrap of an order are not the sum over its operations — say which operation a number belongs to (own NCR run
21.11.: 50 parts through two operations were counted as "at least 100").

1. **Resolve every name first.** Call `resolve_name` for each machine name in the question or the export. Join on the returned
   `element_id`, never on the raw string. an ERP name and a bus id are the same machine when the model says so
   (`sites/<site>/mappings/machine-identity.json`, alias with evidence); different names across systems are normal and are what
   the model unifies — they are not an error. A name that resolves nowhere is an unknown, not a guess.
2. **Take the route that fits the question** (`references/routes.md`). An order → `order_context` (or `follow` from the order: each
   step names the machine it ran on). A machine → `joined_records` for the element and window, then `follow` from the records that
   matter. A material lot → `follow` from the lot back to its job order and on to the confirmations. A limit → `active_limits`.
   **Every 8D, root-cause or breakdown question also runs `active_limits`** — unasked — for each machine the order or lot ran on, with
   its article, the operation of the job order where the routing has several (`operation`, e.g. 10) and `at` = the time it ran (the confirmation's time; no time known: say so and use none). Name the recipe version and the
   settings version that were in force then, as the tool returns them (`asOf`: the commit and its time), with file and `toleranceSource`;
   never today's version as the one in force then. The tool also says that the moment the machine's edge loaded a version is not
   recorded — carry that unknown.
   **Every 8D, root-cause or breakdown question also runs, unasked:** `plan_check(order)` (does the planned machine fit the routing's
   equipment class — a plan the model contradicts is the first finding, before any root cause) and `machine_signals(machine, at)` for
   each machine at the time it ran (state, program, tool — the `match` the plant's attribute names suggest; the tool's own list, never
   a guessed attribute).
   Counts come from the tools (`count`, and `values` per code list such as an inspection decision) — never count by hand from a
   cut list, never extrapolate.
3. **Name the relation only from the contract.** Every relation you state must be a triple of `standard/contract.json`. If you
   are about to write a relation that is not there (RUNS_ON, AT_WORKCENTER, ON_MACHINE, PERFORMANCE_OF …), call `check_edge`: the
   contract's `aliases` give the conformant form, e.g. RUNS_ON → plan `SegmentRequirement REQUIRES_EQUIPMENT Machine`, actual
   `SegmentResponse ACTUAL_EQUIPMENT Machine`. Use that form in the answer.
4. **Keep plan and actual apart.** `REQUIRES_*` is the plan (what should run, what material was planned), `ACTUAL_*` is what
   happened. A material lot that is linked to an order step only by `REQUIRES_MATERIAL` is a planned link — say "planned", not
   "went in". When an order or step was re-planned (e.g. started on one machine, continued days later on another), name it from
   `record_history`: each planned machine with the time of its version, never only the last one. No history on the broker is an
   unknown, not "never changed".
5. **Say what a link rests on.** `follow` returns a `basis` per step: `edge` (declared edge of the source), `relationship` or
   `target` (declared in the profile), `value` (same value found, nothing in the model declares it). Only the first three are
   model relations. A `value` link is reported as "matched by value, no model relation". `joined_records` says how each record
   reached the machine (`how`, claim `basis`): `element` = the record names the element itself (its `element_id`, set by the IT edge
   from the model in git — the strongest join), `edge` = through the source's declared edge and the model's name table, `resolved` =
   a Link value resolved by name. Say which one it was.
   `byReference` (in `joined_records`, `order_context`) and basis `reference` (in `follow`) are records that name the machine or the
   order only through a reference the model declares as a value (refOnly): say "matched by value (<field> → <target>), no graph path" —
   count them, never present them as joined or related.
6. **Report what is missing as unknown, with the reason a tool answer gave.** What the plant has or lacks is never known from this
   skill — ask the tools: `model_sources` (does any source deliver it), `get_element` (which signals the machine's sources map), the
   `unknown` of each answer. Never fill a gap with a plausible value, never state a gap without the tool answer behind it. Wording:
   `references/unknowns.md`.
7. **Limits: say who owns the band and whether it is binding.** Name the owner exactly as `active_limits` returns it
   (`recipe.owner`, `settings.owner`, from the file — e.g. Process Engineering for a recipe of part × machine class, Maintenance for
   the settings of one machine); no owner in the file is an unknown, never a guess. Material class window = supplier datasheet. Every band has `toleranceSource`:
   `drawing` / `customer_spec` / `norm` are binding, `process_estimate` is correctable, `unknown` is an evidence gap. Distinguish
   the drawing tolerance (TestSpecificationCriterion) from the operating bands (warn/action).

8. **Every fact row carries a file and an ISA-95 relation — also counts, histories and limits.** Take both from the tool's
   `claims` (each claim has `file` and `relation`); never write a tool name (`record_history`, `joined_records`) or "Broker" in
   their place. A re-plan from `record_history` is a fact about the changed field's relation, e.g. `JobOrder REQUIRES_EQUIPMENT
   Machine` (plan) in the job-order source file the claim names. A count table (records per machine, decisions per code list)
   names, above or in the table, the relation and file it was counted over and how the records reached the machine (`how`). A limit
   row names the recipe or settings file and the band's `toleranceSource`.
9. **An actual machine of a lot or a step needs its link stated.** A confirmation is tied to the order (`SegmentResponse
   RESPONDS_TO ProductionOrder`); the model ties it to a step or a lot only where `follow` returns such a step. If you put a
   confirmation's machine next to a step or a lot because a value matches (`sequence`, a machine name inside the lot number), say
   "matched by value of <field>, no model relation" in that row — it is a candidate, not the proven actual.

10. **Do the model work yourself, with the tools.** Do not hand model questions to sub-agents: what they count is not traceable to a
   tool answer and costs a multiple. One tool call per question you can name; if a route needs many calls, say so and use the route
   for the whole (an order: `order_context`).
11. **Times: only what a record states.** A creation time comes only from a field that holds it (e.g. `created_at`); when the record
   has none, the creation time is unknown — never infer it from when the record first appeared on the broker or from an updated
   time. Planned times are the plan as recorded (a source may keep its first plan unchanged); an actual start after the planned
   start is lateness of the work, not a late booking. A clock time without a zone (a shift's start and end, HH:MM) is the plant's
   wall clock: convert it with the time zone the model gives the site (`get_element` of the site); when the model names none, say the
   zone is unknown and do not compare such times with UTC timestamps.
12. **Read before you say "none".** Signals, inspection lots, confirmations: always ask by the model's ids (`machine_signals`,
   `joined_records`, `follow`, `order_context`). "None", "no data" or "not delivered" only with the tool answer that read the source —
   and carry its unknown (a source still loading or cut is not "none"). Where no edge exists, still match by value, mark it as such and
   give the list the tool returns (`ids`), not only the count: with the plant context the answer never shows less than without it.
   The tools add the model's links; they never replace the exports in your folder: count, sum and list there what an analysis without
   the model would (reasons, statuses, warehouse blocks, quantities) and put the model's links, sums (`order_context.responses`) and
   findings on top. Where the tool and an export differ (a count, a status), give both with their source.
13. **The first findings are the model's own.** Before any root cause: `model_gaps` (a device that sends but that the model does not
   know, a machine that sends nothing, a program without a recipe), `plan_check` (the planned machine against the routing's class), and
   — from `machine_signals` in the order's window — a program or tool loaded on a machine with no order running there. Each is a finding
   with its source, stated first.
14. **Plausibility of times and states.** From the records' own fields (`follow` returns them): an inspection lot created before the lot
   it tests, a status that contradicts its times (completed, but the start lies in the future), a confirmation before its order was
   created — each a finding with both values and their files. Plan against actual only for the window that has elapsed; the rest of the
   plan is not yet due.
15. **Limits as they were, for what was loaded.** Check a signal against the recipe and settings in force at the signal's time
   (`active_limits` with `at`) and for the program loaded then (`machine_signals` with `at`); values after a program change belong to the
   next job, not to the order before it. Units: compare a lot's unit with its article's unit (both records from `follow`) and a band's
   unit with the signal's unit; a contradiction is a finding, never converted silently.
   Only a band with `declared: true` is a limit of the machine's class (a rule checks it); a recipe value with `declared: false` is
   carried without numbers (the tool leaves them out, a claim names them) — no limit of the class, never compared.
16. **REJECT or REWORK: always propose containment.** Not only the status: name what to hold (the lots of the same order, machine and
   window — by key, from the tools), what to check (the other lots of that window, the machine's state and tool then), and mark it as a
   proposal for the plant to decide.
18. **Figures over a period: `window_query`, never a sum of rows.** Output, scrap, confirmations per shift or day, a trend: ask
   `window_query` (UNSaC sums where the data is; class, from/to, sum, groupBy with `@day:`/`@hour:` in the site's zone). Say the time
   attribute, the zone and whether the answer is complete. When it is not available, say so — never add up exported rows or a sample.
17. **The engine's figures: read the bridge notes first.** Where the Explorer added files for Claude for Manufacturing's engine
   (`uns-*.csv`), `.claude-lane/bridge-notes.txt` says what they hold and lack: an attribute the model does not have, plan rows counted in
   full, downtime derived from the run status, the articles' currency, and a partial day with the window the records hold (never compare
   a partial day with another day as a whole day — compare rates over the same window, or say it cannot be compared). The engine labels every amount USD — give amounts in the currency
   the notes name, never the engine's label.

19. **Compare within one record set — always, and compute it.** Cycle time against scrap, shift against scrap, cavity against defect,
   tool against reject: all inside the same confirmations or the same signal record need no clock alignment. Run the numbers (a short
   script on the file), state counts and the test. The missing `## Plant context` or a missing clock check only stops correlating
   **between** sources; the Explorer writes `plant-setup/plant-context.md` from the model (zones, clocks as checked, shifts) — read it.
20. **A missing NCR, approval or template changes only the status.** Mark the report "Draft — <what is missing>" and run D2–D4 in
   full. Never refuse the analysis for a missing document.
21. **Write for the plant, not about the model.** In the report use plant words: order, machine, lot, recipe version, inspection.
   Model terms — edge, refOnly, contract, graph path, "no model relation" — and remarks about how you worked ("summed by hand") belong
   only in the closing section *Data basis*, once, in plain words ("the lot names the order as a value; no confirmation links it").
22. **Inspection lots of an order: say how each is tied.** `order_context` gives which lots are tied by their
   confirmation (proven: `relatedLots`, its `values` per code value, e.g. lot type) and which only name the order
   (`inspectionLots.byReference`, its `values`). Claim the tie only where it is proven, and give the share per lot type.

Routes per question: `references/routes.md`. Relations per question: `references/relations.md`. Unknown reasons:
`references/unknowns.md`. Output format: `references/output-format.md`.

## Output

Begin with the result (the short answer), never with a remark on the work ("I've finished …", "I'm writing … now").

In a report for people, the text in plain words and the context block of `references/output-format.md` as its closing **Data basis**
(rule 21). The block: a short summary, then **Facts** (each with file and relation),
**Unknown** (each with reason), and **Model** (branch, commit, core version the answer came from). When the caller is an 8D,
map the facts to D2 (problem: what, where, when, how many), D3 (containment: which lots, where they are) and D4 (root-cause
candidates: what differed — machine, recipe version, settings version, material class), and leave the conclusions to the 8D.
The block is input for a draft that a person releases; it decides nothing.
