# Relations per question — the ISA-95 names only

The plant's sources, files and fields are not written here: they come from the tools (`model_sources`, `get_element`, the `claims` of
every answer), which read the model in git. This table only names which ISA-95 relation a question is about, so you know what to look for
in the claims. `check_edge` decides whether a triple is in the contract; the contract wins over this table.

| Question | Relation (ISA-95 / contract form) |
|---|---|
| Which machine is this name | name → element_id (instance codes along partOf; the mapping file the tool names) |
| Which step was planned on the machine | `SegmentRequirement REQUIRES_EQUIPMENT Machine`, `JobOrder REQUIRES_EQUIPMENT Machine` — plan |
| Which step ran on the machine | `SegmentResponse ACTUAL_EQUIPMENT Machine` — actual |
| Which order a confirmation belongs to | `SegmentResponse RESPONDS_TO ProductionOrder` / `SegmentRequirement` |
| Which lot belongs to the step | `JobOrder REQUIRES_MATERIAL MaterialLot` — plan |
| What the lot is | `MaterialLot DEFINED_BY Article`, `MaterialLot MADE_UP_OF Quant`, `MaterialLot AT_LOCATION StorageLocation` |
| What an inspection lot tests | `InspectionLot TESTS Quant / MaterialLot / Article` |
| Which order an inspection lot belongs to | `SegmentResponse HAS_TEST_RESULT InspectionLot` (B2MML SegmentResponse.MaterialActual.TestResult) backwards to the confirmation, then `SegmentResponse RESPONDS_TO ProductionOrder` — only where `check_edge` finds both in the contract and `follow` returns the steps |
| Test specification | `Article TESTED_BY TestSpecification`, `TestSpecification TEST_FOR …` |
| Which recipe / band | recipe `match` {article, equipmentClass, setup}, first match wins per ref (`active_limits`) |
| Which machine settings | settings per machine instance (`active_limits`) |

Not in the contract — never write them, use the form `check_edge` returns: `RUNS_ON`, `AT_WORKCENTER`, `PERFORMANCE_OF`, `ON_MACHINE`,
`EXECUTED_AT`, `Workcenter`, `Order`.
