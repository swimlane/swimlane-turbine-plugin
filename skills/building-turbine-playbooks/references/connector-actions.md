# Connector actions, native HTTP and polling ingestion

Contents:
- Read an installed connector's contract
- Connector-bound assets
- Connector action shape
- Connector action results
- Polling ingestion with a native `http` action
- Bulk transforms over loops
- Test data and network traps

Routes are under `{ORCH}` ([tenant-inventory-api.md](tenant-inventory-api.md)). Choosing and installing
the connector comes first: [connector-resolution.md](connector-resolution.md). Triggers for a polling
flow: [triggers.md](triggers.md).

## Read an installed connector's contract

`POST {ORCH}/v1/connector/rql` returns rows wrapped as `items[].item`; read `item.meta`:

- `meta.manifest`: `name` (the prefix used in action refs), `product`, `version`.
- `meta.actions`: a map keyed by action name. Each has `inputs` (JSON Schema: `path_parameters`,
  `parameters`, `headers`, `json_body`, …) and `output` (often `{}`, meaning untyped: expect the raw
  provider response).
- `meta.assets`: the asset types the connector accepts, each with an `inputs` schema and `required`.

A Marketplace connector document (`GET https://marketplace.swimlane.com/api/connectors/{author}/{name}/{version}`)
keeps actions at the top-level `actions` key, not under `meta.actions`.

## Connector-bound assets

A connector asset sets `connectorAsset: "<connector_name>.<asset_name>"` (for example
`oasis_taxii2.http_basic`) and `isCustom: false`. Copy `paramSchema` from
`meta.assets.<name>.inputs`. The rest of the create body is in [assets-pools.md](assets-pools.md).

To create a credential shell for the user to fill in:

- `POST /v1/asset` checks that every key in `paramSchema.required` is present, not that it is
  non-empty. Omitting one is a 400 `SchemaError` (`must have required property '…'`); pass each
  credential field as `""`.
- Create it with `status: "inactive"` and `testingEnabled: false`, and say in the description which
  fields the user must fill. Read it back and assert that at least one parameter is still `missing`
  in `paramCompletion`, so a shell never reads as configured.
- The user enters secrets by hand in the tenant. Never write them from a repo or a script.

## Connector action shape

```json
{
  "type": "connector",
  "action": "<connector_name>.<action_name>",
  "asset": "<AssetName>",
  "inputs": {
    "path_parameters": { "collection_id": "{ $:ref: $inputs.Collection_Id }" },
    "parameters": { "limit": "{ $:ref: $inputs.Poll_Limit }" },
    "headers": {}
  },
  "on-success": [{ "Next_Action": {} }], "on-failure": [], "on-complete": []
}
```

- `inputs` mirrors `meta.actions.<name>.inputs`. String leaves use the string-template ref
  `"{ $:ref: … }"`; a whole object uses the map form `{"$:ref": "$actions.<Node>.result.<obj>"}`.
- Persist only the request containers (`parameters`, `json_body`, `path_parameters`, `data_body`).
  The action schema also lists connection fields (`url`, `client_id`, `verify_ssl`, …) and the
  designer's empty form shows them, but a v2 PUT that includes even one is rejected. Auth comes
  from the bound asset.
- The designer builds fields from the schema nesting. Flat keys that do not match the nesting
  render blank and are dropped at run time.
- `asset` is the asset's display name. A name that does not exist fails validation, so a build
  with no asset yet ships `asset: ""`, and the designer shows the node as missing auth until a
  matching asset exists. That is not a malformed node.
- The action prefix is the installed `meta.manifest.name`. For example the HTTP utility connector
  is `swimlane_http.http_request`; `http.http_request` fails solution validation with
  `Could not find connector with name http`, even when the playbook PUT looked fine. The asset type
  (`swimlane_http.apikey`) is a separate string from the action prefix.
- `json_body` is a typed object. A native `http` action's body is a JSON string (often built with
  `$string($obj)`), so when you swap native HTTP for a connector action, map `json_body` to the
  unstringified object. The string form validates at save and fails or garbles at run time.
- The `action` string is static. A dynamic `action` built in JSONata fails validation. A vendor
  with separate create and delete actions needs one connector node per action, with a
  `conditional` routing to the right one.

## Connector action results

- Many connectors report an HTTP error as a successful result. A 404 arrives as
  `{"status_code": 404, "json_body": {...}}` with job status `success`, so `on-success` fires and an
  `on-failure` branch for "not found" never runs. Branch on `result.status_code` or on an expected
  payload key in the next transform or a `conditional`.
- Do not source a record key from a body that may be an error. An empty key fails the
  `recordAction` with `"A key field value must be provided"`; take the key from a value that is
  always present, such as the loop item.
- Pass the result into the next transform as `data: {"result": {"$:ref": "$actions.<Node>.result"}}`.
  When `output` is `{}` and you cannot run the action yet, coalesce the likely shapes and tighten
  after the first live run:

```jsonata
( $r := result;
  $exists($r.objects) ? $r.objects
  : $exists($r.body.objects) ? $r.body.objects
  : $type($r) = "array" ? $r : [] )
```

## Polling ingestion with a native `http` action

When no connector fits, poll the vendor API with a native `http` action authenticated by a
`turbine.http_*` asset (`http_basic`, `http_apikey`, `http_bearer`, `http_oauth2_*`). The asset must
be active to inject its header.

- **A missing asset is not caught at save.** A playbook saves clean when `asset:` names an asset
  that does not exist; the request then goes out with no auth header. Check that the asset exists
  under that exact name. A deleted asset's name can stay reserved (a create returns "already
  exists"); create the asset under a fresh name and re-point the action.
- **An anonymous request can return 200 with an empty result.** Compare with an unauthenticated
  request to the same endpoint (for example with curl); if both return the same empty 200, your
  asset is not authenticating.
- **Some APIs never send an auth challenge,** so challenge-response Basic auth never sends the
  header. Use a `turbine.http_apikey` asset that sets `Authorization` directly
  (`apikey_name: "Authorization"`, `add_to: "Header"`). The user enters the value in the asset.
- **Build the full URL, query string included, in a Config transform** with
  `$encodeUrlComponent`, and reference it with one `$:ref`. `queryParameters[]` on the action has
  not reached the vendor in some cases. An echo endpoint shows exactly what the action sent.
- **Use a rolling window** that matches the schedule (for example "created in the last 30
  minutes"), computed in the Config block, plus the vendor's page-size limit as a backstop.

The Config-block pattern is in [flows-solutions.md](flows-solutions.md).

## Bulk transforms over loops

Processing a whole array in one transform (`[ array.{…} ]`) is faster than a `loop` over items.
Fall back to chunking only when one output could exceed the platform payload limit (check the docs
for your deployment). A loop is still right for per-item side effects such as writes and calls.

## Test data and network traps

- **Fake connector output belongs in `testInputs`,** not in a conditional branch. Two paths landing
  on the same downstream node is an illegal merge, and scheduled runs must never hit fixture data.
  Put poll parameters on the connector's `testInputs.parameters` and fixture output on the
  downstream transform's `testInputs`.
- A deploy-time seed variant with embedded fixture data is for a test tenant only. Redeploy without
  it before the production schedule.
- **An `http` job that fails with `connect ETIMEDOUT <10.x address>:443`** means the hostname
  resolved to private DNS that the worker cannot route to. It is a network problem, not auth (the
  connect fails before any header is sent). Read the job's `…/error` to tell it from
  `ECONNREFUSED`.
