# Content exchange: known issues

Contents:
- Triage an import or export failure
- Broken schemas fail imports
- Sensors are not rolled back by a failed import
- Reproduce a collision, then fix it
- Sensor error 21012: same name, different sharingUid

Import and export friction the product does not explain well. Routes and the `.ssp` contract are in
[native-export-import.md](native-export-import.md); recreating content when import is blocked is in
[content-recreate.md](content-recreate.md). Base paths are in [tenant-inventory-api.md](tenant-inventory-api.md).

## Triage an import or export failure

- Check each document with the validating-turbine-content skill. Validate a proposed schema fix the
  same way before you PUT it.
- Run both `try` calls first; they do not commit and are safe on a live target. Then run the real
  import and read `GET /content/import/{id}/status`. `import/try` shows only the `50xx` duplicate
  preview; the `2100x` sharing-id blockers appear only on the real import.
- The status body carries more than the UI shows. Capture a HAR only when the body is a bare 500
  with no entity context.
- Go by the message text, not the code number. The same numbers appear for unrelated causes.
- Dangling schema refs (action schema refs with no standalone record) are not an import blocker.
  Operational tenants carry them, and recreating them would be fabrication. Report them as warnings.
  What blocks an import is a playbook that references a broken schema body (next section).

## Broken schemas fail imports

An import can fail every playbook in the batch with the same `2012 PlaybookValidationException`
(`HTTP 400 {"detail":"Playbook failed validation"}`) when a few schema records are broken. The broken
records already exist in the source tenant before any export, and the export carries them.

**Signature:** a schema property with no type-declaring key (`type`, `$ref`, `anyOf`, `oneOf`,
`allOf`, `enum`, `const`), for example `"asset_data": { "isSensitive": true }`. Within a broken record,
every property usually loses its type; some records instead become `{"type": "object"}` with no
`properties`. Broken properties correlate with `isSensitive: true`, but test for the missing type,
not the flag.

**Find them before export:** page `POST {ORCH}/v1/schema/rql` and `POST {ORCH}/v1/playbook/rql`
([tenant-inventory-api.md](tenant-inventory-api.md)), classify every schema body with the signature, and
link each broken schema to the playbooks that reference it (by uid in `meta.schemas` and the
`…SchemaReferenceId` fields). A referenced broken schema is an offender and blocks import; an
unreferenced one is an orphan and blocks nothing.

**Repair:** per owning playbook, `PUT /v2/playbook` with the full live schema carry set, patching
only the broken bodies (add the missing `type`; rebuild empty `properties` from the actions that use
them; keep `isSensitive`, titles and healthy properties as they are). Then GET each uid back.
Re-marking sensitivity can strip the type again, so scan again afterwards. Snapshot first
(archiving-turbine-tenants), and follow the checklist in [inputs-schemas.md](inputs-schemas.md).

- Tell a truly missing carry body (the record exists, so stop) from a benign dangling ref (absent
  everywhere, so proceed and leave the ref as the source has it).
- Repairs do not survive a re-import of unrepaired content. Repair the source and export again, or
  repair each target after its final import. A clean scan is valid only until the next import.
- `PUT /v2/playbook` accepts a schema with a type-less property, so neither a successful deploy nor
  a passing validator proves the schemas are sound. Scan the bundle before every import: unzip the
  `.ssp`, classify each `Schema/` record, link broken ones to the playbooks that use them, and name
  the offenders. In one bundle, that turned an opaque failure of every playbook into a handful of
  named offenders.
- Once the tenant is sensor-clean (next section), the schema failure shows at the
  `runningFinalValidationsAndIntegrityChecks` phase of the import status.

## Sensors are not rolled back by a failed import

A failed import rolls back apps, reports, workspaces and components, but leaves the bundle's sensors
behind with fresh record ids. The next attempt then collides on them (`5013` "This item already
exists", or `21012`) at the sensor check, which runs before the playbook validation and hides the
real blocker.

Before every retry, delete the orphaned sensors: resolve their real record ids with
`POST {ORCH}/v1/sensor/rql` (the `id` in the status error is the source bundle's id) and
`DELETE {ORCH}/v1/sensor/{id}`. Confirm the tenant first.

## Reproduce a collision, then fix it

You can reproduce import-side codes on one test tenant, because a failed import rolls back
everything except sensors.

- **Already exists (`50xx`):** export a probe app, then re-import the same `.ssp` while the original
  exists. The status carries a code per type (application, report, workspace) with
  "This item already exists in this environment." Fix: delete the app and its workspace (the app
  delete does not cascade to the workspace), then re-import.
- **Different sharing id (`2100x`):** build component C1, export it, delete C1, build C2 with the
  same name (new uid), then import the C1 bundle: `21010` "…already exists in this environment with
  a different sharing Id…". Fix: delete or rename the occupant, then re-import.
- `21013` is a component's embedded playbook colliding by name; `21009` is a standalone solution;
  `21012` a sensor; `21016` an asset. All heal the same way.
- The same integer can mean different things: `5008` is "workspace already exists" in an import,
  and an acronym-length error on `POST /app`.
- A reproduction harness should be dry by default, never print the token, and page through all
  components when cleaning up probes; a first-page-only cleanup leaves a named leftover that later
  collides on `25007`.

## Sensor error 21012: same name, different sharingUid

`21012`: "Sensor named '<name>' already exists in this environment with a different sharing Id…".
The import is blocked until the colliding sensor is renamed or removed. A tenant can hold two
sensors with the same `meta.name` and different `sharingUid`; only one relinks to the bundle.

How duplicates happen:

- Deleting a playbook did not delete its flow-event or webhook sensor on older versions.
- A webhook built by hand in production collides with the copy promoted from development.
- A failed import left sensors behind (previous section).

Remediation:

1. Confirm which webhook URL the sending system actually calls; the URL embeds the `sharingUid`.
2. Remove the dormant duplicate with `DELETE {ORCH}/v1/sensor/{id}`. Renaming it
   (`PUT {ORCH}/v1/sensor/{id}`) also clears the block, but breaks every flow bound to the old
   name, so decide with the user which copy to keep. `sharingUid` is not writable, so rename or
   delete are the only fixes.
3. Re-run the import and verify by GET-back.

Sensor details are in [sensors-webhooks.md](sensors-webhooks.md). Several of these behaviours have
changed across Turbine releases; check the tenant version and its release notes before telling a
customer something is fixed.
