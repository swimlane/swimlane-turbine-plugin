# Moving assets between tenants

Contents:
- Secrets do not move
- Move flow
- Make the move re-runnable
- Four JSONata traps in the mover
- Selecting which assets to move
- Run inputs

Asset shapes, the PUT rules and pool remapping are in [assets-pools.md](assets-pools.md).
A move writes to another tenant: snapshot the target, confirm it with the user (including whether it is
production), and scope each write to the asset you resolved.

## Secrets do not move

A source read returns every secret param as the mask (`"**********"`), and the mask is not the secret.
A move therefore carries the asset's shape and its non-secret params only.

- Create each credential asset in the target with its secret params left empty and
  `status:"inactive"`, then have the user re-enter the secrets by hand in the target tenant.
- Never put a real secret into run inputs or overrides to get it across: it lands in the run payload.
- A connector-bound asset needs its connector installed in the target first, at the same version as the
  source (read `meta.installSource.uri`), so `paramSchema` lines up.
  See [connector-resolution.md](connector-resolution.md).
- Verify the moved credential by effect after the user has entered it: run an action that binds it and
  read the job result.

## Move flow

The mover is a component that runs in one tenant and reads and writes the source and target tenants
through an in-tenant PAT asset, so the agent never handles the PAT.

1. Read the source assets (`POST /v1/asset/rql`).
2. Read the target pools (`POST /v1/pool/rql`) to get its `$default` id.
3. Transform: drop `meta`, `audit`, `id`, `completionStatus` and `paramCompletion`; remap `poolId` to
   the target's `$default`; blank secret params; build `[ {url, body} ]` create payloads.
   Wrap the list in `[ ]` so a single asset still iterates
   (see [jsonata-in-playbooks.md](jsonata-in-playbooks.md)).
4. Loop the payloads into `POST /v1/asset` on the target.
5. Verify by effect: `/v1/asset/rql` on the target shows each asset with the target's `poolId`.
   See [runs-debugging.md](runs-debugging.md).

## Make the move re-runnable

A blind mover re-POSTs everything, so a second run duplicates or errors. Inside the per-target loop:

1. `Get_Target_Assets`: `POST /v1/asset/rql` on the target.
2. A bucketing transform keyed by asset `name`:
   `to_create` (absent, so `POST /v1/asset`),
   `to_update` (present and the overwrite flag is set, so `PUT /v1/asset/{id}` with the new non-secret
   params merged over the live target doc), and
   `skipped` (present and the flag is not set; reported, never written).
3. A loop over `to_update` that PUTs by id.
4. A summary per target: `{tenant, created, updated, skipped[]}`.

Skip is the default; the caller sets the overwrite flag to update in place.
The live target doc carries `completionStatus` and `paramCompletion`, so strip them from the update
body or every PUT fails:
`$merge([$lookup($existing, name), body]) ~> | $ | {}, ["completionStatus", "paramCompletion"] |`.
Secret params in the live target doc come back masked, and sending the mask back leaves the stored
secret in place.

## Four JSONata traps in the mover

- Capture root fields before the `.{ }` maps. Inside `payloads.{…}` the context is the item, so a bare
  root field such as `asset_url` resolves to nothing and the `url` key drops out. Bind it first:
  `$assetUrl := asset_url;`.
- Array-wrap every bucket. A bucket with one asset collapses to a scalar and the loop's `each` will not
  iterate: `"to_create": [ $enrich[present=false].{…} ]`.
- Coerce the overwrite flag to a strict boolean. A false input can arrive as undefined, and
  `$not(undefined)` is undefined, not `true`, so the `skipped` bucket silently returns `[]`.
  Bind `$ow := overwrite ? true : false;`.
- Declare the flag in the input schema. The run-input filter strips undeclared top-level keys
  (see [inputs-schemas.md](inputs-schemas.md)), so an undeclared flag never reaches `$inputs`.

## Selecting which assets to move

An `assets` map in the run input selects what moves:

- Named: one or more keys moves only those assets. Each value is an override object for non-secret
  params (`{}` copies the source params as they are; a partial object shallow-merges over `params`, so
  pass a whole nested object when you override inside one).
- All: `{}` or no map moves every source asset (page the source read at `limit(100)` plus `offset`).

```jsonata
$all := $not($exists($overrides)) or $count($keys($overrides)) = 0;
$sel := $all ? source.items.item : source.items.item[$exists($lookup($overrides, name))];
```

All mode also moves configuration and PAT assets you may not intend to move. Prefer named mode for
credential assets.

## Run inputs

`POST …/v1/playbook/{id}/run` with body `{"data":{…}}`:

- `Swimlane_API.{Base_URL, Account_UUID, FROM_Tenant_UUID, TO_Tenant_UUIDs[]}`, where `Base_URL` is
  the origin only (`https://<your-region>.swimlane.app`, no trailing slash or path).
- `assets`: the selection map above, declared as `{type:object}` so asset-name keys pass the filter.
- The overwrite flag (boolean).

When you validate the transforms offline, print every output field: a missing `url` on one bucket is
easy to miss otherwise.
