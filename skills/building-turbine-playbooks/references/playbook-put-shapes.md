# Shapes the v2 playbook PUT requires

Contents:
- When the PUT names nothing, bisect
- Playbook-level shape
- Transformation actions
- Python (Script) actions
- Native `http` actions
- Designer rendering

`PUT {ORCH}/v2/playbook/{id}` often rejects with `400 PlaybookValidationException: "Playbook failed validation"`
and no field named. The shapes below were each found by bisecting against a known-good document.
They are a floor, not a checklist: a document that meets all of them can still fail. Validate before
and after every write with validating-turbine-content; decode named errors with
fixing-turbine-playbook-validation. Connector node rules are in [connector-actions.md](connector-actions.md).

## When the PUT names nothing, bisect

- Clone the closest working playbook rather than hand-authoring
  ([component-lifecycle.md](component-lifecycle.md)). Real action objects carry hidden required fields.
- PUT a trivial one-transform playbook first, then add actions until it fails.
- When you rewire a cloned action, reset all three transition lists (`on-success`, `on-failure`,
  `on-complete`). A leftover transition to a removed action is a dangling ref.
- A rejected PUT changes nothing, and broken YAML is rejected while the live `meta.src` stays
  intact. The destructive case is a valid but wrong source, which the PUT accepts.
- Before building a component just to learn how a node behaves, check whether a public REST route
  exercises the same engine (for example `POST {CORE}/v2/record/search` for record search).

## Playbook-level shape

1. `meta: { enabled: true }` on the PUT body. `meta: {}` fails earlier, as
   `OpenApiInvalidRequestException`.
2. The document carries `inputSchemaReferenceId`, `outputSchemaReferenceId` and
   `publishSchemaReferenceId`, and the PUT ships matching `dependencies.schemas` entries as
   `{sharingUid, jsonSchema}`, with `jsonSchema` a JSON string (an object is a 400
   `Invalid request`). A component with no inputs still needs them;
   `{"type":"object","properties":{},"required":[]}` is enough. See [inputs-schemas.md](inputs-schemas.md).
3. The top-level document carries `actions`, `description`, `entrypoints`, `environment`, `inputs`,
   `meta`, `name`, `namespace`, `pool`, `publish`, `schema`, `timeout`, `title`, `triggers`. Use
   `schema: "playbook/2"`, `namespace: "$default"`, `triggers: {}`, `environment: {}`, `meta: {}`,
   `timeout: 0`.
4. `pool` is a string (`""`, or a pool name such as `$default`), never `null`, at the top level and
   on every action.
5. `title` is at most 50 characters; the 51st character fails without a length message. The
   `description` cap is in [playbook-yaml-json.md](playbook-yaml-json.md). The component `name` on the Core record has no such limit, so keep the long
   library name there.
6. Set `publish` at playbook level only and leave the terminal action's `publish: {}`. When both
   are set, the run's published arrays concatenate, so every element appears twice.
7. Set `inputSchemaReferenceId` at the playbook root, not on the entry action.
8. Components keep top-level `inputs: {type: "object"}`. Flows must not carry component root keys
   ([flows-solutions.md](flows-solutions.md)).

## Transformation actions

A populated transformation block validates with these keys: `title`, `description`,
`actionType: "jsonata"`, `inputs` (`data` and `expression`), `display` (`advancedView` and
`functions`), `meta` and `timeout`. Copy the `display` object from a working transform.

- The action needs `entrypoint: "<block key>"` at node level. Without it, downstream refs to
  `$actions.<Node>.result.<key>` resolve to nothing, and the consuming node fails with
  "Unexpected error occurred" and no job, while the transform itself shows `success`.
- `next` is a string (`""` or the next block's key). `next: []` is a 400.
- `transformations: {}` is a valid no-op. An empty block `{}` or a bare expression string is a 400,
  and a block with no `display` or `title` can return HTTP 500.
- Set `display.advancedView: true` for a hand-written expression. With `false` the designer opens
  the visual mapper, which cannot show raw JSONata, and the transform renders blank.
- Author expressions as single-line strings. Multi-line expressions run, but the designer renders
  them as YAML block scalars that look malformed on review. Collapsing newline-adjacent whitespace
  to one space is safe when string literals contain no newlines.

## Python (Script) actions

A GUI-authored Script node has these fields:

```json
{ "title": "…", "type": "python", "description": "…",
  "on-success": [], "on-failure": [], "on-complete": [], "publish": {},
  "inputs": { "code": "…", "inputs": { "<name>": { "$:ref": "$inputs.<Name>" } } },
  "meta": {}, "delay": 0, "pool": "", "post": {}, "timeout": 0 }
```

`post` is an object, and the three `on-*` arrays, `delay` and `timeout` are required.

- Script nodes have no network and no pip installs; standard-library modules such as `re`, `math`
  and `json` work. Fetch over HTTP in an `http` action and pass the result in.
- Script inputs are string templates (`"{ $:ref: … }"`), not object refs. To pass structured data,
  stringify it in an upstream transform (`$string($blocks)`) and `json.loads` it in Python.
- `action_outputs` can be assigned a whole dict.
- Do not wrap pure, stateless logic (for example classifying an observable string) in a
  script-backed sub-component. Inline it as one transformation.

## Native `http` actions

"Native HTTP" is the built-in `type: "http"` action, not the `swimlane_http` connector. A minimum
shape that validates:

```json
{
  "type": "http", "title": "…", "description": "…",
  "asset": "", "assetProxy": "", "environment": {},
  "delay": 0, "pool": "$default", "timeout": 30, "meta": {},
  "on-success": [], "on-failure": [], "on-complete": [],
  "publish": {}, "post": {},
  "inputs": {
    "endpoint": "https://…",
    "method": "POST",
    "headers": [
      {"key": "Content-Type", "value": "application/json", "enabled": true}
    ],
    "queryParameters": [], "pathVariables": [],
    "settings": {
      "followRedirects": true, "verifyCertificates": true,
      "allowUnsafeLegacyRenegotiation": false, "responsePayloadFormat": "auto"
    },
    "body": {"data": "…", "contentType": "application/json"}
  }
}
```

- `assetProxy: ""`, `environment: {}` and `settings.responsePayloadFormat: "auto"` are each
  required.
- `endpoint` and header or query `value` fields take the string-template ref
  `"{ $:ref: $actions.X.result.y }"`. A transform's `inputs.data` takes the object form
  `{"$:ref": "…"}`. Mixing them up is a nameless 400.
- `endpoint` is a full URL; build it in an upstream transform. The asset injects auth, not the base
  path. `body.data` is a string: stringified JSON, or a raw form string for
  `application/x-www-form-urlencoded`.
- The action's input schema marks sensitive headers by index (`headers.items[N]`). Append new headers
  at the end; if you insert one before others, move every `headers.items[N]` flag to match, then GET
  the playbook back and check the sensitive values are still masked.
- Authenticate with a bound `turbine.http_*` or connector asset, so no `Authorization` value lives in
  the playbook.
- Adding a new `http` node to an existing designer-authored playbook has been rejected with a generic
  `anyOf` error that did not change across node shapes, while the same PUT accepted new
  transformations; on other playbooks it was accepted. Try the PUT first. If it is rejected, add the
  node in the designer.
- Strip action-level `inputSchemaReferenceId` and `outputSchemaReferenceId` when you clone an
  action from another playbook; they point at the source's schemas
  ([inputs-schemas.md](inputs-schemas.md)).

## Designer rendering

A valid PUT does not prove the designer can still show the playbook. Compare any new node type
field by field with a GUI-authored node from a working playbook.

- Re-PUTting the compiled `GET /v1/playbook` object as `playbookSrc` strips designer-only state
  (connector auth rendering, component output fields) even though it validates. Edit from `meta.src`
  ([component-lifecycle.md](component-lifecycle.md)).
- Renaming an action in the designer does not rewrite refs to it. `publish` entries and
  `$actions.<OldName>` refs dangle and resolve to nothing; search the source for the old name and
  fix every ref.
- The designer renders only the keys present in a connector node's `inputs`, so a filled node shows
  fewer fields than an empty one. That is expected.
