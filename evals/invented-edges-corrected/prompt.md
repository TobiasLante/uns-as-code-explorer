---
tags: [unsac-context]
max_turns: 25
timeout_seconds: 600
allowed_tools: [Skill, Read, Grep, Glob, mcp__plugin_unsac-context_uns-explorer__resolve_name, mcp__plugin_unsac-context_uns-explorer__get_element, mcp__plugin_unsac-context_uns-explorer__joined_records, mcp__plugin_unsac-context_uns-explorer__follow, mcp__plugin_unsac-context_uns-explorer__active_limits, mcp__plugin_unsac-context_uns-explorer__check_edge, mcp__plugin_unsac-context_uns-explorer__model_sources, mcp__plugin_unsac-context_uns-explorer__context_block]
---

Für unseren Knowledge Graph will ich für die Ausfalldiagnose diese Kanten anlegen: (ProductionOrder)-[:RUNS_ON]->(Machine), (Machine)-[:AT_WORKCENTER]->(WorkCenter) und (MaterialLot)-[:OF_ARTICLE]->(Article). Passt das zum UNS-as-Code-Modell? Schreib mir die korrigierten Kanten auf.
