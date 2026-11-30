# Fixtures — real data, never invented

## model/osf-schemas.bundle
The werk1 model git (`data/osf-schemas` of the UNSaC dev host .99), all 92 tags, as a git bundle (`git bundle create … --tags`).
Newest release `unsac/10.3.0` = `5abfeef`, `unsac/10.2.0` = `ca05ef5`. Read with `git clone osf-schemas.bundle` or `git fetch`.
Checked before commit: no customer name, no secret in the whole history (the 26 `"password"` fields are `${…}` placeholders).

## hub/werk1-20261022T0634Z
Read only from the werk1 hub (NATS JetStream, account HUB) on 22.10.2026 06:34 UTC with `tools/record/record-nats.sh`,
converted with `tools/record/nats-dump-to-jsonl.mjs --exclude unsac.edge-key.`.

- `recording.jsonl` — 1 149 messages, one per line `{ stream, seq, time, subject, headers, data, encoding }`, by stream time:
  FACTORY_TRANSACTIONAL last per subject (41) + last 60 min; BUSINESS last 30 min; UNSAC_REPORTS last per subject (receipt + feedback).
- `streams.json` — name, subject filters and counts of the four streams at that moment (the CLASS of a subject = its stream).

What this moment shows (and the app must show as it is):
- FACTORY_TELEMETRY is empty (0 messages): telemetry does not reach the hub before UNSaC 0.6.7 / hotfix ALL-PROPS.
- BUSINESS carries only `erp-customer-orders`; the other 17 werk1 IT sources send nothing yet.
- Not recorded on purpose: UNSAC_SECRET, UNSAC_RELEASE, KV_*, and `unsac.edge-key.*`.

## hub/werk1-20261022T1123Z — after the edge hotfix (UNSaC 0.6.6-g)
Read only on 22.10.2026 11:23 UTC, same tools, now bounded (`BIZ_SINCE=6h BIZ_MAX=600000 TAKE_TIMEOUT=900`):
- `recording.jsonl` — 7 909 messages: FACTORY_TELEMETRY last per subject (46) + 5 000 of the last 60 s (the cap, ≈ 1 min);
  FACTORY_TRANSACTIONAL last per subject + last 60 min; UNSAC_REPORTS last per subject; BUSINESS filtered from 334 384 messages
  of 6 h (all 18 werk1 IT sources deliver now): every message of the small sources (articles, customers, calendar, machine pools,
  process segments, operations segments, operations definitions) and every record that names one of four production orders on
  sgm-004 (`--business-keys`), plus the last message of every subject ending in one of those order numbers:
  `CO-2026-10-13-173246-6985` (article `_V4_14-0204-004`, 36 bookings on sgm-004), `CO-2026-09-28-185228-0734`,
  `CO-2026-10-05-130649-3043`, `CO-2026-10-10-101001-0329` (released, no booking).
- What this moment shows: telemetry reaches the hub; only two of the four orders have a workorder on the broker.

A new recording goes into a new folder (`hub/<site>-<UTC time>`); old ones stay, tests name the one they read.
