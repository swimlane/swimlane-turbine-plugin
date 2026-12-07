# Reading and searching records

Contents:
- Read one record
- Search records over the API
- The Core `/search` endpoint
- Search from a flow: `recordActionType: search`
- `exists` tests populated, and has no negation
- `count` is rows returned, not total matches
- RQL paging
- Verify writes by effect

Writes are in [record-writes.md](record-writes.md).

## Read one record

- By record id: `GET {CORE}/app/{appId}/record/{id}`. This is the lossless read: `values` keyed by field
  id, selections as `ValueSelection` objects, calculated fields computed. Comments sit on the record root,
  not under `values` (see [record-comments-users.md](record-comments-users.md)).
- By tracking id: `GET {CORE}/app/{appId}/record/tracking/{trackingId}` returns the live record,
  including `id` and `trackingFull`. From a native `http` action the Core document is at `result.body`.
- `GET {CORE}/app/{appId}/record?trackingId=…` is not a lookup: it returns a blank new-record template
  (`isNew:true`) with HTTP 200.

## Search records over the API

`POST {CORE}/v2/record/search` with a body such as `{"applicationId":"<appId>","limit":100,"offset":0}`
returns `{records, count, isCountLimited, hasNextPage, offset, limit}`.

- Page with `limit` and `offset` until `hasNextPage` is false. When `isCountLimited` is true, `count` is
  not the full total.
- Read one record's keys before indexing into the results: the key vocabulary of a REST search result is
  not the same as a playbook search result, and a wrong vocabulary reads as "the field is empty on every
  record".

## The Core `/search` endpoint

`POST {CORE}/search` is the search the record grid and reports use. Its behavior:

- Body `{applicationIds:[appId], pageSize, offset}` returns a `GroupedSearchResults` envelope:
  `results` is keyed by app id, and each record carries `id`, `trackingId` and `trackingFull`.
- Without `columns`, records come back with empty `values`. `columns:[fieldId, …]` (field ids, not keys)
  projects those values into each hit, which makes it the cheap way to reconcile many records.
  A field id repeated in `columns` makes the call fail with an empty-body 500, which also breaks the
  records grid when a report's `columns` holds a duplicate; de-dupe the report.
- `offset` is a 0-based page index, not a row offset (`pageSize:100, offset:1` is records 101 to 200).
  `pageSize` is capped at 1000, and `count` saturates at 1000; page until a short page to get the total.
- Filters need `$type: "Core.Models.Search.Filter, Core"` (copy an entry from a saved report's
  `filters[]`). Prove a filter with a value that should match nothing; "1 of 1" also passes when a filter
  is ignored. Server-side `sort` can be accepted and ignored: sort client-side.
- A `keywords` search across many apps in one call can return 0 for a term that exists. Search one app
  per call, and prove the sweep with a term you know is present.
- Reference values come back as arrays of `[recordId, appId, displayName]`, while a record GET returns a
  flat list of ids. Normalize on read: `Array.isArray(v[0]) ? v.map(r => r[0]) : v`.
- `/search` can trail a write by seconds; a per-record GET does not. Poll with a bound before failing a
  read-after-write check, and in a widget overlay the record the `PUT` returned.
- Formula values in the projection can be stale; read them with a per-record GET.

## Search from a flow: `recordActionType: search`

There is no "get record" action; a read is a `search`:

```jsonc
"Read_Case": {
  "type":"recordAction","recordActionType":"search",
  "inputs": {
    "applicationName":"", "applicationId":"<app id>",
    "filterType":"AND",
    "filters":[
      { "fieldId":"<the field's own id>",
        "filterType":"equals",
        "value":"{ $:ref: $actions.Parse_Request.result.tracking_id }" }
    ],
    "returnFields":["tracking-id","current-owner"],
    "limit":2
  }
}
```

The result, read off a job result:

```json
{ "records": [ { "tracking-id": "CASE-12", "status": "Open" } ],
  "count": 1, "isCountLimited": false, "hasNextPage": false, "pageNumber": 1, "limit": 20 }
```

- Records are flat and keyed by field key, with no `values` wrapper. Fixtures must include the four
  envelope keys. Take shapes from a real job result, never from another playbook's references.
- `filters[].fieldId` takes field ids; `returnFields` takes field keys. Mixing them is a silent no-match.
- A tracking field's id is a 24-hex ObjectId while other field ids are `a` plus four characters. Read the
  field and use its `id` as it is.
- A values-list filter matches the option id, not the label.
- A `$:ref` works as a filter value.
- `returnFields` omits unpopulated fields entirely, and does not return `id` or `createdDate`. So "empty"
  and "not projected" look the same. Before acting on an empty field, require positive evidence: a known
  always-populated field (the key you searched on) came back and matches.
- Comments come back flattened to an array of strings under the field key
  (see [record-comments-users.md](record-comments-users.md)).
- Bind the whole result into a transform and declare every path the expression reads; `data` is a schema
  filter and drops undeclared paths.

## `exists` tests populated, and has no negation

`filterType: exists` means "is populated" and ignores `value` (`true`, `false`, `"true"` and `"false"`
all return the same set). `equals ""` is not an emptiness test (it returns nothing), and
`doesNotEqual ""` returns everything. There is no way to ask for "is empty".

To decide "this record has no owner" without reading a field you cannot trust, invert to counts:

- A: `tracking-id equals X` with `limit: 2`; require `count = 1`, `isCountLimited: false` and
  `hasNextPage: false`.
- B: `tracking-id equals X` and `current-owner exists`; require `count = 0`.
- Proceed only when A is 1 and B is 0. A control search (`current-owner exists`, unfiltered) that
  returns at least one row shows the predicate still works.

Other filter types seen in use include `equals`, `doesNotEqual`, `lessThanOrEqual`, `excludes` and
`previous` (a relative date with `dateFilterType` and a number). What one tenant uses is not the full set;
check the designer's filter list.

## `count` is rows returned, not total matches

`count` saturates at `limit`: with three matches, `limit: 1` gives `count: 1` and `limit: 2` gives
`count: 2`, both with `isCountLimited: true`. A guard that sets `limit: 1` and then requires `count = 1`
proves only that a row came back. Set `limit` above the count you want to assert, and require
`isCountLimited: false` and `hasNextPage: false`.

## RQL scans

Page the orchestration `…/rql` routes as in [tenant-inventory-api.md](tenant-inventory-api.md) (Paging).

- Assert a scan read something before trusting a zero (`if (!scanned) throw`).
- `meta.src` is mostly YAML: a census over it must try JSON then YAML, and assert a non-zero parse count.
  A tenant snapshot (your own snapshot tooling) is often a cheaper place for a census than many RQL calls.

## Verify writes by effect

- Read the write job's result: `GET …/v2/playbookrun/{rid}/job` to find the write job, then
  `…/job/{jid}/result`, which echoes the written field map.
- Verify dedupe by a count delta: run the same key twice and the count must hold.
- `POST …/v1/playbook/{id}/run` returns no run id. Record the newest run id before triggering and poll
  for a different one (see [runs-debugging.md](runs-debugging.md)).
