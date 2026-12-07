# Worked example: Microsoft Graph alerts into AI SOC cases

A scheduled component polls Microsoft Graph `GET /security/alerts_v2` (unified Defender and
Sentinel alerts), maps each alert to Turbine schema (TEDS), creates or updates one AI SOC record
per alert, and writes the triage status and a comment back to Graph once.
Adapt the names and ids to your own AI SOC build; this is a pattern, not a turnkey flow.

Contents:
- Before you build
- The chain
- Poll with a watermark
- Drop resolved alerts and map
- Write each alert once: upsert on the alert id
- Write back to Graph only for new alerts
- Paging, concurrency and throttling
- Verify
- Gotchas
- Microsoft documentation

## Before you build

- Entra app registration with the `SecurityAlert.ReadWrite.All` application permission and
  admin consent (`SecurityAlert.Read.All` is enough if you skip write-back). The client id,
  client secret and token URL go only into a `turbine.http_oauth2_client_credentials` asset.
- Confirm both targets with the user, one question at a time: the Turbine tenant (and whether it
  is production) and the Microsoft tenant (and whether it is production). The PATCH and the
  comment write to the customer's Microsoft tenant.
- Snapshot the Turbine tenant first (archiving-turbine-tenants skill), and validate the playbook
  before and after the write (validating-turbine-content skill).

## The chain

```text
Config (watermark, Graph base URL)
  -> GET alerts_v2              native type: http, Graph OAuth asset
  -> Filter_Alerts              drop resolved, collect new ids, compute the next watermark
  -> Map_Alerts                 AI SOC alert mapper component on the filtered body
  -> Loop (each <- mapped alerts, loop.parallel: false)
       -> Upsert or emit the alert, keyed on alert_uid
       -> Is_New (conditional: alert_uid in Filter_Alerts.new_ids)
            true -> PATCH status inProgress -> POST comment
  -> Save_Watermark             only after every page succeeded
```

## Poll with a watermark

Microsoft documents `$filter` on `lastUpdateDateTime` and on `status` for this list (along with
`assignedTo`, `classification`, `determination`, `createdDateTime`, `severity` and
`serviceSource`). Poll everything that changed since the last successful run and skip resolved
alerts on the server:

```text
GET https://graph.microsoft.com/v1.0/security/alerts_v2
    ?$filter=lastUpdateDateTime ge <watermark> and status ne 'resolved'
    &$top=50
```

`<watermark>` is an ISO-8601 UTC instant such as `2025-01-01T00:00:00Z`.

- The watermark is the newest `lastUpdateDateTime` from the previous successful run. Keep it
  where the next run can read it (for example a field on one config record that the flow reads
  first and patches last). On the first run, pick a start time with the user.
- If you have no place to keep state, use a sliding window of the poll interval plus an overlap.
  The upsert below makes the overlap harmless.
- `ge` rather than `gt` re-reads alerts that share the boundary timestamp; that is safe for the
  same reason.
- DateTimeOffset values in `$filter` are unquoted; string values such as `'resolved'` are quoted.
- Microsoft's examples show `eq`. If Graph rejects the `status ne 'resolved'` clause with `400`,
  remove it and rely on the transform in the next section.

The old pattern filtered on `status ne 'inProgress'`. That returns every resolved alert again on
each poll, so resolved alerts were re-ingested and then PATCHed back to `inProgress`.

## Drop resolved alerts and map

Filter again in a transform before the mapper. This is the safety net if the server-side clause
is removed, and it computes the write-back set and the next watermark from the raw Graph body:

```jsonata
(
  $kept := body.value[status != "resolved"];
  {
    "body": $merge([body, {"value": [$kept]}]),
    "new_ids": [body.value[status = "new"].id],
    "next_watermark": $count(body.value) > 0
      ? $sort(body.value.lastUpdateDateTime)[-1]
      : inputs.watermark
  }
)
```

Bind `body` to `$actions.<your-GET-step>.result.body` (native HTTP returns JSON at
`result.body`; the swimlane_http connector returns it at `result.data`). Pass
`$actions.Filter_Alerts.result.body` to the mapper, and keep the mapper's recursive observable
extraction intact, or cases arrive with no observables and threat intel never attaches.

## Write each alert once: upsert on the alert id

The mapper sets `teds_alert.alert_uid` to the Graph alert `id`. Key every write on it, so a
re-read updates the existing record instead of creating a duplicate case.

- If the flow writes the record itself, use a `recordAction` with `recordActionType: upsert`,
  `keyFieldKey` set to your alert-uid field key, and `keyFieldValue` set to
  `$loops.<your-loop>.value.teds_alert.alert_uid`. Put the key field in `patchValues` too, and
  patch only the fields Graph owns so analyst edits survive. The node shape is in
  [record-writes.md](record-writes.md).
- If the flow hands off to the AI SOC ingest flow with `emitEvent` (for example sensor
  `Ingest_Alert`, `eventData.TEDS_Alert` set to the loop value), open that ingest flow and check
  its write. If it is a `create`, guard the emit: search for a record with this `alert_uid`
  first, emit only when none exists, and patch the existing record otherwise.

The loop `each` must be the object form
`{ "$:ref": "$actions.Map_Alerts.result.published.result" }`. The string form
`"{ $:ref: … }"` leaves it unbound and the loop fails with
`Action cannot iterate over a undefined value`. If `published.result` is undefined, read the
mapper's job result and use the path it actually returned.

## Write back to Graph only for new alerts

Gate the write-back with a conditional on
`$loops.<your-loop>.value.teds_alert.alert_uid in $actions.Filter_Alerts.result.new_ids`.
The PATCH changes the alert, so the next poll can read it again; the upsert absorbs that, and
the gate stops a second status change and a second comment.

1. `PATCH https://graph.microsoft.com/v1.0/security/alerts_v2/{alert_uid}` with
   `{"status":"inProgress"}`. Read the id from `value.teds_alert.alert_uid`, not `value.id`: the
   loop item is the mapper wrapper `{teds_alert, extended_alert_fields}`.
2. After the PATCH succeeds,
   `POST https://graph.microsoft.com/v1.0/security/alerts_v2/{alert_uid}/comments` with
   `{"@odata.type":"microsoft.graph.security.alertComment","comment":"Alert triaged and case created in Swimlane Turbine"}`.
   Comments are not part of the update body; send them separately.

If you also want Turbine cases to close when Defender resolves an alert, add a separate read of
`status eq 'resolved'` alerts that only patches records that already exist and never creates one.

## Paging, concurrency and throttling

- The response can carry `@odata.nextLink`. Follow it as a complete URL until it is absent; do
  not add `$skip` to it. Microsoft documents no `$orderby` for this list, so advance the
  watermark only after every page of the poll is processed, or a partial read can skip alerts.
- `loop.parallel` sets whether loop items run concurrently. Keep it `false` while you write back
  to Graph. To fan out independent branches, use a `parallelGroup` action
  ([conditionals-failures.md](conditionals-failures.md)); playbook YAML has no `parallel` action.
- On `429`, wait for `Retry-After` before retrying; do not replay at once.
- Other Graph responses: `401` bad token; `403` missing permission or consent; `404` alert id
  not found; `400` bad `$filter`, update body or comment body.

## Verify

- The loop job inputs show a bound `each`, not only `type` and `parallel`.
- A new alert produces one AI SOC record with non-empty `teds_alert.observables`, a PATCH `200`
  and a comment `200`.
- The next poll may return that alert once more (now `inProgress`). It updates the same record:
  no second case, no second PATCH, no second comment.
- A resolved alert is not returned, or is dropped by `Filter_Alerts`, and no record is created.
- The saved watermark equals `next_watermark` from the last fully processed poll.

## Gotchas

- Never key the write on a timestamp or a run id; key on the Graph alert `id`.
- Do not mix native HTTP and swimlane_http in one action. Native HTTP takes a full URL and a
  `turbine.http_oauth2_client_credentials` asset; swimlane_http takes a path after the asset's
  base `url` and returns `result.data`.
- Setting an alert's status back to `new` in Graph makes the gate treat it as new again on the
  next poll: one more status change and one more comment, but still no duplicate case.
- Undo: restore the playbook from the snapshot. Graph statuses can be PATCHed back. Treat
  comments and created cases as permanent.

## Microsoft documentation

- List alerts_v2 (query parameters, filterable properties, permissions):
  https://learn.microsoft.com/en-us/graph/api/security-list-alerts_v2
- Alert resource (`status`, `lastUpdateDateTime`, `resolvedDateTime`):
  https://learn.microsoft.com/en-us/graph/api/resources/security-alert
- Update alert (updatable properties, status values):
  https://learn.microsoft.com/en-us/graph/api/security-alert-update
- Create comment for alert:
  https://learn.microsoft.com/en-us/graph/api/security-alert-post-comments
- `$filter` syntax: https://learn.microsoft.com/en-us/graph/filter-query-parameter
- Paging with `@odata.nextLink`: https://learn.microsoft.com/en-us/graph/paging
- Throttling and `Retry-After`: https://learn.microsoft.com/en-us/graph/throttling
