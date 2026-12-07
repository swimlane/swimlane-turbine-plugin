# Reference: Solution Builder component create contract

The three writes the Turbine UI makes when you create a component, and how to replay them by API.

**AI Agents** (`aiAgent: true`, `heroAI` entrypoint): see the **`building-turbine-ai-agents`** skill (its SKILL.md and
reference). Shell POST uses **`aiAgent: true`**; the playbook must include a **`heroAI`** action.

## URL templates

`{CORE}` and `{ORCH}` are the tenant base paths defined in building-turbine-playbooks,
`references/tenant-inventory-api.md`.

| Step | Method | Path |
|------|--------|------|
| Create shell | `POST` | `{CORE}/solution-builder/components` |
| Update metadata | `PUT` | `{CORE}/solution-builder/components/{componentId}` |
| Save playbook body | `PUT` | `{ORCH}/v2/playbook/{playbookId}` |

## Headers

- **`Accept`:** `text/json` for Core `solution-builder` routes; `application/json` for orchestration routes.
- **`Content-Type`:** `application/*+json` for Core component writes; `application/json` for the orchestration playbook `PUT`.
- **Auth:** Swimlane PAT goes in the **`<auth-header>: <pat>`** header. **`Authorization: Bearer <pat>` → 401.** Only
  use Bearer if the tenant issues a real JWT. Never commit tokens.

The browser uses cookie auth for the same calls; a programmatic replay uses the auth header.

## 1) `POST …/solution-builder/components` (shell)

Minimal body:

```json
{
  "disabled": false,
  "isMarketplace": false,
  "needUpdate": false,
  "referencedComponents": [],
  "visibleToHeroAi": false,
  "heroAiExecutionConfirmationRequired": true,
  "aiAgent": false
}
```

**200** response includes **`id`** (component key), **`playbookId`**, default **`name`**, **`version`**, **`uid`**,
audit fields. Persist **`id`** and **`playbookId`** for subsequent steps.

## 2) `PUT …/solution-builder/components/{componentId}`

Send the **full** `BuilderComponent` object returned from step 1, with:

- **`name`** set to your display name.
- **`playbookId`** unchanged from step 1.
- **`version`**: use the value returned by the server after step 1 for the first save; follow optimistic concurrency if
  the API returns a newer version on conflict.

Keep `$type` (`Core.Models.SolutionBuilder.BuilderComponent, Core`) and the audit fields exactly as the API returned
them. Do not edit audit fields.

## 3) `PUT …/v2/playbook/{playbookId}`

Body:

- **`playbookSrc`:** YAML-in-JSON string; the playbook **`name`** is `component_{componentId}_playbook` (component id
  embedded in the name).
- **`meta`:** `{ "enabled": true }`
- **`dependencies.schemas`:** one entry per schema the playbook references, each with `jsonSchema` (stringified JSON
  schema) and a `sharingUid` matching the playbook's `inputSchemaReferenceId` / `outputSchemaReferenceId` /
  `publishSchemaReferenceId`.

**Reading it back:** read the schemas with `GET …/v1/schema/playbook/{playbookId}` (returns `{"schemas":[…]}`) -
**not** `GET v2/playbook/{id}`, which **404s (PUT-only)**. A freshly POSTed shell has **`{"schemas": []}`**, so
**mint fresh UUID4 `sharingUid`s**; they only need to be **internally consistent** between the YAML
`…SchemaReferenceId` lines and `dependencies.schemas[].sharingUid` (they are not pre-registered). The server accepts and
validates the playbook on `PUT` (`validation.valid: true`).

**Component name uniqueness:** step-2 `PUT` with a name already used in the tenant → **HTTP 400 `{"ErrorCode":25007}`**.
**`DELETE …/solution-builder/components/{id}`** → 200 for cleanup.

## Verification

After writes:

- **`GET`** `{CORE}/solution-builder/components/{componentId}` → **200**, `name` and `playbookId` match.
- **`GET`** `{ORCH}/v1/playbook/{playbookId}` → **200**, and the compiled playbook contains the actions you sent.
  `GET …/v2/playbook/{playbookId}` 404s; v2 is PUT-only.

## Component outputs come from the action `publish` map

For a multi-action component (for example Resolve, Enrich, Shape):

- The **run-level `published` bag IS the component's output** to a calling playbook. It is populated by the **`publish`
  map on the producing action** (here `Shape`), not by the playbook-level `publish` (which stayed `{}`). Action
  `publish` keys must match the **`publishSchemaReferenceId`** schema properties; ref values use the same `{ "$:ref":
  "$actions.Shape.result.out.<field>" }` form as inputs. Publishing the whole block (`enrichment: {$:ref
  $actions.Shape.result.out}`) plus individual scalars both work and both land in run `published`.
- **Playbook `description` is capped at 255 UTF-8 bytes**, although the 400 says "characters" (building-turbine-playbooks, `references/playbook-yaml-json.md`).
  The **component record** description (Core `POST`/`PUT`) has no such cap - keep the long
  marketing copy on the component, a short one on the playbook.
- **Reading results: the rql job list returns size summaries, not content** - `result`/`published`/`inputs` come back as
  `{"dataSizeInBytes": N}`. Fetch the real values from dedicated endpoints: `GET
  …/v2/playbookrun/{runId}/job/{jobId}/result`, `…/job/{jobId}/published`, and run-level
  `…/v2/playbookrun/{runId}/published`. (`/job` list itself is `{meta, items:[{item:…}]}`.)
- Idempotent-by-name: `POST …/solution-builder/components/filter` to find an existing component, then `PUT` its
  `id`/`playbookId` - no `DELETE`+re-`POST` (avoids `25007`). The filter body accepts ids, intents and flags as well as
  `name`, and `name` also matches the description, so check for an exact name. `page` and `size` are query parameters
  (defaults `page=1`, `size=100`), not body fields.

## Security

Logs and request captures can contain **tokens and tenant UUIDs**. Do not paste real tokens into git; keep them in a
local `.env` (gitignored).
