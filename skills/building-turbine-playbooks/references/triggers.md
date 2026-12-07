# Flow triggers: schedules, records and Playbook Buttons

Contents:
- Trigger types
- Schedule (cron) triggers
- Record triggers and their OrchestrationTask
- Record trigger conditions
- Playbook Button triggers

Triggers live on a flow, not on a component or a solution ([flows-solutions.md](flows-solutions.md)).
Webhook and flow-event sensors are in [sensors-webhooks.md](sensors-webhooks.md). `{CORE}` and
`{ORCH}` are defined in [tenant-inventory-api.md](tenant-inventory-api.md).

## Trigger types

| Key in `triggers` | Shape | Use |
| --- | --- | --- |
| `schedules` | `[ { cron: "*/30 * * * *" } ]` | Cron. Only `cron`, no `set-inputs`. |
| `records` | `[ { <key>: { if: {...} } } ]` | Record create or update. `<key>` must equal an `OrchestrationTask.name`. |
| `flows` | `[ { FLOW_EVENT_NAME: { if: true } } ]` | Flow event: the target of an `emitEvent`. |
| `sensors` | `[ { Sensor_Name: { if: true } } ]` | Webhook. `Sensor_Name` is the sensor's `meta.name`. |
| `events` | `[ { <id>: { if, set-inputs, post } } ]` | Event triggers. |
| Playbook Button | Not a manifest key; the flow keeps `triggers: {}` | A button on an application record. |

Do not combine `schedules` and `records` on one flow with a runtime router; the trigger panel can
fail to load. Use two flows in one solution (cron ingest, record update).

## Schedule (cron) triggers

- A scheduled ingestion is a flow inside a solution, not a component with a trigger added. A
  component with `schedules` validates but is the wrong object.
- A scheduled run gets default or empty inputs. Put per-tenant settings in a Config block
  ([flows-solutions.md](flows-solutions.md)), not in `$inputs`.
- To verify, let the schedule fire, then poll `/v2/playbookrun/rql` for a run record and read its
  jobs ([runs-debugging.md](runs-debugging.md)).

## Record triggers and their OrchestrationTask

A record trigger is two documents, and both must agree:

1. The flow manifest: `"triggers": {"records": [{"<key>": {"if": {...}}}]}`.
2. A Core `OrchestrationTask`: `POST {CORE}/orchestrationtask` with `name` = `<key>`,
   `playbookId` = the flow id, `applicationId` = the app, and `triggers[0].conditions` holding
   `{"key": "if", "value": <JSON.stringify(sameIfObject)>}` plus `hasRecord`, `onRecordCreate`,
   `onRecordUpdate`.

Without the task, export fails with `OrchestrationTask with name "…" was not found`.

- **The key is an opaque trigger id.** A key like `ay594` looks like a field id but resolves only
  against `OrchestrationTask.name`, not `app.fields[].id`.
- **The flow does not name its application.** `meta.applications` is derived from `recordAction`
  targets, so a flow that only reads the record reports `[]`. Identify the app from the field keys
  the condition and transforms read (`$event.data.record.values['…']`), matched against
  `GET {CORE}/app/{id}`, or from the task's `applicationId`.
- **Both switches must be on.** The flow needs `meta.enabled: true` and the task `disabled: false`.
  An enabled task with a disabled flow registers but never fires.
- **A manifest-only edit is a silent half-change.** Changing the `if` through
  `PUT /v2/playbook/{id}` returns 200 and reads back correctly from `meta.src`, while the task row
  still holds the old condition. Update the task in the same turn: `GET {CORE}/orchestrationtask`,
  find the row whose `name` is the key, and `PUT {CORE}/orchestrationtask/{taskId}` with the whole
  document, rewriting only the `if` entry. Then compare the two.
- **Build once, then add the task.** Create the flow with one PUT, then POST the task. Re-PUTting
  the flow to fix a trigger that does not fire can orphan the binding; rebuild cleanly instead.
- **Keys can collide.** The builder can mint the same key for two flows, so both tasks get the same
  uid, the export writes one zip member twice, and the target import dry run fails with
  `errorCode: 0`. Re-key one flow, POST a task whose `name` is the new key, then remove the stale
  row. Do not PUT a new uid onto an existing task (the old uid is kept), and do not delete the task
  first (that empties `triggers.records` and `meta.src` on the flow).

## Record trigger conditions

Copy a live condition rather than writing one from scratch. `GET {CORE}/orchestrationtask` returns
every task with its stringified `if`, which shows the operator vocabulary: `$:and`, `$:or`, `$:not`,
`$:ref`, `$:match`, `$:neq`, `$:def`, `$:ndef`, `$:empty`, and the `{ignoreCase}` option. Each clause
is an array `[ {"$:ref": <left>}, {"<op>": <right>}, {options} ]`.

- **Non-empty test:** `{"$:not":[{"$:ref":"$event.data.record.values['customer-name']"},{"$:empty":true}]}`.
  `$:empty` is a sibling inside the `$:not` array, not a wrapper.
- **"Populated or changed" needs two branches.** A single clause "is set and differs from
  `$event.data.previous`" misses the first population, because the previous value is undefined and
  the `$:not $:match` clause does not evaluate true. Use `$:or` of
  `[previous $:empty AND current $:not $:empty]` and
  `[current $:def AND $:not $:empty AND $:not $:match previous]`.
- **Key spaces differ.** The trigger event uses field keys (`values['sync-token']`); record API
  reads and writes use the internal field ids.
- **Never trigger on a field your own integration writes back;** that is a feedback loop. Trigger
  on the field that carries the analyst's intent. For two-way sync, an echo guard can fire only
  when a sync token is unchanged, with the peer minting a fresh token on every write.
- A manifest trigger with no condition (`{"<key>": {}}`) is accepted and fires on every change.
  Prefer a real condition that you can mirror on the task.

## Playbook Button triggers

A Playbook Button is wired on the application, not in the flow manifest
([Swimlane docs: Playbook Button Triggers](https://docs.swimlane.com/turbine-user-guide/playbook-button-triggers.md)).
The flow keeps `triggers: {}`. Two pieces:

1. A Core `OrchestrationTask`: `POST {CORE}/orchestrationtask` with
   `{ playbookId, type: "playbook", name: "<button label>", applicationId, inputMapping: [],
   outputs: [], triggers: [], isComplete: true, disabled: false }`. Reuse by
   `(applicationId, playbookId)` to stay idempotent.
2. An `OrchestrationTaskLayout` element in the app layout:
   `{ $type: "Core.Models.Layouts.OrchestrationTaskLayout, Core", name, helpTextType: "none",
   helpText: " ", orchestrationTaskId, layoutType: "orchestrationTask", id: <hex24>, row, col,
   sizex, sizey }`. Append it to `app.layout` and `PUT {CORE}/app/{id}` with the full app document.

In the UI the same wiring takes two saves in two editors (the playbook trigger, then the button on
the application form). If a click does nothing, suspect a save that did not take.

Reading the record in the flow:

- `$event.data.record` is exactly `{id, url, values}`, with `values` keyed by field key
  (`$event.data.record.values['ip-address']`). Bind it into a transform with
  `{"$:ref": "$event.data.record.values"}` and use JSONata backticks for hyphenated keys.
- There is no top-level `trackingId`. Read it from the tracking field
  (`values['tracking-id']` by default) and write back with `recordActionType: "patch"` plus that
  `trackingId`. An `upsert` keyed on a field the user typed can leave the clicked record unchanged.
- To see what a click delivered, read `GET {ORCH}/v2/playbookrun/{runId}/trigger/data`.
- A dual-mode first transform can prefer the event field and fall back to `$inputs`, so the same
  flow also runs from a manual `/run` (which needs a root input schema; see
  [inputs-schemas.md](inputs-schemas.md)).

Running a button headlessly:

- `POST {CORE}/orchestrationtask/{id}/execute` needs the full Record document as the body. Sending
  only `{applicationId, recordId}` runs the flow with an empty `$event`.
- The task's `if` is still evaluated; a record that does not match is a silent no-op.
- The id the call returns is not a run id. Prove the run by its effect on the record.
- If a button misbehaves, delete the task, create a fresh one, and re-save the flow
  (`PUT /v2/playbook/{id}`) so the layout button binds again.
