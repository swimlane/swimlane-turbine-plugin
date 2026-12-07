# Turbine AI Agents: reference

Contents:
- Product model
- Pass-the-prompt execution
- Dictionary components
- Create and load flows
- API quick reference
- `$inputs` and the input schema
- Tool publish
- Prompt size and limits
- Poisoned agents
- Porting an agent to another tenant
- Open questions

Component, agent and run ids below are placeholders.

## Product model

- An AI Agent is a Solution Builder component with `aiAgent: true`. The usual graph is a
  playbook/2 whose entrypoint is a `type: heroAI` action.
- The Agents list is the flag, not the action type. An orchestrator agent can run no `heroAI`
  itself and only call child components that do. Open the graph before you call an agent
  "missing a prompt" or "missing tools".
- `isAiAgent` appears only on `POST …/solution-builder/components/filter`. Create, read and
  write use `aiAgent`. Always set `aiAgent: true` on create.
- `visibleToHeroAi` lets Hero AI chat see the component. It is separate from agent tools.
- Agent tools are component ids in the `heroAI` action's `inputs.tools`. Any component or nested
  agent can be a tool. A tool's `description` is the only thing the runtime reads to decide when
  and how to call it.
- Agents use the same intent and schema model as other components: `inputSchemaReferenceId`,
  `outputSchemaReferenceId` and `dependencies.schemas` on the playbook PUT.
- The model is chosen on the `heroAI` action with `inputs.modelId`. Copy the value from a live
  `heroAI` action on the same tenant. If that tenant's `heroAI` actions have no `modelId`, omit it
  and the tenant default applies.
- Hero AI chat, which can edit a component's playbook, is a different surface from the canvas
  agent test run. Test agents with a playbook run, not through chat.

## Pass-the-prompt execution

There is no agent harness. Turbine does not run an observe, plan, act, verify loop for you.
The playbook runs one `heroAI` action; inside it the model may answer, ask for input, or stop
early with `finishReason: Stop` while the outer run stays `active` until it times out.

| Symptom | Meaning |
|---|---|
| `heroAI` job `success` with "I am ready for input" | The model treated the turn as done; no tools, no output JSON |
| Run `active` for a long time | Orchestration is waiting on `heroAI` or a downstream step |
| `Create_Result` fails: `"text" is a required input` | A parse step expected output the model never produced |
| A small agent passes in two turns with one tool | Narrow task and explicit order; it works because the job is small |

Patterns that work:

1. Turbine owns the loop. Run record actions, connectors and component tools as normal steps,
   and use a short `heroAI` step only to classify or summarize.
2. Deterministic first. Run TI lookups and transforms before `heroAI`, and pass their results in
   as data so the model only scores or narrates.
3. Dictionary tools: one key returns one slice of rules (next section).
4. Make the parse step tolerate failure. Publish the raw `generatedText`, then parse it in a
   second transform with defaults.
5. Do not put a long "agent operating system" prompt into one `heroAI` action. That is a harness
   spec without a harness.

Shortening the prompt or the tool list does not by itself fix a spinning agent. The fixes are
architectural.

## Dictionary components

An agent has no native rules, skills or MCP. A dictionary component is how you give it durable,
structured knowledge it pulls on demand.

1. Create a normal component (`aiAgent: false`) and register it as a tool on the agent.
2. Its `description` states the purpose and lists every key the agent may request. The key list
   is the table of contents: a key the description does not list does not exist to the model.
3. Input is one string, a key from the description.
4. Processing is one JSONata map (`$lookup` on an object) holding every rule for the domain.
5. Output is the value for that key.

Keep one domain per dictionary, bind tools by id, and give your components a stable name prefix
so they do not collide with stock components (`25007`). The OTA corpus in `templates/` is the
worked example; see [ota-agent-setup.md](ota-agent-setup.md).
`templates/ota_score.jsonata` is a separate deterministic scorer, not the dictionary consumer.

## Create and load flows

Create:

1. `POST …/solution-builder/components` with a minimal shell and `aiAgent: true`
   (`visibleToHeroAi: false`, `heroAiExecutionConfirmationRequired: true`, empty
   `referencedComponents`). If the POST returns 400 naming `Description`, send a `description`.
2. The response gives `id` and `playbookId`.
3. `PUT …/solution-builder/components/{id}` with the full component and its `name`.
4. `PUT …/v2/playbook/{playbookId}` with `playbookSrc`: one `heroAI` action, the prompt, and
   the intent schema ids. Copy `maxTokens` and `modelId` from a `heroAI` action the UI created on
   the same tenant.
5. Add tools as component ids in `inputs.tools` on a later playbook PUT. `referencedComponents`
   on the component PUT syncs on save.
6. Test with `POST …/v1/playbook/{id}/run` and a body such as
   `{"data":{…},"meta":{"$turbine":{"apiCorrelationId":"…"}}}`.

Minimal `heroAI` stub:

```yaml
type: heroAI
inputs:
  prompt: <instructions with { $:ref: … } bindings>
  maxTokens: <copy from a heroAI action on this tenant>
  modelId: <copy from a heroAI action on this tenant, or omit>
```

Load: `GET …/components/{id}` returns the flags, `referencedComponents` and `playbookId`.
`POST …/v1/playbook/rql` returns the playbook/2 JSON.
`GET …/v1/schema/playbook/{id}?extendedFamily=true` returns the schema index.

## API quick reference

| Concern | Endpoint |
|---|---|
| List agents | `POST …/solution-builder/components/filter` with `{"isAiAgent":true}`; `page` and `size` are query parameters |
| Create shell | `POST …/solution-builder/components` with `"aiAgent":true` |
| Save metadata and refs | `PUT …/solution-builder/components/{id}` |
| Save flow | `PUT …/v2/playbook/{playbookId}` |
| Read flow | `POST …/v1/playbook/rql` with `in(_id,(playbookId))` |
| Schema index | `GET …/v1/schema/playbook/{id}?extendedFamily=true` |
| Draft action test | `POST …/v1/playbook/{id}/runDraftAction` |
| Full playbook test | `POST …/v1/playbook/{id}/run` |

Authenticate with a PAT in the `Private-Token` header. Use the full `run` for parity checks;
`runDraftAction` tests one action fragment.

## `$inputs` and the input schema

Only properties declared in the schema behind `inputSchemaReferenceId` survive into `$inputs`.
Everything else is dropped before any action runs, including an entrypoint `heroAI` prompt, with
no error and a `success` run. In a prompt, `{ $:ref: $inputs.<undeclared> }` renders as
`undefined`, and the agent then reports "the observable value is undefined" and makes zero tool
calls. It looks like a model or prompt problem; it is the schema.

- Fix: declare the real input contract and mint fresh `dependencies.schemas`. Do not reuse a
  stripped schema from the tenant.
- Proof without a model: an entrypoint transform that returns
  `$exists(inputs_x) ? inputs_x : "STRIPPED"` for a declared and an undeclared property shows the
  filter in one run.
- Keep every property single-typed. A union such as `"type": ["object","string"]` makes the
  configure-inputs panel render blank for the whole component, though runs still work. Pick the
  object form and do not carry flat duplicates of nested fields.
- A v2 playbook PUT that omits `dependencies` drops the schema and blanks the panel. Re-send each
  playbook's own schemas on every PUT.
- Build `playbookSrc` as a dict and serialize it to JSON (JSON is valid YAML 1.2). Hand-written
  YAML corrupted `{ $:ref: … }` inside a multiline prompt.

## Tool publish

A component tool must publish its output with `$:ref`. With `publish: { Euler_Result: "" }` the
tool's job succeeds but the agent sees an empty result in `toolCalls[].outputs`. Working form:

```yaml
publish:
  {
    Euler_Result: { $:ref: $actions.Euler_Transform.result.euler_jsonata }
  }
```

The job result still shows the value; only published fields reach the agent.

## Prompt size and limits

Token, turn and context limits for `heroAI` depend on the deployment and its model. Do not quote
numbers to a customer, and do not promise a tenant setting can raise them.

- Past the context limit, one model fails with the misleading `"Our AI service is currently busy.
  Please try again in a few seconds."`; another runs but stops following instructions
  (`toolCalls=0`, no JSON).
- A very large `playbookSrc` can make the playbook PUT return 500.
- When output is cut off, chunk the work or move it into a deterministic post-step.
- Prompt size, not tool count, is the binding constraint.
- The schema filter does not depend on size: an undeclared property is `undefined` in a short
  prompt and a long one alike.

## Poisoned agents

An agent component can enter a sticky broken state: every run fails with
`"An unexpected error occurred while executing the action"` while an identical fresh copy passes.
No configuration recipe reproduced it; it behaves like a transient platform condition that sticks
to the component whose run hit it.

- Does not clear it: re-running, re-PUTting the playbook, disable and enable, or a metadata PUT
  that keeps the same name.
- Clears it: PUT the component with a changed `name`. This re-registers the agent with Hero AI;
  the uid does not change. A later PUT with the same name does nothing.

## Porting an agent to another tenant

- Transformation actions (JSONata `data` plus `expression`, `$lookup`, `$stringJsonParse`) port
  unchanged.
- `modelId`: copy from a `heroAI` action on the target, or omit it if the target's `heroAI`
  actions have none.
- Application and field ids: confirm them on the target with `GET …/app` before you reuse a
  record action. Stock bundles often share ids, but check.
- Names: a POST or PUT whose name matches an existing component returns `25007`. Prefix your
  component names and bind tools by id. Prefer an existing stock tool over a clone with the same
  job.
- Pure-JSONata tool components port by copying the playbook and building their schemas yourself;
  do not rely on the order schemas come back in.
- Do not trust the components filter to prove a name is free; rely on unique names and handle
  `25007`.

## Open questions

- Can the filter return `isAiAgent: true` for a component whose `aiAgent` is false?
- Is `referencedComponents` required on an API create that sets `tools`, or only kept by the UI?
