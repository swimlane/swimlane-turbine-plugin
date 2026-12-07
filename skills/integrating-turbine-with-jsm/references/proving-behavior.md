# Reading runs and proving behavior

Contents:
- Proof routes
- Reporting status

The recurring failure in this domain is a false green. Each item below is a route that can answer
reassuringly when you have measured nothing.

## Proof routes

- **Read the whole job list.** `GET /v2/playbookrun/{id}/job` returns only the first page, and an ingest often
  runs more nodes than that, so a short list reads as "that node never ran". Use `POST /v2/playbookrun/{id}/job/rql`
  and page to the end (paging rules: building-turbine-playbooks, `references/tenant-inventory-api.md`).
  Do not make an absence claim over a list you did not finish reading.
- A transformation's payload is not inline on the job. `job.result` is a stub `{dataSizeInBytes: N}`;
  read `GET /v2/playbookrun/{runId}/job/{jobId}/result`.
- `GET /v2/playbookrun?playbookId=…` can return an empty page for a playbook that has runs. Find runs with
  `POST /v2/playbookrun/rql` `{"rql":"eq(playbookId,<id>),sort(-id),limit(1)"}`. Never conclude a wiring failure
  from an empty run query until the query shape is proven.
- Query runs per `playbookId`, never "all runs"; other playbooks fill the page on a busy tenant.
- "Newest completed run" is not "my run". Capture the newest run id before you trigger, accept only
  `run.id > sinceId`, and check that the run's own write-node job result contains the value you claim.
- Attribute a run to a record before reading it as proof. Match on a discriminator the run publishes
  (the issue key), never on the values under test.
- A manual run carries `name: "turbine.playbook.executeTest"` in its trigger payload and has no `previous`,
  so a gate that depends on `previous` always declines on a manual run. Prove those legs with a real record edit.
- `GET /v2/playbookrun/{id}/trigger/data` returns the full trigger envelope; the run document's copy is elided.
  Replay it verbatim with `POST /v1/playbook/{id}/run` and `{data: <envelope>}`. `{inputs:{…}}` is the wrong key
  (`400 OpenApiInvalidRequestException`), and `POST /v2/playbook/{id}/run` returns 404.
- Read a record by tracking id with `GET {CORE}/app/{appId}/record/tracking/{trackingId}`. Record `values` are keyed
  by field id; resolve key to id from `GET {CORE}/app/{appId}` and never hardcode ids.
- Search records with `POST {CORE}/v2/record/search`, and page it to the end. A sweep that stops early is blind to
  the newest records, which are usually the ones you want. Proof of absence needs an exhaustive tracking-id walk.
- `GET /app/{appId}/record` with no id returns a blank `isNew:true` skeleton with a 200. Assert `isNew:false`.
- `POST {CORE}/solution-builder/components/filter` accepts ids, intents and flags as well as `name`, and `name`
  also matches the description. `page` and `size` are query parameters (defaults `page=1`, `size=100`), not body
  fields. Page through it before you conclude a component does not exist, and confirm a name hit by its `playbookId`.
- Empty-body 200s are a recurring false empty. The orchestration base is
  `{ORIGIN}/orchestration/api/account/{a}/tenant/{t}`; a wrong base can return 200 with an empty body, so a
  `meta.src` read yields `''` and every scan reports zero findings. Assert the row count before concluding "unused".
- Record routes are Core-based (`{ORIGIN}/api/account/{a}/tenant/{t}`); most run routes are orchestration-based.
  A 404 from the wrong base does not mean "record not found".
- A zero exit code, a 200 and a green run are all compatible with nothing having happened. Ask what a green result
  would look like if the fix were absent. A check that bypasses the node under test is zero evidence.

## Reporting status

Name the rung (`built` / `wired` / `armed` / `proven` / `accepted`), never a percentage. JSM integrations often sit
at wired but not armed, because the next step is customer-owned: a webhook subscription change, an agent licence,
a service-desk permission, a confirmed field crosswalk, or a disposable ticket.

Ask for one disposable ticket, once. A claim hop, an accepted transition, a mid-walk stall and any screen-gated
field all need the same precondition. Every claim-ready candidate is a live ticket, and claiming one assigns
a real person.
