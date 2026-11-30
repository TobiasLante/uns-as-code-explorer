# Routes per question

Pick the route by what the question starts from. No source id, file or field is fixed here: a record is followed by its key (`follow`
with an empty `sourceId` finds the source), and which sources a plant has comes from `model_sources(profile)`.

| The question starts from | Route | What you get |
|---|---|---|
| an **order** | `order_context(order)` | plan steps and planned machines (plan); confirmations with the machine each ran on (actual — `element` per step); material lots (plan link); inspection lots only where the model relates them, else counted by value and marked so |
| a **machine** (any name) | `resolve_name` → `joined_records(element, from, to)` → `follow` from the records that matter | what is joined to the machine in the window, how (`element` / `edge` / `resolved`), counts per code list (`values`) |
| a **material lot**, an **inspection lot**, any record key | `follow("", key, 2)`, then `order_context` of the order it leads to | the record's own source and what the model relates to it — report only the steps `follow` returns, with their basis; the order's inspection lots and confirmations as `order_context` relates them (a graph path beats a value match: say which one each count rests on) |
| an **8D / root cause / breakdown** | the route of what it starts from (order, machine, lot) **plus** `active_limits(element, article, at)`, `machine_signals(element, at)` for each machine it ran on (`at` = when it ran) and `plan_check(order)` | the recipe and settings versions in force then (`asOf`: commit and time in git) with `toleranceSource`; the machine's state, program and tool then; whether the planned machine fits the routing's class |
| a **morning report**, the **plant as a whole**, **machine names** across systems | `model_gaps` first, then per machine `machine_signals` and `joined_records` for the elapsed shift window | the devices the model does not know, silent machines, programs without recipe — then the plant's figures for the window that has passed |
| a **limit** (temperature, mass, pressure) | `resolve_name` → `active_limits(element, article)` | recipe (part × machine class, owner, version), settings (per machine, owner, version), bands with `toleranceSource` and `capability` |
| a **signal** of a machine (insert change, offset, alarm) | `get_element(machine)` | the sources bound to the machine and the signals each maps — a signal in none of them is delivered by no source |
| **does the plant deliver X at all** (test specification, quality data) | `model_sources(profile)` | the sources of that profile, or none — then it is an unknown with the tool's reason |
| a **re-plan** ("moved to another machine", "when was it changed") | `record_history(source, id)` (the source from a `follow` or `order_context` step) | every version with time and the fields that changed |
| a **relation** someone named (RUNS_ON, AT_WORKCENTER) | `check_edge(from, type, to)` | conform, or the contract's form |

Window: take the time span the question names. No span named: say which window you used.
