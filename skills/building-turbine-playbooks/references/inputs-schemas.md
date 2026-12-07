# `$inputs`, schemas and `dependencies`

Contents:
- Document component inputs and outputs
- `$inputs` is filtered by the input schema
- `dependencies.schemas` and `sharingUid`s
- Find schemas
- Dangling action schemas
- Canvas inputs that disagree with the YAML
- Record actions with an empty Update Fields panel
- Safe live schema repair

Schema routes live only on `{ORCH}` ([tenant-inventory-api.md](tenant-inventory-api.md)).

## Document component inputs and outputs

Every component should ship real, documented inputs and outputs. The template placeholders
(`Some_Input`, `Some_Output`, empty `description`) leave a consumer unable to see what to pass or
what comes back.

- **Inputs** are the JSON Schema behind the playbook's `inputSchemaReferenceId`. They also filter
  `$inputs` (next section), so under-declaring hides documentation and drops data.
- **Outputs** are the schema behind `outputSchemaReferenceId` and `publishSchemaReferenceId`, plus
  the playbook-level `publish:` map that wires action results into them
  (`publish: { Result_Name: <ref to $actions.X.result.block> }`). An output that `publish:` never
  fills returns empty.
- **Intents** are premade input and output definitions in the tenant. When one matches the shape
  you need, use it for consistent names and docs.
- For every property set `title` (a human label, not the raw key), `description` (meaning, format,
  an example, required or optional, default) and a real `type` (with `items` or `properties`).

After a run, `GET {ORCH}/v2/playbookrun/{rid}/published` shows the wired outputs. A declared output
missing there means the `publish:` ref is wrong ([runs-debugging.md](runs-debugging.md)).

## `$inputs` is filtered by the input schema

The run payload (`data`) becomes `$inputs`, but only properties declared in the schema behind the
playbook's `inputSchemaReferenceId` survive. An empty input schema strips `$inputs` to `{}`. Names
match exactly, including case: a caller sending `issue_key` does not fill a declared `Issue_Key`.

The symptom is values built from `$inputs.*` coming out blank, for example a URL rendered as
`…/account//tenant//v1/asset/rql`, so the action fails on a malformed request rather than a clear
"missing input". Declare the real shape:

```json
{"type":"object","properties":{
  "Swimlane_API":{"type":"object","properties":{
    "Base_URL":{"type":"string"},
    "Account_UUID":{"type":"string"},
    "Tenant_UUID":{"type":"string"}
  }}
},"required":[]}
```

## `dependencies.schemas` and `sharingUid`s

The v2 PUT body is `{ "playbookSrc", "meta": {"enabled": true}, "dependencies": { "schemas": [...] } }`.
Each entry is `{ "jsonSchema": "<stringified JSON Schema>", "sharingUid": "<uuid4>" }`.

- For a new playbook, mint your own UUID4 `sharingUid`s. They only need to match between the
  `…SchemaReferenceId` fields and `dependencies.schemas[].sharingUid`.
- `jsonSchema` must be a string. An object is an opaque 400 `Invalid request`.
- A v2 PUT that omits a schema the source no longer references deletes it. Schemas the source still
  references are carried forward even when omitted. Before editing an existing playbook, read its
  `meta.schemas`, GET each body, and send them all with your new ones. Those bodies are also where
  `isSensitive` lives.
- Adding or removing a component input or output changes the schema shape, and a builder that
  reuses uids by shape mints new ones. That is expected: callers reference the component by
  playbook id and map inputs by name, not by schema uid. Confirm the PUT validated and callers still
  validate, then accept the orphaned old docs.
- Action-level `inputSchemaReferenceId` and `outputSchemaReferenceId` are designer metadata. Strip
  them when you clone actions from another playbook; dangling ones break validation. For a
  `recordAction` a person will open, author one deliberately (see the Update Fields section).

## Find schemas

Use these routes, in this order of trust:

| Need | Route |
| --- | --- |
| One schema by uid | `GET {ORCH}/v1/schema/{sharingUid}` returns `{docSchemaVersion, jsonSchema, meta: {sharingUid}, audit, id}`. |
| The schemas a playbook uses | Read `meta.schemas` (a flat list of uid strings) from `GET {ORCH}/v1/playbook/{id}`, then GET each uid. |
| Bodies to resend on a v2 PUT | `GET {ORCH}/v1/schema/playbook/{playbookId}` returns `{schemas: [{jsonSchema, meta: {sharingUid}}]}` for the docs that resolve. |
| Every schema in the tenant | `POST {ORCH}/v1/schema/rql`, paged with `limit(100)` plus an offset ([tenant-inventory-api.md](tenant-inventory-api.md)). Rows are `{id, meta: {sharingUid}, jsonSchema, audit}`. |

- `meta.sharingUid` is the stable key content references; the record `id` is not. Join a
  playbook's `meta.schemas` to `schema.meta.sharingUid`. The list does not say which uid is input,
  output or publish; match those against the playbook's `…SchemaReferenceId` fields.
- `GET /v1/schema/playbook/{id}` is not the list of schemas a playbook uses. It returns only docs
  that resolve, so it can return `[]` for a playbook whose `meta.schemas` names several uids.
- An RQL filter on top-level `sharingUid` returns nothing, because the uid sits under `meta`. Read a
  single schema with the GET instead.
- A schema that seems missing from `schema/rql` is usually on a page you did not read. Page fully
  ([tenant-inventory-api.md](tenant-inventory-api.md)) before you conclude anything is missing.
- A schema is dangling only when `GET /v1/schema/{uid}` returns 404. An index or dump that marks a
  uid "missing" is not proof.

## Dangling action schemas

Symptom: the component opens but the Schemas panel shows "Errors when trying to load Schemas", and
consumers may not see the component's inputs. The playbook-level schema refs can still be healthy.

Cause: an action-level schema ref in `meta.schemas` points at a deleted or never-saved doc
(`GET /v1/schema/{uid}` is 404). The editor walks `meta.schemas` and stops on the miss.

- **Designer repair:** for each broken action, update its Inputs so the editor rewrites the action's
  schema doc. For `http`, touching one output's Sensitive switch is enough. For `transformation` and
  `python` actions, saving Inputs can overwrite mappings stored in an older format; re-check and
  re-map them afterwards.
- **API repair:** remove the dangling action-level refs from `playbookSrc` and from the schema list
  on the next v2 PUT, carrying every surviving schema body. Runtime does not need action schemas.
- The repair is the same for every action type that can carry a schema ref (`createVariables`,
  `updateVariables`, `recordAction`, `python`, `conditional`, `http`, `connector`, `transformation`,
  `parallelGroup`, and the playbook root). `loop` and `emitEvent` do not carry one.
- Verify: every `meta.schemas` uid returns 200, the Schemas panel loads, and consumers see the inputs.

## Canvas inputs that disagree with the YAML

Symptom: an action's Inputs in the canvas show the wrong fields (or a transform's internals such as
`transformations` and `entrypoint`), while runtime uses the YAML `$inputs.*`, so input changes seem
not to propagate. The canvas reads the action-level `inputSchemaReferenceId`, not the YAML map.

Detect by merging `meta.src` with the playbook's schema bodies and checking each action for: a YAML
`$inputs.X` absent from that action's schema, one schema uid shared by two actions, and a referenced
uid with no live doc. Do not compare an action's schema with the playbook root schema; actions have
their own field sets.

## Record actions with an empty Update Fields panel

A `recordAction` built by API with a correct `inputs.patchValues` runs fine, but the designer shows
an empty Update Fields panel, because it draws the panel from a schema doc. Author that doc and
reference it from the action's `inputSchemaReferenceId`. Clone the shape from an action that renders
(`GET /v1/schema/{uid}`) and swap only the field list:

```json
{ "type": "object", "required": [], "properties": {
  "Append to fields":  { "type":"object","required":[],"properties":{ "Append to fields":  { "type":"object","required":[],"properties":{}, "display":{"jsonEditor":{"addPropertyLabel":"Add fields","overrideAddProperty":true}} } } },
  "Update Fields":     { "type":"object","required":[],"properties":{ "Update Fields":     { "type":"object","required":[],"properties":{
      "current-owner": {"description":"","title":"","type":"string"}
  }, "display":{"jsonEditor":{"addPropertyLabel":"Add more fields","overrideAddProperty":true}} } } },
  "Remove from fields":{ "type":"object","required":[],"properties":{ "Remove from fields":{ "type":"object","required":[],"properties":{}, "display":{"jsonEditor":{"addPropertyLabel":"Add fields","overrideAddProperty":true}} } } }
} }
```

- Note the doubled key (`"Update Fields".properties["Update Fields"]`), and that every leaf is
  `type: "string"` whatever the real field type.
- The three panels map to `patchValues`, `appendValues` and `removeValues`. List a field only under
  the panel you populate, and keep it in step with `inputs`.
- Reuse the existing uid on re-run.

## Safe live schema repair

A one-off PUT outside your normal build path has none of its guards. Rebuild them:

- Treat a uid as dangling only when `GET /v1/schema/{uid}` returns 404. A uid that resolves, or a
  request that errors, never justifies a destructive write.
- Build the carry set from the live tenant (`meta.schemas`, then each body), not from a dump. Refuse
  to PUT if a live uid has no body and is not the one you are repairing.
- Save the live playbook and every schema body first (or snapshot with archiving-turbine-tenants).
  Keep production snapshots out of version control.
- Show the before and after diff and the undo path, and confirm the tenant and whether it is
  production before you write.
- A 200 is not success. Check `validation.valid`, then GET the target and every sibling uid; a
  repair that drops a sibling is a partial wipe. Restore from the saved copy if one is missing.
