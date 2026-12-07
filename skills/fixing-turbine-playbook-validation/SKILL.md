---
name: fixing-turbine-playbook-validation
description: 'Decodes playbook validation errors into the exact fix. Use when a PUT or validate call returns "PlaybookValidationException". Not for new playbookSrc (use building-turbine-playbooks).'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
---

# Playbook validation errors to fixes

Maps a Turbine playbook validation message to the change that fixes it, and points at a known-good document to start from.
It produces a named cause and the exact edit.

## When to use

- A component or flow PUT returns `PlaybookValidationException` and you want the cause.
- A validation check returns a message you want mapped to a cause.
- You want to restart from a known-good document instead of hand-patching JSON.

Not for: routing shapes, `$:ref` encodings, the deploy lifecycle or writing `playbookSrc` (use
building-turbine-playbooks); offline content checks before and after a write (use validating-turbine-content).

This skill has one job. Structural `playbook/2` rules live once in the building-turbine-playbooks skill; a second
copy here would drift, and the drifted copy is the one someone would trust.

## Inputs

- The full validation message, including the **last** line. Default: ask: "Can you paste the whole response body? (recommended: yes, including the last line)".
- The playbook or component document that was sent (JSON or `playbookSrc`).

## Process

1. Read the **last** line of the message first. Earlier lines are often `anyOf` noise.
2. Find the fragment in the table below. If it is not there, check the long tail in
   [validation-errors.md](references/validation-errors.md).
3. If the message is the generic `Error validating <name>`, bisect: remove the newest actions until validate passes,
   then re-add one at a time and validate each. Prefer starting from the last known-good document
   ([validation-errors.md](references/validation-errors.md), Known-good documents).
4. Before the PUT, snapshot the tenant with archiving-turbine-tenants (`python3 -m turbine_archive snapshot` with `.env`
   credentials). Ask, one at a time: "PUT the fix to tenant `<name>` (`<uuid>`)? (recommended: yes, if it is the tenant
   you just snapshotted)", then "Is this tenant production? (recommended: treat it as production until you say
   otherwise)". Stop until the user says yes to the first. Then apply the fix to the same document and PUT it in place
   (building-turbine-playbooks).
5. GET the document back and confirm the fix is in it, then run it and read the job result. Validate offline with
   validating-turbine-content before and after the write.

Stop rule: stop and report after two bisect rounds with no new evidence.

## Validation error to fix (common)

| Symptom (message fragment) | What to change |
|---|---|
| `Converging action detected` | Two edges point at one action. One upstream keeps the link; others hard-fail with `on-failure: []` or get their own terminal node. |
| `expects type "string" but received object reference` | Static validation cannot type a transform's output. Use the string-form ref on that field. |
| `cannot access property "…" on type "object,array,…"` | Same cause. Do not deep-ref an untyped transform output; ref the block and destructure downstream. |
| `Unknown result key` | Missing the transform block name: `result.<block>.<field>`, not `result.<field>`. |
| `must be object` on `json_body` | Keep a literal object; refs go on its string leaves only. |
| One action reports every action type's required props (`must have required property 'asset'`, `'fileUtilitiesActionType'`, `must NOT have additional properties 'transformations'`, `must match a schema in anyOf`) | Noise: the validator lists each `anyOf` branch it tried. Read the **last** line, for example `…/description must NOT have more than 255 characters`. |
| Generic `Error validating <name>` with no detail | No information in the message. Bisect (step 3). |

## When to read what

| Need | Go to |
|---|---|
| Long-tail errors; known-good documents to start from | [validation-errors.md](references/validation-errors.md) |
| Routing shapes, `$:ref` encodings, `description` cap, entrypoint rules | building-turbine-playbooks skill, `references/playbook-yaml-json.md` |
| Converging edges, hard-fail versus fail-open, `parallelGroup` | building-turbine-playbooks skill, `references/conditionals-failures.md` |
| Offline checks before and after the write | validating-turbine-content skill |
| Deploy lifecycle, clone-and-rewire, endpoint quirks | building-turbine-playbooks skill, `references/component-lifecycle.md` |

## Output

- The matched symptom row, the cause in one sentence, and the exact edit (field path and new value).

Done when a GET of the document returns the corrected content and a run's job result shows the expected outcome. A 200
on the PUT or `validation.valid` alone is not done.

## Verification

- Quote the message line you matched.
- Show the snapshot path and the user's tenant confirmation before the PUT.
- Show the PUT response, the GET-back and the job result after the fix.

## Example

Message ends with `…/description must NOT have more than 255 characters`, after many `must have required property`
lines. The earlier lines are `anyOf` noise. Shorten that action's `description`, snapshot and confirm the tenant, PUT
in place, then GET it back and run it.

## Gotchas

- The validator lists every `anyOf` branch it tried. The real cause is usually the last line.
- The generic `Error validating <name>` carries no information. Bisect; do not guess.
- If a row here contradicts building-turbine-playbooks, building-turbine-playbooks wins. Delete the copy here.

## Related skills

- Before: building-turbine-playbooks (wrote the document), validating-turbine-content (offline check before the write).
- After: archiving-turbine-tenants (snapshot before the PUT), building-turbine-playbooks (PUT in place),
  validating-turbine-content (offline check after the write), triaging-turbine-runs (the run fails).

## Requirements

- None beyond tenant access for the PUT and GET-back.

## Learnings

After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it, and scrub customer
names, tenant or account IDs and secrets first. Bump `metadata.version`.
