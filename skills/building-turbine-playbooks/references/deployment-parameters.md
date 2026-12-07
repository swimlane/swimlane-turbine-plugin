# Deployment parameters: ask or lift to `$inputs`, never hardcode

Contents:
- Why
- The categories
- The four legitimate sources
- One entry point for interactive and CI builds
- The self-check at the end of a build
- Toward a spec-driven builder

This file backs the "no copied constants" build rule in the skill. It names the values
that must be asked or lifted to `$inputs` at build time, the four places they may come
from, and the self-check that keeps a build script reusable.

## Why

A value hardcoded in one build gets copied verbatim into the next, because the pattern
is there to copy. Every hardcoded environment or identity value makes a builder fit one
customer: the next customer needs surgery on the builder instead of new parameters.

## The categories

| Category | Examples | Signal |
|---|---|---|
| Identity | Target mailbox, on-call user, assignee, escalation group | Names a person, mailbox or account in the customer's world |
| Endpoint | Tenant subdomain, vendor base URL, search head, bucket | Names where a request goes; changes per environment |
| Environment | Cron cadence, retention window, batch size, poll interval | Tunes how often or how much; the user will want to change it |
| Business | Severity threshold, pass criteria, priority mapping, control frequency | Encodes a policy decision the customer owns |
| Platform-neutral | JSONata operators, connector action names, HTTP verbs | Fine to hardcode |

If a value could differ at three customers without the code being wrong, it is a
deployment parameter, not a constant. Route every value in the first four categories
through one of the sources below, never as a bare string in `playbookSrc`.

## The four legitimate sources

(a) Ask the user, one question at a time, with a recommended answer. Use this for a
build-time knob with a few plausible choices where the user is the source of truth:
a target mailbox, section names, a dashboard title, a cadence.

```javascript
const params = await promptDeploymentParams({
  targetEmail: { ask: 'Which mailbox receives the test message?', example: 'test-user@example.test' },
  cronCadence: { ask: 'How often should the first flow run?', choices: ['0 9 1 * * (monthly)', '0 9 * * MON (weekly)', 'manual only'] },
});
```

(b) `$inputs` on a run trigger. Use this when the value belongs to the run, not the
build: a target that varies per test, an alert id to re-check, a case number. The
field lands on the trigger's input schema and reads back as `$inputs.<key>`.

```yaml
triggers:
  manual:
    inputSchema:
      properties:
        target_email:
          type: string
          title: Target mailbox
          description: The mailbox that receives this test
      required: [target_email]
actions:
  Config:
    type: transformation
    inputs:
      data:
        target_email: { $:ref: $inputs.target_email }
```

(c) A `Config` transform at the top of the flow. Use this for per-tenant knobs the
user will edit in the UI: a query template, a console base URL, a list of allowed
domains. Put the values on top and comment each one. `$inputs` is for per-run values
and `Config` for per-tenant ones; when both exist, `Config` holds the defaults and
`$inputs` overrides them.

(d) An asset field. Use this for credential-adjacent values: tenant subdomain, API base
URL, OAuth scope, region. The URL then lives with the credentials it authenticates
against, and switching environments is one asset edit. For a native HTTP action bound
to an HTTP asset, use the asset's `url` field. For connector assets, read the field
list from `meta.assets[<asset>].inputs` rather than guessing.

## One entry point for interactive and CI builds

Expose deployment parameters through one function that reads the environment first,
prompts only on a TTY, and otherwise fails:

```javascript
async function promptDeploymentParams(schema) {
  const out = {};
  for (const [key, def] of Object.entries(schema)) {
    const envKey = `BUILD_${key.replace(/([A-Z])/g, '_$1').toUpperCase()}`;
    if (process.env[envKey]) { out[key] = process.env[envKey]; continue; }
    if (!process.stdin.isTTY) {
      throw new Error(`missing ${envKey} (no TTY to prompt on; set it for CI)`);
    }
    out[key] = await askOne(def.ask, def);
  }
  console.log('\n[BUILD PARAMS]');
  for (const [k, v] of Object.entries(out)) console.log(`  ${k}: ${v}`);
  return out;
}
```

- Name environment variables `BUILD_<PARAM>` so the two paths never diverge.
- A CI runner without the variables gets a clean error, not a hang.
- Print the resolved values at the top of the build log, so a wrong value is caught
  before the build finishes.

## The self-check at the end of a build

Search the build source and its generated state for identities and endpoints that
leaked past the four sources:

```bash
grep -nE '@(yourcompany|example|test|acme|internal|customer)\.[a-z]{2,}|https?://[a-z0-9.-]+(:[0-9]+)?/' \
  state.json build.mjs \
  | grep -v 'annotation_html\|docstring\|// example\|# example' \
  || echo "no hardcoded identifiers in build output"
```

The second `grep` excludes documentation strings. A hit that survives it is a bug: the
next tenant would inherit that value.

The search is a backstop; the real check comes first. Before writing a value into
`playbookSrc`, ask: if this string were wrong at the next customer, would the code
still be right? If not, route it through one of the four sources.

## Toward a spec-driven builder

The direction to move in is a builder that reads a spec file naming the use case as
data, so one `build.mjs` handles any spec. The spec describes the control, the vendors
and connectors, each flow's trigger and actions, the app fields and layout, and the
dashboard. Its `params:` block lists the deployment parameters, resolved through
`promptDeploymentParams` at run time.

```yaml
control:
  id: <control-id>
  name: <control name>
params:
  targetEmail: { ask: "Which mailbox receives the test message?" }
  cronCadence: { ask: "How often should the first flow run?", default: "0 9 1 * *" }
  vendors:
    sender:   { ask: "Which platform sends the test message?" }
    verifier: { ask: "Which product verifies the resulting alert?" }
flows: [ ... ]
app: { ... }
dashboard: { ... }
```

Two vendors verifying the same control are then two spec files and one builder. Each
new build should move one step closer to this, with no new hardcoded constants.
