# Tenant inventory API: finding what exists in a tenant

Contents:
- Base paths
- Auth
- Paging idioms
- Lookup index
- History and audit
- Traps
- Snapshot dump keys

This is the index of public read routes for tenant lookups: applications, records,
solutions, components, playbooks, connectors, assets, sensors, schemas and runs.
To create or edit these objects, see [component-lifecycle.md](component-lifecycle.md)
and [flows-solutions.md](flows-solutions.md). To move content between tenants, see
[native-export-import.md](native-export-import.md). For runs and jobs in depth, see
[runs-debugging.md](runs-debugging.md).

## Base paths

```text
CORE   {origin}/api/account/{accountId}/tenant/{tenantId}
ORCH   {origin}/orchestration/api/account/{accountId}/tenant/{tenantId}
```

`{ORCH}` carries no version; every route writes its own (`{ORCH}/v1/…`, `{ORCH}/v2/…`).

Applications, records, solutions, components, workspaces and orchestration tasks live
on CORE. Playbooks, connectors, assets, sensors, schemas and runs live on ORCH.
The wrong base or version returns a 404 that reads like "the object does not exist".

## Auth

Send a personal access token as `Private-Token: <PAT>` and nothing else. Do not also send
`Authorization: Bearer` with the same string; Bearer is for a session token, which is a
different credential. A 401 usually means the header never made it into the request.
See [auth-and-environment-checks.md](auth-and-environment-checks.md).

## Paging idioms

Each route family pages differently. Getting it wrong silently truncates at one page,
which looks like a small tenant rather than a bug.

| Family | Paging | Stop when |
|---|---|---|
| Plain lists (`GET /app`, `GET /orchestrationtask`) | None; the whole list comes back | n/a |
| Solution Builder filters (`POST solution-builder/*/filter`) | Query parameters `?page=<1-based>&size=<n>`, defaults `page=1`, `size=100` | A page returns fewer than `size` items |
| Orchestration RQL (`POST */rql`, body `{"rql": "..."}`) | Default 10 rows per page, capped at 100 | A page returns fewer rows than the limit, or `meta.hasNextPage` is false |
| Core `POST /search` | Body `pageSize` and `offset` | A page returns fewer than `pageSize` rows |

RQL paging is the one that bites. Every page defaults to 10 rows and is capped at 100,
so `limit(200)`, `limit(500)` or `limit(1000)` still returns at most 100 rows. Ask for
`limit(100)` and page forward until a page comes back short (or you have read the
reported total). You can page by offset, or by appending the response cursor to the
query as `after(<meta.pageCursor.next>)` while `meta.hasNextPage` is true. Passing the
cursor as a body key or a query parameter returns 400.

```text
{"rql": "eq(playbookId,<id>),sort(-id),limit(100)"}
{"rql": "eq(playbookId,<id>),sort(-id),limit(100),after(<meta.pageCursor.next>)"}
```

A first-page-only scan of playbooks can miss the one playbook that writes the field you
are looking for. If you only read one page, report "at least 100, truncated" rather
than a complete count.

Rows may be wrapped. Filter and RQL responses can return `{items: [{item: {...}}]}`,
so unwrap `row.item ?? row` before reading any field. Otherwise every field reads as
`undefined`.

## Lookup index

| What you want | Route | Notes |
|---|---|---|
| Applications | `GET {CORE}/app`, `GET {CORE}/app/{appId}` | The full app document holds field ids, keys and `businessKey` |
| Workspaces | `GET {CORE}/workspaces`, `GET {CORE}/workspaces/{id}` | `applications[]` lists the bound apps |
| Record by tracking id | `GET {CORE}/app/{appId}/record/tracking/{trackingId}` | For example `CASE-12`. `values` are keyed by field id, so keep an id-to-key map from the app document |
| Record by record id | `GET {CORE}/app/{appId}/record/{id}` | The lossless read for a copy. It wants a record id, not a tracking id |
| Record search | `POST {CORE}/v2/record/search` | Check the request body against your tenant's API reference; page with the paging fields in the response |
| Record ids for an app | `POST {CORE}/search` | Body `{applicationIds: [id], pageSize, offset}`. Rows carry ids and tracking ids; `values` stay empty unless you send `columns` |
| Solutions | `POST {CORE}/solution-builder/solutions/filter?page=1&size=100` | The container; holds `playbookIds` |
| Components | `POST {CORE}/solution-builder/components/filter?page=1&size=100` | Each has a `playbookId`. See the component filter note below |
| Playbooks (flows) | `POST {ORCH}/v1/playbook/rql`, `GET {ORCH}/v1/playbook/{id}` | `meta.src` is the authoring source; `meta.componentId` links back to a component |
| Connectors | `POST {ORCH}/v1/connector/rql` | `meta.actions.<action>.inputs.properties` is the action input schema to mirror when wiring inputs |
| Assets | `POST {ORCH}/v1/asset/rql` | Judge readiness by `completionStatus` and `paramCompletion`, not `status` alone |
| Sensors | `POST {ORCH}/v1/sensor/rql` | Instance config is under `meta`. Update in place with `PUT {ORCH}/v1/sensor/{id}`; bulk and copy routes exist on current versions |
| Schemas | `POST {ORCH}/v1/schema/rql`, plus each playbook's `meta.schemas` | See the schema trap below |
| Orchestration tasks (buttons, record triggers) | `GET {CORE}/orchestrationtask` | Returns an array or `{items: []}`; handle both |
| Playbook runs and jobs | `POST {ORCH}/v2/playbookrun/rql`, `POST {ORCH}/v2/playbookrun/{runId}/job/rql` | Reads are v2 only; `v1/playbookrun` exposes only `cancel`. See [runs-debugging.md](runs-debugging.md) |
| Tenants on the account | `GET {origin}/tenant/api/tenants` | See [auth-and-environment-checks.md](auth-and-environment-checks.md) |
| Platform version | `GET {origin}/api/settings/version` | A bare JSON string. Origin-scoped, ordinary PAT. Quote it on a bug report instead of inferring it |
| Marketplace origin | `GET {origin}/tenant/api/settings/marketplace-settings?attemptFromEnv=true` | Returns `{url}` |

Component filter: `POST solution-builder/components/filter` with body `{}` returns
every component. The body can also filter by ids, intents and flags, and a `name`
filter also matches the description, so a name search can return components whose
name does not contain the term. Check the body field names against your tenant's API
reference. `page` and `size` are query parameters, not body fields.

To find a record from a run, read the record by its tracking id or record id; job
results show what a run wrote, not what the record holds now.

## History and audit

| What | Route |
|---|---|
| Application revisions | `GET {CORE}/app/{id}/history/paginated?page=1&size=25&sort=1` (`page` is 1-based; `page=0` returns 400) |
| One application revision | `GET {CORE}/history/{appId}?type=Applications&revisionNumber=<n>` |
| Solution or component revisions | `GET {CORE}/solution-builder/{solutions\|components}/{id}/history/paginated?page=1&size=25&sort=1` |
| Platform audit log | `GET {origin}/api/public/audit/account/{accountId}/auditlogs?...&pageNumber=<n>&pageSize=100` (account-scoped; returns `{auditlogs: [], totalCount}`) |

Playbooks have no server-side history of the flow graph, so snapshot `meta.src`
yourself (archiving-turbine-tenants) and restore it with `PUT {ORCH}/v2/playbook/{id}`.
See the rollback notes in [component-lifecycle.md](component-lifecycle.md).

## Traps

- An RQL first page with zero items is rarely an empty tenant. When builder data
  references flows and `playbook/rql` returns nothing, suspect silent auth failure,
  the wrong tenant id, or a short client timeout. Treat a zero page as suspicious.
- Orchestration RQL can be slow: `playbook/rql` responses are several MB and can take
  minutes on a large tenant. Use a long client timeout; a short one yields a partial
  inventory that looks complete.
- `GET {ORCH}/v1/schema/playbook/{id}` is not a complete schema list. It can return
  `{schemas: []}` for a playbook whose `meta.schemas` names several ids. List schemas
  from `meta.schemas` plus `schema/rql`.
- `GET {CORE}/app/{appId}/record` returns 200 with a blank new-record skeleton
  (`isNew: true`, `trackingId: 0`). Assert `isNew: false` on any record read.
- App-scoped record listing routes (`POST /app/{id}/record/filter`, `.../record/rql`,
  `.../record/search`) return 405. Use the record routes in the index above.
- "Playbook" means three things over the wire: the solution container, the flow, and
  the component's flow. Resolve which one you have before acting; see
  [flows-solutions.md](flows-solutions.md).
- `POST {ORCH}/v1/playbook/{id}/run` returns 201 with no run id, and a disabled playbook
  returns the same 201 without creating a run. See [runs-debugging.md](runs-debugging.md).
- Rows with a null or blank `id` vanish when you index by id. Keep them in a separate
  list so bad data is reported rather than lost.
- A defined route rejects a bad request with 400 `OpenApiInvalidRequestException`; an
  undefined one returns 404 `NotFoundException`. When a whole family of routes 404s,
  suspect the path (an extra version segment, the wrong base) before concluding the
  capability is absent.

## Snapshot dump keys

The archiving-turbine-tenants skill runs calls like these and writes `dump.json`,
indexed by id:

```text
/app                               -> ApplicationsById
solution-builder/solutions/filter  -> PlaybooksById    (solutions)
solution-builder/components/filter -> ComponentsById
{ORCH}/v1/playbook/rql                -> WorkflowsById    (flows and component flows)
{ORCH}/v1/connector/rql               -> ConnectorsById
{ORCH}/v1/asset/rql                   -> AssetsById
{ORCH}/v1/sensor/rql                  -> SensorsById
{ORCH}/v1/schema/rql                  -> SchemasById
{CORE}/orchestrationtask           -> OrchestrationTasks
```

Much triage can then be done offline. For import and export error triage, see
[content-exchange-issues.md](content-exchange-issues.md).

A dump is sensitive: it carries asset documents and record bodies. Keep it out of
version control and do not share it outside your team.
