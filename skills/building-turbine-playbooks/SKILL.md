---
name: building-turbine-playbooks
description: 'Builds and debugs Turbine playbooks and components via API. Use for "build a playbook", "PUT playbookSrc" or "run is green, field blank". Not for AI agents (use building-turbine-ai-agents).'
metadata:
  version: "2.1.1"
  pack: external
  status: stable
---

# Turbine playbooks by API

Builds, changes and debugs Turbine components, flows, solutions, assets, connectors, triggers and records through the Core and Orchestration APIs.
It produces a deployed, validated and run-verified build plus a short report. This file is the index; detail lives in `references/`.

## When to use

- Creating or editing a component, solution or flow by API (`playbookSrc`, `v2/playbook`, `solution-builder/components`).
- Assets and pools, connectors and their actions, triggers and sensors, record reads and writes, apps and dashboards.
- Running a playbook and debugging runs, jobs, conditionals and loops; `.ssp` export and import; recreating content across tenants.

Not for: heroAI agent components (use building-turbine-ai-agents); triaging failed runs from PlaybookRuns JSON (use triaging-turbine-runs); cloning a whole tenant (use cloning-turbine-tenants).

## Inputs

Collect these before the first write. Ask one question at a time, each with a recommended answer.

- Tenant base URL, account and tenant ids, and a personal access token: all from `.env`, sent as `Private-Token`. See [auth-and-environment-checks.md](references/auth-and-environment-checks.md).
- Whether the tenant is production. Ask every time; treat it as production until the user says otherwise.
- The requested steps with owner and expected wait, the vendor for each vendor-agnostic step, and every deployment parameter (people, mailboxes, hosts, schedules, thresholds).

## Process

1. **Prove auth** with `GET {CORE}/app` (200). On 401 or 500, stop and ask whether the ids in `.env` match the token.
2. **Snapshot, then confirm the target** (your own snapshot tooling). Ask: "Write to `<host>`, tenant `<name>` (`<uuid>`)? (recommended: yes, if it is the tenant you just snapshotted)", then the production question. Wait for an explicit yes.
3. **Decompose** into one flow per trigger segment and ask one question before writing `playbookSrc` ([flow-decomposition.md](references/flow-decomposition.md)).
4. **Resolve the vendor, then search before you build** ([connector-resolution.md](references/connector-resolution.md)).
5. **Lift every deployment parameter** to an ask, `$inputs`, a `Config` transform or an asset ([deployment-parameters.md](references/deployment-parameters.md)).
6. **Design to the action meter** ([action-economy.md](references/action-economy.md)).
7. **Validate each JSONata expression on its own** for `n=1` and `n>1` ([jsonata-in-playbooks.md](references/jsonata-in-playbooks.md)).
8. **Create once, then edit in place**, running validating-turbine-content on each payload before the PUT ([component-lifecycle.md](references/component-lifecycle.md)).
9. **Offer the optional conventions**: canvas notes (annotating-turbine-canvases) and, for a new dashboard, sample records only with the user's yes and never in production ([sample-records-seeding.md](references/sample-records-seeding.md)).
10. **Run it and verify by effect**: read the job result and `…/job/{jid}/error`, test both sides of every conditional, and check `failedCount` on Bulk writes ([runs-debugging.md](references/runs-debugging.md)).
11. **GET it back and validate the copy** with validating-turbine-content; it must match what you sent.
12. **Report** (see Output).

Stop and report when auth fails, the tenant is not confirmed, a vendor or parameter question is open, a Performance Application review is missing ([big-data-native-action.md](references/big-data-native-action.md)), or a check fails twice with the same evidence.

## Rules

Full text: [non-negotiables.md](references/non-negotiables.md).

1. Validate every JSONata expression on its own and assert the value before deploy.
2. Edit in place; never delete and recreate. `25007` means update the existing item.
3. Verify by effect and job result, not `validation.valid`.
4. Test both sides of every conditional and force every `on-failure`; prefer hard-fail.
5. Document every Component Input and Output; wire outputs through `publish:`.
6. `Private-Token` from `.env`; one read before the first write.
7. Parallelize independent resources; serialize edits to the same id.
8. Native actions and JSONata first; Python only in the two allowed cases.
9. Design to the action meter: it counts executions, not nodes.
10. Resolve the vendor first (ask), then search before you build.
11. One flow per trigger, one trigger per bounded wait.
12. No copied constants: ask for or lift every environment, identity or business value.
13. Validate with validating-turbine-content before and after every write; prove it with a run.
14. Snapshot first, then confirm the tenant and production status.

## When to read what

| Topic | Read |
|---|---|
| Auth, `.env`, tenant discovery; OAuth2 asset failures | [auth-and-environment-checks.md](references/auth-and-environment-checks.md), [diagnosing-oauth2-assets.md](references/diagnosing-oauth2-assets.md) |
| Finding what exists in a tenant; paging idioms | [tenant-inventory-api.md](references/tenant-inventory-api.md) |
| Components: create, find, edit, run, roll back; PUT shapes | [component-lifecycle.md](references/component-lifecycle.md), [playbook-put-shapes.md](references/playbook-put-shapes.md) |
| `playbookSrc` YAML versus compiled JSON, `$:ref` | [playbook-yaml-json.md](references/playbook-yaml-json.md) |
| Flows and solutions, `POST /v2/playbook`, emit, `Config` | [flows-solutions.md](references/flows-solutions.md) |
| Inputs, Outputs, `$inputs` filtering, schemas | [inputs-schemas.md](references/inputs-schemas.md) |
| JSONata in playbooks (validation, arrays, null guards: writing-turbine-jsonata) | [jsonata-in-playbooks.md](references/jsonata-in-playbooks.md) |
| Conditionals, NOOP, failure design; graph lint | [conditionals-failures.md](references/conditionals-failures.md), [playbook-graph-merge-pitfalls.md](references/playbook-graph-merge-pitfalls.md) |
| Runs, jobs, RQL paging, child runs | [runs-debugging.md](references/runs-debugging.md) |
| Splitting a use case; deployment parameters; action meter | [flow-decomposition.md](references/flow-decomposition.md), [deployment-parameters.md](references/deployment-parameters.md), [action-economy.md](references/action-economy.md) |
| Connectors: resolve, install, audit; actions and polling | [connector-resolution.md](references/connector-resolution.md), [connector-actions.md](references/connector-actions.md) |
| Triggers; sensors and webhooks; messaging buttons | [triggers.md](references/triggers.md), [sensors-webhooks.md](references/sensors-webhooks.md), [messaging-buttons.md](references/messaging-buttons.md) |
| Assets and pools; moving assets between tenants | [assets-pools.md](references/assets-pools.md), [asset-move-between-tenants.md](references/asset-move-between-tenants.md) |
| Applications, fields, layouts; Application Workflows | [applications-fields-layouts.md](references/applications-fields-layouts.md), [application-workflows.md](references/application-workflows.md) |
| Record writes; reads and search; comments and users; copies | [record-writes.md](references/record-writes.md), [record-reads-search.md](references/record-reads-search.md), [record-comments-users.md](references/record-comments-users.md), [record-copy.md](references/record-copy.md) |
| Dashboards and reports; optional sample records | [dashboards-reports.md](references/dashboards-reports.md), [sample-records-seeding.md](references/sample-records-seeding.md) |
| Big Data (`batchScript`) and Bulk record actions | [big-data-native-action.md](references/big-data-native-action.md) |
| `.ssp` export and import; known content-exchange issues; repairs | [native-export-import.md](references/native-export-import.md), [content-exchange-issues.md](references/content-exchange-issues.md), [consistency-repairs.md](references/consistency-repairs.md) |
| Recreating content across tenants by id map | [content-recreate.md](references/content-recreate.md) |
| Patterns: threaded messaging, AI chat widget, AI harness, ServiceNow notes | [threaded-messaging.md](references/threaded-messaging.md), [agnostic-chat-widget.md](references/agnostic-chat-widget.md), [ai-harness.md](references/ai-harness.md), [servicenow-notes-email.md](references/servicenow-notes-email.md) |
| Worked example: Microsoft Graph alerts_v2 into AI SOC cases | [example-ai-soc-graph-alerts.md](references/example-ai-soc-graph-alerts.md) |

## Output

A short report: tenant and production status, snapshot path; each item created or changed (type, name, id, version); where each deployment parameter lives; evidence (run id, job results, branches tested, Bulk counts); validating-turbine-content results on the payload and the GET-back copy; open follow-ups such as connectors to install or secrets to re-enter.
Done when every row has evidence, the GET-back matches what you sent, and a real run shows the expected effect.

## Verification

- The auth read returned 200, and the user confirmed the tenant and production status after a snapshot.
- Each JSONata expression has a recorded assertion for `n=1` and `n>1`.
- The run shows the expected effect (record, message, asset), not only `success`; every `on-failure` path was forced once.
- The grep self-check in [deployment-parameters.md](references/deployment-parameters.md) finds no hard-coded identifiers.
- validating-turbine-content ran on the payload and on the GET-back copy with no blocking findings.

## Example

"Ingest Microsoft Graph security alerts into AI SOC cases on a schedule": [example-ai-soc-graph-alerts.md](references/example-ai-soc-graph-alerts.md) walks the decomposition, the asset, a watermark poll that skips resolved alerts, the upsert keyed on the alert id, validation and the by-effect check.

## Gotchas

- `validation.valid: true` only means it saved. A transform whose keys all resolve to `undefined` returns `{}` and the run still reports `success`.
- `$inputs` keeps only the keys the input schema declares ([inputs-schemas.md](references/inputs-schemas.md)).
- `Private-Token`, not `Authorization: Bearer`. `v2/playbook` is PUT-only; GET on it returns 404.
- Python and Transformation actions do not run on remote agents.
- On an unauthenticated sensor, parse a string payload with `$stringJsonParse`, never `$eval`, which would run posted text as JSONata.
- Native import is all-or-nothing: one pre-existing uid rolls back the whole bundle.
- The run list lags by minutes; never conclude "it never fired" from a run count.
- RQL pages are short by default and capped; page to the end ([tenant-inventory-api.md](references/tenant-inventory-api.md)).

## Undo

- Restore a flow-backed item's `playbookSrc` from the snapshot with your snapshot tool's restore command (dry run first). Because builds edit in place, an earlier `playbookSrc` can be PUT back to the same id.
- Not undone by a playbook restore: apps, records, connectors, widgets, messages already sent and writes to external systems. Delete sample records explicitly.
- Deleting a flow can cascade; see [flows-solutions.md](references/flows-solutions.md).

## Related skills

- Before: your own snapshot tooling (snapshot), searching-turbine-docs (vendor and platform docs).
- Alongside: creating-turbine-components, fixing-turbine-playbook-validation, writing-turbine-jsonata, mapping-turbine-schema, annotating-turbine-canvases, building-turbine-connectors, publishing-turbine-connectors, designing-turbine-dashboards.
- After: validating-turbine-content (GET-back copy), triaging-turbine-runs (failed runs).

## Requirements

- Big Data and Bulk record actions need feature enablement through Swimlane Support and are not available on Turbine On-Prem. Without them, stop at step 6.
- The recreate, asset-move and record-copy CLIs mentioned in the references are not shipped; follow the API patterns in [content-recreate.md](references/content-recreate.md), [asset-move-between-tenants.md](references/asset-move-between-tenants.md) and [record-copy.md](references/record-copy.md).

## Learnings

After a verified fix, add the lesson to Gotchas or the right reference; have a person review it; scrub customer names, tenant or account ids and secrets first. Bump `metadata.version`.
