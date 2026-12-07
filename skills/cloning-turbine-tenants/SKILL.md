---
name: cloning-turbine-tenants
description: 'Clones content and records across tenants by API when .ssp import fails. Use for "recreate this app in another tenant". Not for rollback (use archiving-turbine-tenants).'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
---

# Swimlane tenant clone

Recreates Solution Builder content (apps, components, solutions, flows) and application records in another tenant by
direct API writes, instead of, or after a failure of, the native `.ssp` bundle.
Produces the recreated objects in the target tenant, an id map, a list of manual follow-ups, and a verify-by-effect result.

This skill is the procedure and the gates. The routes, link map and field mechanics live in the building-turbine-playbooks
skill's references; read the one for the step at hand rather than re-deriving.

## When to read what

| File | Read when |
|---|---|
| [references/manual-followups.md](references/manual-followups.md) | Scoping a reporting closure, or checking what a recreate does not carry (widget baked schemas, scheduled seeders). |
| building-turbine-playbooks skill: `references/native-export-import.md` | Choosing native import; the `.ssp` contract. |
| building-turbine-playbooks skill: `references/content-recreate.md` | The two id namespaces, entity link map, recreate order, routes, apps, reports and dashboards, AI agents, what is not carried, the schema-save 500 assessment. |
| building-turbine-playbooks skill: `references/sensors-webhooks.md` | Creating, updating and copying webhook and flow-event sensors. |
| building-turbine-playbooks skill: `references/record-copy.md`, `references/asset-move-between-tenants.md` | Copying records; moving assets. |

## When to use

- Migrating or recreating an app, component, solution or flow across tenants.
- Copying an app's records in creation order.
- Deciding native import against recreate.
- Unblocking a stuck content promotion.

Not for: rolling back a flow in the same tenant (use archiving-turbine-tenants), checking a bundle for broken schemas
before import (use validating-turbine-content), writing new `playbookSrc` (use building-turbine-playbooks).

## Inputs

- Source and target tenants: name and UUID of each, plus origin and account. Ask for each one in turn.
- Whether the target is production or shared. Default: assume it is, until the user says otherwise.
- Scope: solution, app, component or flow ids; or report and dashboard names for a reporting closure; whether records are in scope.
- A `Private-Token` PAT that reaches both tenants, read from gitignored `.env`.
- Which connectors and assets the target needs (from the plan).

## Decide first: native import or recreate?

| Situation | Path |
|---|---|
| Empty target, connectors installable, no uid overlap | Native `.ssp` import: transactional, least effort (building-turbine-playbooks, `native-export-import.md`). |
| Import fails (schema-save 500, 21012, opaque 50xx), uid overlap, shared component, or a connector you cannot satisfy | Recreate (this skill). |
| Field-level or partial surgery, or you need records in creation order | Recreate. |
| Export itself fails on the source (`Can't find component/playbook with id <id>` from `content/export/try`) | Clean up the source first. It has orphaned playbooks or sensors with dangling refs; recreate cannot read content that is itself the orphan. Then choose import or recreate (building-turbine-playbooks, `content-recreate.md`, "When to recreate instead of import"). |

## Process

Dependency order: every ref target exists before the referrer is rewritten.

1. **Check direction.** With the PAT, list tenants (`GET {origin}/tenant/api/accounts/{accountId}/tenants`) and read
   back both tenant names. Ask: "Copy from `<source name>` to `<target name>`? (recommended: yes, if these match the
   tenants you named)"
2. **Snapshot the target** with the archiving-turbine-tenants skill. Also take an `.ssp` `export/download` backup of the target.
3. **Plan, read-only.** Read the source closure (a source snapshot or `export/try`) and write the plan: every object in
   scope with its source id, the order from `content-recreate.md` ("Recreate order"), every cross-ref each object
   carries, the connectors and assets it needs, and the follow-ups it will leave. Show the plan to the user.
4. **Confirm gate.** Recreate and record copy have no built-in rollback. Ask one question at a time:
   - "Is `<target name>` (`<tenant-uuid>`) production or shared? (recommended: treat it as production until you say
     otherwise, and stage in an empty non-production tenant first)"
   - "Write the clone to `<target name>` now? (recommended: yes, only if it is an empty non-production tenant)"
   Do not write until the user confirms.
5. **Prerequisites in the target:** install required connectors; create or bind assets. Secrets are re-entered by a person and never echoed.
6. **Recreate** in the order from `content-recreate.md`: apps, then components leaf-first, then solution and flows, then
   reports, dashboards and workspaces. Each content step is: find an existing target object by uid, then name (and
   acronym for apps); if none, POST a shell and record the new id in the id map; then PUT the full body with every ref
   remapped through the map. Edit in place on re-runs; never delete and recreate.
7. **Sensors and triggers:** webhook sensors per `sensors-webhooks.md`; record triggers as `POST /orchestrationtask` with fresh uids.
8. **Records** (optional): copy per `record-copy.md`, in tracking-number order, then compare counts.
9. **Resolve follow-ups** ([references/manual-followups.md](references/manual-followups.md) and `content-recreate.md`,
   "What a recreate does not carry").
10. **Verify by effect:** re-read the target, run a sample, read `.../job/{jid}/error|result`. Validation alone is not proof.

Stop rule: stop and report on any unresolved id-map ref (hard-fail, the recreate equivalent of import `4012`; never
write a dangling pointer), a tenant name that does not match what the user confirmed, or a mid-run fault (clean up
orphans first, see Undo).

## Output

- Source and target (names and UUIDs) and what was in scope.
- Id map: source id to target id for each object written.
- Records: copied count against source count.
- Follow-ups with status for each (done, or left for a person).
- Verify-by-effect evidence: the sample run's job id and its result or error.

Done when every object in scope exists in the target, the id map has no unresolved refs, follow-ups are listed, and a sample run succeeded on the target.

## Verification

- Re-read the target and compare against the plan; do not trust HTTP 200.
- Every `playbookIds[]` and `referencedComponents[]` entry and each component's `playbookId` resolves on the target.
- Run a sample and read the job result or error.
- Records: compare counts and spot-check fidelity. Tracking ids match 1:1 only if the destination started empty and the copy completed.
- Asset-bound clones: verify by effect, because http-action `asset:` bindings are easy to miss.
- Cloned widget reports: the source app id no longer appears in the widget code.

## Example

Request: "Clone the threat-intel dashboards with their reports to the test tenant."

1. The tenants call shows both names; the user confirms the test target is not production.
2. Snapshot the target with archiving-turbine-tenants.
3. Plan: seed the closure from the dashboards' names and expand it ([references/manual-followups.md](references/manual-followups.md)):
   2 apps, 1 component, 2 solutions, 8 reports, 3 dashboards, 2 workspaces. The user approves.
4. Recreate in order, remapping report field ids by field key and pointing dashboard cards at the target apps' `Default` reports.
5. Re-read the target, then run the enrichment component there and read its job result.

## Gotchas

- Read back both tenant names before every write; the wrong direction writes into, or deletes from, the wrong tenant.
- Secrets never transfer. Mark cloned assets NEEDS-SECRET; never echo a credential into a lower-trust tenant.
- Reports reference fields by id, including the tracking id, which changes on app recreate. Remap by field `key`.
- `Default` reports are auto-created with the app. Remap the dashboard card's `reportId`; never recreate it.
- Only the first flow per solution is auto-created by the shell.
- Never send `meta.sharingUid` on sensor create; the server mints it.

## Undo

Recreate and record copy write to a live tenant and have no built-in rollback.

- **Before writing:** snapshot the target with archiving-turbine-tenants and take an `.ssp` `export/download` backup (Process step 2).
- **Flows changed in place:** restore `playbookSrc` from the snapshot with archiving-turbine-tenants (dry run, confirm, apply).
- **Objects the clone created:** list them from the id map (target ids only, nothing the target had before) and show
  the list to the user. Ask: "Delete these cloned objects from `<target name>`? (recommended: yes, only if the list
  matches what the clone created)". Delete in the order in `content-recreate.md` (dashboards, workspaces, reports,
  solutions, components, then apps).
- **Mid-run fault:** it can leave orphans, such as a nameless solution. Clean them up. `DELETE /app` does not cascade the workspace; delete that too.
- **Cannot be undone:** records created in the target (record create is not idempotent, and archiving-turbine-tenants
  does not restore records), asset and secret changes, connector installs, and sensors created by POST. Remove these by hand.

## Related skills

- Before: validating-turbine-content (find the broken schemas that block import); archiving-turbine-tenants (snapshot the target).
- After: triaging-turbine-runs (diagnose runs you smoke-test); building-turbine-playbooks (tenant inventory routes for live metadata and drift).
- Validate offline with validating-turbine-content before and after the write.
- Canonical references and non-negotiables: building-turbine-playbooks.

## Requirements

- A `Private-Token` PAT that can read the source and write the target, and Python 3 for the snapshot (archiving-turbine-tenants).

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review it, and scrub
  customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
