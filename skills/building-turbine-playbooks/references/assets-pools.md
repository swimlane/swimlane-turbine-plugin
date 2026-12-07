# Assets and pools

Contents:
- Asset CRUD
- Server-computed fields and the PUT body
- Masked secrets
- Is a real credential configured?
- Pools are tenant-scoped, and `poolId` is not validated
- Update or rotate a credential in place
- When asset writes are refused
- Recreating an asset can rewrite dependent playbooks

All routes are under `…/orchestration/api/account/{acc}/tenant/{ten}`.
Moving assets between tenants is in [asset-move-between-tenants.md](asset-move-between-tenants.md).

## Asset CRUD

- List: `POST /v1/asset/rql` with `{"rql":"limit(100)"}` returns `{items:[{item:{asset}}]}`
  (note the nested `item`). Page it as in [tenant-inventory-api.md](tenant-inventory-api.md).
- Read, update, delete one: `GET|PUT|DELETE /v1/asset/{id}`.
- Create: `POST /v1/asset` (201). A custom asset body carries `name, title, description,
  testingEnabled, interval, poolId, status, docSchemaVersion, connectorAsset (".custom"), params,
  paramSchema, testParams, testParamSchema, isCustom`.
- A connector-bound asset has the same body with `connectorAsset:"<connector>.<asset>"`
  (for example `oasis_taxii2.http_basic`), `isCustom:false`, and `paramSchema` lifted from the
  connector's `meta.assets.<name>.inputs`. An asset waiting for the user to enter credentials has
  blank required `params` and `status:"inactive"`. See [connector-actions.md](connector-actions.md).
- A live custom asset has no `type` key. The discriminator is `connectorAsset` plus `isCustom`.
- When you copy an asset, drop `meta`, `audit` and `id` so the target mints fresh ones.

## Server-computed fields and the PUT body

The asset object carries two read-only fields: `completionStatus` (a rollup of whether all required
params are filled) and `paramCompletion` (a per-dot-path map such as
`{"authorization.apikey_value":"complete"}`).

`PUT /v1/asset/{id}` rejects a body that includes them, and also rejects a body that drops `audit`,
`meta` or `id`. Both fail with a generic `400 OpenApiInvalidRequestException "Invalid request for:
PUT:/v1/asset/{id}"` that never names the field. So a read-modify-write PUT strips exactly those two
fields and keeps the rest:

```jsonata
$merged ~> | $ | {}, ["completionStatus", "paramCompletion"] |
```

Do not send them on create either.

## Masked secrets

A param is secret when its schema says `format:"password"`. Secret params read back as a fixed
ten-asterisk mask (`"**********"`) whether or not they hold a value, so a length-10 value is the mask,
not a short placeholder.

A PUT that sends the mask back does not overwrite the stored secret: Turbine restores the stored value
or rejects the request. A read-modify-write that carries the GET `params` unchanged, mask included, is
therefore safe, for example to flip `status` to `active`.
Two other shapes do change things:

- Sending `""` for a secret clears it, and `paramCompletion` flips to `missing`.
- Omitting a required secret key fails with `400 SchemaError` (`must have required property`).

Some connector asset schemas omit `format:"password"`, and the value then reads back in cleartext.
Harden it with a read-modify-write that sets `paramSchema.properties.<key>.format = "password"`, then
re-GET and confirm the param reads back masked.
Masking afterwards does not un-expose a key that was already readable: rotate it.

## Is a real credential configured?

Ask this before you overwrite, delete or trust an asset. Neither obvious signal is enough on its own:

- `params` cannot tell you, because the mask looks the same for a filled and an empty secret.
- `paramCompletion` alone over-reports, because it also marks the non-secret params you set
  (`url`, `token_url`, `scope`) as `complete`. Name matching does not help: `/token/i` matches
  `token_url`.

A field is a configured credential when the platform masks it and `paramCompletion[field] ===
"complete"`. Even then it is only filled, not valid: settle validity by effect
(see the by-effect credential test in [consistency-repairs.md](consistency-repairs.md)).
The asset test routes are not reachable with a PAT, so do not plan on them for that check.

When a new connector version moves a secret into a nested param group, `paramCompletion` re-keys to
the new path and the old flat entry disappears. Re-enter the secret at the new path by hand.

## Pools are tenant-scoped, and `poolId` is not validated

- `poolId` is required on create. Each tenant has its own `$default` and `$remote` pools with distinct
  ids (`POST /v1/pool/rql`).
- Create accepts a `poolId` from another tenant (201) and leaves a dangling pool reference.
- When you build create payloads for another tenant, remap to that tenant's `$default`:
  `pool.items.item[name="$default"].id`.

## Update or rotate a credential in place

Pattern: a component with inputs `Asset_Name` (name or id), `Param_Key` (dot-path) and `New_Value`,
suitable for a cron that rotates a bearer token.

- Assets have no separate `key` field; the identifiers are `name` and `id`.
  Match exact `id` or `name` first, then fall back to a normalized compare so `"Swimlane PAT"`,
  `"swimlane_pat"` and `Swimlane_PAT` resolve the same asset:
  `$norm := function($s){ $replace($lowercase($string($s)), /[\s_-]+/, "") }`.
- The credential location varies by asset type, so `Param_Key` is a dot-path:
  `turbine.http_apikey` uses `authorization.apikey_value`; many `*.apikey` connectors use a flat key
  (`x-apikey`, `apiKey`); `http_basic` uses `password`.
  Check the key exists (`$exists($lookup(...))`) before patching, so you never create junk fields.
- Read-modify-write, never rebuild: take the live object, patch only `params.<dot-path>` (via `$merge`
  with a computed key, see [jsonata-in-playbooks.md](jsonata-in-playbooks.md)), strip the two computed
  fields and `PUT` the whole object. Other params survive and `audit.version` bumps.
  Rebuilding an asset from a fixed template clobbers anything the template does not know about.
- Fail hard on a missing asset, an ambiguous name (including two names that normalize to the same key)
  or a missing key, with `$assert` messages that list the available names or keys. The run then fails
  visibly. See [conditionals-failures.md](conditionals-failures.md).

The value being rotated arrives as a run input, so it is in that run's payload: rotate from an
in-tenant secret source (another asset or a vault reference), not from a value typed into a repo file.

## When asset writes are refused

On some tenants, or with some PATs, every asset write returns the same generic
`400 OpenApiInvalidRequestException` while reads work. The validator never names a field, and the
orchestration service publishes no OpenAPI document to diff against.

- The decisive test is an unmodified round-trip: `GET /v1/asset/{id}` (minus the two computed fields)
  and `PUT` it straight back. If that fails, no body shape will pass; stop debugging the payload.
- Probe writes on a throwaway, uniquely named asset, never on one you care about.
- If writes stay blocked, ship the code paths that read the asset, make the feature fail closed when the
  asset is absent, and give the user a UI runbook for creating the asset.
- A tenant-wide asset count is not connector coverage: imports leave inactive leftovers. Count the
  `connectorAsset` prefixes you need.

## Recreating an asset can rewrite dependent playbooks

Deleting and recreating a connector asset under the same name mints a new id, and a dependent playbook's
asset reference can be rewritten to an empty `$:ref` at the same moment, even when the playbook bound
the asset by name. A recreate is not complete at the asset GET: for every playbook that lists the asset in
`meta.assets`, confirm its references survived, and rebind them explicitly before running.
