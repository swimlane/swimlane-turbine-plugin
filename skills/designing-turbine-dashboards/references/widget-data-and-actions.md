# Widget actions and data resilience

Contents: creating and updating records from a widget; running a component; baked snapshots;
telemetry clocks for demo data; how to verify a button.

A widget never holds a credential. Every write goes through a host method, which the Turbine app
performs with the viewer's session. `contextData.token` is `'<<deprecated>>'`; do not send it.

## Create or update records

| Widget type | Method | What happens |
| --- | --- | --- |
| Report or dashboard widget | `newRecord(appId)` | opens the new-record drawer; resolves with the record, or `null` if none was created |
| Report or dashboard widget | `openRecord(appId, recordId)` | opens the record in a drawer, where the viewer can edit it |
| Record widget | `bulkCreate(records, appId?)` | the host creates the records; `appId` defaults to the current app |
| Record widget | `bulkUpdate({ recordIds, modifications }, appId?)` | the host updates the listed records |
| Record widget | `updateRecordValue(key, value)` then `triggerSave()` | changes and saves the current record |

- Report widgets throw on `bulkCreate`, `bulkUpdate`, `updateRecordValue`, `triggerSave` and
  `triggerButton`. On a dashboard, hand off with `newRecord` or `openRecord`.
- The host adds widget provenance to bulk writes. Do not set audit headers yourself.
- If `this.bulkCreate` is undefined, the tenant's widget runtime predates it. Use `newRecord` instead.
- Resolve field ids at runtime with `this.getFieldId(key)` (it reads
  `this.contextData.application.fields`) rather than baking them in.
- Submit bulk work in small batches, show a state per row, and offer Retry failed and Copy details.
- After success, mark rows as in flight. Search results can trail a write by a few seconds.

## Run a component

`executeComponent(componentId, inputs, triggerName?)` runs a Solution Builder component and resolves
with the run's outputs. It rejects with the error detail.

- It needs the HeroAI feature flag on the tenant. Check that before you plan on it, and show the
  error when a call is rejected.
- Each call leaves a playbook run record. `triggerName` labels it, so name it after the card.
- Use `checkAuthorization(permissions, parameters)` to hide a button the viewer cannot use, and still
  handle a rejected run.

## Baked snapshots

A baked-data widget renders whatever the builder computed at deploy time. Show a visible
"Data as of <time>" line, and re-run the builder (or schedule it) to refresh. Run baked and any
report-bound path through one compute function, so both views agree.

## Telemetry clocks for demo data

When rows carry heartbeat or last-seen timestamps, use the newest timestamp in the data as "now" for
freshness, not `Date.now()`, so demo data keeps telling the same story as it ages. Show a warning when
that clock is far behind the current time, so a stalled feed is visible.

## Verify a button

Confirm the tenant and that it is not production, and snapshot with your own snapshot tooling,
before any live click.

1. Offline: render-check the widget in your own widget preview tooling. The harness stubs host methods and
   records each call, so you can assert the method, the arguments and the order.
2. Live: click the button once in the UI. Read the result back
   (`GET {CORE}/app/{appId}/record/{id}`, or the run in the run history for `executeComponent`).
3. Clean up: delete test records and restore changed values.

Only the live click proves the viewer can do it. If you cannot complete a step, report which steps
passed rather than calling the button verified.
