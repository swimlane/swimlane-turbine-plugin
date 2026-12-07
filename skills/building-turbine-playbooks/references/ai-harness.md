# AI harness (Turbine pattern)

Contents:
- Design principle
- Storage tiers
- Webhook ingress contract
- Safeguards (defaults)
- Deployed artifacts (names)
- Verification
- Implementation learnings
- Out of scope

A reference pattern for an AI harness: heroAI orchestrated by Turbine (not one monolithic agent
prompt), long-term storage in an application, dictionary components for a short-term corpus, an ingress
flow with pre- and post-hooks, HTTP safeguards, and a semi-autonomous OpenAPI skill factory.

Nothing here ships as a script. Build the pieces below
through the API with the rest of this skill, and keep your own state file of the component, app, solution
and webhook ids you create. The building-turbine-ai-agents skill has a companion `references/ai-harness.md`.

## Design principle

Do not build an "agent OS" inside one `heroAI` prompt (see the building-turbine-ai-agents skill). The
harness is Turbine orchestration around heroAI:

- One heroAI invocation per turn; multi-step behavior is flow chaining or parallel branches.
- Hooks are ordinary playbook actions: validate the payload, enrich inputs, gate HTTP, persist learnings,
  call deterministic writers.

```mermaid
flowchart LR
  WH[custom_webhook sensor]
  Pre[Validate_Payload]
  Route[Route_Agent conditional]
  Agent[heroAI component]
  Post[Post_* parse JSON]
  Persist[recordAction upsert]
  WH --> Pre --> Route --> Agent --> Post --> Persist
```

## Storage tiers

| Tier | Swimlane object | Role |
|------|-----------------|----------|
| Long-term | Application "AI Harness - Skill Vault" | Durable skills, OpenAPI digests, session logs, learnings. Key field: `skill-key`. |
| Short-term | Dictionary components (Rules, Skills, Safeguards) | Agent-queryable corpus slices; `$lookup` by key. |
| Ephemeral | Webhook or flow `$event` | The current turn; promoted in the post-hook through SkillWriter and `recordAction`. |

Promotion: the post-hook parses the agent's JSON and upserts it with `status=draft`. Only SkillWriter
(deterministic JSONata) builds mutation payloads; the model does not PUT playbooks.

## Webhook ingress contract

POST JSON body:

```json
{
  "correlation_id": "uuid",
  "agent": "harness|openapi_factory",
  "intent": "run|learn|index_openapi",
  "inputs": { },
  "context_record_id": "optional"
}
```

| Field | Values |
|-------|--------|
| `agent` | `harness`, `openapi_factory` |
| `intent` | `run`, `learn`, `index_openapi` |

Typical harness `inputs`: `{ "task": "..." }`.
Typical OpenAPI factory `inputs`: `{ "target_skill_key", "audience", "openapi_json" | "openapi_url" }`.

Sensor name (example): `AI_Harness_Ingress`. Flow trigger shape:
`triggers.sensors: [{ AI_Harness_Ingress: { if: true } }]`. After a flow PUT with sensors, re-resolve the
sensor id (the standalone sensor may be replaced) and set `meta.triggeredPlaybooks` to the flow playbook
name (`solution_<id>_playbook`).

## Safeguards (defaults)

| Guard | Implementation |
|-------|----------------|
| Domain allow-list | HTTP GET component JSONata gate |
| Method allow-list | GET-only fetch tools |
| Scheme block | Reject private and localhost hosts in JSONata |
| Intent allow-list | `Validate_Payload` JSONata |
| Agent tool allow-list | Fixed `tools[]` on each heroAI component |
| Mutation gate | SkillWriter allowlisted ops; vault `status=draft` for automatic writes |
| Size limit | Truncate large markdown in the post-hook |

Default allow-listed domains: `learn.microsoft.com`, `docs.swimlane.com`, `marketplace.swimlane.com`,
`raw.githubusercontent.com`.

## Deployed artifacts (names)

| Artifact | Name |
|----------|------|
| Application | AI Harness - Skill Vault |
| Solution | AI Harness - Orchestration |
| Flow | AI Harness - Ingress Flow |
| Webhook | AI_Harness_Ingress |
| Dictionaries | AI Harness - Rules / Skills / Safeguards |
| Tools | Vault Reader, OpenAPI Parse, SkillWriter, HTTP GET Allowlist |
| Agents | AI Harness - Runner, AI Harness - OpenAPI Skill Factory |

## Verification

Check each row by API (GET the object back, run the flow, read the job result):

| Check | Expected |
|-------|----------|
| Ingress flow PUT | clean `validation` (no 400 on PUT) |
| HTTP GET to a domain not on the list | component run fails |
| PAT flow run | `POST …/v1/playbook/{flowId}/run` with a flat `data` payload (below) |
| Webhook URL | can 404 until the platform provisions ingress; the sensor exists through the orchestration API |
| Split horizon | an internal API host from the worker fails closed (do not allow-list private ranges) |

Manual flow test with a PAT, flat trigger payload:

```json
{
  "data": {
    "correlation_id": "…",
    "agent": "harness",
    "intent": "run",
    "inputs": { "task": "…" }
  }
}
```

`Validate_Payload` binds `$event.data.*` refs (a webhook body arrives as `$event.data.body`).

## Implementation learnings

1. Flow conditionals: the second operand must be `{ "$:eq": <value> }`, not a bare string. A bare
   `"harness"` in `$:and` passes PUT validation and fails at runtime with
   `Operand expression did not evaluate to boolean (array)`. See
   [conditionals-failures.md](conditionals-failures.md).
2. `$event` in JSONata: do not nest `$event` inside transformation `data`; bind `$event.data.<field>`
   refs explicitly.
3. Vault seed via the Core API: mint an empty record (`POST …/record`), merge the text values into the
   returned doc's `values`, and `PUT` the whole doc. Value-list and list values write on `PUT` when they
   use the record read shape (`Core.Models.Record.ValueSelection` and `Core.Models.Record.ListItem`), not
   the field-definition namespace or bare strings. See [record-writes.md](record-writes.md).
4. Webhook sensor lifecycle: PUTting `triggers.sensors` can replace the standalone sensor; re-find it by
   `meta.name` after a flow deploy. Use a PAT flow run as the verify path until the ingress URL answers.
5. Run queue: playbooks serialize runs; record the newest run id before triggering
   ([runs-debugging.md](runs-debugging.md)).
6. heroAI `tools` is an array of component id strings, not `{id,type}` objects.
7. Persist patches: ingress `recordAction` upserts set `status: draft` on vault writes, matching the
   mutation gate.
8. Verify gate: require harness and OpenAPI ingress success, an HTTP reject that fails, at least one vault
   record, and job titles showing the agent branch fired. heroAI runs may need a longer poll.
9. Post-hook JSONata: read `$actions.<Invoke_*>.result.generatedText` directly in the expression;
   binding connector results through `data.inputs` refs often resolves empty. Give unfenced agent output a
   fallback parsed object instead of a hard parse failure.
10. heroAI and the `$inputs` filter: a static `prompt` string ignores declared playbook inputs. Build the
    whole prompt (instructions plus the task from `$inputs.task`) in a transform and interpolate it inside
    the prompt string (`prompt: "{ $:ref: $actions.Build_User_Prompt.result.user_prompt }"`); see
    building-turbine-ai-agents for the string rule and why instructions never go in `systemPrompt`. The
    transform result path uses the inner key name (`…result.user_prompt`), not `.text`.

## Out of scope

External POST egress, direct playbook PUTs by the model, and multi-tenant export.
