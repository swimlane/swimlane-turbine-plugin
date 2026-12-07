# Provider-agnostic AI chat widget (no heroAI)

Contents:
- Architecture
- Component, button and `executeComponent`
- Decision: a button-fired flow
- Fields, flow shape and the traps designed around
- Proving it
- Landing the real key
- Applet vs host app
- Context picker
- Letting the model read data
- Transform blocks need `actionType`

A record widget that gives any app a chat panel, wired to a server-side harness so the provider API key
never reaches the browser: your key, your provider. Distinct from [ai-harness.md](ai-harness.md), which is
heroAI-orchestrated; this one calls providers directly from a Turbine `http` action with an
asset-injected key.

The deploy script and widget source for this build are not shipped. Build the pieces through the API with
the rest of this skill, and preview the widget locally with `tools/swimlane-lit-preview`
(previewing-turbine-widgets).

## Architecture

```
Widget -> updateRecordValue(fields) -> await triggerSave() -> triggerButton(buttonId)
                                                       |  (flow, server-side, run-recorded)
                                       Config transform -> http Call -> Normalize
                                                       |
                                     flow writes the assistant turn to the record
Widget reads the new turn from the record <-----------+
```

- The widget never holds a key and never calls a provider (no secrets in widget source: it ships with the
  app export; see [Record Widgets](https://docs.swimlane.com/turbine-user-guide/record-widgets.md)).
  It stages `{provider, model, system, messages, max_tokens, temperature}` on the record.
- The component's `http` action binds a `turbine.http_apikey` asset, which injects the auth header
  server-side. Only the completion text comes back.

## Component, button and `executeComponent`

Three things get conflated:

| | What it is | What a pass proves |
|---|---|---|
| Component test | the designer's test console or `POST /v1/playbook/{id}/run`, inputs handed straight in | the component's own graph, nothing about any caller |
| Playbook button | `triggerButton(buttonId)` fires a flow bound to the record; the flow may call a component | the flow was triggered |
| `executeComponent` | the widget invokes the component directly, with no flow between | the component ran |

- `executeComponent(componentId, inputs, triggerName?)` in `@swimlane/swimlane-element` resolves with the
  run outputs. It is not in the documented widget methods
  ([Widget Code Structure](https://docs.swimlane.com/turbine-user-guide/widget-code-structure.md) lists
  `updateRecordValue`, `addComment`, `triggerButton` and `triggerSave`), so treat it as surface that can
  change. It requires the HeroAI feature flag, runs in the logged-in analyst's session and RBAC, and does
  leave a run record.
- The tenant's import map picks the `@swimlane/swimlane-element` version; an older version has no
  `executeComponent`.
- `triggerButton(buttonId)` returns a trigger acknowledgement, not the run's outputs, which is why a chat
  reply has to come back through the record.
- The widget never authenticates: each method dispatches an `action` event and the host app performs it.
- A PAT-driven component run does not exercise the browser path. Until a click in the tenant has gone
  through, the widget is built and wired, not proven.
- A resolved promise only means the component ran. A component that ends early still resolves: assert on
  the published output, and treat "no confirmation" as its own state.
- The host matches `triggerButton` by button id, not by name. Look the id up by name in
  `contextData.application.buttons` (`[{id, name}]`) and pass the id; a name matches nothing. Hide the
  backing field and button from the main layout. Await the save before triggering: stage fields,
  `await triggerSave()`, then `triggerButton(buttonId)`. Triggering right after an unawaited save races the
  flow's read of the record.

## Decision: a button-fired flow

Prefer `updateRecordValue` plus `await triggerSave()` plus a button, so a button-fired flow owns the work.
It does not depend on the HeroAI feature flag, it uses the platform's button permissions rather than the
analyst's general orchestration rights, and the run records who clicked, the record state the model saw
(the flow reads the persisted record) and the payload sent to the provider. An AI turn sends case data to
a third-party provider and costs money, so that evidence matters.

The cost: the applet is no longer field-less. A button needs an `OrchestrationTask` on the host app and
the reply needs fields to land in, so the deliverable becomes "install these fields, this flow and this
button" per app.

How the widget sees the reply depends on the host. It has no credential for an authenticated read-back
([applications-fields-layouts.md](applications-fields-layouts.md)). Check how your tenant's widget host refreshes `this.record` after a save or a flow write,
and test the read-back on your tenant.

## Fields, flow shape and the traps designed around

Keep the full transcript on the host record, so the record is the source of truth and `localStorage` is
only a display cache.

All fields are plain text. A value-list status would need a bare string from `updateRecordValue` but a
full `ValueSelection` over Core REST; a text field has one shape for both writers.

| Field (example key) | Writer | Purpose |
|---|---|---|
| `chat-transcript` | widget appends the user line; the flow appends the assistant line | the conversation, as JSON Lines |
| `chat-request` | widget | the exact payload bound for the provider: the "what was sent" record |
| `chat-status` | widget sets `Pending`; the flow sets `Complete` or `Error` | what the widget waits on |
| `chat-turn` | widget mints; the flow echoes | correlation token; the widget accepts a reply only with its own token |
| `chat-audit` (optional) | flow only | `{ts, turn, action, status, user}` from `$event.data.currentUser` |

- Take identity for the audit line from the button event, not from the widget's `contextData.currentUser`,
  which is display-only. `readOnly:true` on these fields greys them in the form but does not stop a Core
  `PUT` (see [record-writes.md](record-writes.md)).
- JSON Lines is load-bearing: appending a turn is `old & "\n" & $string({…})`, so the flow never parses
  JSON to append. JSONata has no try/catch, and `$stringJsonParse` on one malformed line would fail every
  later turn. Serialize with `$string()`, never by hand-concatenating JSON.
- Put the one unavoidable parse (the request's `messages` array) in the component behind a declared
  `request_json` input. Called as a component node, its parse failure is catchable with the parent's
  `on-failure`, so the flow can set `Error` instead of leaving the widget waiting on `Pending`.
- A component-call node's result is wrapped: read `$actions.Call_Model.result.published.content`.
  `$actions.Call_Model.result.content` resolves to nothing, and a `data` ref that resolves to undefined
  is dropped, so the expression sees null with no error. The invoke ref is
  `$playbook.component_<base62ComponentId>_playbook`, with the component id, not the playbook id.
  See [runs-debugging.md](runs-debugging.md).
- Declare every key the widget sends, with the same casing ([inputs-schemas.md](inputs-schemas.md));
  otherwise the run is green with undefined inputs.
- Two analysts on one record share the status, turn and transcript, so simultaneous sends collide. The
  turn token makes the collision visible rather than showing one analyst the other's answer.
- Providers: OpenAI-compatible (bearer: OpenAI, Azure OpenAI, local servers, OpenRouter) and Anthropic
  (`x-api-key` plus an `anthropic-version` header). The Config transform builds the provider-specific
  URL and body (OpenAI folds `system` into `messages`; Anthropic keeps it top-level).

## Proving it

- An offline render check must be forced onto the live path: with no button and no tenant the widget takes
  its mock branch, and a green mock proves nothing. Inject a fake button, point `origin` at a local server
  so any request fails fast, make poll interval and timeout configurable, and assert the outbound
  sequence (field updates, then `triggerSave`, then `triggerButton` with the button id looked up by name), that the request field
  parses and contains the prompt and turn token, that status is the bare string `Pending`, and that a
  timeout is reported honestly.
- Lit: plain instance fields are not reactive. A handler that sets a non-reactive field (for example the
  composer text) must call `requestUpdate()`, or bindings such as a disabled Send button stay stale.
- A headless proof over REST: stage the fields, `PUT` the record, re-read to confirm, then
  `POST /orchestrationtask/{id}/execute` with the whole record. With no provider key the right outcome is
  `Error` with a well-formed assistant turn and a matching turn token; a provider 401 in the child run
  shows the request was built correctly and only the credential is missing.
- A button event's `$event.data.record` is `{id, url, values}`; the tracking value is in `values` under
  the tracking field key (see [triggers.md](triggers.md)).
- To prove a round trip by API: record the newest run id, trigger, poll for a different id and a terminal
  status, read `GET /v2/playbookrun/{id}/published`, and read `…/job/{jid}/error` for a provider error.
  A filtered run query can come back empty for runs that exist, and the run list can lag by minutes, so
  report a timeout as "not observed", never "did not fire"
  (see [runs-debugging.md](runs-debugging.md)). Do not delete and recreate a button's task because a
  query found no run.
- Show the chat fields and button on the layout only while debugging; hide them before anyone else uses
  it.

## Landing the real key

Fill the asset in the tenant UI, from a rotation component, or with a one-off API write:

- Read the secret from `.env` or the environment, never from a command-line argument (shell history and
  `ps` keep those).
- Read-modify-write the live asset per [assets-pools.md](assets-pools.md): patch only the key param, keep
  `id`, `meta` and `audit`, and strip `completionStatus` and `paramCompletion`.
- An OpenAI asset value needs the `Bearer ` prefix (the asset value is the whole header); Anthropic's
  `x-api-key` is bare.
- Never log the value. Report a short SHA-256 fingerprint and the length. A masked read-back shows only
  that masking is on; only a run shows the key works.
- Create assets with placeholders, and make the builder never overwrite a key that is already set.
- Rotation is a dot-path patch on the asset (for example `authorization.apikey_value`); the component
  reads the asset on each run, so no redeploy is needed.

## Applet vs host app

Applets are a separate object type (`/applet`, `$type: Core.Models.Applet.Applet, Core`), not returned
by `GET /app`. Create with `POST /applet`; `PUT /applet/{id}` refreshes the embedded code but not hosts
that already cloned the layout. An applet with `fields: []` and one `WidgetLayout` is valid, and the
widget source is embedded in `WidgetLayout.code`.

## Context picker

Let the user attach context into the system prompt: a record summary, populated fields, comments, related
records (reference fields) and recent playbook runs. Show attached items as removable chips above the
composer.

The browser has no credential to fetch related records or run history, so do those lookups server-side: stage the chosen items (for example reference field ids)
in the request, and let the flow read the linked records with its asset-bound `http` actions before it
calls the provider. Cap the number of records and say when the list was truncated.

## Letting the model read data

To let the model pull data mid-conversation instead of the user pre-selecting it:

1. Give the harness a tool loop in Turbine: model, tool call, resolve server-side, feed the result back,
   repeat until a final message. The key stays server-side.
2. Read-only tools on an allowlist, for example `get_record` (`GET /app/{appId}/record/{id}`),
   `search_records` (`POST /v2/record/search`, bounded `limit`; see
   [record-reads-search.md](record-reads-search.md)) and `get_playbook_runs`.
3. Safeguards as in [ai-harness.md](ai-harness.md): GET only, endpoint allowlist, size caps, and no
   mutation tools. A write tool, if you add one, goes through a deterministic writer with a draft gate.
4. Show tool calls in the widget as collapsible trace lines.

## Transform blocks need `actionType`

Every transform node's transformation block must carry `actionType: "jsonata"` (plus `next`,
`description`, `display`, `timeout` and `meta`). A bare `{title, inputs}` block fails validation with an
opaque 400 in any graph. The PUT validator can also be flaky under rapid PUTs; when bisecting, space PUTs
a few seconds apart. See [playbook-yaml-json.md](playbook-yaml-json.md).
