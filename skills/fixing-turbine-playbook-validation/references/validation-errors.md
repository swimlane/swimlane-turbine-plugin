# Validation error catalog

The common rows are in [SKILL.md](../SKILL.md); this is the long tail. Where a row says "see", that document is
authoritative and this table is only the lookup path.

## Validation error → fix (full)

| Symptom (message fragment) | What to change |
|----------------------------|----------------|
| `Missing required field: schema` | Top-level `"schema": "playbook/2"` |
| `on-success` / `on-failure` shape or enum errors | Array of single-key maps `[{"ActionName": {}}]`, not a string list - see `references/playbook-yaml-json.md` in the building-turbine-playbooks skill |
| `on-success\|on-failure\|on-complete` must have at most 1 entry | One next action per handler; branch with a conditional or fan out with `parallelGroup` |
| `cannot have both on-complete and on-success/on-failure` | Pick one style per node - see `references/conditionals-failures.md` in the building-turbine-playbooks skill |
| `Converging action detected` | One incoming edge per action; drop the extra links |
| `Cycle detected` | Break the routing loop |
| Unreachable action / not connected to entrypoint | Wire it from `entrypoints`, or delete the dead node |
| `Playbook must have at most one entrypoint` | Exactly one entry action at the top level |
| Reference to an action not defined, or defined later | Refs may only point upstream - reorder topologically |
| Duplicate action name | Rename |
| `expects type "string" but received object reference` | String-form `"{ $:ref: … }"` |
| `cannot access property "…" on type "object,array,…"` | Transform output is opaque to static checking - string-form ref, or don't deep-ref |
| `must be object` on `json_body` | Literal object; refs only on string leaves |
| `must pass "enum" keyword` on a connector input | Match the connector's action schema exactly, or drop the optional field |
| `Unknown result key` / transform publish miss | Include the block name: `result.<entrypoint_block>.<field>` |
| `description … must NOT have more than 255 characters` | See `references/playbook-yaml-json.md` in the building-turbine-playbooks skill for the cap and where long prose belongs instead |
| Generic `Error validating <name>` | Bisect: strip newest actions until validate passes, re-add one at a time |

## Known-good documents to start from

Start from a document that already validates and runs, in this order:

1. The last version of the same playbook that saved cleanly: a tenant snapshot (archiving-turbine-tenants) or the
   playbook's version history.
2. A working playbook or component of the same shape in the user's own tenant: `GET` it and copy its structural fields
   (trigger, action type, routing, `publish:`).
3. The shapes in the building-turbine-playbooks skill (`references/playbook-yaml-json.md`, `references/playbook-put-shapes.md`).

Never rebuild a document from memory when one of these exists. Action-type field requirements (`transformation`,
`connector`, component call, `heroAI`, `recordAction`, http) are in building-turbine-playbooks, not repeated here.

If a rule here starts contradicting building-turbine-playbooks, that skill wins: delete the row here rather than
reconciling two versions.
