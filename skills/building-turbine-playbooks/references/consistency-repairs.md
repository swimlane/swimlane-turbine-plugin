# Data-consistency repairs (the defects that block `.ssp` export)

Contents:
- The four defect classes and the detection model
- Defect catalog: what can be repaired, with which write
- A layout button that points at a missing orchestration task
- OrchestrationTask API facts
- What a "bad orchestration structure" check detects
- Deprecated `.published` references: detect only
- How to reproduce each defect on a test tenant
- Platform behaviors that cost real time
- Orphaned component vs orphaned playbook
- Application rollback writes a new revision
- Orchestration playbooks: read v1, write v2
- Confirm before you write a schema repair
- By-effect credential test

Four classes of data corruption prevent `.ssp` export: orphaned playbooks, invalid solution or component
references, broken orchestration tasks, and broken component or solution descriptors. Import and export
failure is the symptom; these defects are the cause. Pair this file with
[content-exchange-issues.md](content-exchange-issues.md) and
[native-export-import.md](native-export-import.md).

Every repair here is a live tenant write. Snapshot first (your own snapshot tooling), confirm the tenant
and whether it is production, scan by default, and write only after an explicit confirmation.
Keep a backup of every document you change.

## The four defect classes and the detection model

Load every component descriptor, solution descriptor, playbook flow (`/v1/playbook`, cursor-paged),
orchestration task, application (with its workflows) and applet. Then:

- A classic playbook has neither `meta.solutionId` nor `meta.componentId`; it can never be an orphan, so
  exclude it first.
- An orphan is a non-classic flow that no component (`meta.componentId` back-reference) and no solution
  (`playbookIds`) claims.
- Cross-reference every forward reference (component to playbook, solution to playbooks and components,
  orchestration task to playbook and app) and every back-reference
  (`playbook.meta.componentId` / `solutionId` must point back at the container that claims it).

## Defect catalog: what can be repaired, with which write

| Defect | Trigger | Repair write | Verify |
|---|---|---|---|
| Playbook to component back-reference invalid | `meta.componentId != component.id` | `PUT v2/playbook/{id}` `{meta:{enabled:true,componentId}, playbookSrc}` | re-GET, back-reference matches |
| Playbook to solution back-reference invalid | `meta.solutionId != solution.id` | `PUT v2/playbook/{id}` `{meta:{enabled:false,solutionId}, playbookSrc}` | re-GET, back-reference matches |
| Component reference invalid | `referencedComponents[]` names a missing component | prune the missing ids, then `PUT solution-builder/components/{id}` (whole descriptor) | re-GET, no missing ids |
| Orphaned playbook | flow claimed by nobody | `DELETE orchestrationtask/{taskId}` for each task by the task's own `id`, then `DELETE v1/playbook/{id}` last | re-GET, absent |
| Orchestration task to missing playbook | task `playbookId` does not exist | `DELETE orchestrationtask/{id}` (see the 500 workaround below) | collection no longer lists it |
| Disabled component playbook | `meta.enabled==false` | `PUT v2/playbook/{id}` with `meta.enabled:true` | re-GET `meta.enabled==true` |
| Bad orchestration structure | graph walk finds bad edges | clear illegal conditional edges, re-serialize, `PUT v2/playbook/{id}` | re-GET parses, no illegal edges |
| Application workflow layout defect | a `LayoutAction` targets a layout id not in the app | `PUT workflow/{workflowId}` without the dangling layout ops | re-GET, targets resolve |
| Applet workflow layout defect | the same, on an applet | `PUT applet/{appletId}` | re-GET, targets resolve |

Two traps in naive implementations:

1. Delete an orchestration task by its own `id`, never by its `playbookId`; a delete keyed on
   `playbookId` 404s and leaves the task behind.
2. A component-reference repair must actually remove the bad ids. Re-PUTting the unchanged descriptor
   relies on server-side normalization (below), which is not guaranteed.

The layout-strip repair is not the only blank-canvas defect. A ported Application Workflow whose top-level
`parentId` still names the source workflow produces the same app-builder crash and empty tab. If the
editor is blank after a `stages[]` copy, remap `parentId` onto this workflow's id; see
[application-workflows.md](application-workflows.md).

Report-only (detectable, not repairable by API): a component or solution playbook that does not exist,
a null playbook id, a playbook whose YAML will not parse, an invalid solution component reference
("re-save in editor"), a solution with no flows, and an orchestration task with a bad application.

## A layout button that points at a missing orchestration task

The inverse of "task to missing playbook": an application layout button (`OrchestrationTaskLayout`)
whose `orchestrationTaskId` names a task that no longer exists. Source `export/try` reports it as an
application issue.

Repair only from historical identity evidence (an earlier snapshot holding the deleted task's `id`,
`uid` and target playbook and app), never from the button label:

1. Snapshot the tenant and the target app.
2. Preflight: the exact id, uid and name are absent; surface near names; the playbook, app and layout
   ids are exact.
3. `POST orchestrationtask` with the historical `id` and `uid`.
4. `PUT` the full current app, setting only that layout's `orchestrationTaskId`.
5. Verify the task's identity and targets, the layout pointer, the playbook, and a clean source
   `export/try`.

Repairing the source does not change a package that was already published: publish a new version from
the repaired source and test that package's `import/try`. A target-side `import/try` failure with empty
`entities` and `issues` is a different defect; check the bundle for a duplicate OrchestrationTask uid
(see [native-export-import.md](native-export-import.md)).

## OrchestrationTask API facts

- `POST orchestrationtask` honors a caller-supplied `id` and `uid`, which is what lets a restore
  preserve lineage instead of minting a lookalike.
- `PUT /orchestrationtask/{id}` with a changed `uid` returns 200 and keeps the old uid. Verify the
  read-back, not the status.
- `DELETE /orchestrationtask/{id}` cascades into the owning flow: it empties `playbook.triggers.records`
  and the triggers in `meta.src`. The flow stays enabled and the record trigger silently stops firing.
  Snapshot the flow, not just the task, and after any delete-then-recreate re-PUT the trigger and assert
  the compiled keys.
- Do not delete a live record-trigger task to fix a uid collision. Re-key the trigger, POST a matching
  task, then delete the stale row and repair the cascade (see [triggers.md](triggers.md)).
- Create shape: `triggers`, `outputs` and `inputMapping` are lists (`[]`, not `{}`); `type` is
  `"playbook"`. A `{}` gives a deserialize 400.
- A deleted task can read back as 200 with an empty body, not 404. Assert deletion as "no `id` in the
  body" or absence from the collection.
- Bolting a `schedules` trigger onto a component playbook does not create a task (the PUT validates,
  nothing materializes). Tasks belong to solution-owned flows or to an explicit `POST orchestrationtask`.

## What a "bad orchestration structure" check detects

This is the "editor disappears" defect. Walk each context (the playbook and every `loop` or
`parallelGroup`) from `entrypoints`, and flag: an invalid entrypoint; a continuation to a nonexistent
action; invalid convergence (two actions pointing at the same node, the illegal fan-in in
[conditionals-failures.md](conditionals-failures.md)); more than one continuation on a regular action;
and a conditional carrying `on-success`, `on-failure` or `on-complete`.

A YAML round-trip re-save only truly fixes the last one, by clearing those edges on conditionals.
Everything else is only re-normalized by the re-serialization, which often clears editor corruption but
does not repair a dangling edge or a convergence. Re-serializing from the compiled `playbook` graph
rather than `meta.src` also strips the canvas layout on a v2 PUT, so use it only when the layout is
already broken.

## Deprecated `.published` references: detect only

The regex `.*(?<!result)(\.published)` over `meta.src` flags flows that use the deprecated `.published`
reference form (not `result.published`). Report the owning component or solution and the count.
Migrating is a guided rewrite: propose it and let a person apply it.

## How to reproduce each defect on a test tenant

Work on a throwaway component or solution; snapshot the live doc first and restore with a re-PUT.

- Back-reference: PUT the flow with `meta.componentId` or `meta.solutionId` set to a foreign id while
  the real container still claims it.
- Component reference: needs a real cross-component `$:ref` and then deleting the referenced component
  (a made-up id in `referencedComponents` is dropped on write).
- Orphan playbook: needs a solution-owned playbook whose solution was deleted, or a playbook created
  outside the component lifecycle. Deleting a component does not orphan its playbook (it cascades).
- Task to missing playbook: create a task whose `playbookId` does not exist.
- Disabled flow: PUT the component flow with `meta.enabled:false`.
- Bad structure: PUT a conditional with an `on-success` edge, or an edge to a nonexistent action.
- Workflow layout: add a `LayoutAction` whose key targets a layout id not in the app or applet.

## Platform behaviors that cost real time

1. Deleting a task whose `playbookId` dangles returns HTTP 500, because the server resolves the missing
   playbook during the delete. Workaround: PUT the task repointed at any valid playbook (200), then
   DELETE (204). In an orphan-playbook repair, repoint each task at the orphan itself (it is deleted
   last), and stop before deleting the playbook if any task cannot be deleted.
2. `referencedComponents` is server-normalized: a PUT with a made-up id drops it. That is why
   "re-PUT unchanged" appears to fix the defect; pruning is still the correct repair.
3. Omitting the `dependencies` key on a v2 PUT does not wipe schema bodies. The wipe risk is a
   `dependencies.schemas` array that drops members (see [inputs-schemas.md](inputs-schemas.md)).
4. Deleting a component cascades to its playbook: `GET …/v1/playbook/{id}` returns 404 right after
   `DELETE …/solution-builder/components/{id}`.

## Orphaned component vs orphaned playbook

Delete the component, never its playbook. Hard-deleting a component's playbook orphans the component,
and the API cannot remove it afterwards:

- `DELETE /solution-builder/components/{id}` 500s, because the cascade re-resolves the missing playbook.
- You cannot recreate a playbook at the old id: `PUT /v2/playbook/{deletedId}` returns 404, and
  `POST /v2/playbook` mints a new id. A playbook with a matching name does not satisfy the cascade,
  which resolves by stored `playbookId`.
- A full component `PUT` returns `400 Could not find playbook <id>`; omitting `playbookId` returns an
  empty-body 500; merge PATCH and JSON Patch return 405.

Orphaned components need platform-side data repair, so prevent the state: any bulk teardown deletes
owners before the documents they cascade to (see [component-lifecycle.md](component-lifecycle.md)).

## Application rollback writes a new revision

Rolling an application back to an earlier revision (history endpoints in
[component-lifecycle.md](component-lifecycle.md)) needs an explicit revision number; refuse to write
without one. Each rollback writes a new revision with the earlier content, and the history keeps every
prior revision, so nothing is destroyed. Keep a pre-image of the app before each rollback.

## Orchestration playbooks: read v1, write v2

Read with `GET orchestration/…/v1/playbook/{id}`; write with `PUT …/v2/playbook/{id}`.
A GET against v2 returns 404.

## Confirm before you write a schema repair

`POST /v1/schema/rql` over-reports dangling schemas. Before any schema write, confirm each uid with a
read-only `GET /v1/schema/{uid}` and tag it `confirmed404`, `resolvedLive` (an RQL artifact) or
`error`. Only a live-confirmed 404 with a rebuild proposal is eligible for repair; findings from a dump
are advisory and must never gate a destructive write on their own. Then follow the carry-set checklist
in [inputs-schemas.md](inputs-schemas.md) ("Safe live schema repair"): carry every live `meta.schemas`
body, confirm the tenant, apply, and re-GET the target and every sibling. A dropped sibling is a partial
wipe, not a success.

## By-effect credential test

The only sound proof that a masked connector credential authenticates. Every secret param reads back
masked ([assets-pools.md](assets-pools.md)), so neither a "populated" check nor a read can tell a real
key from an empty shell. Bind the asset in a component, run an action, and read the job result.

- Steps: resolve the asset; deploy a temporary single-action component bound to it; run one read-only
  connector action; read the job result; derive a verdict; delete the component in `finally`, even on
  error. The credential never leaves the tenant; you see only the vendor response and its status code.
- Allow only reviewed proving actions, keyed by connector manifest name (the prefix of
  `connectorAsset`). A connector with no entry is not probeable: fail closed. Custom assets and raw
  `turbine.*` HTTP auth assets also fail closed. A proving action must be read-only, must require auth
  (a public endpoint makes a 200 meaningless), and must target neutral data, never customer data.
  For example, an IP-lookup action against a public resolver address qualifies; an action that lists the
  customer's own reports does not.
- Decide on the `status_code` inside the result body, never on run success, because connectors return
  non-2xx as a successful result ([connector-actions.md](connector-actions.md)): 200 with an
  expected key in the body means it authenticates (a bare 200 with an empty or error body is not a
  pass), 401 means a bad credential, 403 means it authenticates without permission for the proving
  action ([diagnosing-oauth2-assets.md](diagnosing-oauth2-assets.md)), and anything else is inconclusive.
- Read the per-job result, `GET …/playbookrun/{runId}/job/{jobId}/result`, not the job list, which
  elides `result` to a size stub (see [runs-debugging.md](runs-debugging.md)). Fall back to
  `…/job/{jobId}/error` for a connector that raised.
- Report teardown from the object the `finally` block changed. A copy taken inside `try` reports the
  component as not deleted even when the delete succeeded.
- The run record does not exist while the run is queued: a query on `eq(playbookId,X)` returns nothing
  until a worker picks it up, which can take minutes. Budget the wait for the worst pickup, and tear the
  component down on timeout anyway.
- Run it only after confirming the tenant, and surface a surviving component as an explicit manual
  cleanup ask.
