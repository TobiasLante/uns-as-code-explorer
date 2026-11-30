# Unknown — the usual reasons, each resting on a tool answer

Give a reason only when a tool answer shows it, and name what that answer showed (the tool's own `unknown.reason` first). Never state
a gap of the plant from memory — the next plant or the next commit may have the source.

| What is asked | Unknown when … — and the reason to write |
|---|---|
| test specification / drawing tolerance | `model_sources("TestSpecification")` lists no source → "no source of the site delivers TestSpecification (`sites/<site>/sources`); the class exists in the standard" |
| inspection lots of an order | `order_context` returns `related 0` with its unknown → its reason; numbers matched by a field value are labelled "matched by value of <field>, no model relation" |
| the order of an inspection lot without a graph path | "order matched by value (<field> → ProductionOrder), no graph path yet" — never call it the customer order; a customer order is reached only from the production order's own reference to it |
| material that actually went in | the lot ↔ step link in the claims is `REQUIRES_MATERIAL` (plan) and no claim has an `ACTUAL_MATERIAL` → "only the planned material link is delivered" |
| recipe / settings version active at a time | `active_limits` with `at` returns its unknown → its reason (the files give the version in git now, the records name none) |
| parts made after an event | `joined_records` for the element and window returns no confirmation → "no confirmation of <element> in <window> on the broker" |
| a signal (insert change, tool offset) | `get_element` lists the machine's sources and none maps it → "no source of <element> maps that signal (<the source files>)" |
| a name nobody knows | `resolve_name` returns its unknown → its reason |
| owner of a limit | `active_limits` returns no `owner` → "the recipe / settings file names no owner" |
| history of a record | `record_history` returns its unknown → its reason |
| the actual machine of a lot or step | a confirmation's machine reaches the step or lot only by a value (`sequence`, a name inside the key) → "matched by value of <field>, no model relation" |
| records of a big source | an answer's unknown says a source was read in part (`read n of m`, the newest) → name the window the answer covers |
| when a record was created | the record has no creation field (e.g. `created_at`) → "the source gives no creation time"; never take it from the first appearance on the broker or an updated time |
| records still loading | the answer's unknown says the broker is still being read → say so, ask again; an empty list is not "nothing there" |
