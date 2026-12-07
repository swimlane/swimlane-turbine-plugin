# Component lifecycle: create, find, edit, run and roll back

Contents:
- Create a component: the write order
- Find components
- Edit in place
- Build by clone-and-rewire
- Read and edit a live playbook
- Run a playbook and read the result
- Design patterns for reusable components
- UI links
- Delete
- Roll back

The HTTP contract and a create driver live in the creating-turbine-components skill. Shapes the v2
playbook PUT requires are in [playbook-put-shapes.md](playbook-put-shapes.md). `{CORE}` and `{ORCH}` are
defined in [tenant-inventory-api.md](tenant-inventory-api.md).

## Create a component: the write order

A component is three writes across two surfaces, plus a final metadata PUT:

1. `POST {CORE}/solution-builder/components`: a minimal shell. Save `id` and `playbookId`.
2. `PUT {CORE}/solution-builder/components/{id}`: the full returned object with `name` and a real
   one-sentence `description` (what it does and when to call it). A duplicate name is
   `400 {"ErrorCode":25007}`.
3. `PUT {ORCH}/v2/playbook/{playbookId}`: `playbookSrc`, `meta`, `dependencies.schemas`.
4. `PUT {CORE}/solution-builder/components/{id}` again, last, with `name`, `description` and
   `referencedComponents`.

The playbook PUT in step 3 resets the component name to `New Component` and `referencedComponents`
to `[]`, with no error. So write them again after the playbook save, then read the component back
and fail if the name did not stick; a 200 on the name PUT proves nothing.

- `referencedComponents` lists the base62 ids of components this one calls
  (`$playbook.component_<subId>_playbook`). Runtime resolves sub-calls without it, but solution
  membership and `.ssp` dependency resolution use it.
- A too-long playbook `description` ([playbook-yaml-json.md](playbook-yaml-json.md)) fails step 3 after the shell exists,
  leaving a half-built component. A builder that finds by exact name recovers on re-run; one that
  creates blindly forks a second component.
- Adding a node that has its own schema refs means shipping every existing schema doc plus a fresh
  pair for the new node in `dependencies.schemas` ([inputs-schemas.md](inputs-schemas.md)).

## Find components

`POST {CORE}/solution-builder/components/filter?page=1&size=100` (solutions:
`…/solutions/filter`) returns `{totalCount, items}`.

- `page` and `size` are query parameters (defaults page 1, size 100), not body fields. Page until
  you have `totalCount` items. Assert on `totalCount`, never on `items.length` of one page.
- The body is a property-match object, not RQL. It accepts ids, intents and flags as well as
  `name`. `name` is a case-insensitive substring match that also matches the description, with no
  wildcards.
- Unknown body keys are ignored, so `{"rql": "eq(name,X)"}`, `{}` and `{"name": ""}` all return an
  unfiltered page. A name check built that way reads unrelated components.
- For a name pre-flight, filter by `name`, then compare names exactly on your side. A substring hit
  is not a match, and no hit on a single capped page is not proof of absence.
- To sweep for near-duplicates, filter by a stem (`{"name": "annot"}`) and compare normalized names
  ([flows-solutions.md](flows-solutions.md)).
- When you already know the id, `GET {CORE}/solution-builder/components/{id}`. On a tenant where
  the id does not exist, that GET returns 400, not 404; ids differ between tenants, so compare
  across tenants by `uid`.
- A `/canvas/playbook-editor/{base62Id}` URL is usually a solution, not a component. The solution's
  `playbookIds[]` lists its flows ("Flow N" is the Nth entry). There is no
  `solution-builder/flows` collection.

## Edit in place

One `POST` mints the shell; everything after is `PUT` to the same ids. Iterating means repeated
`PUT {ORCH}/v2/playbook/{playbookId}`. A duplicate-name `25007` means "update the existing one":
resolve it and PUT; never DELETE and re-POST, which mints a new id and breaks references.
The component `version` tracks the Core record, not playbook saves.

## Build by clone-and-rewire

Past a single transform, clone a working playbook instead of hand-writing YAML: read it with
`POST {ORCH}/v1/playbook/rql` and `{"rql": "eq(id,<playbookId>)"}`, copy its action shapes, rewire
`inputs`, expressions and routing, and PUT the result as `playbookSrc` (`json.dumps` of the object
is valid; see [playbook-yaml-json.md](playbook-yaml-json.md)). Bisection rules are in
[playbook-put-shapes.md](playbook-put-shapes.md).

- Within a tenant, cloning a component's `meta.src` (replace `component_<docId>_playbook` with the
  new id) and reusing its schema docs verbatim validates on the first PUT.
- Across tenants, start from the destination's own `meta.src`. The playbook `name`, schema
  `sharingUid`s and schema doc ids are destination-scoped; overwrite only the action graph and
  expressions, and retarget tenant constants and asset names.

## Read and edit a live playbook

- `/v2/playbook/{id}` is PUT-only, and there is no `/v2/playbook/rql`. Every read is v1:
  `GET {ORCH}/v1/playbook/{id}` or `POST {ORCH}/v1/playbook/rql`.
- The v1 read does not mirror the v2 write. What a v2 PUT sends as top-level `playbookSrc` and
  `dependencies.schemas` comes back as `meta.src` and `meta.schemas` (a list of `sharingUid`
  strings), with the compiled graph under `playbook` and no `dependencies`. A backup that reads
  `dependencies.schemas` captures nothing. `meta` also carries `assets`, `pools`, `enabled` and
  `validation.valid`.
- Edit from `meta.src`, never from the compiled `playbook` object. Re-PUTting compiled validates but
  strips designer-only state. If a user has edited the playbook in the designer, make further changes
  in the designer, or from `meta.src`.
- `meta.src` is YAML on a component you have not PUT yet and whatever you sent afterwards (JSON if
  you sent JSON). Parse it with a YAML parser, which accepts both.
- RQL matches the top-level document. A playbook's name is at `playbook.name`, so
  `eq(name,"component_<id>_playbook")` returns nothing. Resolve by `eq(id,…)`, then assert
  `playbook.name` and `playbook.title`.
- A builder that re-runs after a migration must find nodes by either the old or the new action name.

## Run a playbook and read the result

- `POST {ORCH}/v1/playbook/{id}/run` with `{"data": {…}}`. A bare `{}` is a 400. The response is 201
  with an empty body, so find the run by polling RQL against a pre-run baseline:
  `eq(playbookId,<id>),sort(-id),limit(n)`. A SQL-like filter is accepted and returns nothing, which
  reads as "never ran".
- Job payloads on a run can be elided to `{"dataSizeInBytes": N}`. The job list
  (`GET /v2/playbookrun/{id}/job`) still shows `actionName` and `status`; to learn why a branch
  declined, replay the deployed expression offline. More in [runs-debugging.md](runs-debugging.md).

## Design patterns for reusable components

- **Trigger-agnostic components.** To turn a button-triggered, case-coupled flow into a reusable
  component: keep `triggers: {}`, replace reads of `$event.data.record.values['…']` with `$inputs.*`
  (declared in the input schema), and drop the trailing `recordAction` that couples it to one app.
  Replace per-vendor case fields with a typed input (for example `targets: []`) and a gate
  transform. Test the gate with one and with several targets.
- **Loops.** `loop: {type: "for", each: {…}, parallel: true|false}`; `type: "for"` is For Each and
  `parallel` is the "Run in parallel" switch. Use `parallel: true` for independent per-item work the
  target can absorb; keep `false` when order matters, items share a rate limit, or parallel writes
  cause errors. This is separate from `parallelGroup` (branch fan-out).
- **No ticket keys in tenant-facing descriptions** or customer docs; use the project name.

## UI links

- Component editor: `…/account/{acc}/tenant/{ten}/canvas/component-editor/{componentId}`.
  `/solution-builder/components/{id}` is an API path; do not hand it to a user as a link.
- Flow editor: `/canvas/playbook-editor/{solutionId}`, with the solution's base62 id.
- Runs: the run-detail URL `…/orchestration/runs/{runId}` has 404'd on Canvas tenants. Link to
  Operational Health instead:
  `…/canvas/activity/health?tab=runs&name={playbookId}&timeRange={startMs},{endMs}`, where `name` is
  the 24-hex flow id or `CMP_{componentId}`.

## Delete

`DELETE {CORE}/solution-builder/components/{id}` returns 200 and cascades the component's playbook.
Delete the component, never its playbook first: the reverse strands the component (its DELETE then
returns an empty 500 and the GET still succeeds). A bulk teardown must delete owners before the
documents they cascade. A deleted component's id returns 400 on GET. See also
[consistency-repairs.md](consistency-repairs.md). Ask before deleting; it cannot be undone.

## Roll back

For snapshot and restore, use the archiving-turbine-tenants skill. The platform has two different
rollback models:

- **Applications have server-side revision history.**
  `GET {CORE}/app/{id}/history/paginated?page=&size=&sort=1` returns
  `{hasNextPage, items, totalCount}`; each item's `version` holds the full prior application inline.
  Merge it over the live `GET {CORE}/app/{id}`, keeping the live document's identity, version,
  permissions and audit fields, then `PUT {CORE}/app/{id}`. Page with `hasNextPage`.
- **Flows and components have no revision history.** Solution Builder history covers the builder
  record (name, description, `referencedComponents`), not the flow graph. Roll back by re-PUTting a
  captured `meta.src`:
  `PUT {ORCH}/v2/playbook/{playbookId}` with `{playbookSrc: <captured meta.src>, meta: {enabled: true}, dependencies: {schemas}}`.
  Restringify each schema as `{jsonSchema: JSON.stringify(obj), sharingUid}`. The restore is byte
  exact.
- **A deleted component cannot come back with its old id.** Restore means a fresh shell plus the
  captured source, with `component_<oldId>_playbook` replaced by the new id; anything that
  referenced the old id must be rewired.
- **Who changed what:** the account audit log
  (`GET {origin}/api/public/audit/account/{account}/auditlogs?tenantList={tenant}&includeAccount=true&pageNumber=&pageSize=&fromdate=&todate=`)
  is high-volume; `fromdate` and `todate` are lowercase and UTC, and there is no server-side actor
  filter. `authenticationType` tells an interactive session (JWT) from an automated job (PAT). It is
  not a rollback source.
