# Writing records

Contents:
- Before you write to a live app
- Write from a flow: `recordAction`
- Pick the mode from the trigger
- Loop and upsert shape
- One whole-object write
- Writing AI output to a record
- Write through the Core API
- Value shapes
- Reference fields
- When an app schema change breaks writes
- Testing the write path when the source is empty

Reads and searches are in [record-reads-search.md](record-reads-search.md); comments and user fields in
[record-comments-users.md](record-comments-users.md); copying records between tenants in
[record-copy.md](record-copy.md).

## Before you write to a live app

Record triggers fire on your writes. Before writing any test record to a live app, list what it sets off:
grep every playbook's `meta.src` for the app's field keys, then filter to enabled playbooks with outward
actions (`python`, `connector`, `http`). On a busy case app that can include chat broadcasts, AI triage
and ITSM tickets. Test field-write behavior in a disposable app that carries a copy of the field
definition instead.

## Write from a flow: `recordAction`

`recordActionType` values: `create`, `upsert`, `patch`, `search`, `export`, `addReferences`.

- `upsert` is idempotent: update on a key match, create on no match. A stale key silently creates a
  record (and fires create triggers).
- `create` always inserts. Use it for append-only logs, or when the app has no key field.
- `patch` writes the triggering record and needs no key.

Upserts are a keyed lookup plus a write, and they get expensive on large apps. Build the full field map in
a transform and write once per record, instead of writing a record and then upserting it again to patch a
few fields. See [action-economy.md](action-economy.md).

## Pick the mode from the trigger

An `upsert` with an empty `keyFieldKey` or `keyFieldValue` fails with "A key field key must be provided".
The right fix depends on the trigger, and the error text is the same in each case:

- Record-triggered on the record it writes: switch to `patch`. Adding key fields instead creates silent
  duplicates unless the key is also in `patchValues`.
- Sensor- or event-triggered: `patch` is not available (there is no triggering record). Use `create` for
  an append-only log, or `upsert` keyed on a business field that is present in `patchValues`.

Read the flow's `triggers` before picking the mode.

## Loop and upsert shape

A mapping transform emits an array, so wrap the write in a `loop`:

```jsonc
"Write_Alerts": {
  "type":"loop","title":"Write_Alerts", /* plus meta, delay, pool, on-*, publish, post, timeout */
  "actions": { "Stringify_Raw": {…}, "Upsert_Alert": {…} },
  "entrypoints": ["Stringify_Raw"],
  "loop": { "type":"for", "each": {"$:ref":"$actions.Map_Alerts.result.alerts"}, "parallel": true }
}
```

- The current item is `$loops.<LoopName>.value`. Inner actions reference each other as
  `$actions.<InnerName>`.
- `each` is a map-form ref. Wire the upstream `on-success: [{ "Write_Alerts": {} }]`.

The upsert node; `patchValues` is keyed by field key, not field id:

```jsonc
"Upsert_Alert": {
  "type":"recordAction","recordActionType":"upsert",
  "inputs": {
    "applicationName":"", "applicationId":"<app id>",
    "keyFieldKey":"alert-uid",
    "keyFieldValue":"{ $:ref: $loops.Write_Alerts.value.alert_uid }",
    "patchValues": {
      "alert-uid":"{ $:ref: $loops.Write_Alerts.value.alert_uid }",
      "alert-title":"{ $:ref: $loops.Write_Alerts.value.alert_title }",
      "alert-severity":"{ $:ref: $loops.Write_Alerts.value.alert_severity }",
      "alert-categories": {"$:ref":"$loops.Write_Alerts.value.alert_categories"},
      "raw-alert":"{ $:ref: $actions.Stringify_Raw.result.raw }"
    },
    "removeValues":{}, "appendValues":{},
    "restrictions":{"users":{"operation":"append","value":[]},"groups":{"operation":"append","value":[]}}
  }
}
```

- `keyFieldValue` matches but does not write the key field. If the key field is not also in
  `patchValues`, every record is written with an empty key, the upsert never matches, and each run adds
  duplicates. Always put the key field in `patchValues`.
- Scalars (text, date, single-select by option name) use the string form `"{ $:ref: … }"`; arrays (list
  fields) use the map form `{"$:ref":"…"}`. A null source leaves the field empty.
  Mixed string-form and map-form chips in the designer's Update Fields panel are normal. An empty panel
  means nothing is mapped.
- Field keys must match byte for byte. `ip_address` against a field keyed `ip-address` fails the whole
  upsert with `Field with key "ip_address" does not exist`.
- Objects going into text fields need a per-item transform first
  (`expression: "$string(raw)"`); passing the object straight in is invalid.
- `patch` takes the tracking string (for example `CASE-12`) as `trackingId`, never the Core record id
  ("A record tracking id must be provided"). On a button event the tracking value is in `values` under
  the app's tracking field key.
- A `create` result does not return `id` or `trackingFull`; read the tracking value from the result's
  field-key map: `$lookup(createResult, "tracking-id")`.
- A `$event.data.record.trackingFull` can arrive empty on a record trigger; take the tracking value from
  the app's own tracking field.

## One whole-object write

Point `patchValues` at the whole upstream transform result with one map-form ref. It maps by field key,
so the transform must emit keys equal to the app's field keys:

```jsonc
"patchValues": {"$:ref":"$actions.Build_Record.result.rec"}
```

Keep `keyFieldValue` a plain scalar ref (from the loop item or an underscore alias): a ref such as
`…result.rec.egress-ip` parses `egress-ip` as subtraction. The key field still has to be in the object.

## Writing AI output to a record

- `patchValues` values must be simple path refs. A composed JSONata expression as a value validates but
  does not evaluate at runtime, and the field is left unchanged. Do any parsing (for example pulling a
  tier out of `generatedText`) in one transform after the agent step, then write with path refs.
- A values-list field writes by option name; a list field takes `{value:"…"}` items.
- Agent prompt and tool wiring are in the `building-turbine-ai-agents` skill.

## Write through the Core API

- Create: `POST {CORE}/app/{appId}/record` with `{$type:"Core.Models.Record.Record, Core",
  applicationId, values}`. The create accepts text, date and numeric values only; value-list, list and
  reference values fail with `400 ErrorCode 5008`.
- So write in two steps: `POST` to mint the record and its tracking value, then merge the remaining
  values into the returned doc's `values` and `PUT {CORE}/app/{appId}/record/{id}`.
  Replacing `values` wholesale drops the minted tracking value (`5008 "Tracking value is missing."`):
  always merge.
- If you use the new-record template (`GET {CORE}/app/{appId}/record`), fetch a fresh one for every
  record; reusing one succeeds once and then returns a blank 500. That route returns a template
  (`isNew:true`), never an existing record.
- If the `PUT` fails, delete the minted record (`DELETE {CORE}/app/{appId}/record/{id}`) and check that
  the delete succeeded; otherwise half-written records remain, and a key-matched re-run skips them.
- Expect occasional blank 500s and per-tenant `429 Rate limit exceeded`. Retry with backoff in the HTTP
  client, and keep parallelism low.
- The record form reads values by field id. A `PUT` keyed by field key round-trips over the API but the
  form shows empty fields. Key text, numeric, date and value-list values by field id; keep `list` values
  under the field key (id-keyed list arrays fail with 5008).
- A whole-record `PUT` replaces; `PATCH {CORE}/app/{appId}/record/{recordId}/values` patches. The
  values PATCH cannot clear a date (`5014 "Cannot convert to DateTime"`); a `PUT` with the value `null`
  clears it.
- `readOnly:true` on a field greys it in the form; Core `PUT` still writes it.
- Record history: `GET {CORE}/app/{appId}/record/{recordId}/history` returns revisions
  `{revisionNumber, userId, modifiedDate, version}` where `version` is the full record (`values` keyed by
  field id). Each revision carries the whole record, so budget for the size.
- After writing through a native `http` action, bind a `turbine.http_apikey` asset for auth; never
  paste a PAT into `playbookSrc`.

## Value shapes

- Single-select: `{"$type":"Core.Models.Record.ValueSelection, Core","id":"<optionId>","value":"<name>"}`.
  A bare string fails with 5008 over Core (a `recordAction` accepts the option name).
- Multi-select: an array of `ValueSelection` objects.
- List: an array of `Core.Models.Record.ListItem` objects. Use the read shape from an existing record;
  the field-definition namespace (`Core.Models.Fields.ValuesList.*`) or bare strings fail.
- Numeric: a JSON number, never a string (`"3"` fails with 5008). Whole numbers above 2147483647 fail
  with `5018 "The supplied value is invalid."` unless written as a decimal token (`2410000000.0`).

## Reference fields

- A multi-reference value is an array of target record ids (Core GUIDs), keyed by field id, written with a
  Core `PUT`. A single reference is a bare id string.
- Putting a tracking id (`CASE-34`) into a reference field fails the whole upsert (5008).
- A `recordAction` that includes a reference field in its patch can report success and not persist the
  reference, while the other keys in the same patch land. `addReferences` may also be rejected on some
  tenants. Verify by a record GET, and fall back to `GET {CORE}/app/{appId}/record/tracking/{trackingId}`
  to resolve the record, then a Core `PUT` of the whole record with the reference ids.
- Concurrent PUTs of a multi-reference are last-write-wins with HTTP 200, not 409, and a shorter list
  is accepted. To add children safely, re-GET, union, PUT, and retry on a mismatch.

## When an app schema change breaks writes

Changing a field definition bumps `Application.version`; existing records keep their older
`applicationRevision`.

- The next `recordAction` `upsert` or `patch` against those rows can fail with the opaque job error
  "An unexpected error occurred while executing the action." even though the job inputs show a valid map.
  New records still write.
- The values `PATCH` fails with `400 ErrorCode 5014 "… had either no value or value of wrong type"` on a
  field added or changed after the record was last saved, whatever value shape you send. The message
  can quote the existing value, which makes it look invalid; it is not.
- Fix both by `GET` and `PUT` of the record (with the new value set), which brings the revision up to
  date. The next schema change re-arms the problem, so a PATCH writer needs the GET plus PUT fallback
  permanently.

## Testing the write path when the source is empty

When the upstream source returns nothing, save `meta.src`, replace the mapping transform's expression
with a synthetic one-element array, `PUT`, run, read the write job's result and the record count, then
restore the saved `meta.src`. Replace whole query clauses rather than fragments when you edit a vendor
query.
