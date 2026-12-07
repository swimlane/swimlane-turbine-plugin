---
name: integrating-turbine-with-jsm
description: 'Connects Turbine to a customer''s Jira Service Management. Use when a "JSM transition returns 400". Not for general playbook API work (use building-turbine-playbooks).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Swimlane Turbine <-> Jira Service Management

Vendor-neutral patterns for a two-way Turbine and JSM / Jira Cloud integration: ingestion, comments, transitions,
priority, ProForma forms, attachments, identity and loop control.
It produces a design or fix that names the Jira call, the Turbine node shape, and the proof that it works.
Every id, key, host and field number is a placeholder you resolve live.

## When to use
- Ingesting from, or writing back to, a JSM / Jira Cloud instance from Turbine.
- A webhook payload is thinner than expected, or fields are null on create.
- A transition POST returns 400, a priority push does nothing, or a write-back flow echoes itself.
- The user mentions JSM, Jira Service Management, ProForma, ADF comments, issue transitions or Jira field mapping.

Not for: the general playbook or component API (use building-turbine-playbooks).

## Inputs
- Webhook subscriptions: which `webhookEvent`s the customer sends. Confirm before designing; changing them is a slow,
  customer-owned request.
- Auth: a Jira user email and API token, stored in a Turbine asset. An Agent licence on the service desk if you post
  through the Service Desk API.
- Tenant: the Turbine tenant, and whether it is production. Default: treat it as production until the user says otherwise.
- A disposable ticket the customer accepts being moved. Ask once, up front: "Can the customer name one ticket you may
  move for testing? (recommended: yes, one ticket covers every transition test)".
- Field crosswalk: which Jira fields map to which record fields, resolved live from `editmeta`,
  `?expand=transitions.fields` and the app definition.

## When to read what

| Read | When |
|---|---|
| [references/jsm-api-behavior.md](references/jsm-api-behavior.md) | Auth, webhook events and the population race, comments, transitions, priority, ProForma, attachments, identity |
| [references/write-back-loop-control.md](references/write-back-loop-control.md) | Letting analysts change Jira: mirror + intent fields, hidden playbook button, convergence gate, terminal guard, event scoping |
| [references/turbine-platform-traps.md](references/turbine-platform-traps.md) | Transform inputs, graph legality, failure edges, publishing, deploys (`meta.src`, schemas), concurrency |
| [references/proving-behavior.md](references/proving-behavior.md) | Reading runs, record and component lookups, avoiding false greens, reporting status by rung |
| building-turbine-playbooks skill | The platform half of most traps here (YAML and JSON, conditionals, runs, schemas, auth checks) |

## Process
1. **Confirm the event surface.** List the customer's webhook subscriptions. Do not design around
   `jira:issue_updated` unless they send it.
2. **Keep the credential in an asset.** Call Jira through a connector whose asset sends Basic `email:token`.
   Never read the secret into a transform or a plain field (jsm-api-behavior.md, Auth).
3. **Ingest from a full fetch, not the webhook.** Fetch `?fields=*all`. Parent links, categories, forms and attachments
   arrive late; plan the enrich path and a refresh button.
4. **Design write-back with two fields per writable value** (mirror + intent), and put only the intent field in the
   trigger (write-back-loop-control.md).
5. **Add the three loop guards:** value convergence, terminal guard, and per-leg event scoping with `previous` mapped.
6. **Before any tenant write,** snapshot with the archiving-turbine-tenants skill. Ask one question at a time:
   "Write to `<tenant name>` (`<tenant-uuid>`)? (recommended: yes, if that is the integration tenant)", then
   "Is it production? (recommended: treat it as production until you say otherwise)". Read the live `meta.src` just
   before the PUT; playbook PUTs are whole-document last-writer-wins. Run a graph preflight (fan-in, dangling edges,
   group entrypoints, description length).
7. **Before any write to the customer's Jira** (transition, comment, assignee, priority), check reversibility;
   claim transitions are often one-way. Ask: "Write `<change>` to `<ticket key>`? (recommended: yes, only if it is the
   disposable ticket)".
8. **Prove it** with the RQL job route and the run's own write-node result (proving-behavior.md). Name the rung.

Stop rule: stop and report when a step needs something customer-owned (webhook change, agent licence, permission,
crosswalk, disposable ticket), when a tenant or Jira write has not been confirmed, or when you cannot read the
evidence for a claim to the end.

## Output
- A design note or fix that names, per change: the Jira endpoint and payload, the Turbine node and edge shape,
  and the fields touched.
- Deployed changes: playbook or component ids, the snapshot location, and the read-back.
- A status line naming the rung (`built` / `wired` / `armed` / `proven` / `accepted`) and who owns the next step.

Done when a run attributed to the right record, read through the RQL job route, shows the write-node result with the
value claimed.

## Verification
- Schemas: the count from `GET /v1/schema/playbook/{id}` equals the count you PUT.
- Transitions: re-read the issue after a 204; report rejected hops separately (`hops_rejected`).
- Priority: the read-back equals the requested id; an unreadable read-back is a third state, not success.
- Runs: list jobs with `POST /v2/playbookrun/{id}/job/rql`, paged to the end (references/proving-behavior.md).
- Graph: no node has more than one inbound edge (count nested scopes; filter `else: ""`).
- Validation: no new message versus the pre-change source, not "empty list".

## Example
A write-back flow pushes status to a closed ticket on every run, all green. From write-back-loop-control.md: Jira is
terminal, so the push applies zero hops, the mirror never moves, and convergence fires again. Fix: add
`$reopenBlocked := ($lowercase($statusMirror) in $terminal and $target != "" and $not($lowercase($target) in $terminal))`
to the gate, keep priority exempt, and prove it with a record edit (a manual run carries no `previous`).

## Gotchas
- **Basic auth, not Bearer.** Bearer returns `403 Failed to parse Connect Session Auth Token`.
- **The progressive-population race:** parent links, categories, forms and attachments populate seconds to minutes
  after `issue_created`. A replay is not a proof; a sleep is a coin flip; assignment is human and no delay fixes it.
- The webhook omits `emailAddress` on user objects. Join identity off a full fetch.
- `attachment_created` has no issue. Route it to a terminal no-op.
- Transition ids are from-state-specific. Resolve live per hop, match on `to.name`, and send comment and worklog
  inside the transition POST (`timeSpent: "15m"`).
- `required: false` on a screen field does not mean optional; validators are invisible to `GET /transitions`.
- Display-name user search is dangerous. Narrow, never rank, and dedupe by `accountId`.
- One field cannot be both mirror and intent.
- Failure edges and graph legality: see [turbine-platform-traps.md](references/turbine-platform-traps.md).
- `pool` is an unvalidated string, and pools do not serialize runs.
- Delete an orchestration task before its playbook.

| Excuse | Reality |
|---|---|
| "Make the delay longer." | Assignment is a human action; no delay fixes it. |
| "The replay passed." | A replay fetches a matured issue. Only a fresh ticket proves the create path. |
| "The run is green." | `on-failure`, `on-complete`, early terminate and short job lists all stay green. |
| "The PUT returned 200." | The v2 PUT has no validation block, and an empty schema list drops every schema with a 200. |
| "Nothing is required on that screen." | Workflow validators are not exposed by `GET /transitions`. |

## Undo
- Tenant changes: snapshot first (archiving-turbine-tenants) and restore the playbook from it. Re-PUT the snapshot's
  source with its schemas carried verbatim.
- If a secret ever shows up in a run result or a field, rotate it. Fixing the flow does not clean run history.
- Jira transitions may be one-way. The assignee is reversible (PUT back to null); the status move may not be.
  Comments and worklogs posted before a failed transition stay behind.
- Orchestration tasks: delete the task before the playbook. A task orphaned by its playbook can only be `PUT disabled:true`.

## Related skills
- Before: building-turbine-playbooks (playbook and component API, deploy mechanics), archiving-turbine-tenants
  (snapshot before writes), building-turbine-connectors (a Jira connector with an asset).
- Around a substantial playbook PUT: validating-turbine-content, before and after the write.

## Learnings
- After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it, and scrub
  customer names, tenant or account IDs, Jira hosts and keys, and secrets first. Bump `metadata.version`.
