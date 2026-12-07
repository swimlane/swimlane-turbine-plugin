# Application Workflows (show/hide logic)

Contents:
- Where workflows live
- Document shape
- The `blank` base-case field
- Where show/hide targets live
- Editing show/hide on an existing app
- Porting and cloning traps
- Repairs

Application Workflows are the rules that show, hide, lock or require fields, sections, tabs and buttons
as a record changes state. They are not part of `GET {CORE}/app/{appId}`: layout nodes carry no
visibility property. Layout mechanics are in [applications-fields-layouts.md](applications-fields-layouts.md).

## Where workflows live

- `GET {CORE}/workflow/{applicationId}` returns the app's primary workflow document. Its `id` is the
  workflow id, not the app id, and it has no `name`.
- `GET {CORE}/workflow?applicationId={appId}` lists workflow docs, but the filter can be ignored and
  return every workflow in the tenant. Filter client-side on `doc.applicationId === appId`; a doc with
  familiar stage names can belong to another app.
- Write with `PUT {CORE}/workflow/{workflowId}` and the whole doc (200; `version` bumps).
- Workflows have no server-side revision history, and the application revision does not contain them.
  Snapshot the workflow docs before any native import, tenant sync, clone or edit: once overwritten,
  your snapshot is the only rollback point.
- `version` can climb without any change to `stages` (a periodic system touch), so a high version is not
  evidence of editing and a version check is not an optimistic lock. Diff `stages` instead.
- A tenant-wide content sync can rewrite every workflow doc at once (all stamped by the system user in
  the same second). Re-check base-case conditions after any such sync.

## Document shape

- A doc has `applicationId`, `stages`, `permissions`, `disabled`, `id` and `version`.
- A `Core.Models.Workflow.Stage, Core` has `name`, `conditionType`, `evalType` (`and` / `or`),
  `conditions[]`, `actions[]` and nested `stages[]`.
- A `Core.Models.Workflow.Condition, Core` references a field by field id (`fieldId:"att8d"`) with
  `conditionType` (`equals`, `doesNotEqual`, …), `referenceFieldConjunction` and `isCaseSensitive`.
  A values-list condition's `value` is the option id, not its name.
- Actions carry their label in `name`, not `title`.

## The `blank` base-case field

Many case apps carry a hidden, always-empty text field named `blank`. A condition
`{fieldId:<blank id>, conditionType:"equals"}` with no value key is always true, which gives the workflow
a base-case stage that runs before any state-specific stage. An empty `conditions:[]` is also always
true. Apps that rely on this need the field; its absence is the defect.

```json
{"$type":"Core.Models.Workflow.Condition, Core","id":"<a+4>","conditionType":"equals",
 "fieldId":"<blank id>","referenceFieldConjunction":0,"isCaseSensitive":true}
```

When you restore the `blank` field, restore it with its original id (a supplied `a`+4 id is preserved on
app PUT), or every condition that references it still dangles.

## Where show/hide targets live

Not on `action.fieldId`, `targetId` or `layoutId`. An extractor that reads those reports zero references.

- `LayoutAction` (`actionType:"showHide"`): `action.layoutActions`, a map of layout block id to
  `"show"` or `"hide"`. A tab page is targeted by its `layoutType:"tabs"` node id.
- `FieldStateAction` (`actionType:"readOnly"`): `action.fieldStates`, field id to `"read"` or `"write"`.
- `FieldStateAction` (`actionType:"required"`): `action.fieldStates`, field id to `"required"`.
  The UI then blocks save with "this record has validation errors" even when the schema says
  `required:false`; Core `PUT` does not enforce it. Check for these stages before blaming a status field.
- `FieldSetAction` (`actionType:"setValue"`): `action.fieldId` plus `action.value`.
- Both maps carry a `$type` key that is metadata, not an id.

## Editing show/hide on an existing app

Workflows hide first, then reveal. Adding an analyst-only block to an existing workflow is usually two
edits in existing stages:

1. In the default stage's hide action, add `<layoutBlockId>:"hide"`, so every record opens with it
   hidden.
2. In the stage whose condition matches your gate (for example "current owner is not empty", a
   `doesNotEqual` condition with no value key), add `<layoutBlockId>:"show"`.

Both are needed: hide-only suppresses the block forever, and show-only leaks it on records outside the
gate. Pick the stage by its condition and its action type, not its name: some stages switch fields
between read and write and never show or hide blocks.

To show a widget only for one status value, use the same pair keyed on the `WidgetLayout` id, with a
stage condition on the status field and the option id as `value`. Also gate inside the widget (render
nothing and skip loading when hidden), and do not rely on seeing the previous status value: a widget
revealed by the change may mount with the new value already in `this.record`.

Before saving, check every new `layoutActions` key against the live app layout, check every `parentId`,
and snapshot the doc.

## Porting and cloning traps

- A fields-and-layout clone of an app copies the `blank` field but not the workflow docs. Rebuild or copy
  them through `/workflow`, or the show/hide logic is gone.
- A clone can get a workflow doc that exists, is enabled and has `stages: []`. Because workflows hide
  then reveal, zero stages means nothing is hidden and every section, tab, widget and button shows. It
  looks like duplicated widgets; it is a workflow defect. Do not delete the "duplicate" blocks.
- An import that does not remap field ids leaves conditions pointing at the source tenant's ids, inert in
  the target. Two enabled workflow docs on one app both evaluate: disable the dangling duplicate after a
  snapshot rather than deleting it.
- Copying `stages[]` from another app leaves top-level `parentId` on the source workflow id. The PUT
  succeeds and the app-builder canvas goes blank. Remap every top-level `stage.parentId` to the
  destination workflow id in the same write.
- Hide and show for one block often sit in stages far apart, so a subset of stages is not portable.
  Port the whole doc, then switch off what you do not want with the per-stage or per-action `disabled`
  flag.
- Blueprint docs are often `disabled: true` at the source. Set `disabled: false` explicitly on the
  target, or the port lands inert.
- Some blueprint actions are intentionally empty (a `layoutActions` holding only `$type`), and some
  conditions are contradictory at the source. Do not "clean" what you did not author; flag it.
- Ported conditions are portable; layout action target ids are tenant-specific. Port the conditions and
  resolve the target ids against the destination layout.

## Repairs

- Deleting a layout block orphans every workflow action that targets it, and deleting a field orphans
  its `fieldStates` keys. Neither the app PUT nor the workflow PUT complains, and an app PUT does not
  touch the workflow doc. Sweep `layoutActions` and `fieldStates` keys against the layout and fields in
  both directions before you prune, then drop the dangling keys from the workflow. Orphan `layoutActions`
  keys can blank the app-builder canvas.
- A nested child stage with empty `actions` does not round-trip; Core drops it.
- When a sync re-points or empties base-case conditions, set each affected container stage's
  `conditions` back to the single `blank` condition above, changing nothing else.
- Disable rather than delete a stage left with nothing to do.
- See also the workflow layout defect in [consistency-repairs.md](consistency-repairs.md).
