---
name: triaging-turbine-runs
description: 'Diagnoses failed or stalled playbook runs with severity, cause and fix. Use for "why did this playbook fail" or "all playbooks stalled". Not for deeper root cause (use analyzing-turbine-root-causes).'
metadata:
  version: "2.2.0"
  pack: external
  status: experimental
---

# Playbook run triage

Deep dive on specific failing or stalled Swimlane Turbine playbooks and components: how Swimlane breaks and how to severity-tag the fix.
Produces one triage row per failure (playbook, severity, evidence, cause, fix, ticket).

## When to read what

| File | Read when |
|---|---|
| [references/ai-case-routing.md](references/ai-case-routing.md) | An automated AI SOC case stays at "Analyzing — awaiting verdict and confidence" with no failed or active run. |
| building-turbine-playbooks skill, `references/content-exchange-issues.md`, `native-export-import.md`, `content-recreate.md` | The failure is a content export or import error code. |

## When to use

- Deep dive on specific failing playbooks or components, from PlaybookRuns JSON, run ids or error text.
- Every playbook on the tenant stalls at once.
- An automated AI SOC case appears stuck, but no failed or active run explains it.

Not for: a deeper "why does this keep happening" investigation after triage (use analyzing-turbine-root-causes),
decoding a validation error on a playbook PUT (use fixing-turbine-playbook-validation).

## Inputs

- Your failure evidence: PlaybookRuns JSON, run or job ids, error text, or notes from your own ticket. If none is attached, ask: "Can you share the failing run ids or a PlaybookRuns JSON export?
  (recommended: yes, run ids are enough if I can read the tenant API)"
- Tenant and playbook or component names or ids in scope.
- A personal access token in `.env` (`BASE_URL`, `SWIMLANE_ACCESS_TOKEN`, `SWIMLANE_ACCOUNT_ID`, `SWIMLANE_TENANT_ID`;
  header `Private-Token`) if you will GET run and job documents.
- A severity rubric. Swimlane Agent Skills does not ship one; see Requirements.

## Process

1. **Group the failures.** Cluster by playbook or component and by error text. Count each cluster. Treat the JSON as evidence, not narrative.
2. **Check misconfiguration patterns first:** loops, Python misuse, payload size, assets.
3. **Severity.** Classify each cluster Critical, High or Medium with your severity rubric. If no rubric is available,
   stop here and tell the user. Ask one question: "No severity rubric is available. Continue with severity marked
   `unrated`? (recommended: yes, `unrated` with full evidence)"
4. **Map symptoms to platform limits** before blaming your playbook logic. Use the limits in Gotchas and verify any
   additional limits against the Turbine documentation for your version.
5. **Content exchange errors.** Match import or export codes against the patterns below.
6. **Stalls.** If every playbook stalls at once, list the newest runs and their statuses (step 7) to show whether runs
   start and finish. If none progress and no playbook change explains it, the cause is on the platform side: stop and
   hand the run ids and timestamps to Swimlane support. If an automated AI SOC case appears stuck with no failed or
   active run, follow [references/ai-case-routing.md](references/ai-case-routing.md).
7. **Pull the run evidence through the API.** For each run id: `GET …/v2/playbookrun/{runId}`, then `POST
   …/v2/playbookrun/{runId}/job/rql` with `{"rql":"limit(100)"}`, paging with an offset until a short page (paging rules: building-turbine-playbooks, `references/tenant-inventory-api.md`), then
   `…/job/{jid}/result` and `…/job/{jid}/error`. Details: the building-turbine-playbooks skill,
   `references/runs-debugging.md`. Your ticket notes often point at the root cause; use them to aim the reads, and cite
   the run and job documents as evidence.
8. **Connector drift.** If a cluster points at a connector, record its installed version from the tenant (`GET
   {ORCH}/v1/connector/{id}`; see the building-turbine-playbooks skill, `references/connector-actions.md`) in the row.
   See Requirements.
9. **Stop rule.** Stop when every failure cluster in scope has an output row. Stop early and report if the evidence for
   a cluster is missing; do not guess a cause.

### Known content-exchange failure patterns

- Write-ups: the building-turbine-playbooks skill, `references/native-export-import.md`,
  `references/content-exchange-issues.md`, `references/content-recreate.md`.
- The `50xx` set is non-semantic. Branch on the message `"This item already exists in this environment."`, not the integer.
- **Sensor import error `21012`:** duplicate `meta.name`, different `sharingUid`. Fix: confirm which webhook URL the
  source posts to, then rename or delete the dormant duplicate.

## Output

One row per failure cluster, as a markdown table or list:

| Field | Content |
|---|---|
| Playbook | Name and id of the playbook or component (or "engine-wide"). |
| Severity | Critical, High or Medium from the rubric; `unrated` if the rubric is unavailable. |
| Evidence | Counts, error text, run or job ids. |
| Cause | The mechanism, tied to a pattern or limit. Say "unknown" if the evidence does not show it. |
| Fix | The change to make, and who owns it (your playbook logic, configuration, or platform). |
| Ticket | Your ticket reference if you supplied one, or "none". |

Done when every cluster in scope has a row and each Cause cites evidence.

## Verification

- Each Cause points at evidence you read this turn (JSON field, run or job document, ticket comment), not ticket prose or an AI triage comment.
- Platform limits were checked before a row blames your playbook logic.
- Severity is from the rubric, or explicitly `unrated`.

## Example

From the patterns above: a solution import fails with sensor error `21012`.

| Playbook | Severity | Evidence | Cause | Fix | Ticket |
|---|---|---|---|---|---|
| Sensor import (solution bundle) | `unrated` | Import error `21012`; two sensors share `meta.name` with different `sharingUid` | A dormant duplicate sensor collides on name | Confirm which webhook URL the source posts to, then rename or delete the dormant duplicate | none |

## Gotchas

- Read the run and job documents, not the ticket prose. AI-generated triage comments are hypotheses, not evidence.
- Known platform limit: an action's output is capped at about 20 MiB.
- An AI SOC tracker can show "Analyzing" based only on case fields; it does not establish that a run started. Check
  routing-rule UUIDs against all flow triggers.
- Content exchange `50xx` codes are non-semantic; branch on the message text.

## Related skills

- Before: archiving-turbine-tenants (snapshot before any fix is written).
- After: analyzing-turbine-root-causes (deeper why); building-turbine-playbooks (apply the fix).
- Validate offline with validating-turbine-content before and after the write.

## Requirements

- A severity rubric (Critical, High, Medium with platform limits): not shipped in Swimlane Agent Skills. Use your own
  rubric, or mark Severity "unrated" and say why.
- Platform limits for timeouts, payload size and parallel branches: not shipped in Swimlane Agent Skills. Confirm limits
  in the Turbine docs (searching-turbine-docs) before citing them.
- An outdated-connector report is not shipped; at step 8 record the installed connector version only and leave upgrade risk out of scope.

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review it, and scrub
  customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
