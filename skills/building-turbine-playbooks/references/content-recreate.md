# Recreate content across tenants by API

Contents:
- When to recreate instead of import
- The two id namespaces
- Entity link map
- Recreate order
- Build the id map and verify by effect
- Routes
- Applications
- Reports, dashboards and workspaces
- AI agents and their tools
- What a recreate does not carry
- Recreate as a workaround for an import schema-save 500

Recreate copies Solution Builder content from tenant A to tenant B by direct API writes instead of an
`.ssp` import. Read [native-export-import.md](native-export-import.md) first: import is less work when
it works. The cloning-turbine-tenants skill wraps this procedure with its confirm gates; recreate with
the routes and order below, and snapshot first (archiving-turbine-tenants).

## When to recreate instead of import

The `.ssp` pipeline relinks by `uid` and `sharingUid` and fails in predictable ways:

- **Export side:** deleted content leaves dangling refs, and `content/export/try` fails with
  `Can't find component/playbook with id <id>`. That needs source cleanup
  ([consistency-repairs.md](consistency-repairs.md)).
- **Import side:** an entity with the same name but a different sharing id blocks the import
  ([Swimlane docs: Import Swimlane Solution Packages](https://docs.swimlane.com/turbine-user-guide/import-swimlane-solution-packages.md)),
  as does any uid already present, or a batch schema save that fails.

Recreate reads only live, addressable entities and writes fresh (POST a shell, capture the new id,
PUT the body with refs remapped), so it never runs the import relinker. It is a workaround for "the
bundle won't build or won't land", not a cleanup: content that is itself an orphan cannot be read,
so it cannot be recreated either.

| Code | Meaning | Recreate handles it by |
| --- | --- | --- |
| `4011` | A connector the content needs is not installed in the target | Installing it first |
| `4012` | A component ref points at a component not in the package | Remapping every ref through the id map, so a dangling ref fails before any write |
| `9002` | Asset secrets removed | The user re-entering secrets by hand in the target |
| `15000`-`15002` | Disabled content | Copying `disabled` / `enabled` as they are, or enabling on purpose |

## The two id namespaces

Every content entity has two identifiers besides its name:

1. **`uid` / `sharingUid`:** content identity, a slug or GUID that import uses to relink.
2. **Document `id`:** tenant-local and regenerated on create. Builder records and apps use base62
   ids; orchestration playbooks use 24-hex ids; app fields use 5-character ids.

Runtime cross-references point by document `id`. A recreate mints new ids, so every ref copied
verbatim dangles. Build an old-to-new id map and rewrite every reference through it.

## Entity link map

| On entity | Field | Points to | By |
| --- | --- | --- | --- |
| Solution | `playbookIds[]` | Flow | 24-hex id |
| Solution, component | `referencedComponents[]` | Component | Base62 id |
| Component | `playbookId` | Its playbook | 24-hex id |
| Playbook | `meta.solutionId` / `meta.componentId` | Solution / component | Base62 id |
| Playbook | `playbook.name` (`solution_<id>_playbook…`, `component_<id>_playbook`) | Solution / component | Base62 document id |
| Playbook action | `action: "$playbook.component_<id>_playbook"` | Component | Base62 document id |
| Playbook action | `inputs.applicationId` | Application | Id |
| `recordAction` | `patchValues.<fieldKey>` and similar | App field | Field key (stable) |
| OrchestrationTask | `playbookId`, `applicationId`, `uid` | Flow, app | Id; uid must be unique |
| Sensor | `meta.name`, `meta.sharingUid` | Flow trigger | Name and uid |

- `component_<id>_playbook` embeds the component's base62 document id, not the 24-hex playbook id.
  Rename the new component's playbook to `component_<newComponentId>_playbook` and remap every
  sub-call through the component map, or the solution PUT fails with
  `5020 "Could not find playbook component_<srcId>_playbook"`. Solution flows likewise use the
  solution id.
- App field keys are slugs. If you recreate an app with the same keys, `recordAction` field maps
  survive without remapping. Field ids are regenerated and are referenced by the app `layout` and
  `trackingFieldId`, so recreate the layout after the fields exist.

## Recreate order

Create targets before the things that reference them. Each step: POST a shell, record the new id,
PUT the full body with refs remapped. Edit in place on re-runs; never delete and recreate.

1. Read and graph the source: a snapshot (archiving-turbine-tenants) or `export/try` for the
   closure. Note solutions, components, flows, apps, connectors, sensors, schemas and record-trigger
   tasks.
2. Connectors: install every connector the content uses on the target
   ([connector-resolution.md](connector-resolution.md)). Scan actions for `type: "connector"`; `meta.connectors`
   is often empty.
3. Applications (see below). Record app ids and a source-to-target field-id map.
4. Assets: create them on the target with `poolId` set to the target's `$default`, and have the
   user enter secrets by hand ([assets-pools.md](assets-pools.md)).
5. Schemas: carry each playbook's schema bodies (component inputs and outputs, event payloads)
   in its `dependencies.schemas` ([inputs-schemas.md](inputs-schemas.md)). Flag any ref that resolves
   nowhere instead of PUTting an incomplete set.
6. Components, leaf to root: POST the shell, PUT `/v2/playbook/{id}` with `playbookSrc`, then PUT
   the Core metadata last ([component-lifecycle.md](component-lifecycle.md)).
7. Remap every cross-ref in each `playbookSrc` before its PUT: sub-calls, `applicationId`,
   `meta.solutionId` / `meta.componentId`, and schema refs.
8. Flow-event sensors: only `POST /v2/playbook` with `dependencies.sensors` provisions one
   ([sensors-webhooks.md](sensors-webhooks.md)). Webhook sensors are cloned separately.
9. Solutions and flows: POST the solution (it auto-creates its first flow), reuse
   `playbookIds[0]`, PUT each flow with refs remapped, then PUT the full solution with
   `playbookIds[]` and `referencedComponents[]` ([flows-solutions.md](flows-solutions.md)).
10. Record triggers and buttons: one `POST /orchestrationtask` per trigger key, with the target
    flow and app ids, the same stringified `if`, and a fresh unique uid. A duplicated uid
    double-fires ([triggers.md](triggers.md)).
11. Reports, dashboards, workspaces (see below). Without them the copy is not 1:1.

## Build the id map and verify by effect

- Keep one map `{oldId: newId}` across apps, components, solutions and flows. Before any PUT,
  assert every referenced old id resolves. An unresolved ref must stop the run, not write a
  dangling pointer.
- Make re-runs safe: find existing target objects by uid, then name (and acronym for apps), and PUT
  instead of creating a duplicate. A partial run is then repaired by the next one.
- Emit one structured JSON result on stdout with logs on stderr and a non-zero exit on failure, and
  offer a dry run.
- After the writes, re-read the target: counts match, every `playbookIds[]` and
  `referencedComponents[]` entry resolves, each component's `playbookId` resolves, and a sample run
  succeeds (read `…/job/{jid}/error`). A 200 or `validation.valid` alone proves nothing: a missed app
  uid or an unprovisioned sensor passes those checks while flows never fire.
- Recreate writes to a live tenant with no transaction. Stage in an empty tenant first, never debug
  against production, and know your cleanup before you start (a failed run can leave a nameless
  orphan solution).

## Routes

- Tenants: `GET {origin}/tenant/api/accounts/{accountId}/tenants`
  ([auth-and-environment-checks.md](auth-and-environment-checks.md)).
- Base paths `{CORE}` and `{ORCH}` are defined in [tenant-inventory-api.md](tenant-inventory-api.md).
- Core: `GET {CORE}/app`;
  `POST /solution-builder/components/filter?page=&size=` and `…/solutions/filter?page=&size=`
  ([component-lifecycle.md](component-lifecycle.md)); `GET /orchestrationtask`.
- Orchestration: `POST {ORCH}/v1/playbook/rql`,
  `/v1/asset/rql`, `/v1/pool/rql`, `/v1/sensor/rql`, `/v1/connector/rql`, all paged
  ([tenant-inventory-api.md](tenant-inventory-api.md)).
- Writes: `POST`/`PUT /app`; `POST`/`PUT /solution-builder/{components,solutions}/{id}`;
  `PUT /v2/playbook/{id}`; `POST`/`PUT /v1/asset/{id}`; `POST`/`PUT /v1/sensor/{id}`;
  `POST /orchestrationtask`.

## Applications

- Create a minimal shell with `POST /app` (the server mints the tracking field), GET it, append the
  source's non-tracking `fields[]` and `layout[]`, then PUT. Verify by comparing field keys.
- Pass the source `uid` on the shell POST. `uid` is honoured on create and silently ignored on PUT,
  and later imports relink apps by uid.
- Do not clone an app by stripping the id from a GET and POSTing it: that fails with
  `400 ErrorCode 2000 "Tracking Id"`.
- An app acronym is unique per tenant and 2 to 4 characters; refuse a recreate when the target has
  the same name or acronym.
- `userGroup.inputType` is an enum (`userGroup`, `createdBy`, `lastUpdatedBy`); other values are a
  `5018` conversion error.
- A self-referencing `reference` field needs a second PUT after the app id exists.
- The whole app (fields and layout) is one document. Very large apps (around 17,000 fields, about
  20 MB of JSON) fail with an empty HTTP 500; treat an opaque 500 on a big app PUT as "document too
  large".
- A playbook links to an app through a `recordAction` (`inputs.applicationId`); the compiled
  playbook then lists the app in `meta.applications`, which the exporter follows. Record action
  types: `patch` (existing record by `trackingId`; the fail-closed write), `upsert` (`keyFieldKey`
  and `keyFieldValue`; creates on no match, which fires create triggers), `search` and `create`.
  Use `patch` to update a specific record.

## Reports, dashboards and workspaces

- **Reports:** `POST /reports` (plural; `/report` is 404) with `applicationIds`, `columns` (field ids,
  including the tracking field), `filters`, `sorts`, `groupBys`, `aggregates`, `pageSize`.
- **Dashboards:** `POST /dashboard` (singular; `/dashboards` is 404) with `items[]`, each a
  `ReportCard` whose `reportId` points at a report. A custom widget is a dashboard card over an
  app-bound report.
- Reports reference fields by id, and the 24-hex tracking-field id is regenerated with the app (short
  field ids survive). Remap report and dashboard JSON with a per-app field-id map keyed by field key.
- Each app gets a `Default` report automatically. Do not recreate it: point dashboard cards at the
  target app's default report, then PUT the source default's columns, sorts, groupings and
  aggregates onto it (field ids remapped).
- Workspaces carry `dashboards[]` and `applications[]`. App creation may already make a same-named
  workspace; match by name and reuse it, then PUT `dashboards` once they exist.
- A card whose report did not map is dropped; report it.
- When deleting a target closure, delete dashboards, workspaces, reports, solutions, components,
  then apps, and include the solutions' referenced components, or they are left orphaned and a later
  copy wrongly reuses them. Print the resolved tenant names before any delete.

## AI agents and their tools

An AI agent is a component (`aiAgent: true`) that the solution and reporting closures usually do not
reach. Add it explicitly and recurse into its `referencedComponents` (its dictionary and tool
components).

- The `heroAI` action's `inputs.tools` holds bare component ids; remap them through the component map.
- Tool components are `aiAgent: false, visibleToHeroAi: true`. Copy the source's `visibleToHeroAi`
  rather than deriving it, and set `referencedComponents` on the follow-up PUT; the shell POST does
  not keep it.

## What a recreate does not carry

List these as manual follow-ups:

- Secrets. The user re-enters them in the target; never copy credentials into another tenant.
- Assets bound by native `http` actions (`type: "http"`, `asset: "<name>"`). A connector-only scan
  misses them and the copy carries a dangling asset name. Verify those copies by a real run.
- Webhook sensors ([sensors-webhooks.md](sensors-webhooks.md)), record-trigger tasks, and more than
  one flow per solution unless you handle them.
- Schedules: confirm the cron fires on the target by effect.
- Connector versions: compare `meta.manifest.version` for each connector on both tenants and report
  any mismatch.

## Recreate as a workaround for an import schema-save 500

Signature: a small bundle that imports cleanly on another tenant fails on one target with many
`errorCode 2017` "Save of <Schema> failed: HTTP 500" entries, each with null parent and name. The
bundle is valid; the failure is in that target's import.

Recreate is a reasonable unblock because it never runs the batch schema save: each schema goes in
through the playbook's own `dependencies.schemas` on a normal v2 PUT, and errors come back per object.

- Confirm the component and event schemas landed on the target, and run the flow there.
- Connector, asset, schedule and trigger follow-ups still apply.
- If the 500 comes from a corrupt existing schema on the target, reuse by `sharingUid` can hide it.
  Smoke-test on that tenant first.
- Report the failure to Swimlane support; recreate is not the platform fix.
