# Running playbooks and introspecting runs

Contents:
- Trigger a run and read the result
- Run and job documents
- Paging runs and jobs
- Runs stuck `active` with zero jobs
- Queueing and cancelling
- Job failure detail
- Component outputs and child runs
- Find your run: lag, baselines and nonces
- Sampling runs and aggregate metrics
- Verify by effect and read current record values

Routes below use the base paths in [tenant-inventory-api.md](tenant-inventory-api.md):
`{ORCH}` carries no version; each route names `v1` or `v2`.

## Trigger a run and read the result

`validation.valid: true` does not mean the playbook executes. Run it and read the job
results.

1. `POST {ORCH}/v1/playbook/{playbookId}/run` with body `{"data": {...}}` returns 201
   with an empty body and no run id. `data` becomes `$inputs`, filtered by the input
   schema ([inputs-schemas.md](inputs-schemas.md)). `{"inputs": ...}` returns 400.
2. A disabled playbook also returns 201 but creates no run. Enable it first, with
   `meta: {enabled: true}` on the v2 PUT or in the Canvas, and restore the posture
   after the test.
3. Find the run with `POST {ORCH}/v2/playbookrun/rql`, for example
   `{"rql": "eq(playbookId,<id>),sort(-id),limit(1)"}`, using the baseline and nonce
   rules below. The run list can lag the trigger by several minutes.
4. Read the computed value on the job, not the playbook: list jobs with
   `POST {ORCH}/v2/playbookrun/{runId}/job/rql`, then
   `GET {ORCH}/v2/playbookrun/{runId}/job/{jobId}/result`. Playbook-level `published`
   stays empty unless `publish:` maps a value out.

The `playbook` object embedded in a run is a frozen snapshot from execution time. An
older graph there just predates your last PUT; there is no separate draft store. That
snapshot is also the only change log the graph has: to date when a node was added or
re-mapped, compare `playbook.actions` key sets on runs from either side of a
behaviour change.

## Run and job documents

Rows are wrapped: the run is `items[].item`, not `items[]`. Unwrap with
`row.item ?? row` before reading any field, or every status reads as `undefined`.

A run carries `created`, `start`, `end`, `status`, `trigger`, `playbookId`,
`solutionId`, `timeout` and `error`. It has no `createdAt`; a filter on
`run.createdAt` matches nothing and suggests no run happened.

- `created` is enqueue time and `start` is execution start, so queue time is
  `start - created` and run length is `end - start`. Do not substitute `created` for
  a missing `start`; an `active` run legitimately has no `end`.
- There is no queue-depth or current-action field on the run. "Last action to run"
  comes from the jobs (the latest `end`).

A job carries the same `created` / `start` / `end` split plus `status`, `actionName`,
`type`, `result`, `host`, `pool`, `retry`, `delay` and `timeout`. The node's name is
`actionName`, not `name`. Job `type` values include `connectorAction`,
`transformation`, `recordAction`, `http`, `playbook` (a component call),
`conditional`, `loop`, `emitEvent`, `createVariables` and `updateVariables`. The
connector manifest is not on the job; map action name to connector through the flow
graph. Job `result` and `inputs` can hold sensitive payloads, so redact before
persisting.

Only executed actions get a job, so a missing job for a branch shows it did not run,
provided you read the whole job list (next section). See
[conditionals-failures.md](conditionals-failures.md).

## Paging runs and jobs

Page RQL as in [tenant-inventory-api.md](tenant-inventory-api.md) (Paging).

- `GET {ORCH}/v2/playbookrun/{runId}/job` returns one 10-row page and cannot be widened
  with query parameters. On a run with a loop, the 10 you get are often inner loop
  jobs, so the outer actions you are asserting on go missing. That breaks branch
  assertions both ways, and the quiet direction is the dangerous one: "the failure
  branch has no job" passes on a run that took it. Use
  `POST {ORCH}/v2/playbookrun/{runId}/job/rql` with `{"rql": "limit(100)"}` and page.
- Never audit a playbook by scanning all runs and filtering client-side. One busy
  playbook can fill every page. Query per `playbookId`, then walk children with
  `eq(parentPlaybookRunId,<runId>)`.
- Some builds reject `sort` or `limit` in `playbookrun/rql`. Probe yours before
  concluding run history is capped.

## Runs stuck `active` with zero jobs

Symptom: every new run sits `active` and its job list is empty, not even the
entrypoint, while the preceding `PUT /v2/playbook` returned 200 with no validation
errors.

Cause: action names must be unique across the whole playbook, including actions
nested in different `loop` nodes. Two loops with differently named loop nodes but
the same inner action names produce a document the runtime cannot load, and every
path in the playbook stops, including paths that never touch either loop. The PUT
validator does not catch it.

Response: treat "runs with zero jobs" as a document-load failure. Roll back to the
last snapshot first, confirm runs execute again, then rename the duplicated inner
actions before redeploying. Verify by a run that produces jobs, not by the PUT's 200.

## Queueing and cancelling

A new run waits behind earlier runs of the same playbook, so "nothing happened yet"
is usually queue, not failure. Let it drain; re-triggering lengthens the queue.

A job can sit `queued` with no `start` while the run is `active`. One cause is a
JSONata node whose `data` binds a very large value, such as a whole connector
response; bind the slice you need. See [jsonata-in-playbooks.md](jsonata-in-playbooks.md).

Cancel a playbook or component run with `POST {ORCH}/v1/playbookrun/{runId}/cancel`. It
returns 202 and the status flips when the engine stops the run; poll
`GET {ORCH}/v2/playbookrun/{runId}` afterwards.

- Send no body and no `Content-Type: application/json`. A JSON body fails request
  validation with a generic 400 `OpenApiInvalidRequestException`.
- 202 means accepted, not cancelled. A zero-job run (see above) may stay `active`
  after cancel because there is no job to stop; it does not block the queue.

## Job failure detail

Check the job record first, then the error endpoint:

| Case | Where the reason is |
|---|---|
| Connector exited non-zero | `job.message` and `job.execution.stderr` (the traceback) |
| `status: fail` with exit code 0 and an empty `message` | `GET {ORCH}/v2/playbookrun/{runId}/job/{jobId}/error`, returning `{name, traceback}` |

The error endpoint is a fallback and 404s for self-describing failures. The last
stderr lines are often TLS warning noise, so search the traceback for the raised
exception. Per-job reads are `.../job/{jobId}/inputs`, `.../result` and `.../error`;
`.../output`, `.../errors` and `.../logs` do not exist.

## Component outputs and child runs

A component's `publish:` map populates `GET {ORCH}/v2/playbookrun/{runId}/published`.
The run's own `published` field is only a size summary, and run-level `.../result` is
`{}`; results are per job.

Inside a parent flow, a called component's output is at
`$actions.<callNode>.result.published.<key>`, not `$actions.<callNode>.result.<key>`.
The call node's result is `{actions: {...}, published: {...}}`. The wrong path
resolves to nothing, the transform drops the `data` key, and the consumer silently
sees null. The REST job result endpoint shows the keys flattened, which is misleading.

A component with `publish: {}` can succeed and return `{}` to the parent. That does
not prove its HTTP call failed. To see what it did:

1. Query the child's runs with `eq(playbookId,<child-playbook-id>),sort(-id)`.
2. Pick the one whose `parentPlaybookRunId` equals your parent run id, not the newest.
3. Read the child's HTTP job result for `status_code` and `status_reason`.
4. Read what the parent passed with `GET {ORCH}/v2/playbookrun/{childRunId}/inputs`.

## Find your run: lag, baselines and nonces

The run list lags by minutes, and a stale page looks complete (200, same count with
any limit). Never conclude "the trigger never fired" or "the sensor is misconfigured"
from a run count. Re-poll on a delay of several minutes, and verify by effect before
changing any artifact on the strength of a missing run. A filtered query
(`eq(playbookId,...)`) can lag more than an unfiltered one, but neither is timely.

Baseline before you trigger: read the newest run id, fire, then poll for ids newer
than the baseline. Run ids are time-ordered, so compare them as strings client-side;
`gt(id,...)` and `lt(id,...)` in RQL return 400. When more than one run is newer than
the baseline, fail loudly instead of taking the newest. If your poller caps the page,
check whether it was capped before advancing a watermark past unread runs.

A run cannot be attributed to your request: the trigger returns no id, the run does
not store the submitted `data` or `correlationId`, and `eq(correlationId,...)` is not
a usable filter. So put a nonce you generate into the payload, and pick the run
whose first job result echoes it. Bounding `ge(start,epoch:<ms>)` to just after your
fire is weaker but better than `limit(1)`.

Do not run two test suites against the same playbook or fixture app at the same time;
each will read the other's runs as its own.

## Sampling runs and aggregate metrics

For "does this node ever succeed", one page is enough:
`eq(playbookId,<id>),ge(start,epoch:<ms>),sort(-start),limit(25)`. Mix the newest
successes with the newest failures before pulling jobs; a busy flow's page can be all
one status. Zero runs in a window is ambiguous, so re-ask without the date filter to
separate "idle" from "never ran".

For tenant-wide run health, read the rollup behind the Playbook Runs dashboard instead
of counting run documents: `POST {ORCH}/v2/playbookrun/metric/daily/rql`. Each row has
`playbookId`, `componentId`, `date`, `status`, `totalCount`, `averageDuration` and
`totalDuration` (run time in ms; there is no queue time here).

- Its status vocabulary is `successful` and `failed`, not the run's `success` and
  `fail`. Bucket defensively rather than hard-coding the set.
- Filters that work: `eq(status,...)`, `eq(playbookId,...)` and a date window
  `ge(date,epoch:<ms>),lt(date,epoch:<ms>)`.
- `date` is the UTC midnight bucket. Build windows from UTC midnights, or a local
  offset drops a whole day.
- Page it with the cursor idiom; one walk over the window covers every playbook.
- The `v1` metric route ignores the status filter. Use it, if at all, only for total
  runs per day.

## Verify by effect and read current record values

The strongest proof is the observable outcome: the record, asset or artifact the run
was supposed to change. For an asset move, list assets in the target tenant and check
the moved asset carries the target's `poolId` ([assets-pools.md](assets-pools.md)).

Read a record's current values with the record routes in
[tenant-inventory-api.md](tenant-inventory-api.md): by tracking id
(`GET {CORE}/app/{appId}/record/tracking/{trackingId}`), by record id, or through
record search. `values` are keyed by field id. `GET {CORE}/app/{appId}/record` returns
a blank `isNew: true` skeleton, so assert `isNew: false`. See
[record-reads-search.md](record-reads-search.md).

Job results prove what a run wrote, not what the record holds now:

- A `recordAction` job's result is the record as that action wrote it.
- A record-writing component's call result is only its published outputs; the record
  is in the child run's record-action job.
- To audit current state, take the newest write across every flow that touches the
  record, or read the record itself.

Diagnose from the run, job, result and error documents above. Log or support-bundle
tooling complements them when the user already has it; it does not replace them.
