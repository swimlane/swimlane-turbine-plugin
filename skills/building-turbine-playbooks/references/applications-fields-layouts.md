# Applications: create, fields and layouts

Contents:
- Create an application
- Field object shapes
- Calculated fields
- Field description vs layout help text
- Layout building blocks
- Field widths and the Revision History field
- Layout rebuild traps
- Custom widgets live inline in the layout
- Application history and rollback

Applications are Core objects. Core base: `{CORE}` = `{origin}/api/account/{acc}/tenant/{ten}`.
Related: [application-workflows.md](application-workflows.md) (show/hide logic),
[record-writes.md](record-writes.md), [record-reads-search.md](record-reads-search.md),
[dashboards-reports.md](dashboards-reports.md).

## Create an application

- List: `GET {CORE}/app` returns an array of `Core.Models.Application.Application, Core`, each with
  `fields`, `layout`, `trackingFieldId`, `workspaces`, `acronym` and `version`.
  `acronym` is the tenant-unique short code.
- Read one: `GET {CORE}/app/{appId}`.
- Create a shell with a minimal body; the server mints the tracking field and a default workspace:

  ```json
  {"$type":"Core.Models.Application.Application, Core","name":"Example Alerts","acronym":"EXA",
   "description":"…","disabled":false,"createWorkspace":true,"fields":[],"layout":[]}
  ```

- To create the app in an existing workspace instead, resolve the workspace with
  `GET {CORE}/workspaces` and send `"createWorkspace": false, "workspaces": ["<workspace id>"]` on the
  shell. No workspace PUT is needed; read `GET {CORE}/workspaces/<workspace id>` back and check that
  `applications[]` includes the new app. This is not a recipe for a Performance Application
  (see [big-data-native-action.md](big-data-native-action.md)).
- Add fields: `GET` the fresh doc, append field objects and matching `FieldLayout` entries, and `PUT`
  the whole doc. A bulk `PUT` off the stale create response 500s; incremental PUTs off the current doc
  succeed and bump `version`.
- Delete: `DELETE {CORE}/app/{id}` returns 204.

Create traps:

- `acronym` must be 2 to 4 characters (`400 ErrorCode 5008`). Nothing is created, so retrying is safe.
- Do not supply your own tracking field on create (`400 ErrorCode 2000 "Tracking Id"`).
- Do not name a custom field "Tracking ID" or give it the key `tracking-id`; it collides with the
  minted tracking field and fails the same way. Use a business-id name.
- A field `name` is unique per app regardless of `key`. Prefixing keys does not avoid a clash with an
  existing field of the same name. Check `fields[].name` before appending an applet's fields.

## Field object shapes

Field ids are `a` plus four lowercase letters or digits; layout and value ids are 24-hex.
The field-type set is fixed: `text, numeric, date, list, valuesList, reference, userGroup, attachment,
comments, history, tracking`.

A "JSON field" is a `TextField` with `inputType:"json"` (a code editor with validation), not a separate
type. Text `inputType` values: `text` (single line), `multiline`, `rich`, `url`, `json`.

```jsonc
// text          $type Core.Models.Fields.TextField, Core
{ "prefix":"","suffix":"","placeholder":"","inputType":"text","lengthType":"none",
  "unique":false,"writeOnce":false,"visualize":false,"visualizeMode":0,
  "id":"a1b2c","name":"Alert UID","key":"alert-uid","fieldType":"text",
  "required":false,"readOnly":false,"supportsMultipleOutputMappings":false,"visibleToHeroAi":false }
// list          $type Core.Models.Fields.List.ListField, Core
{ "supportsMultipleOutputMappings":true,"inputType":"text","itemLengthType":"none","itemStep":0,
  "id":"…","name":"Alert Categories","key":"alert-categories","fieldType":"list", … }
// date          $type Core.Models.Fields.Date.DateField, Core
{ "inputType":"dateTime","defaultValueType":"none","futurePastType":"hours","futurePastValue":0,
  "calculatedDiff":false,"id":"…","name":"…","key":"…","fieldType":"date", … }
// single-select $type Core.Models.Fields.ValuesListField, Core
{ "values":[{"$type":"Core.Models.Fields.ValuesList.ValuesListValues, Core","id":"<24hex>",
             "name":"low","selected":false,"description":"","otherText":false,
             "otherTextDescription":"","otherTextDefaultValue":"","otherTextRequired":"False"}, …],
  "controlType":"select","selectionType":"single","id":"…","name":"…","key":"…","fieldType":"valuesList", … }
// multi-select: the same ValuesListField with "controlType":"checkbox","selectionType":"multi".
//   There is no "multiselect" control type (PUT /app fails with errorCode 5018 and saves nothing).
```

`unique` and `required` are not a full API backstop: `unique:true` rejects a duplicate on record POST
(`400 ErrorCode 3000`), but a record PUT can still save a duplicate or an empty required value.
Use `$assert` in the playbook when a lookup depends on them.

## Calculated fields

A calculated field stores a formula in a top-level `"formula"` string on the field model
([Calculation Builder](https://docs.swimlane.com/turbine-user-guide/calculation-builder.md)).
It is text or numeric, never list. The formula references other fields by field id in square brackets
(`[a4glo]`), not by key. A mirror of another field is just `formula:"[<sourceFieldId>]"`.
Keep `readOnly:false` on the model; the formula is what makes the field read-only.

The value is computed on record GET, POST and PUT, so existing records show it the next time they are
read. Search results may not compute it, or may return a stale value: verify a formula field with a
per-record `GET`, not a search.

## Field description vs layout help text

The field model's `description` documents the field in the field editor; the `FieldLayout`'s `helpText`
and `helpTextType` are the in-form help. They are independent. To patch descriptions on a live app,
`GET` it, set `field.description`, and `PUT` the whole doc. Skip the tracking field: it resets its
description to "Tracking Id" on every PUT.

## Layout building blocks

`app.layout[]` is a flat array of `Core.Models.Layouts.*` blocks on a four-column grid. Containers hold
their members inline under `children` or `tabs`; members are not repeated at the top level.

- `FieldLayout` (`layoutType:"field"`) binds one field by `fieldId`. `row` and `col` are 1-based,
  `sizex` is the column span (4 full, 2 half, 1 quarter) and `sizey:0` is auto height.
  The tracking field needs no entry.

  ```json
  {"$type":"Core.Models.Layouts.FieldLayout, Core","fieldId":"a1b2c","helpTextType":"none",
   "helpText":" ","layoutType":"field","id":"<24hex>","row":1,"col":1,"sizex":2.0,"sizey":0.0}
  ```

- `SectionLayout` (`layoutType:"section"`): `name`, `children`, `collapsed`, `containerHidden`;
  `col:1, sizex:1.0` (containers are full width at `sizex:1`).
- `TabLayout` (`layoutType:"tab"`) is the unnamed wrapper; its named pages are
  `Core.Models.Layouts.Tabs` entries with `layoutType:"tabs"` (plural), each with `name`, `active` and
  `children`. Sections can sit inside tabs. A walker looking for `layoutType==='tab'` with a page name
  finds nothing; recurse every array-valued property, not only `children`.
- Other blocks: `WidgetLayout` (custom widget code), `HtmlObjectLayout` (static HTML) and
  `OrchestrationTaskLayout` (a record button).

Every child carries `parentId` set to its container's id; inside a tab group that is the `TabLayout`
id, shared by all its pages. The record form renders a container's `children` in array order, not by
`row`, so splice a new block in at its intended position and keep array order equal to row order.
Top-level blocks stack by `row`. When you add blocks to a freshly minted app, renumber top-level rows
past the tracking field's auto layout (`row:1`). A client-minted 24-hex id on a new block is preserved.

## Field widths and the Revision History field

No field block exceeds `sizex:4`, which is full width for a field (dashboards use a separate grid).
A width rule that reads well: 4 for content of unpredictable length (`list`, `history`, `comments`,
`attachment`, rich text, raw JSON), 2 for fixed-length scalars paired two per row, 1 only for very short
values. Do not widen a primary identifier that a summary widget already shows.

A `history` field (`$type: Core.Models.Fields.History.HistoryField, Core`) renders the record's edit
trail in the form. It is a useful default on new apps: place it full width in its own section at the
bottom, and include it in any layout rebuild so a re-run does not drop it. It is not the application
revision API (below).

## Layout rebuild traps

- Find record buttons recursively. An `OrchestrationTaskLayout` moved into a section or tab lives under
  `children`, so a second rebuild that searches only the top level drops the button from the form
  (the task object survives). The same applies to nested widgets and HTML blocks.
- A wholesale rebuild wipes widget blocks another script owns. `{...app, layout}` keeps only what is
  outside `layout`, and widget code lives only in `layout`. Capture existing `layoutType:"widget"`
  blocks first, then emit them back around the rebuilt sections and renumber rows.
- Two `FieldLayout` blocks with the same `fieldId` render the field twice. That is cosmetic: the
  definition and values key off the field id. Dedupe per container (keep the first per `fieldId`, never
  touch widget, section, tab or button blocks or `app.fields`), snapshot first, and re-read to confirm.

## Custom widgets live inline in the layout

A custom Lit widget ([Widget Code Structure](https://docs.swimlane.com/turbine-user-guide/widget-code-structure.md))
is not a separate tenant object. Its full source is the `code` string of a `WidgetLayout`
(`$type Core.Models.Layouts.WidgetLayout, Core`) with `id`, `name`, `code`, help text and grid keys.
Dashboard chart cards are a different thing (see [dashboards-reports.md](dashboards-reports.md)).

- To edit one: `GET {CORE}/app/{appId}`, walk `layout[]` recursively for `WidgetLayout` blocks, change
  `.code`, and `PUT` the whole doc. The rest round-trips unchanged.
- The widget write API and the record write API take different shapes for the same field.
  `this.updateRecordValue(key, value)` takes a bare string for a single select and an array of strings
  for a multi-select, and the host converts it. `PUT …/record/{id}` rejects a bare string
  (`400 ErrorCode 5008`) and needs the full `ValueSelection` (see [record-writes.md](record-writes.md)).
- `contextData.token` is the literal string `'<<deprecated>>'`. Never send it as a bearer token,
  and do not build widget features on it.
- To route a widget's `fetch()` through the platform cache, import
  `https://widgets.swimlane.app/cached-fetch/widget.js`. `CachedFetch.getInstance().fetch(url, opts,
  {cached, deduplicate, responseType})` returns parsed data and throws on non-2xx, so it is not a drop-in
  for native `fetch`. Wrap it in a small shim that returns a Response-like `{ok, status, json(), text()}`
  for existing callers. When converting widgets in bulk, change only widgets whose code still matches the
  published catalog ([swimlane.github.io/custom-widgets](https://swimlane.github.io/custom-widgets/))
  byte for byte, and re-check the live code just before you write.

## Application history and rollback

- `GET {CORE}/app/{appId}/history/paginated?page=1&size=N&sort=1` (1-based pages, newest first) returns
  rows with a float `revisionNumber`.
- `GET {CORE}/history/{appId}?type=Applications&revisionNumber={n}` returns the revision; its `version`
  is the earlier `Application`.
- Roll back by taking the live doc, overlaying the revision's `version` (keep the current `id`,
  `version`, `permissions` and `$type`), and `PUT`. Each rollback writes a new revision
  (see [consistency-repairs.md](consistency-repairs.md)).
- Application workflows are separate documents with no server history; see
  [application-workflows.md](application-workflows.md).
