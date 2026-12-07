# Native content export and import (`.ssp` bundles)

Contents:
- Bundle anatomy
- Export and import routes
- Identity: what survives a tenant hop
- Importing into a new tenant
- Importing into an existing tenant
- Connectors and import
- Export failures
- Import failures with no detail
- Choosing a package selection
- Installing a Marketplace solution into a blank tenant
- Native import or recreate?

Routes are under `{CORE}` = `…/api/account/{acc}/tenant/{ten}`, with a PAT and
`content-type: application/*+json`. When import is blocked, recreate by API
([content-recreate.md](content-recreate.md)). Error codes and broken schemas:
[content-exchange-issues.md](content-exchange-issues.md).

## Bundle anatomy

An `.ssp` is a ZIP:

- One folder per type, one JSON file per entity, named by uid: `Application/`, `BuilderPlaybook/`
  (solutions), `BuilderComponent/`, `BuilderIntent/`, `Playbook/` (compiled), `Schema/`,
  `Connector/`, `Sensor/`, `DOAsset/` (assets, with secrets removed), `Dashboard/`, `Report/`,
  `OrchestrationTask/` (record triggers and buttons), `Workflow/`, `Workspace/`, plus
  `manifest.json` and `Meta/`.
- `Meta/IdMapping.json` maps source ids to target ids. `Meta/UidMapping.json` maps ids to uids.
  `Meta/Relationships.json` is the dependency graph. `Meta/ContentActionResult.json` holds the
  export preflight and its issues.
- An entity is bundled when it is the entry point or selected. A dependency outside the selection is
  only referenced, and the target must already have it by uid.

## Export and import routes

- `POST {CORE}/content/export/try` with `{"entryPointIds": ["<id>"], "entryPointType": "application"}`
  returns the full dependency closure grouped by type. Valid types are `application`,
  `builderPlaybook` (solution) and `builderComponent`; an asset is also accepted as `doAsset`.
  `solution` and `component` are 400s.
- `POST {CORE}/content/export/download` with `entryPointIds`, `entryPointType`, `exportName` and
  `exportSelectedEntities` (the ids from the try) returns the `.ssp` as
  `application/octet-stream`. Missing fields are a 400 `5019`.
- Import is multipart and asynchronous:
  - `POST {CORE}/content/import/try` previews without committing. It returns the tracking id as a
    bare string, not JSON.
  - `POST {CORE}/content/import` (fields: `file`, `overwrite`, optional `entityIds[]`) returns an
    import id. A 200 is not success.
  - Poll `GET {CORE}/content/import/{id}/status` until `state` is terminal (`success` or
    `failure`). Walk the whole status object; codes are nested.

## Identity: what survives a tenant hop

- `uid` is the cross-tenant identity; import matches and relinks on it.
- Builder entities (solutions, components) get fresh ids on import. Compiled playbooks, schemas,
  sensors and connectors keep their ids.
- On import, workflow `parentId` and a receive-record action's `applicationId` are remapped.
  OrchestrationTask ids are reminted, but a widget's `queueButtonId` baked into layout code can
  still hold the source task id; diff after import.
- A flow's `meta.enabled` and cron can change across a hop even when its sensors are unchanged. Diff
  enabled flags and schedules separately.

## Importing into a new tenant

1. Install the connectors the content needs (see "Connectors and import").
2. Run `import/try`, then `import`, and poll the status to a terminal state.
3. Verify by GET-back: apps relinked by uid, flows present, record triggers present.

## Importing into an existing tenant

A raw `/content/import` has no overwrite, merge, upgrade or skip. If any bundled uid already exists
in the target, the whole import rolls back and nothing lands, whether the collision is the root app
or one shared component deep in the graph. `overwrite=true` does not change that.

- Detect collisions by the message `"This item already exists in this environment."`, not by the
  `50xx` number; each type has its own code and the same numbers appear for unrelated errors.
- The supported way to update content in a tenant is User Content versioning: publish as a new
  version of existing content (V1.x) and resolve conflicts in the review
  ([Swimlane docs: User Content](https://docs.swimlane.com/turbine-user-guide/user-content-tenant.md)).
  Publishing and deploying are UI workflows, and deploying needs an account admin. If that cannot
  resolve the graph, stop with the exact conflict before considering recreate, which loses version
  lineage.
- Sensors are the exception to rollback: a failed import leaves its sensors behind, and the retry
  collides on them. Delete them before every retry ([content-exchange-issues.md](content-exchange-issues.md)).
- `DELETE /app/{id}` does not delete the app's workspace. Delete the workspace too
  (`DELETE /workspaces/{id}`) or a re-import collides on it.
- Never rename a sensor to dodge an import conflict. The rename travels to the destination's live
  sensor (same `sharingUid`) and breaks every flow bound to the old name. Classify sensors by name
  and `sharingUid` before believing a collision exists.

## Connectors and import

- Import checks each asset's and playbook's connector against connectors already installed in the
  target. A connector bundled in the same package does not count. A missing one is `4011` ("requires
  the following connector [X] to be installed") and rolls back the whole import.
- Install the named connectors first ([connector-resolution.md](connector-resolution.md)), unconfigured,
  then import again. Read the full list from the `4011` messages in the status body.
- A connector that appears in a broad exploratory `export/try` is not necessarily a prerequisite.
  The rule applies to the package you actually import; compare its selected entities before
  installing anything.
- Asset secrets are removed on export (`9002`). Every asset needs its secrets re-entered by hand in
  the target.

## Export failures

- `4016` / `4018`: the closure contains a playbook that calls a component not in the tenant. This
  blocks the export. Disabled-content rows (`15000`, `15001`, `15002`) on the same response are
  warnings.
- `22001`: download cannot skip a failed try ("The dry run, which must succeed in this process, has
  failed."). Remove the dangling refs at the source first.
- `4000`: a dangling application reference, often from a search action pointing at a missing app.
- Other codes, such as `8014` or `8001`, also appear. Go by the message text, not the number.
- A lived-in development tenant is a poor bundle source: one application's closure can pull in a
  whole solution. Run `export/try` first and read `issues[]` before any download or import.

## Import failures with no detail

Opening a published package against a tenant in the UI runs an import dry run (`import/try` with the
whole bundle). The HTTP calls all return 200; a failure shows only in the status body.

- A status with `errorCode: 0`, "Unexpected error prevented importing the Swimlane solution
  package", and empty `entities` and `issues` is neither a connector gap (`4011` is named) nor a
  collision (named `50xx`).
- Check for a duplicate ZIP member first: `unzip -Z1 bundle.ssp | sort | uniq -d`. Two record
  triggers that share a uid make the exporter write one file twice, and the importer fails before
  reporting per entity. The fix is in [triggers.md](triggers.md) ("Keys can collide").
- If that is clean, shrink the export (`entryPointIds` and `exportSelectedEntities`) to bisect;
  subsetting the import with `entityIds[]` may be advisory.
- On older Turbine versions one invalid playbook failed the whole batch without naming it; newer
  versions name it. Check the tenant version (`GET {origin}/api/settings/version`) and its release
  notes.
- A browser HAR cannot carry the `.ssp`; the binary body is saved as text and corrupted. Get the
  bundle from the download route.

## Choosing a package selection

A package is a list of uids with a version direction, not a list of behaviours. Resolve the
selection before you report any access blocker.

- Resolve each named item against what exists on the destination, and state the version direction
  per uid per destination. The same source can be ahead on one entity and behind on a neighbour the
  closure drags in. Check `lastRun.status` on both sides before calling a promotion an improvement.
- Trace the closure from each selected flow rather than assuming it.
- Diff `import/try` `problems[]` against the closure to find what the destination lacks:
  `body.entities` is an object keyed by type, and you subtract `${group}|${id}` pairs, deduping
  first. That gives the new-content selection with no tenant write.
- A new-content-only selection drops every update, which is often the point of the release.
  Application changes are updates, and an application deploy replaces the whole schema, so
  destination-only fields are lost. Enumerate intended updates separately.
- A shared display name across tenants is usually two uid lineages, not a collision. Compare `uid`,
  never `name`.
- Snapshot both tenants (archiving-turbine-tenants) and diff offline first.

## Installing a Marketplace solution into a blank tenant

- Prefer the tenant UI install. The UI downloads the published `.ssp` from the Marketplace and posts
  it to `{CORE}/content/import`; with a PAT you can make the same import call with the same file.
- Install the solution's connectors first, or `4011` rolls back the import.
- A fresh tenant already ships base connectors (`turbine`, `turbine_record_actions`,
  `turbine_attachment`, `native_python`), enough for applications and in-tenant record logic with no
  Marketplace installs.
- If the plan reuses only one or two applications from a large solution, building those apps fresh
  can be cheaper than importing the whole solution. Ask the user.

## Native import or recreate?

| Situation | Path |
| --- | --- |
| Empty target, connectors installable, no uid overlap | Native import: transactional, least effort |
| Updating content that already exists in the target | User Content V1.x version |
| A uid overlap or connector you cannot satisfy, and versioning cannot resolve it | [content-recreate.md](content-recreate.md) |
| Field-level or partial changes | Recreate |
