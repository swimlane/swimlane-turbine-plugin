# Detectors, modes and signals

Contents
- Files
- Why this skill exists
- What each check catches
- Referenced-broken vs orphan
- Repairing a referenced-broken schema
- Native Python action output is not the broken-schema class
- Exit codes

## Files

| Path (skill folder) | Contents |
|---|---|
| `validate.mjs` | The CLI: `--kind` for one document, `--ssp` for a bundle. |
| `structural_rules.mjs` | The empirical checks and the shared schema-body classifier (`classifyJsonSchema`). No packages needed. |
| `scripts/ssp_deep_validator.mjs` | Bundle validator behind `--ssp`; uses the same classifier. |
| `_test_validate.mjs` | Self-test of the checks above. |

## Why this skill exists

1. `meta.validation.valid` on a playbook document is persisted state, not a live check, so it is not proof.
2. `PUT /v2/playbook` can accept broken schemas. Type-less `isSensitive` properties can return HTTP 200 on the PUT,
   while a later import fails with an opaque, repeated `2012`.
3. The platform's document schemas are not public, and they permit a property with no `type`. The tenant checks
   structure on write; these checks cover what that misses or reports without naming a field.

## What each check catches

| `--kind` | Layer | Catches |
|---|---|---|
| `schema` | `schema-body` | Type-less `{isSensitive}` properties, empty-object schemas, null or unparseable bodies |
| `schema` | `sensitive-headers` | A sensitive HTTP `headers` schema that is not `type:"array"` (the mask is ignored) |
| `schema`, `asset` | `masked-values` | `<redacted>` / `<masked>` nodes whose shape is unproven |
| `playbook` | `playbook-limits` | A playbook or action `description` over 255 UTF-8 bytes, a playbook `title` over 50 characters, a `pool` that is not a string. These fail on write with a nameless 400 or 500. |
| `playbook` | `schema-body`, `sensitive-headers` | The same schema checks on each `dependencies.schemas[].jsonSchema`, plus a `jsonSchema` sent as an object instead of a JSON string |
| `sensor` | `sensor-identity` | Missing `sensor.name` (the type) or `meta.name` (the binding string); `meta.sharingUid` present (remove before a create) |
| `sensor` | `webhook-auth` | A `custom_webhook` with empty `meta.inputs`: no authentication |
| `--ssp` | bundle | Broken schema records, the playbooks that reference them (offenders), and the collateral count |

A `playbookSrc` written as YAML is not parsed; the report says the limits were not checked. When no layer applies to
the document (wrong `--kind`, or not a document of that kind), the CLI exits `1` rather than reporting a clean pass.

## Referenced-broken vs orphan

- A broken schema fails the atomic import only when a playbook references it. That playbook is an "offender".
- Broken but unreferenced records ("orphans") are re-emitted broken on export but block nothing. Tenants accumulate them by the hundred.
- So `--ssp` reports orphans as a `NOTE` and exits `0`; it never gates a clean import on them.
- A `meta.schemas` entry with no schema record (dangling) is a warning, not a blocker: action input and output schema
  refs often have no standalone record.
- `validateBundle` exposes `offenderCount` (blocking) and `unreferencedBrokenCount` (informational). `brokenSchemaCount` is their sum.
- Repairing a referenced-broken schema is a `PUT /v2/playbook` on the owning workflow with the patched
  `dependencies.schemas` carry set: add the missing `type`, preserve `isSensitive`. See the next section.

## Repairing a referenced-broken schema

A live tenant write. Snapshot with your own snapshot tooling and confirm the exact tenant and whether it is production first (SKILL.md, Undo).

- Each referenced-broken schema is owned by one workflow, whose `meta.src` is the re-PUT-able body. Several broken
  schemas usually mean several separate `PUT /v2/playbook` calls, not one.
- Two failure shapes:
  - **broken-schema-prop:** properties collapsed to `{isSensitive}`. Add `type`, default `"string"`. Flag a property
    whose type is ambiguous in-tenant (for example `url` seen as both object and string).
  - **empty-object-schema:** `type:"object"` with no `properties`. Repair to `{type:"object", properties:{}}`, or
    recover the intended inputs from the component. Never fabricate a property set.
- Build the carry set from the live `GET /v1/schema/playbook/{id}`. A PUT that omits a live `meta.schemas` sibling drops that sibling; never send such a PUT.
- Draft from live state, not an old dump. A target fixed since the dump reads back `ok`; writing an inferred type over
  it is a regression. Re-classify each live body and only write a still-broken one.
- A `meta.schemas` uid that returns 404 has no body to patch (a dangling ref). A type fix cannot repair it; for an
  `http` action's auto-generated I/O schema, the body can be rebuilt from the action definition, otherwise strip the
  ref.
- After each PUT, GET it back and re-run this validator. A 200 that is still broken is a failure.
- There is no gold source. Broken shared content travels through export and import, so re-exporting from another tenant
  is not a clean fix; repair each tenant in place. Original types cannot be recovered by cross-tenant copy.

## Native Python action output is not the broken-schema class

- A Script / python output schema of `{type:"object", description:"Result from Python code execution (action_outputs or
  action_errors)"}` with no `properties` key is the platform default.
- The classifier flags it as `empty-object-schema`; the tenant's own validation passes it.
- A sensitive input property has the shape `{type:"string", isSensitive:true}`; that is correct, not broken.
- To take such outputs off the import-blocker class, repair to `{type:"object", properties:{}}`: an empty map, not
  invented fields. Do not treat this as the `broken-schema-prop` class.

## Exit codes

`0`: no blocking findings. `2`: blocking (for `--ssp`, a playbook references a broken schema). `1`: usage or IO
problem, an empty bundle folder, or no check applied to the document.
