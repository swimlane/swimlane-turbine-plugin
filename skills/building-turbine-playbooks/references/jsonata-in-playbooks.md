# JSONata inside playbooks

Contents: Transform context scope, Filter-predicate scope, Transform block shape, Output size limit,
A single `data` input wraps the root, `$assert` for hard-fail, Computed object keys, TEDS-map output hygiene,
Quoting in `playbookSrc`.

This page covers only what is specific to playbooks and components.
Validate-and-assert, forcing arrays, null guards, comments, formatting, Turbine function signatures and general
language pitfalls are in the writing-turbine-jsonata skill.

## Transform context scope

Inside a `transformation` expression the root exposes `actions.*` and `variables.*`,
plus every key of the action's `inputs.data` as a top-level name.
The playbook's `inputs` are not visible: `inputs.Asset_Name` evaluates to nothing, and the logic runs on `undefined`.

- Feed playbook inputs and prior results through `data` with `$:ref`, then read the top-level names:

```json
"inputs": {
  "expression": "( $name := asset_name; assets.items.item[...] )",
  "data": {
    "asset_name": {"$:ref": "$inputs.Asset_Name"},
    "assets": {"$:ref": "$actions.Find_Assets.result.body"}
  }
}
```

- Symptom when you forget: the transform fails or runs on empty values while the upstream action is green.
- `$inputs.*` does work in string refs elsewhere (an http `endpoint` or `body`); the gap is only in the transform expression.
- `$actions.…` written inside the expression is unbound too. Bind the sibling result through `data`
  (`"resolved": {"$:ref": "$actions.Resolve_Inputs.result.resolved"}`) and read `resolved`.
  Prefer a positive comparison (`$mode = "confirm"`), so an unbound value cannot pass as a match.
  Offline jsonata cannot catch this, because it never sees `$actions`.
- A transformation's `result` is keyed by the inner block key. Action `Build_Search_URL` with block `search`
  returning `{search_url}` is read as `$actions.Build_Search_URL.result.search.search_url`, not `.result.search_url`.
  With the wrong path, a downstream http `endpoint` becomes the stringified object.
- Bind only the slice you need. A transform whose `data` holds a whole connector document or a large page of records
  can sit `queued` with no start while the upstream http actions are green.
  Bind the fields you use instead, and cancel the stuck run with `POST …/v1/playbookrun/{id}/cancel` (no body).

## Filter-predicate scope

Inside a predicate `array[<pred>]` the context is the current item, so a bare name resolves against that item,
not against the top-level `data`. `$list[id = override_id][0]` looks for `override_id` on each element and matches nothing.

- Capture the value in a variable first; variables stay visible inside predicates:
  `$ovr := override_id; $list[id = $ovr][0]`.
- Test this case offline and assert at least one match.

## Transform block shape

A stored `transformation` action holds `transformations: {<blockKey>: {…}}`, and each block looks like this:

```
{ title, description, actionType: "jsonata" | <basic>, next,
  inputs: { data: {…$:ref feeds…}, expression: "<JSONata>" },
  display: { advancedView: <bool>, functions: [ {function, inputs, conditionValues}, … ] },
  meta, timeout }
```

- `inputs.data` plus `inputs.expression` is what runs. The editor's Inputs panel shows the block's `data` keys.
- `display.advancedView` switches between basic and JSONata mode. Basic mode compiles the `display.functions` chain into
  `expression`. Switching a block to advanced cannot be undone in the editor and drops the basic functions.
- To build a transform by API, send `actionType: "jsonata"`, `display: {advancedView: true, functions: []}`,
  and your `inputs.data` and `inputs.expression`.
- A failed block publishes `$actions.<action>.error.<blockKey>.message` (plus `code` and `position` for expression errors),
  including failures raised by `$error` or `$assert`. You can map it downstream.
- `next` appears on stored blocks but is read-only: a PUT that sends `next: []` is rejected with
  `400 PlaybookValidationException`. Write `{title, description, actionType, inputs, display, meta, timeout}`.
- A bare expression string instead of a block object returns 400, and `{actionType, inputs}` alone returns 500.
  These errors name no field, so bisect from a known-good block.

## Output size limit

The output limit applies to each top-level Transformation action as a whole, not to each block,
because every block result is kept under `$actions.<action>.result.<blockKey>`.
A run that exceeds it fails with `Output exceeded the maximum size of 20 MiB`.

- Split independently useful stages (normalize, map, coalesce) into separate top-level Transformation actions
  when their combined results can approach the limit.
- Keep your own budget below the limit and assert the item count and serialized size at each stage.
- When a step receives a whole prior action result, use the exact block keys that action publishes.
  Test data with friendlier names passes while the live lookup returns `null`.
- Check whether a webhook field is an object or an array before you hand it to a loop.
  A field named `alerts` can be an object of buckets, not a list of documents.

## A single `data` input wraps the root

`inputs.data` keys become the root. If the only key is named `data`, the root is `{ data: <payload> }`,
so bare names such as `alerts` or `rule_name` miss.
The symptom is a green job with empty fields (`rule_name: ""`, `hits: []`).

- Either flatten `data` into the names the expression uses, or unwrap it on purpose:
  `$body := data; $body.alerts`, or `data.(<existing root-relative expression>)`.
- The `data.( … )` form also lets one wrapper input replace many field maps.
- A green run is not proof; assert the block result shape.

## `$assert` for hard-fail

`$assert(condition, "message")` throws when the condition is false, so the job and the run fail.
With no `on-failure` path that is a hard fail, which is what you want for bad input such as a missing or ambiguous asset
(see [conditionals-failures.md](conditionals-failures.md)).
Do not rely on the job error body to tell you which assert fired; test each case and check the run status.

## Computed object keys

Object constructors accept expression keys: `{ $k0: $value }` builds an object whose key is the value of `$k0`.
Combine that with `$merge` to set one nested field and keep the rest:

```jsonata
$merge([$obj, { $k0: $merge([$lookup($obj, $k0), { $k1: $newValue }]) }])  /* 2-level set */
```

JSONata has no deep set, so branch on `$count($split(key, "."))` for depth 1 or 2 and `$assert` deeper paths out.

## TEDS-map output hygiene

When a transform emits TEDS Alerts, the values must be schema-clean, not only parse cleanly.

- Severity: never pass a raw vendor value through. Map it to `informational`, `low`, `medium`, `high` or `critical`
  with a fixed default (for example `"low"`), and guard numeric buckets with `$exists()` so a missing score
  gets the default rather than `undefined`. Use the same vocabulary for every source.
- `observables` is always an array: emit `[]`, never omit it or send `null`.
- A key whose value is `undefined` is dropped from the constructed object. Use that for optional fields
  (for example `alert_risk_score` only when a confidence exists) instead of emitting `null`.
- Every scheduled source filters to its time window. An unbounded "newest N" with no upsert re-publishes
  the same items every cycle.

## Quoting in `playbookSrc`

If you build the object and `json.dumps` it (preferred), quoting is automatic.
If you hand-write flow YAML, double-quote and escape every expression, because `[ ] , : { } %` and a leading `$`
are YAML flow syntax. See [playbook-yaml-json.md](playbook-yaml-json.md).
