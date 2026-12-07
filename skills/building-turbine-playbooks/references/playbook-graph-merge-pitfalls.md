# Playbook graph lint and merge-deploy pitfalls

Contents:
- What goes wrong
- Graph lint rules
- Edge encodings the lint must walk
- Shared lint and local audits
- Checklist before any graph-changing deploy

Pairs with [conditionals-failures.md](conditionals-failures.md) for the routing rules
and [content-recreate.md](content-recreate.md) for id-mapped clones.

## What goes wrong

A typical failure: a scripted re-deploy meant to fix a gate patches JSONata and adds
new actions, but leaves the superseded nodes in place. The live graph ends up with the
old shape and the new one stacked together, and a shared downstream node has three
inbound edges. It looks almost right and is worse than the original bug.

The layered causes, each of which you can prevent:

1. The wrong routing primitive. "Gate on several conditions, then always run the same
   next step" is one linear mainline with the logic in a multi-block transform, not a
   conditional whose branches rejoin.
2. Additive-only merges. Graph topology changes are replace and delete stale, not
   append. On every merge, find and delete the nodes of the old shape.
3. Trusting the PUT. `PUT /v2/playbook/{id}` returns 200 for graphs with illegal
   merges and stale nodes. Save success is not graph correctness.
4. An incomplete audit. An audit that walks only `on-success` and conditional
   branches misses an `on-complete` edge into the shared node.
5. Validating the wrong object. Offline validation of a fresh template passes while
   the live graph still holds duplicates. Lint and validate the patched live object
   you are about to PUT.
6. Environment leftovers. A flow id in your environment from another tenant points
   the deploy at the wrong object or a 404. Unset tenant-specific ids when switching
   tenants, or pass them explicitly.

## Graph lint rules

A tenant-agnostic graph lint reads a bare playbook JSON, a `.playbook` envelope or a
`playbookSrc` YAML string, and exits non-zero on any finding. Run it offline before
every PUT and after any graph edit.

| Rule | Fires on |
|---|---|
| `fan-in` | More than one inbound edge on a node, counting `on-complete` and both conditional sides |
| `double-success` | More than one `on-success` target outside a `parallelGroup` |
| `success+failure` | `on-success` and `on-failure` naming the same target (use `on-complete`) |
| `dangling` | An edge to a node that does not exist |
| `description` | A playbook or action `description` over 255 UTF-8 bytes ([playbook-yaml-json.md](playbook-yaml-json.md)) |

Check reachability too: walk from `entrypoints`, because a reorder can orphan a node
without leaving a dangling edge.

## Edge encodings the lint must walk

- `on-success`, `on-failure` and `on-complete` arrays.
- A conditional's true targets at `conditions[].action`.
- A conditional's false target as a bare string at `else`.

Walking only the three handler arrays misses every conditional edge and under-counts
merges. A blank `else: ""` terminates the branch and must not count as an edge;
counting it collapses every terminal branch onto one phantom `""` node and reports
large, fake fan-in. Filter falsy targets before counting.

## Shared lint and local audits

Do not hand-roll a per-build audit alongside a shared lint; call the shared one. A
local audit that re-implements fan-out without the `success+failure` rule recreates
the blind spot. Split the work instead:

| Check | Owner |
|---|---|
| `fan-in`, `double-success`, `success+failure`, `dangling`, `description` | Shared lint |
| Reachability, orphan nodes, fail-closed checks (no `on-failure` or `on-complete` swallowing an error) | Local audit |

For a presentation-only edit, assert the graph is untouched, not merely legal. Compare
the full edge map, `triggers` and `entrypoints` before and after, and require
byte-identical JSON on every action you did not mean to change.

## Checklist before any graph-changing deploy

1. Design: for a gate whose next step is always the same, use a multi-block transform,
   not a conditional that fans into a shared node.
2. Merge: replace the changed chain, delete stale nodes, and search the live graph for
   leftovers of the old shape.
3. Lint: run the graph lint on the patched live object; it must fail before the PUT.
4. Validate: run validating-turbine-content on the same object you PUT, not a fresh
   template.
5. Verify: GET the playbook back and re-lint it, then prove behaviour with a run.
6. Environment: confirm every flow id you use belongs to the tenant you are on.
