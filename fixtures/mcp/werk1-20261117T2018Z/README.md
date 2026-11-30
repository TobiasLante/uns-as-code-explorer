# werk1-20261117T2018Z — V2 recording of the .99 hub (0.7.2-i, core 6.3.0)

Read only from the .99 hub (`tools/record/record-nats.sh`, nats-box, subscribe only) on 17.11.2026, model osf-schemas
`core630-element-subjects` @66e00d7 (fixture `fixtures/model/osf-schemas-core630-66e00d7.bundle`). 0.7.2-i was live from ~19:46 UTC.
For the MCP skill evals (`--replay`) and opt-b3's hand calculation.

Why under `fixtures/mcp` and not `fixtures/hub`: many oracles read the NEWEST folder of `fixtures/hub` and pin the 22.10. form;
a new folder there turns 35 of them red without a code change.

## What it holds (8 167 messages)

| stream | taken | messages |
|---|---|---|
| FACTORY_TRANSACTIONAL | window 19:46–20:18 UTC + last per subject | 4 042 |
| FACTORY_TELEMETRY | last per subject (the 60 s window is left out: 115 MB) | 56 |
| UNSAC_REPORTS | last per subject | 18 |
| BUSINESS | `--business-keys` (payload contains one of the two orders below), from the 32 min window and the last version of every subject of the chain entities (MaterialLot, InspectionLot, ProductionOrder, SegmentRequirement, SegmentResponse, JobOrder, OperationsResponse, Workorder) | 4 051 |

Keys (`--business-keys`):
- `INHOUSE-PLN-MTS-V4141300036-202611171027` — an order on sgm-004 (ERP name `sgm-04`, alias in machine-identity.json), POOL-SGM
  segment; MaterialLots and InspectionLots.
- `CO-2026-11-07-022600-3200` — a pool order (POOL-SGM) with segment responses in the window, MaterialLots and InspectionLots.

`streams.json`: the four streams' config and state at 20:18:18 UTC. BUSINESS keeps ONE message per subject in -i
(`max_msgs_per_subject` 1); from 0.7.2-j (J5c) it keeps up to 100, so this recording has no plan history.

## Facts of the plant at the time (not reconstructed)

- **sgm-004 stood:** its last shot 19:41 UTC (`Act_Time_LastShot`), the hot runner cold (~28 °C), since then only deviations
  (`deviation_hotrunner_control_limits#*`, `deviation_recipe_hotrunner_temp_band#*`). There is **no actual booking** on sgm-004
  (no SegmentResponse, no BdeConfirmation) in the window 19:46–20:18 UTC — an honest "unknown / nothing booked" for the evals.
  The only sgm-004 record in the window is a plan: SegmentRequirement `…-202611171027.10` updated 19:47:01 (equipment_ref sgm-04).
- The sgm-004 order's records come from the IT edge's full walk at 19:45:14 UTC (the -i deploy) — their stream time, not the
  production time.
- **OT envelopes carry the SHORT element_id** (`"element_id": "sgm-004"`), the -i form. From 0.7.2-j (J5) it is the element id
  (`factory.werk1.sgm.line-a.sgm-004`); business envelopes carry no `element_id` yet. The Explorer reads both.

Checked before commit: no secrets, no customer names. Nothing edited by hand.
