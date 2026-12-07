# Flows and solutions

Contents:
- Object taxonomy: what "a playbook" means
- Create a flow inside a solution
- Read solutions and flows back
- Flow source rules
- Invoke a component from a flow
- Emit a flow event
- Action wiring and branching
- Config block for re-targetable flows
- Names: converge them and gate near-duplicates
- Move flows between solutions
- Cleanup

Triggers are in [triggers.md](triggers.md); webhook and flow-event sensors in
[sensors-webhooks.md](sensors-webhooks.md). To decide how many flows a request needs, run the pass in
[flow-decomposition.md](flow-decomposition.md) first. `{CORE}` and `{ORCH}` are defined in
[tenant-inventory-api.md](tenant-inventory-api.md).

## Object taxonomy: what "a playbook" means

Product hierarchy: playbook (container) → flow → actions and components.

| Term | What it is | Runs? |
| --- | --- | --- |
| Playbook (container) | Groups one or more flows. In Solution Builder this is the solution (`/solution-builder/solutions`, holds `playbookIds`). | No ([Playbooks Overview](https://docs.swimlane.com/turbine-user-guide/playbooks-overview.md)) |
| Flow | One execution path with one trigger; a `playbook/2` document at `/v2/playbook`. | Yes ([Flows](https://docs.swimlane.com/turbine-user-guide/flows.md)) |
| Component | Reusable, trigger-less building block (`/solution-builder/components`, also a `/v2/playbook` document). | Only when invoked ([Components](https://docs.swimlane.com/turbine-user-guide/components.md)) |
| Action | A single step, often a connector capability. | As a step ([Actions](https://docs.swimlane.com/turbine-user-guide/actions.md)) |

Over the wire all of these are "playbooks". If the user wants something that runs on its own, build
a flow inside a solution, not a component. Component creation is in
[component-lifecycle.md](component-lifecycle.md).

How to tell them apart at run time: `POST /v1/playbook/{id}/run` on a component returns 201 but no
run record appears in `/v2/playbookrun/rql`. A solution flow with `triggers: {}` behaves the same
way. Assert that a run record exists and reached `success`; never trust the 201. If `/run` produces
no record twice, question the object type, not the call.

## Create a flow inside a solution

1. `POST {CORE}/solution-builder/solutions` with `{"disabled": false, "referencedComponents": []}`
   (`content-type: application/*+json`). The response is the solution, and it auto-creates one
   flow named `solution_<solId>_playbook`. Reuse that flow; a `POST /v2/playbook` with the same
   name is a 400 "Playbook name already exists".
2. `PUT {CORE}/solution-builder/solutions/{solId}` with the full GET document (including `$type`,
   `uid`, `version`) to set `name` and `description`. A partial body can return `ErrorCode 5008`.
3. `PUT {ORCH}/v2/playbook/{pid}` with `{playbookSrc, meta: {enabled: true, solutionId}}`.
   `playbookSrc` may be YAML or JSON ([playbook-yaml-json.md](playbook-yaml-json.md)). Keep `meta` to
   those two keys; adding `customActionInputSchema` from the playbook body is a 400.

To add another flow to a solution:

- `POST {ORCH}/v2/playbook` with `{"playbookSrc": "...", "meta": {"enabled": false}}` and no
  top-level `name` (the name lives inside `playbookSrc`). Leave `solutionId` out of the POST meta;
  it can be rejected with a 400. Then `PUT {ORCH}/v2/playbook/{id}` with the same source and
  `meta: {enabled: false, solutionId}`, and PUT the full solution with the new id appended to
  `playbookIds`. If the POST is rejected, stop and tell the user rather than copying a flow id
  between solutions (see below).
- Send `Accept: application/json`. A successful POST returns 201 with the id at
  `.playbookDocument.id`. Without that header the 201 has no id at the top level, the caller
  records `undefined`, and the orphan surfaces only on the next create as
  `PlaybookNotUniqueNameException`. Assert the id was captured before moving on.
- One flow belongs to one solution. `meta.solutionId` must match the solution whose `playbookIds`
  lists it. A flow listed in two solutions shows no trigger in the canvas; never repurpose an
  existing flow for a second solution.

Until the PUT sets `meta.solutionId` and the solution lists the flow, the canvas cannot open it
(`/canvas/playbook-editor/{id}` wants the solution's id, not the flow's). Its only UI surface is
Operational Health filtered to the flow id (`…/canvas/activity/health?tab=runs&name={playbookId}`).
Create the solution first and finish both PUTs before you hand the flow over.

## Read solutions and flows back

- **Solution:** `GET {CORE}/solution-builder/solutions/{id}` returns `name`, `uid`, `version`,
  `playbookIds`. There is no `solution-builder/playbooks` collection (every variant 404s), and
  orchestration playbook routes do not accept a solution id. A wrapper that swallows a 404 and
  reports "0 rows" makes it look as if the content is missing; check the path first.
- **List solutions:** `POST {CORE}/solution-builder/solutions/filter?page=1&size=100` with `{}`
  returns `{totalCount, items}`. `size=200` has been rejected with a 400. Page through with `page`
  until you have `totalCount` items, and say so when a check saw only the first page.
- **Flow:** `GET {ORCH}/v1/playbook/{flowId}`. The name is at `playbook.name`, not the envelope;
  `solutionId` and `enabled` are on the response's top-level `meta`, not `playbook.meta`.
  `/v2/playbook/{id}` is PUT-only. Read source from `meta.src` ([component-lifecycle.md](component-lifecycle.md)).
- **Query flows:** `POST {ORCH}/v1/playbook/rql`. Rows are wrapped (`items[].item`); unwrap with
  `items.map(x => x.item ?? x)` or every `id` reads `undefined`. Page with `limit(100)` plus an
  offset ([tenant-inventory-api.md](tenant-inventory-api.md)). New writes can take a while to appear in RQL;
  a direct GET by id works at once.
- **A member-flow PUT does not bump the solution's `version`.** A User Content version comparison
  cannot see a flow-logic change, so republish after any flow write and never use the container
  version as a change detector.

## Flow source rules

- The flow `title` and `description` are capped ([playbook-put-shapes.md](playbook-put-shapes.md),
  [playbook-yaml-json.md](playbook-yaml-json.md)). Keep long names on the solution's Core record.
- Do not copy component root keys (`publish`, `environment`, `inputs`) from a compiled GET into a
  flow's `playbookSrc`; the PUT rejects them without naming them.
- Pass `playbook.name` from the live flow when you re-PUT; do not mint a second name.
- More required shapes and limits: [playbook-put-shapes.md](playbook-put-shapes.md).

## Invoke a component from a flow

A flow calls a component with a connector-type node:
`{"type": "connector", "action": "$playbook.component_<componentId>_playbook", "asset": "", "inputs": {…}}`.
`<componentId>` is the component's base62 document id, not the 24-hex playbook id. Inputs map to the
component's declared inputs by name with `{ $:ref: … }`.

- No `referencedComponents` array is needed on the flow. `meta.playbooks` is derived by the server
  from the `$playbook.` refs; never author it. An entry can outlive the ref, so treat it as a
  packaging hint and grep the actions when it matters.
- The node must not carry `assetProxy`; the PUT rejects it without naming it.
- Read the result through a transform. Refs from a `heroAI` or `recordAction` input straight to
  `$actions.<Invoke>.result.<field>` have resolved empty. Bind the whole result
  (`data: {out: {"$:ref": "$actions.<Invoke>.result"}}`) and navigate inside the expression.
- `result.published.out` is often a JSON string. Parse it with `$stringJsonParse` before a boolean
  gate or a downstream input, or the gate silently routes down the wrong branch.
- When you need only a transform, inline it in the flow: one pass, no child run per item. Invoke a
  component when you want its packaged contract reused across flows.

## Emit a flow event

```yaml
emitEvent_xxxxx:
  type: emitEvent
  inputs: { sensorName: TEST_FLOW_EVENT, eventData: { Triangle: foo, Circle: true } }
```

Wire it like any action. The target flow needs a saved `flows` trigger on a flow-event sensor of
that name ([sensors-webhooks.md](sensors-webhooks.md)); save it and refresh the UI before another
flow's emit can select it.

- Build `eventData` from what the consumer flow actually reads, not from a sibling tenant's emit or
  an empty stub. Packaged senders on different tenants can expect different envelopes.
- A transformation action publishes under its entrypoint key:
  `entrypoint: 'email'` publishes at `$actions.Prepare_Data.result.email`, not at `result`. Check the
  job result shape before you wire refs.

## Action wiring and branching

- A plain action has at most one `on-success` target. Two targets in one `on-success` is not a legal
  shape, even when validation passes.
- Branch with a `conditional` (`conditions: [{action, condition}]` plus `else`), or fan out with a
  `parallelGroup` (`entrypoints` listing one action per branch, with nested `actions`). See
  [conditionals-failures.md](conditionals-failures.md).
- A multi-entry `on-success` in first-party components is a conditional's branch encoding, not
  precedent for fanning out from a plain action.
- Keep `on-failure` and `on-complete` as `[]` unless you wire them on purpose.
- To run an independent side branch, chain it linearly off a conditional.

## Config block for re-targetable flows

Never scatter per-tenant literals across actions, and never stitch several `$:ref` templates into
one string (`"{ $:ref: …base } { $:ref: …path }"`).

- Make a `Config` transformation the entrypoint. It returns one object with fully formed values;
  build complete URLs inside the expression (`$base & "/api/search"`).
- Every action references `$actions.Config.result.config.<key>` with a single `$:ref`.
- Moving the flow to another tenant means editing one block.
- With a connector, the asset usually carries the base URL, so the action needs none.

## Names: converge them and gate near-duplicates

- **Converge the name on reuse.** A reuse-or-create builder that carries `name: existing.playbook.name`
  forward makes whatever the first create stored permanent (for example `placeholder`). If the stored
  name differs from the intended one, check whether anything invokes it (`$playbook.<name>` in any
  playbook's compiled object or `meta.src`), and if nothing does, rename it and log the change.
- **A near-name check must be tested directly,** because every redeploy reuses by exact name and
  skips it. Two bugs to avoid: test containment before any length-difference bail-out (`X - Ingest`
  inside `X - Ingest Router` differs by six characters), and do not filter out candidates that
  normalize to the target (`x_render_template` against `X - Render Template` is the strongest
  signal). Give containment a minimum length (about six normalized characters).
- Use one shared comparison for components, flows and sensors, and cover it with an offline test
  that asserts both directions: your own names must not trip it, and each typo class must.
- Build the test fixture from names read back from the tenant, not from memory.
- Treat a near-name hit as a confirm prompt with a recommended answer, not an error; short names
  legitimately sit inside longer ones.
- After renaming anything in the tenant, grep your build scripts for the old name in the same turn,
  or the next run recreates it under the old name.

## Move flows between solutions

Flow membership changes can delete content, so test the order on a disposable flow first and
snapshot before you start (archiving-turbine-tenants).

- Safe order: `PUT` each flow with the new `meta.solutionId`, add it to the target solution's
  `playbookIds`, and only then remove it from the source.
- Removing a flow id from a solution's `playbookIds` can delete the flow (and its flow-event
  sensor), even after `meta.solutionId` points elsewhere. Do not trim the old list by API.
- Do not delete a legacy solution that still lists live flow ids; that cascades to its flows.
  Retire it with `disabled: true` and a retirement description.
- `PUT` with `referencedComponents: []` has not cleared stale component ids. Clear them in the
  Solution Builder UI, or mint a fresh solution.
- Flows minted by an earlier deploy and missing from your build manifest stay on the tenant and can
  raise `Component with name "component_…_playbook" was not found` errors. Find them by title and
  delete them.

## Cleanup

- Component: `DELETE {CORE}/solution-builder/components/{id}` returns 200 and cascades its playbook.
- Stray flow: `DELETE {ORCH}/v1/playbook/{id}` returns 200 (`/v1`, not `/v2`). Check the flow-event
  cascade trap ([sensors-webhooks.md](sensors-webhooks.md)) before deleting a flow that declared a
  sensor.
- A failed `POST /v2/playbook` can still create the playbook record, so duplicates accumulate.
  Resolve by name or title and delete the extras.
