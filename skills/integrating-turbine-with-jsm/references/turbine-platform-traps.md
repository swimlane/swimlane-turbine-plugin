# Turbine platform traps hit by JSM builds

Contents:
- Transformations
- Graph legality
- Failure edges
- Publishing
- Deploys
- Concurrency

These are general Turbine behaviors that JSM work tends to hit. The building-turbine-playbooks skill covers most of
them in depth.

## Transformations

1. **A transformation sees only what `inputs.data` maps.** There is no implicit `$event`, `$actions` or `assets`
   context. With `data: {}` the expression evaluates against undefined, returns a plausible wrong answer, and the run
   still reports success. Offline JSONata tests feed the context directly, so they cannot catch this.
2. `inputs.data` can redefine any path the expression mentions. An expression reading `event.data.body.issue` may be
   fed `{"$:ref":"$actions.<Fetch>.result.published.issue"}`. Never diagnose a transform from its expression alone.
3. A transformation's result is keyed by its name: `$actions.<Name>.result.<key>`. The short path is undefined and
   the dependent conditional never fires, with no error.
4. A called component's `.result` is wrapped `{actions, published}`. Read `$actions.<callNode>.result.published.<key>`.
5. A new node must not reuse another node's `inputSchemaReferenceId` or `outputSchemaReferenceId`. The v2 PUT
   rejects the playbook with a bare `400 PlaybookValidationException`. Clone a template with no schema refs.
6. A node `description` over the cap (building-turbine-playbooks, `references/playbook-yaml-json.md`) rejects the v2 PUT, and the error reads like a
   malformed node. The last line is the one that matters. Never truncate a validator message, and assert the limit
   offline (validating-turbine-content checks it).

## Graph legality

**Branches fan out; they do not fan back in. One inbound edge per node.** A merge is illegal even when the edges are
mutually exclusive. An illegal merge PUTs fine, draws no validator complaint and runs green, so a passing PUT is not
evidence of a legal graph.

Legal replacements, in preference order:

1. Reorder so the branching work comes last; then there is nothing to merge onto.
2. `on-complete` instead of `on-success` plus `on-failure` to a skip node. This removes the merge only when the failing
   action is the sole feeder of the shared node.
3. Fold routing-only conditionals into the upstream transform. Read a flagged conditional before deleting it;
   some guard destructive writes.
4. `parallelGroup` when two branches must both run and the mainline continues once afterwards. Use `on-complete` on
   the container: a group with a failed nested action reports `fail`, so `on-success` drops the downstream leg.

`else: ""` is the terminal encoding, not a dangling edge. An audit that counts blank targets as a node reports huge
fake fan-in; filter falsy targets first.

A nested scope is its own graph. `parallelGroup` and `loop` nodes carry their own `actions` and `entrypoints`.
A nested action may reference a node in an ancestor scope, so dangling-edge checks must walk the scope chain.
A typo in a group's `entrypoints` means the branch never runs, with no error.

The validator reports nested nodes as dotted paths (`Group.Action`), while `playbookrun` job names stay flat
(`Action`). Match both forms in run-history checks.

Run a shared, tested preflight before every PUT: fan-in, fan-out, dangling edges, missing group entrypoints, and the
`description` cap on the playbook and every action.

## Failure edges

How `on-failure` and `on-complete` affect run status, how to re-raise, and where a failed `http` action's status code
lives are in building-turbine-playbooks, `references/conditionals-failures.md`. An outer node can read results from
inside a `parallelGroup`.

Selective fail-open: when a deleted Jira issue makes the enrich fetch 404, swallow only 404. Every other outcome
(401, 403, 429, 5xx, no status) means the run could not tell, and must stay loud. Route
`Fetch -(on-failure)-> Classify -> Gone? -(yes)-> terminal no-op / -(else)-> re-raise`, keep the on-success path
unchanged, make the classifier always emit a real boolean, and test `$number(status) = 404`, not a substring.

A run that ends on a deliberate no-op writes no record, which looks like a real drop. Classify on the node, not on
the absence of a write.

## Publishing

Action-level publish reaches the caller at `$actions.<callNode>.result.published.<key>`, on either branch, and takes
precedence over playbook-level publish. That makes "duplicate the terminal reporter per branch" a legal replacement
for a merge in a component.

- Keep the key set identical across every clone, read from the pre-fix playbook-level publish. A caller reading a
  key the component stopped publishing gets null, not an error.
- A reporter on a path where an upstream object never existed publishes fewer keys; JSONata omits undefined.
- When you probe this, ship the broken shape too as a negative control and require it to come back empty.

## Deploys

- `GET /v2/playbook/{id}` returns 404; v2 is PUT-only. Read with `GET /v1/playbook/{id}` (or
  `POST /v1/playbook/rql {"rql":"eq(id,<id>)"}`, then `items[0].item.meta.src`) and take `meta.src`, the authoring
  source. The compiled `playbook` object on the same document is not a lossless authoring form.
- `meta.src` is YAML for most playbooks (a Canvas save pretty-prints it) and JSON when Canvas-clean. A scanner that
  only `JSON.parse`s skips most of a tenant.
- `PUT /v2/playbook/{id}` takes `{playbookSrc: JSON.stringify(src), meta:{enabled}, dependencies:{schemas:[…]}}`.
  **Carry all existing schemas verbatim.** `jsonSchema` must be a JSON string, not an object
  (an object gives `400 OpenApiInvalidRequestException`).
- `GET /v1/schema/playbook/{id}` returns `{"schemas":[…]}`, not the RQL `{items:[{item}]}` envelope, and
  `sharingUid` hangs off `row.meta`. Parsing it the RQL way returns an empty list, and an empty list on a v2 PUT drops
  every schema while the PUT still answers 200. Count the schemas back after the PUT.
- Mutate the live `meta.src`; do not redeploy from a builder template, which silently reverts what landed since.
  Playbook PUTs are whole-document last-writer-wins: read the live source just before the PUT, and re-read after.
- Adding a new `http` action can fail validation on a playbook where existing ones are accepted. Put the http call in
  a separate component and call it with a `type:"connector"` node.
- `meta.validation.valid` on the playbook document is persisted state, not a live check; it can read `true` on a flow
  with illegal merges. Validate with the validating-turbine-content skill before and after the write.
- Mature playbooks rarely validate clean: the validator cannot see through a transform's output, so conditionals on
  `$actions.X.result.ctx.flag` yield `cannot access property` messages. The check that means something is "no new
  message versus the pre-change source". Normalize node paths before diffing.
- The v2 PUT response has no `validation` block, so "the PUT returned 200" and "the platform considers this valid"
  are different claims.
- Delete an orchestration task before its playbook. Once the playbook is gone, `DELETE /orchestrationtask/{id}`
  returns 500 and the task can only be `PUT disabled:true`.

## Concurrency

One issue fires several webhooks, each starting its own ingest run; bursts of several runs in a second are normal.

- The failure mode is lost updates, not duplicate cases. The upsert is keyed on the issue key, so concurrent writers
  converge on one record and overwrite each other. Measure surviving field values, not row counts.
- Most emitted fields are a pure function of a settled issue, so last-writer-wins usually costs nothing. The fields
  that differ between fetches are live counters (SLA timers) and the raw issue object. Re-check after any change to
  the customer's automation rules or webhook subscriptions.
- A create-path delay aligns read order with write order; do not remove it as a "concurrency fix". Removing it moves
  the create's read back into the population race and lets a slower enrich run write older data after it.
- Measure the `[fetch .. write]` critical section, not run-window overlap.
- **Pools do not serialize runs.** Concurrent runs under one pool overlap fully, and `pool:""` resolves to `$default`.
  `pool` is an unvalidated string: a v2 PUT accepts `"$:ref:event.data.body.issue.key"`, and then every run fails
  with no job created. Pools group agents for network isolation and availability
  ([Pool Assignment](https://docs.swimlane.com/turbine-user-guide/pool-assignment)); they have no lock or queue concept.
- A whole-document `PUT /app/{id}` is last-writer-wins with no precondition. Snapshot the pre-image, re-GET just before
  the PUT and abort if `version` moved, and coordinate app writes with anyone else editing the same app.
