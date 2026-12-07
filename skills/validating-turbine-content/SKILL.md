---
name: validating-turbine-content
description: 'Checks Turbine content before and after a write. Use for "validate this playbook JSON" or after a build. Not for decoding PUT errors (use fixing-turbine-playbook-validation).'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
---

# Swimlane content validate

Offline checks of Turbine content for empirical content-quality findings: the defects the tenant accepts on write and
fails on later. The platform's document schemas are not public, so this skill does not check document structure; the
tenant does that when you write, and fixing-turbine-playbook-validation decodes its errors.
It is Swimlane Agent Skills' QA step: check the payload before a write, and the document read back from your tenant
after the write. The CLI produces a JSON report and an exit code (`0` no blocking empirical findings, `2` blocking
findings, `1` usage or file problem, or no check applied to the document).

## When to read what

| File | Read when |
|---|---|
| [references/detectors.md](references/detectors.md) | What each check catches; offender vs orphan; repairing a referenced-broken schema; native Python output schemas. |

## When to use

- You are about to POST or PUT a schema, playbook, component, sensor or asset, and want to check the payload first.
- Another skill just created or substantially edited a playbook, component or flow, and you need the post-write check on what your tenant now holds.
- A `PlaybookValidationException` or import error is opaque and you suspect a broken schema body.
- Checking an `.ssp` bundle for broken schemas before import.
- The user says "validate this playbook JSON".

Not for: mapping a validation message to a fix (use fixing-turbine-playbook-validation), building the content (use
building-turbine-playbooks), diagnosing a failed or stalled run (use triaging-turbine-runs).

## Inputs

- The document to check, and its kind: `schema`, `playbook`, `asset` or `sensor`. A `playbook` file can be the
  `GET /v1/playbook/{id}` envelope, a v2 PUT body (`playbookSrc` as JSON plus `dependencies`), or a bare `playbook/2` document.
- Phase: before the write (the local payload) or after the write (the document read back from your tenant). Default: before; if a write already happened, after.
- For bundle checks: an `.ssp` file or its extracted folder.
- Node.js.

## Process

Run from the repo root. `validate.mjs` is the CLI.

1. **Run the empirical check:** `node .agents/skills/validating-turbine-content/validate.mjs --kind
   <schema|playbook|asset|sensor> --file <doc.json>`. The report's `layers` lists the checks that ran;
   `structural_validation` is always `not-run`. Exit `1` with "No check applied" means the kind or document shape is
   wrong, not that the document is clean.
2. **Check schema bodies.** Give each stored `jsonSchema.properties[*]` a `type` (or `enum`/`const`). Bare
   `{isSensitive:true}` is the type-less-property signature. Do not use `anyOf`, `oneOf`, `allOf`, `$ref` or
   `definitions` to work around it: the stored schema subset does not allow those keywords. Asset parameter schemas use
   draft 7 rather than this closed subset.
3. **Check sensitive HTTP headers.** Set the HTTP `headers` schema to `type:"array"` when marking headers sensitive.
   Treat `schema-sensitive-header-ignored` as a finding to resolve before a write.
4. **Check bundles if needed:** `node .agents/skills/validating-turbine-content/validate.mjs --ssp <bundle.ssp|dir>`.
   Whether type-less and empty-object schemas block import depends on the destination version, so do not infer import
   failure from the classification alone, and still give every property a type. Whole-tenant, live and dump scanners
   are not shipped; stop and report if those are required.
5. **If blocking:** stop and report. Repair is a live tenant write; follow "Repairing a referenced-broken schema" in
   [references/detectors.md](references/detectors.md) only after the confirm gate under Undo. Read the live body before
   repairing; skip a schema that is already healthy rather than overwriting it with inferred types from an older copy.
6. **After the write** (by this or another skill): the tenant has checked structure. GET the document back, save it,
   and repeat step 1 on the saved copy. Re-scan if you touched schemas. A clean check is not proof the flow works; the
   building skill still checks a real run's job result.
7. **Stop rule.** Stop with the report before a write, or after the read-back check. Ask one question at a time when
   you need clarification, offering a recommended answer.

## Output

Return the CLI's JSON report, then a short summary:

- Phase: before the write, or after the write (and which GET produced the document).
- `ok`, `kind`, `variant`, `layers`.
- Each finding: level, code, path, message.
- That structure was not checked offline, and whether the tenant accepted the write.
- Verdict: no blocking empirical findings (exit 0), blocking (exit 2), or not run (exit 1, with the reason). For bundle
  findings, note that the classification depends on the destination version.

Done when the payload has a report with an exit code and every `error` finding is either fixed or listed for you.
After a write, done means the report is on the document read back from your tenant, not on the local copy.

## Verification

- The report's `layers` states only checks that actually ran. An empirical pass does not establish structural validity.
- Do not treat `meta.validation.valid: true` on a playbook document as proof; it is persisted state, not a live check.
- A literal `<redacted>` or `<masked>` schema node or completion value is unproven, not evidence of its hidden shape. Never fabricate the hidden body.
- After a write, the document was read back and re-scanned.
- Self-test of the empirical checks: `node .agents/skills/validating-turbine-content/_test_validate.mjs`. This does not test platform-schema conformance.

## Example

Before and after PUTting a schema record:

1. Run `node .agents/skills/validating-turbine-content/validate.mjs --kind schema --file <SchemaRecord.json>`.
2. The schema-body check reports a property shaped `{isSensitive:true}` with no `type`. Exit `2` is the conservative
   content-quality gate, not proof of import failure on every platform version.
3. Add the intended `type` (default `"string"`; flag ambiguous ones such as `url`), keep `isSensitive`, re-run the check, then PUT only after confirmation.
4. GET the record back, save it, and repeat the check on the saved copy.

## Gotchas

- `PUT /v2/playbook` can return HTTP 200 on type-less schemas. Import behavior is version-dependent; successful import
  does not establish that every property has its intended type.
- The platform's schema permits a property with no `type`, so the tenant's own validation does not catch the type-less
  `{isSensitive}` signature.
- The empirical classifier recognizes `$ref`, `anyOf`, `oneOf` and `allOf` as declarations, but that does not make them
  valid in the stored schema subset.
- A native Python action output `{type:"object", description:"Result from Python code execution …"}` with no
  `properties` is the platform default. The empirical check flags it as `empty-object-schema`; it is not the
  `broken-schema-prop` class. Repair, if needed, is `{type:"object", properties:{}}`.
- Never fabricate fields for an empty-object schema. Recover the intended inputs from the component.
- Completion fields on an asset API read are not write-envelope defects.
- An offender is a playbook referencing a broken schema. Broken, unreferenced schemas are orphans and are
  informational. Qualify that import classification by the destination version.
- Preserve the full live schema dependency set during repair. Stop if a repair would drop related schemas or if a referenced schema body is missing.

## Undo

- The bundled empirical checks and bundle scanner are read-only.
- A schema repair is a live tenant write. Before it: snapshot with archiving-turbine-tenants (`python3 -m
  turbine_archive snapshot` with your credentials), then ask, one at a time: "Repair schemas on tenant
  `<your-tenant-name>` (`<your-tenant-id>`)? (recommended: yes, if it is the tenant you just snapshotted)", then "Is
  this tenant production? (recommended: treat it as production until you say otherwise)".
- `python3 -m turbine_archive restore` re-fetches live schemas, so it cannot revert a schema body. Keep the snapshot as
  the record of the original bodies, and stop before any schema PUT you could not reverse by hand.
- Cannot be undone: a schema whose original type was never recorded. Types are inferred in-tenant; there is no gold source.

## Related skills

- Before: building-turbine-playbooks, creating-turbine-components or building-turbine-ai-agents (build the payload);
  archiving-turbine-tenants (snapshot before the write).
- After: fixing-turbine-playbook-validation (decode a PUT error); triaging-turbine-runs (a run fails after a clean
  check); cloning-turbine-tenants (recreate when import stays blocked).

## Requirements

- Node.js. No packages.
- The live, dump and whole-tenant scanners and automated schema repair are not shipped. Stop at step 4 if you need
  those scanners; repair by hand per [references/detectors.md](references/detectors.md) after the confirm gate, or stop at step 5.

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review it, and remove
  customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
