# Connectors: resolve, install and audit

Contents:
- Resolve the vendor integration before you build
- Marketplace trust levels
- List installed connectors
- Install, upgrade or pin a connector
- Classify installed connectors
- Audit credentials still needed

Routes are under `{ORCH}` ([tenant-inventory-api.md](tenant-inventory-api.md)) unless noted.
For wiring an installed connector into a playbook, see [connector-actions.md](connector-actions.md).

## Resolve the vendor integration before you build

When a flow needs a vendor API, resolve the integration path before you write any `playbookSrc`.
Run this pass yourself whenever the request pairs a verb ("send", "query", "ingest", "enrich",
"notify", "create", "update") with a vendor or product name; the requestor should not have to ask.
[flow-decomposition.md](flow-decomposition.md) reads the same verb signals.

1. Check what is installed in the tenant (see "List installed connectors" below).
2. Search the Marketplace: `GET https://marketplace.swimlane.com/api/search?filter=<vendor>&sb=true`.
   A vendor name match does not mean the action you need exists.
3. Read the action list and confirm the specific action the flow needs, with the right inputs.
   A connector that can list campaigns but has no create action does not solve "launch a campaign".
4. Tell the user in one sentence: the connector exists or not, the action exists or not, the inputs
   match or not.
5. If the action is missing, offer three options in this order:
   - (a) the connector action, if it exists and fits;
   - (b) a native `http` action against the vendor API, authenticated by a `turbine.http_*` asset,
     when the call is simple (one or two endpoints, plain auth);
   - (c) a new connector (building-turbine-connectors, then publishing-turbine-connectors), when the
     integration needs many actions, complex auth, or reuse across tenants. This is a project.
6. Ask the user one question with a recommended answer: "Found X; it can't do Y. I recommend Z. OK?"
   Never fall back to raw HTTP without saying why.

## Marketplace trust levels

- **Connectors** are fine to install when they fit. They can lag the vendor API, so check the
  action set against current vendor docs; for a missing endpoint, use a native `http` action rather
  than waiting for a connector release.
- **Marketplace solutions** carry applications, schemas and version dependencies. Install one only
  when the plan needs it, with the user's confirmation, and walk the install step by step.
- **Marketplace components** need review before use. Read the component's playbook and transforms
  and confirm they match the contract you need; when they don't, build your own.

## List installed connectors

`GET {ORCH}/v1/connector` returns only the first page, and `?pageSize=` returns zero rows. Use
`POST {ORCH}/v1/connector/rql`, paged as in [tenant-inventory-api.md](tenant-inventory-api.md).
The built-in `turbine` connector is on every tenant; if your list lacks it, the list is short.

Connector identity is `meta.manifest.name` plus `meta.manifest.version`. The record `id` is a
tenant-local install id and matches nothing in an export closure. A short list produces a confident,
wrong "connector missing on target" before an import.

## Install, upgrade or pin a connector

Install from the Marketplace in the tenant UI, or by API with a tenant PAT:

1. Find the connector: Marketplace search (above), then
   `GET https://marketplace.swimlane.com/api/connectors/<author>/<name>/<version>` and read
   `meta.imageRepository`. `GET …/api/connectors/<author>/<name>` returns the latest `version` and a
   changelog. Use the `marketplace.swimlane.com` host; the tenant host serves only the UI there.
2. `POST {ORCH}/v1/connector/upload/marketplace` with
   `{"imageRepository":"<meta.imageRepository>:<version>"}` returns 201 with the connector meta.
3. Verify by id, not by list: `GET {ORCH}/v1/connector/{id}` and read `meta.manifest.version`.

The same POST with a different version upgrades or rolls back. The swap is in place and the
connector keeps its document id. A version swap changes every flow that uses the connector, so
confirm the tenant (and whether it is production) with the user first, and record the installed
version before you change it so you know what to pin back to.

Connectors never install through `.ssp` content import; import only checks that they are already
installed (see [native-export-import.md](native-export-import.md)).

## Classify installed connectors

Classify each connector before it goes on any customer-facing list (credentials still needed,
drift, "is it working"). `meta.manifest.author` does not help: it is `Swimlane` for nearly every
connector, including vendor integrations. Read these signals instead:

| Signal on the installed connector | Meaning |
| --- | --- |
| `isSystem: true`, `installSource.type: "upload"`, and a 404 from the Marketplace connector API | Platform-internal (`turbine`, `native_python`). Never propose it to a customer. |
| `meta.assets` is `{}` | The connector cannot take a credential, so it can never be "missing an asset". |
| `manifest.vendor` is a real vendor and `meta.assets` is not empty | A vendor integration: the only kind that belongs on a credentials list. |

The hidden `turbine` connector holds the generic asset schemas (`http_apikey`, `http_basic`,
`http_bearer`, `http_oauth2_client_credentials`, `http_oauth2_password`, `http_proxy`). An asset
whose `connectorAsset` is `turbine.http_apikey` is a credential for a native `http` action. It may
need populating even though `turbine` itself never appears as a connector action.

Swimlane-authored does not mean auth-free: some utility connectors take an `http_basic` asset.
Check `meta.assets`, not the vendor string. `GET https://marketplace.swimlane.com/api/connectors/swimlane/{name}`
returns the published `vendor`, `author` and `assets`; a 404 means the connector is not published.

## Audit credentials still needed

A tenant snapshot proves wiring (which flow binds which connector) but ages, and it often shows
every connector-bound asset as `status: inactive`. Inactive is not a credential gap. Audit live,
read-only:

1. Classify installed connectors (above) and drop hidden and no-auth ones.
2. List which flows bind which connector, from a snapshot (archiving-turbine-tenants) or the live
   playbooks. Only wired vendor connectors belong on a "still required" list.
3. Read `completionStatus` and `paramCompletion` from `POST {ORCH}/v1/asset/rql`. Never read
   `params` values, and never use `status` alone. A connector is covered if any bound asset is
   complete. More in [assets-pools.md](assets-pools.md).
4. Treat `asset: ""` on a connector or `http` node as a separate gap: the credential may exist
   while the playbook binds nothing.
5. Check the live `action` and `connectorAsset` on the nodes, not the product name in a request.

Traps that make a credential audit under-report or over-report:

- `turbine.http_oauth2_client_credentials` nests its parameters under `authorization.`
  (`authorization.client_id`, `authorization.token_url`). An audit that reads only flat keys, or
  skips assets whose `connectorAsset` is not a vendor connector, misses every native-HTTP OAuth2
  credential. Include `turbine.http_*` assets.
- A complete asset can still fail at run time when a flow passes credentials through a transform
  instead of binding the asset on the node, because key names differ between asset types (for
  example `client_id` and `client_ID`). Bind the asset on the connector node.
- A `poolId` copied from another tenant is accepted and the asset can never run
  ([assets-pools.md](assets-pools.md)).
- A leading space in a URL parameter (for example `token_url`) fails auth and reads as a
  credential problem. Trim when you audit.
