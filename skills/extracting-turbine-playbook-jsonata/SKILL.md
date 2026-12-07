---
name: extracting-turbine-playbook-jsonata
description: 'Extracts JSONata from playbook YAML into a markdown digest. Use for "rip JSONata from playbook.yml". Not for writing JSONata (use writing-turbine-jsonata).'
metadata:
  version: "2.1.0"
  pack: external
  status: experimental
---

# Playbook YAML to markdown (JSONata extract)

Pulls every JSONata transform out of a Swimlane Turbine `playbook/2` YAML export.
Produces one markdown digest: metadata, an index, and one section per transform with a `jsonata` fence.

## When to use

- The user asks to rip or extract JSONata from a `playbook.yml`.
- Documenting an ingestion pipeline, a CS/TEDS mapping, or any multi-step `transformation` chain.
- Building a JSONata reference from an ingestion pipeline export.

Not for: reviewing, fixing or validating the extracted expressions (use writing-turbine-jsonata).
Editing or deploying the playbook itself (use building-turbine-playbooks).

## Inputs

- Path to the playbook YAML export (`playbook/2`, JSON-in-YAML style from Solution Builder).
- Output path. Default: `playbook-jsonata.md` beside the YAML.
- Whether the user only wants a digest, or plans to edit expressions and ship them back to Turbine. Default: digest only.

## Process

1. Check for the extractor at `scripts/extract_playbook_jsonata.py`. It is not shipped in Swimlane Agent Skills (see Requirements).
   - If it exists, run it from the repo root: `python3 scripts/extract_playbook_jsonata.py path/to/playbook.yml`.
     Add `-o path/to/out.md` to override the output, or `--stdout` to print.
   - If it is missing, tell the user, then ask: "Extract the JSONata by hand instead?
     (recommended: yes for one playbook; for many, stop)". Continue with step 2 only if they choose by hand.
2. Manual extraction. In the YAML, find every step under `actions.*.transformations.*` with `actionType: jsonata`.
3. For each step, copy only the `inputs.expression` text. Handle the export forms this skill knows:
   - multi-line values with backslash line continuations;
   - `expression: "{ … }",` (object literal) and `expression: "( … )",` (block);
   - inline steps `inputs: { expression: "…", data: {} }` (e.g. `alert_created_time`).
4. Write the digest in the Output shape below. Keep a large object literal (e.g. a TEDS map) as one fenced block under its transform key.
5. Count check: the number of sections must equal the number of `actionType: jsonata` steps. If a step is missing, inspect that YAML block and add it.
6. If the user will edit expressions and ship them back, hand the digest to the writing-turbine-jsonata skill for validation. Stop and report once the digest passes Verification.

## Output

File `playbook-jsonata.md` (or the user's path), shaped like:

````markdown
# Playbook JSONata extract
- **Source:** `…/playbook.yml`
- **Playbook name:** `…`
…
## Index
1. [title](#key) (`key`)
…
## 1. title
- **Key:** `key`
```jsonata
…expression…
```
````

Done when every `actionType: jsonata` step has exactly one section and one fence, and the header count matches.

## Verification

- Evidence: the count of `actionType: jsonata` steps in the YAML and the count of sections in the digest, side by side.
- Each large object literal sits in one fence under the right transform key.
- Inline steps (`inputs: { expression: "…", data: {} }`) appear.
- Fence text matches the YAML `inputs.expression` text after undoing line continuations (spot-check at least two).

## Example

Request: "Rip the JSONata out of this ingestion pipeline playbook.yml."

1. The extractor is missing, so ask, and the user chooses by hand.
2. Search the YAML for `actionType: jsonata` and list the matching `actions.*.transformations.*` keys.
3. Copy each `inputs.expression`, including the inline `alert_created_time` step and the TEDS map object literal (one fence).
4. Write `playbook-jsonata.md` beside the YAML. Report: "N jsonata steps in YAML, N sections in the digest."

## Gotchas

- Scope is JSONata transforms only. HTTP actions, conditions and the publish graph are out of scope.
- Builder UI chains (`display.advancedView: false`) are not reconstructed. Only `inputs.expression` text is extracted.
- The export forms handled are the ones listed in Process step 3. If a step uses another form, inspect it by hand.
- When the extractor exists and misses a step, extend `scripts/extract_playbook_jsonata.py` instead of hand-copying many expressions twice.
- Count mismatch is the main red flag. Never report done on a digest whose section count differs from the YAML.

## Related skills

- Before: building-turbine-playbooks or your own snapshot tooling (to obtain the playbook export).
- After: writing-turbine-jsonata (review and validate extracted expressions before shipping changes back to Turbine).

## Requirements

- `scripts/extract_playbook_jsonata.py`: not shipped in Swimlane Agent Skills. If it is missing, stop at Process step 1 and tell the user; offer the manual method.
- npm script `playbook:jsonata`: not in `package.json`. Same stop rule as above.
- Validating the extracted expressions is not part of this skill; hand them to writing-turbine-jsonata.

## Learnings

- After a verified fix, add the lesson to Gotchas. Have a person review it, and scrub customer names, tenant or account IDs and secrets first. Bump metadata.version.
