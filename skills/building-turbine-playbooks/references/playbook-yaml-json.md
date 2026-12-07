# The two representations: `playbookSrc` YAML and compiled JSON

Contents:
- The source you write
- The compiled object the engine stores
- Canvas annotations are not in the playbook
- `$:ref` has two encodings
- Reading `meta.src` back
- Routing shapes
- Reference complaints against transform output
- Hand-written YAML quoting
- Transformation block shape
- `description` is capped at 255 bytes
- Rule of thumb

Every playbook has two sides, and confusing them wastes more time than anything else.

## The source you write

- What you `PUT` to `.../v2/playbook/{id}` under `playbookSrc` is the source, in
  flow-style YAML with a `schema: playbook/2` header.
- JSON is a subset of YAML 1.2, so `json.dumps(playbookObject)` is a valid
  `playbookSrc`. That is why clone-and-rewire works: read the compiled object, mutate
  it, serialize it, PUT it. Prefer this to hand-writing YAML.
- Do not string-replace inside `meta.src` when it holds JSON. Its quotes are escaped,
  and a replacement that breaks them makes the v2 PUT fail with a `YAMLParseError`.
  Mutate the parsed object (for example
  `playbook.actions.*.transformations.*.inputs.expression`) and serialize again.

## The compiled object the engine stores

- The engine compiles `playbookSrc` into a normalized object. `POST .../v1/playbook/rql`
  returns it (`schema`, `meta`, `name`, `actions`, `entrypoints`, `inputs`, `triggers`,
  `inputSchemaReferenceId`, `outputSchemaReferenceId`, ...).
- The compiled `playbook` object does not carry the YAML; the source comes back
  separately as `meta.src`.
- The PUT response is `{playbookDocument: {docSchemaVersion, playbook, meta, id},
  dependencies}`; `playbookDocument.playbook` is the compiled object.
- The compiled form round-trips: serialize it, PUT it back, and it validates and runs
  the same way.

## Canvas annotations are not in the playbook

Canvas annotations live in an `annotations[]` array on the Core Solution Builder
document (`.../solution-builder/components/{id}` or `.../solutions/{id}`), not in the
playbook, `playbookSrc` or `meta.src`. A playbook PUT can neither write nor remove
one. Each annotation's `elementId` embeds the source `playbookId`, so a cross-tenant
recreate must remap it ([content-recreate.md](content-recreate.md)). For the
envelope and the write procedure, use the annotating-turbine-canvases skill.

## `$:ref` has two encodings

Both appear in the same playbook, and the wrong one fails silently until runtime.

| Encoding | Looks like | Where | Behaviour |
|---|---|---|---|
| Scalar string | `"{ $:ref: $actions.X.result.y }"` | String fields: http `endpoint`, http `body.data` | Interpolated into the string; you can concatenate refs and text |
| Structured map | `{ "$:ref": "$actions.X.result.y" }` | Structured fields: transform `data`, loop `each`, `createVariables` `value`, conditional operands | The whole node is replaced by the referenced value |

A string-form ref in a loop `each` yields a string, so the loop cannot iterate. A map
node where a string is expected breaks the field.

The form follows the declared type of the specific input, not the habit of the
surrounding graph:

- A component-invoke input declared `string` takes the scalar-string form. Wiring it
  map-form fails the v2 PUT with a generic `400 PlaybookValidationException` that
  names no field. In a typical flow every other ref is map-form, so check the invoke
  inputs first. A string input can also concatenate text and several refs, for
  example `"Time range: { $:ref: $inputs.time_range }. Query: { $:ref: $inputs.query }"`.
  Every `$inputs.*` you reference must be declared in the parent's input schema, or
  that slot renders empty.
- A connector input declared `object` rejects a whole-value map ref
  (`must be object`). Give it an object literal with the ref one level down:

```json
"appendValues": { "<field-key>": { "$:ref": "$actions.Wrap.result.out.files" } }
```

A `recordAction` is validated differently and accepts a whole-object `patchValues`
ref, so do not carry that pattern onto a connector action.

`$:ref`, `$:and` and `$:eq` parse in flow YAML because YAML treats `:` as a separator
only when a space or line end follows. `json.dumps` removes the question by quoting the
key.

## Reading `meta.src` back

`meta.src` is flow-style YAML. It is strict JSON only right after an API PUT that
stored serialized JSON. Once someone saves the flow in the Canvas, it comes back as
pretty YAML, and `JSON.parse` fails with `Bad control character in string literal`.

- Parse `meta.src` with a YAML parser, which handles both forms.
- A scan shaped `try { JSON.parse(src) } catch { continue }` silently skips every
  Canvas-saved flow, which can be nearly all of a tenant, and reports a confident
  zero. Fall back to YAML, and refuse to report zero unless the scan parsed at least
  one flow.
- A Canvas save can normalize routing, for example turning a deliberate
  `on-complete` (fail-open) edge into `on-success`. After any Canvas edit, re-audit the
  edges before assuming your API graph survived unchanged.

## Routing shapes

- `on-success`, `on-failure` and `on-complete` are arrays of single-key maps:
  `[{"Next_Action": {}}]`, where each value may hold an `if:` guard. In YAML,
  `- Next_Action: {}`. A bare list of names is not valid.
- Each handler takes at most one next action, and `on-complete` cannot be set
  alongside `on-success` or `on-failure`. To run two things off one node, use a
  `parallelGroup` ([conditionals-failures.md](conditionals-failures.md)).
- The top level has exactly one entry in `entrypoints`; each loop body has its own.
- A transform's `result` is keyed by its block name, referenced as
  `$actions.<Action>.result.<block_name>`. Name blocks meaningfully.

## Reference complaints against transform output

A validator cannot evaluate JSONata, so it knows a transformation's output only by its
entrypoint block name, with an unresolved type. It may then reject a ref into that
block's object, such as `$actions.Plan.result.plan.items`, with
`cannot access property "items" on type "object,array,..."`. Such refs resolve
correctly at runtime. Do not restructure a working graph, or add "lift" transforms, to
silence that complaint; confirm against a run's job inputs instead.

Triage validation output by error class: type errors (like the string-input case
above) block the PUT; reference complaints against transform output do not. Whether a
ref to a non-entrypoint block resolves at runtime is not established; test it with a
two-block transform and read the consuming job's `.../inputs` before relying on it.

## Hand-written YAML quoting

Only relevant if you hand-write YAML instead of serializing JSON. A bare
`expression: 1 + 1` works only because it has no YAML-significant characters. Real
JSONata contains `[ ] , : { } %` and a leading `$`, so double-quote every expression
and escape `\` and `"`. Newlines and single-line `/* ... */` comments in
`inputs.expression` survive; comments that span lines do not
([jsonata-in-playbooks.md](jsonata-in-playbooks.md)).

## Transformation block shape

A minimal block (`{title, inputs: {data, expression}}`) makes the validator reject the
whole playbook with an opaque 400 and no field-level message. Use the full shape the
compiled form uses:

```json
"transformations": {
  "req": {
    "title": "Config",
    "inputs": { "data": { }, "expression": "( ... )" },
    "next": "",
    "description": "",
    "display": { "functions": [], "advancedView": true },
    "timeout": 0,
    "meta": {},
    "actionType": "jsonata"
  }
}
```

`actionType: "jsonata"` is the field whose absence causes the 400. The node-level
`entrypoint` must equal the block name (`"req"` here). `type: "transformation"` sits
on the node and `actionType: "jsonata"` inside the block.

The PUT validator can return transient 400s for known-good content under rapid
requests. When bisecting, follow each suspect PUT with a known-good PUT, trust only
failures that reproduce while the known-good one passes, and space PUTs a few seconds
apart.

## `description` is capped at 255 bytes

The validator rejects a playbook or action `description` over 255 bytes, although the
message says "characters". A non-ASCII character such as an em dash is 3 bytes, so a
240-character description can fail. Assert on the UTF-8 byte length
(`new TextEncoder().encode(d).length`), not `d.length`.

- On `POST /v2/playbook` (create), the overflow is a bare 500 with no field named. If
  a create 500s while a similar graph posts, check description lengths before the
  graph.
- On a PUT, the `PlaybookValidationException` lists every `anyOf` branch for the node
  first, with the real description line last. Log the full response body.
- Put user-facing runbook prose in a canvas annotation, which has no such cap.

## Rule of thumb

Build or modify the object and serialize it as `playbookSrc`, with 2-space indentation
(`json.dumps(obj, indent=2)`) so the Turbine source editor is readable. Hand-write
flow YAML only for the smallest templates, and quote every expression. When unsure of
a field's ref encoding, read the closest working playbook and copy its shape.
