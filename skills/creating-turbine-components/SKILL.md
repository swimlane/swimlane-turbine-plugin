---
name: creating-turbine-components
description: 'Creates a Solution Builder component by API in three writes. Use for "create a component from API". Not for AI agents (use building-turbine-ai-agents).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Solution Builder component by API

Creates one Solution Builder component with the same three writes the Turbine UI makes: POST a shell, PUT its name and description, PUT the v2 playbook.
It produces a named, documented component that has been run, checked by effect and validated offline.

## When to use

- The user wants a **new Solution Builder component** made with API calls, not UI clicks.
- They supply `SWIMLANE_BASE_URL`, `SWIMLANE_API_TOKEN`, `SWIMLANE_ACCOUNT_UUID`, `SWIMLANE_TENANT_UUID`, or you collect them from `.env` as listed in Inputs.
- They want parity with the UI flow for creating a component.

Not for: heroAI agent components (use building-turbine-ai-agents); flows, solutions, assets and the wider build rules
(use building-turbine-playbooks); decoding a validation error (use fixing-turbine-playbook-validation).

## Inputs

| Input | Default or source |
|---|---|
| `SWIMLANE_BASE_URL` | `https://<your-tenant>.swimlane.app`, no trailing slash |
| `SWIMLANE_API_TOKEN` | Personal access token from `.env`. Never commit it or paste it into tracked files. |
| `SWIMLANE_ACCOUNT_UUID`, `SWIMLANE_TENANT_UUID` | From the user or `.env` |
| `.env` names | The `.env` in Swimlane Agent Skills uses `BASE_URL`, `SWIMLANE_ACCESS_TOKEN`, `SWIMLANE_ACCOUNT_ID`, `SWIMLANE_TENANT_ID`. Map them using the auth and environment checks in building-turbine-playbooks. |
| Component name | `SWIMLANE_COMPONENT_NAME`, else ask: "Call it `<proposed name>`? (recommended: yes, a name that says what it does)". Must be unique in the tenant. |
| Is the tenant production? | Ask every time: "Is `<tenant>` production? (recommended: treat it as production until you say otherwise)" |
| Input and Output properties | Each with `title`, `description` (format and example) and a single `type`. Prefer a matching premade "intent". |
| The JSONata expression(s) and expected values | From the user; assert them before the PUT |

## Process

1. **Validate the JSONata first.** Test each expression on its own and assert the expected value. A component that saves
   with `validation.valid: true` can still compute the wrong answer. Follow the writing-turbine-jsonata skill.
2. **Prove auth.** Send the PAT as `Private-Token`. One cheap read must return 200 before any write (auth and environment checks in building-turbine-playbooks).
3. **Snapshot and confirm.** Snapshot the tenant with the archiving-turbine-tenants skill, then ask, one at a time:
   "Write to `<host>`, account `<id>`, tenant `<name>` (`<uuid>`)? (recommended: yes, if it is the tenant you just
   snapshotted)", then the production question from Inputs. Stop until you get an explicit yes to the first.
4. **Check the name.** `POST …/solution-builder/components/filter` with `{"name": "<name>"}` to find an existing
   component. The filter also accepts ids, intents and flags, and `name` also matches the description, so look for an
   exact name match in the results. `page` and `size` are query parameters (defaults `page=1`, `size=100`); page through
   before you conclude the name is free. If it exists, stop and review its current content and dependencies with the
   user. Ask: "Choose a new unique name, or authorize replacing component `<name>` (`<id>`) in place? (recommended:
   choose a new name)". Do not write until they choose. For a new name, repeat this check. Only with explicit
   authorization to replace the identified component, skip to step 6 using its `id` and `playbookId`.
5. **POST the shell** to `…/solution-builder/components` with the minimal body in
   [create-contract.md](references/create-contract.md). Save `id` and `playbookId`.
6. **PUT metadata** to `…/solution-builder/components/{id}`: the full returned object with your `name` and `description`.
7. **PUT the playbook** to `…/orchestration/…/v2/playbook/{playbookId}` with `playbookSrc`, `meta.enabled`, and
   `dependencies.schemas`. Mint fresh UUID4 `sharingUid`s; they only need to match the YAML `…SchemaReferenceId` lines.
   Wire outputs through the action `publish:` map. Quote complex JSONata expressions as YAML strings; see Gotchas.
8. **Run it.** `POST …/v1/playbook/{id}/run` with body `{"data":{...}}`, find the newest run, and read the job result
   and `…/job/{jid}/error`. Component outputs land at `GET …/v2/playbookrun/{rid}/published`.
9. **Validate.** Validate offline with validating-turbine-content before and after the write.

Stop rule: stop and report on any 401/403, an unconfirmed tenant, an unresolved name collision, or a playbook PUT that
fails twice with the same message (hand the message to fixing-turbine-playbook-validation).

## When to read what

| Need | Read |
|---|---|
| Exact URLs, bodies, headers, verification GETs, publish map, run result endpoints | [create-contract.md](references/create-contract.md) |
| JSONata validation discipline | writing-turbine-jsonata skill |
| Edit-in-place, clone-and-rewire, validation bisection, endpoint quirks | Component lifecycle guidance in building-turbine-playbooks |
| `$inputs` filtering and documenting Inputs and Outputs (intents) | Input schema guidance in building-turbine-playbooks |
| Auth and smoke test | Auth and environment checks in building-turbine-playbooks |
| Run, queue and job introspection | Run debugging guidance in building-turbine-playbooks |
| Expression semantics | writing-turbine-jsonata skill (Turbine helpers and portable JSONata) |

## Output

- Component `id`, `playbookId`, `name`, `version`, and the tenant host.
- Input and Output schema property list (name, type, description).
- Run id, job result, and the `published` bag.
- The validating-turbine-content result for the final document.

Done when the component runs with the expected job result and published outputs, and validating-turbine-content reports no errors on the final document.

## Verification

- `GET {base}/api/account/.../solution-builder/components/{id}` returns 200 with your `name` and `playbookId`.
- `GET {base}/orchestration/api/.../v1/playbook/{playbookId}` returns the compiled playbook with your JSONata block.
- No `Some_Input` or `Some_Output` placeholder and no empty `description` remains.
- The newest run's job result matches the asserted value; `published` has every declared output.
- validating-turbine-content reports no errors on the document you PUT.

## Example

Using [create-contract.md](references/create-contract.md): POST the shell with `aiAgent: false`, PUT the name `Test
Component Thing`, then PUT a playbook named `component_{componentId}_playbook` with one transform whose expression is `1
+ 1`. Run it with `{"data":{}}` and confirm the job result is `2`.

## Gotchas

- `Authorization: Bearer <pat>` returns a fast 401. Use `Private-Token`. Set `SWIMLANE_AUTH_SCHEME=bearer` only for a tenant that issues a real Bearer JWT.
- `v2/playbook` is PUT-only. `GET …/v2/playbook/{id}` 404s. Read schemas with `GET …/v1/schema/playbook/{playbookId}`
  and the playbook with `GET …/v1/playbook/{playbookId}`.
- A fresh shell has `{"schemas": []}`. That is why you mint new `sharingUid`s.
- Replace placeholder schemas (`Some_Input`, `Some_Output`, empty descriptions) before deployment, so a consumer can see what to pass and what comes back.
- Complex JSONata expressions must be quoted as YAML strings in flow-style mappings. Expressions containing grouping or
  list punctuation, `%`, or a leading `$` can break unquoted YAML. For a double-quoted YAML scalar, escape backslashes
  and double quotes before embedding it in the JSON `playbookSrc` string.
- A duplicate name on the metadata PUT returns 400 `{"ErrorCode":25007}`. Stop and resolve the collision as in step 4.
  Never DELETE and re-POST to resolve it, because that mints a new id and breaks references to the old one.
- The playbook `description` is capped ([create-contract.md](references/create-contract.md)). The component description is not.
- The run-level `published` bag comes from the producing action's `publish` map, not the playbook-level `publish`.
- The RQL job list returns size summaries (`{"dataSizeInBytes": N}`). Fetch real values from the `/result` and `/published` endpoints.
- If the Core POST rejects `Content-Type: application/*+json`, try `application/json`.
- A connector-install "invalid archive format" is usually a masked schema-validation failure (for example a description over the cap).
- `POST …/components` can require a `description` (`400 ErrorCode 5008`). Send one if the shell POST rejects without it.
- A 4xx on the playbook PUT usually means a `dependencies.schemas` and `sharingUid` mismatch.

## Undo

- Snapshot first with the archiving-turbine-tenants skill. To roll back a playbook change, PUT the earlier `playbookSrc` to the same `playbookId`.
- To remove a component you just created, `DELETE …/solution-builder/components/{id}` returns 200 and cascades its
  playbook. It cannot be undone, so ask first: "Delete component `<name>` (`<id>`)? (recommended: yes only for a
  component created in this session)".
- Records or messages written by a test run are not reverted by either step.

## Related skills

- Before: building-turbine-playbooks (design rules, decomposition, parameters), writing-turbine-jsonata (expressions).
- After: validating-turbine-content (offline check), fixing-turbine-playbook-validation (if validation fails),
  annotating-turbine-canvases (annotate the component).
- Agent variant: building-turbine-ai-agents (`aiAgent: true`, `heroAI` entrypoint).

## Learnings

After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it, and scrub customer
names, tenant or account IDs and secrets first. Bump `metadata.version`. HARs and logs can contain tokens and tenant
UUIDs; never commit them.
