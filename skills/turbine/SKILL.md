---
name: turbine
description: 'Routes Swimlane Turbine work to the right skill in Swimlane Agent Skills. Use for "which Turbine skill" or "what can these skills do", or when no other skill fits. Not for doing the task itself.'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Turbine router

Picks the one skill in Swimlane Agent Skills that fits a Swimlane Turbine request, then hands off to it. It also gives the order skills run in for a full build.

## When to use

- The request is about Swimlane Turbine (playbooks, connectors, JSONata, tenants, dashboards, validation) and no skill was picked.
- The user asks which skill to use, or what Swimlane Agent Skills can do.
- Not for: doing the work. Load the chosen skill and follow it.

## Inputs

- The user's request. Nothing else.

## Process

1. Match the request to one row in the routing table by intent:
   - Building or changing something: the build row for that object.
   - A run failed or stalled: `triaging-turbine-runs`. The same failure keeps coming back: `analyzing-turbine-root-causes`.
   - A write was rejected with a validation error: `fixing-turbine-playbook-validation`.
   - Checking something before or after a write: `validating-turbine-content`.
2. If two rows still fit, ask one question with a recommended answer, for example: "Is this about building the playbook or about why its runs fail? (recommended: why runs fail)".
3. Name the chosen skill and why in one line, then load it and follow it. Stop here.

## Routing table

| Task | Skill |
| --- | --- |
| Build, deploy or change playbooks, components and assets via API | `building-turbine-playbooks` |
| Worked example: Microsoft Graph Security alerts_v2 into AI SOC cases | `building-turbine-playbooks` |
| Decode playbook validation errors into the fix | `fixing-turbine-playbook-validation` |
| Create a Solution Builder component via API | `creating-turbine-components` |
| Turbine AI Agent components (heroAI, agent tools) | `building-turbine-ai-agents` |
| Map data to Turbine schema (TEDS) | `mapping-turbine-schema` |
| Turbine and standard JSONata (`$arrayPluckBy`, `$:ref`, `$inputs`, portable expressions) | `writing-turbine-jsonata` |
| Extract JSONata from a playbook YAML export | `extracting-turbine-playbook-jsonata` |
| Write connector YAML (connector.yaml, assets, actions) | `building-turbine-connectors` |
| Build, sign, validate and push connectors with tsdk | `publishing-turbine-connectors` |
| Validate content before and after a write | `validating-turbine-content` |
| Triage failed or stalled runs | `triaging-turbine-runs` |
| Find the root cause of a recurring failure | `analyzing-turbine-root-causes` |
| Snapshot, back up or restore a tenant or flow | `archiving-turbine-tenants` |
| Clone content and records when .ssp import is blocked | `cloning-turbine-tenants` |
| Canvas annotations and TinyMCE rich-text HTML | `annotating-turbine-canvases` |
| Dashboard requests to Turbine dashboard and chart primitives | `designing-turbine-dashboards` |
| Local Lit widget preview | `previewing-turbine-widgets` |
| Official Turbine docs | `searching-turbine-docs` |
| Jira Service Management with Turbine | `integrating-turbine-with-jsm` |
| Set the User-Agent on Swimlane API requests the agent sends | `setting-turbine-user-agent` |

## Build order

1. Protect: snapshot the tenant with `archiving-turbine-tenants` and confirm the tenant before the first write, so step 4 has a snapshot to restore.
2. Design and build: `building-turbine-playbooks` (with `writing-turbine-jsonata`, `mapping-turbine-schema`, `building-turbine-connectors` as needed).
3. Validate: `validating-turbine-content` before and after the write; fix rejected writes with `fixing-turbine-playbook-validation`.
4. Roll back if needed: restore from the snapshot with `archiving-turbine-tenants`.
5. Operate: `triaging-turbine-runs`, then `analyzing-turbine-root-causes` for recurring failures.

## Output

- One line: the chosen skill and the reason. Then that skill's own output.
- Done when the chosen skill is loaded, or the user has answered the one question.

## Verification

- The named skill exists in `.agents/skills/`. If it does not, say so and pick the closest row.

## Example

- Request: "My phishing playbook stopped firing overnight." Router: "Using `triaging-turbine-runs`: this is about failed runs, not building." Then it follows that skill.

## Gotchas

- Generic requests (writing a prompt, running evals, anything not about Turbine) are not for Swimlane Agent Skills.
- Requests that also mention CrowdStrike or Elastic: route only the Turbine part here.

## Related skills

- After: whichever skill the table names.

## Learnings

- When a request was routed wrong, add the case to `evals/evals.json` as a new should-trigger or should-not-trigger row, fix the table, and bump `metadata.version`.
