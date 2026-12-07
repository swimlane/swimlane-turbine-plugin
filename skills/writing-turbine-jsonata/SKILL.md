---
name: writing-turbine-jsonata
description: 'Writes and reviews Turbine and portable JSONata. Use for "Turbine JSONata", $arrayPluckBy, "portable JSONata" or jsonata-js. Not for extracting it from YAML (use extracting-turbine-playbook-jsonata).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# JSONata for Swimlane Turbine and portable engines

Writes and reviews JSONata that runs in Turbine (standard builtins plus the Turbine custom functions)
or on a plain engine such as jsonata-js. Produces a validated expression, the signatures it relies on, and the asserted output.

## When to use

- Building or debugging a mapping, transform or expression that runs in Turbine.
- Looking up a Turbine function (`$array*`, `$date*`, `$numeric*`, `$object*`, `$regex*`, `$string*`, `$value*`, `$dynamic*`),
  or choosing between a builtin and its Turbine equivalent (`$sum` vs `$arraySum`).
- Writing portable JSONata for jsonata-js, try.jsonata.org or another engine, or removing Turbine helpers from an expression.
- Debugging a parse error in a regex-heavy or deeply nested expression.
- Reviewing JSONata extracted from a playbook (hand-off from extracting-turbine-playbook-jsonata).

Not for: extracting expressions from a playbook YAML export (use extracting-turbine-playbook-jsonata).
Wiring an expression into playbookSrc, `$:ref` data feeds or a playbook PUT (use building-turbine-playbooks).

## Inputs

- The expression or the mapping goal.
- A representative payload. Default: real tenant data (the actual trigger or prior-step output), not toy input.
- At least one expected output, so you can assert it.
- The target runtime. Default: Turbine. Ask if the user mentions jsonata-js, a Node service or "portable".
- Whether a multi-step transform binds `$ctx := $`, and what the prior step's output looks like.
- The time zone for any `$date*` call. Ask: "Which time zone should the `$date*` calls use?
  (recommended: the offset the source timestamps carry, passed explicitly)".

## When to read what

| Need | Read |
|------|------|
| Validate and assert, force an array, null guards, comments, formatting | [references/jsonata/shared-discipline.md](references/jsonata/shared-discipline.md) |
| Signature and option values of a Turbine function | [references/turbine-reference.md](references/turbine-reference.md) |
| Standard builtins, semantics, regex rules and language pitfalls | [references/standard-jsonata.md](references/standard-jsonata.md) |

## Process

1. Decide the target. Search the expression for Turbine prefixes (`$array`, `$date`, `$numeric`, `$object`, `$regex`,
   `$string`, `$value`, `$dynamic`). For a portable target, follow the Portable JSONata section below.
2. Look up each Turbine call in turbine-reference.md and each builtin in standard-jsonata.md.
   Turbine `$string…` helpers and core string functions differ by prefix and arity.
3. For arrays of objects on Turbine, prefer the path helpers (`$arrayPluckBy`, `$arrayFilterBy`, `$arraySortBy`)
   when they match the shape. They are less error-prone than hand-written `[ ]` filters on deep paths.
4. If the transform opens with `$ctx := $`, read every bound input through `$ctx` (see Gotchas).
5. Check types (string, number, array), empty arrays, `null`, and the time zone argument of every `$date*` call.
6. Validate and assert the value as shared-discipline.md describes; it names the validation path for each runtime.
   Before an in-tenant run, ask one question at a time: "Run this on tenant `<name>` (`<uuid>`)?
   (recommended: yes, if it is the tenant the payload came from)", then "Is this tenant production?
   (recommended: treat it as production until you say otherwise)". Record which path you used.
7. Stop and report when the asserted output matches for every case, or after two failed fix attempts.
   Then show the error, the input and your best hypothesis.

## Portable JSONata

Use this when the expression must run on jsonata-js, try.jsonata.org or another standard engine.

- Use only the functions listed in standard-jsonata.md. Any Turbine prefix is not portable.
- If Turbine functions are required, ask: "Split this into a portable core plus a Turbine shim?
  (recommended: yes when most of the logic is portable)". Otherwise keep it a Turbine expression.
- Read the Regex and Pitfalls sections of standard-jsonata.md before writing regex or multi-step logic.
- Validate with jsonata-js or try.jsonata.org; a pass there is enough evidence for a portable target.

## Output

- The final expression in a `jsonata` fenced block, laid out per the house style in shared-discipline.md.
- The Turbine functions used, each with its signature from turbine-reference.md (none for a portable target).
- The validation path (offline package, Playground, in-tenant run, or jsonata-js), the inputs and the asserted outputs.
- For a portable rewrite, a note naming each Turbine call you removed or replaced.
- Done when every case (one item, several items, null and absent where relevant) returns the expected value
  on an engine that matches the target.

## Verification

- Evidence: the actual output for each test case from the validation path you named, not "it parses".
- When Turbine functions are present, a jsonata-js run alone does not count; the offline package
  is a first check, and the Playground or job result confirms it.
- Every bound input after `$ctx := …` is read through `$ctx`, not bare `$`.
- Arrays stay arrays for one-item input, and comments follow shared-discipline.md.

## Example

Request: "My transform returns empty `mime_parts` even though the previous step has them."

1. The expression starts with `$ctx := actions.transformation_….result.split_eml.body` and later calls `$lookup($, "mime_parts")`.
2. Diagnosis: `$` stays the transform's default root, so the lookup never reads `$ctx`,
   and the fallback runs on the wrong object and returns an empty array.
3. Fix: `$lookup($ctx, "mime_parts")`. Because the prior step wraps results under `body`,
   also try `body.mime_parts` and camelCase `mimeParts` on `$ctx`.
4. Validate with the real prior-step output and assert a non-empty array.

Portable example: `{ "dev": a, "prod": b }[$env]` returns the whole object, because `[...]` is a filter.
Fix it with `$lookup({ "dev": a, "prod": b }, $env)` and assert each key on jsonata-js.

## Gotchas

- Root `$` vs bound `$ctx`. After `$ctx := …`, `$` is still the transform's default root (the trigger or playbook
  context unless the UI binds an input). A `$lookup($, "mime_parts")` never reads `$ctx`, so lookups miss and fallbacks
  run on the wrong object. Use `$lookup($ctx, …)` for every bound input, and bare `$` only when you mean the root.
- Chained prior-step output. If the prior transform wraps results under `body`, the field may live at `body.mime_parts`
  (or `mimeParts`). Try each on `$ctx`.
- Turbine `path` arguments are JSONata paths relative to each object (`"p.v"`), and they must match your payload.
- `$regex*` helpers take a pattern string, not a regex literal, and `$regexReplace` takes flags before the replacement.
  Read the note under RegEx in turbine-reference.md before you write one.
- `$stringEvalExpression` evaluates its string on plain JSONata, so Turbine functions inside it fail.
  Treat a user-controlled expression string as untrusted input.

## Related skills

- Before: extracting-turbine-playbook-jsonata (hands over extracted transform expressions for review).
- After: building-turbine-playbooks (puts the validated expression into playbookSrc and deploys it),
  creating-turbine-components (component transforms), mapping-turbine-schema (TEDS field mappings).

## Requirements

- Node.js with the npm packages `jsonata` and, for offline Turbine checks, `@swimlane/turbine-transformations`:
  not shipped in Swimlane Agent Skills. Install them on demand as shared-discipline.md shows (needs network access).
  If neither they nor the Playground nor try.jsonata.org is reachable, stop at Process step 6 and tell the user
  the expression is unvalidated.

## Learnings

- After a verified fix, add the lesson to Gotchas or to the right reference file.
  Rules other skills rely on go in `references/jsonata/shared-discipline.md`; they point here by skill name.
  Have a person review it, and scrub customer names, tenant or account IDs and secrets first. Bump metadata.version.
