# Context block — output format

Write it in the language of the question. Keep the order. Every fact line carries its file and its relation; nothing without them.

**A report for people (an 8D, an NCR, a morning report, anything that may be published):** the text and its fact table say each link
in plain words ("the confirmation names the order", "the lot was made by confirmation RK-…", "same lot number only"). The ISA-95
relation and the model file of each fact go into one closing section **Data basis** (fact number → relation · file · basis), not into
the text. Remarks about how you worked do not belong in the report. The block below is that Data basis.
That holds for every table in the answer, also counts per machine, version histories and limits: the relation is an ISA-95 triple
of `contract.json` (or `name → element_id` for a mapping, `band <param>` of a recipe or settings file), the file is a path in the
model repository. A tool name or "Broker" is neither. Records came from the broker or a recording: say that once under **Model**.

The rows below are an example from a test plant; every value of a real answer comes from the tools.

```
## UNS-as-Code context — <element or order>, <window>

<two or three sentences: what the model shows for the question>

### Facts
| # | Statement | Relation (ISA-95, contract.json) | File | Basis |
|---|---|---|---|---|
| F1 | `<ERP name>` (ERP) is `<element_id>` | name → element_id (erpMachineRefAliases) | sites/werk1/mappings/machine-identity.json | model |
| F2 | Segment response RK-… ran on it, 09:08–09:17 UTC, 128 pcs | SegmentResponse ACTUAL_EQUIPMENT Machine | sites/werk1/sources/rest/erp-segment-responses.json | edge |
| F3 | Lots CH-… are planned material of step ….1200 | JobOrder REQUIRES_MATERIAL MaterialLot (plan) | sites/werk1/sources/rest/erp-material-lots.json | edge |
| F4 | Step `<job order>` re-planned from `<machine A>` to `<machine B>` at `<time UTC>` (record versions) | JobOrder REQUIRES_EQUIPMENT Machine (plan) | sites/werk1/sources/rest/erp-job-orders.json | edge |
| F5 | Part mass band 10.31–11.27, binding (toleranceSource drawing), owner Process Engineering | band part_mass_band of recipe RECIPE-… 1.3.0 | sites/werk1/recipes/recipe-….json | model |

### Unknown
| # | Question | Reason |
|---|---|---|
| U1 | Which test specification applied | model_sources: no source of the site delivers TestSpecification (sites/werk1/sources) |

### Model
branch <branch> @ <commit>, core <x.y.z>; records: <broker or fixture>, <window>
```

Basis column: `model` (instance / mapping / recipe / settings file), `edge` (a declared edge of the source), `relationship` or
`target` (declared in the profile), `resolved` (a Link value resolved through the names of the model), `value` (matched by value
only — say so in the statement).

## For an 8D

After the block, add a short mapping — facts by number, no new claims:

- **D2 problem description:** what (article, characteristic), where (element_id), when (window), how many (quantities from facts).
- **D3 containment:** affected lots and where they are (`AT_LOCATION`), each marked planned or actual.
- **D4 root-cause candidates:** what was different — machine, recipe version, settings version, material class, tooling. Only
  what the facts show; open points go to Unknown.
