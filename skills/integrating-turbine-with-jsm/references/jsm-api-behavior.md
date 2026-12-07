# JSM and Jira Cloud API behavior

Contents:
- Auth
- Webhook events and the population race
- Comments
- Transitions and status write-back
- Priority
- Forms (ProForma)
- Attachments
- Identity

Every id, key, host and field number below is a placeholder you resolve live.

## Auth

Jira Cloud takes Basic auth with `email:api-token`, base64-encoded. A Bearer header returns
`403 {"error": "Failed to parse Connect Session Auth Token"}`, which reads like a bad token
rather than the wrong scheme.

Store the email and API token in a Turbine asset, and call Jira through a connector whose asset sends the
credential (a Jira connector, or one you build with the building-turbine-connectors skill).
Do not read the secret into a transformation or a plain field.
Secrets live in assets or `.env`; when you move the integration to another tenant, re-enter them by hand.

A template defect spreads to every component built from it. When you fix one, check its siblings in the same turn.

## Webhook events and the population race

| `webhookEvent` | Carries | Usable for |
|---|---|---|
| `jira:issue_created` | a thin, point-in-time snapshot | the create path, but see the race below |
| `comment_created` / `comment_updated` | `issue.key` and `comment` | enrich; usually the highest-volume event |
| `attachment_created` | no `issue` object, only `attachment.self/id/filename` | nothing (see Attachments) |
| `jira:issue_updated` | changelog | only if the customer subscribes to it; many do not |

Confirm the subscription list before you design around any event. Changing a customer's webhook
subscriptions is a slow, customer-owned request. `jira:issue_created` carries a `changelog`, but it lists only
fields set at creation, never a later parent link or cascade.

Webhook user objects (`assignee`, `reporter`) omit `emailAddress`; the v3 REST GET of the same issue has it.
Run any identity join off a full fetch.

### The progressive-population race

**Parent links, cascading-select categories, form associations and attachments populate seconds to minutes
after `issue_created`.** The portal and the customer's automation rules fill them at staggered times, so a
create-path fetch can legitimately see `null`. The mapping is not broken.

- A replay is not a proof. Replaying an old `issue_created` webhook fetches a matured issue, so the test passes.
  Only a naturally arriving new issue proves the create path.
- A sleep is a coin flip. A Script `Delay` node before the full fetch is bounded by the Script action's timeout
  and taxes every create. If you add one, wire it fail-open (`on-complete` to the next node).

What works, most reliable first: a manual refresh button the analyst clicks; the enrich path, firing on a later
comment; the create-path delay, best-effort. Expect to backfill, and tell the customer.

Assignment is a human action; no delay fixes a missing owner on create.

## Comments

Two endpoints:

- `POST /rest/servicedeskapi/request/{key}/comment` with `{"body": "<plain text>", "public": true|false}`.
  `public` is first-class and the body is plain text. The credential must be an Agent on the service desk,
  or you get a 403.
- `POST /rest/api/3/issue/{key}/comment` needs ADF
  (`{type:"doc", version:1, content:[{type:"paragraph", content:[{type:"text", text:"…"}]}]}`),
  and public versus internal becomes the `sd.public.comment` property.

Prefer the Service Desk route for anything analyst-facing.

Coerce the public flag from a string. From a widget checkbox, the string `"false"` is truthy in JavaScript and
publishes an internal note to the requester. Test `($string(is_public) = "true" or is_public = true)`.

Inbound: the full issue fetch (`?fields=*all`) includes `comment`. Write the comment object as a string into a
JSON-typed text field and let the widget parse it.

Widget-side traps:

- A widget key the input schema does not declare, or declares with other casing, never reaches `$inputs`
  (building-turbine-playbooks, `references/inputs-schemas.md`). The run makes zero Jira calls and still reports
  `success`, so publish a `blocked_reason` instead of ending silently.
- A resolved `executeComponent` promise only means the component ran. Read the published output and assert the
  outcome (`posted === true`); treat "no confirmation" as its own state. It can reject with a plain object
  that has no `.message`, so fall back to `JSON.stringify` when rendering the error.

## Transitions and status write-back

Status changes go through `POST /rest/api/3/issue/{key}/transitions` with a transition `id`, never a status name.
Success is HTTP 204.

- **Transition ids are from-state-specific.** Resolve the id live for each hop and match on the destination
  (`to.name`), not the transition name. Workflows reuse names.
- Advertised transitions can be void by the time you POST: `400 {"errorMessages":["Action <id> is invalid"]}`.
  Re-read live state at each hop instead of planning the whole walk up front.
- Some transitions are self-loops (`to.name` equals the current status). They change attention, not status.
- `required: false` on a screen field does not mean optional. Workflow validators are invisible to
  `GET /transitions`. Print every screen field and send what the workflow needs.
- Same-named transitions do not share a screen. Read `?expand=transitions.fields` and gate each optional field on
  `$exists($pick.fields.<name>)`, failing open when the screen is unknown. `comment` is accepted even on
  transitions with no comment field.
- **Resolution validators are satisfied only by a comment or worklog inside the transition POST.** A comment or
  worklog posted first still leaves the transition failing (`"An agent comment is required…"`,
  `"Please log your time"`), and leaves a stray comment behind. Send `update.comment[0].add.body` (ADF) and
  `update.worklog[0].add` in the same body as `transition`.
- `update.worklog[0].add` takes `timeSpent` as a duration string (`"15m"`), not `timeSpentSeconds`.
  Clamp to `1m` minimum.
- A claim transition can set `fields.assignee` (an `accountId`) in the same POST.
- Check reversibility before testing on a live ticket. A claim transition is often one-way; the assignee can be
  reset to null, the status may not. Ask for a disposable ticket, or disclose the move.

Report a rejected hop as rejected. Give each apply node an `on-failure` route that marks the hop and re-reads
live state, and publish `hops_rejected`. Without it, one 400 kills the component with no published output, and the
caller sees only `Parser has expected a value`. If you see that from a component call, suspect an unhandled failure
inside it.

Do not drive the case status from Jira status without an explicit decision: enrich fires on every comment, so a
Jira-driven write reverts analyst triage and can reopen a closed case. Mirror Jira status into its own display
field, and say it is only as fresh as the last comment or refresh.

## Priority

`GET /rest/api/3/issue/{key}/editmeta` lists `priority` with `operations:["set"]`, so
`PUT /rest/api/3/issue/{key}` `{"fields":{"priority":{"id":"<id>"}}}` is the mechanism.
Priority stays editable on a closed issue.

- Build the outbound map from the issue's `editmeta.fields.priority.allowedValues`.
  `GET /rest/api/3/priority/search` returns priorities the project does not offer, and those 400.
- The PUT returns 204 with no body. Re-read the issue and report `applied` only when the read-back equals the
  requested id; an unreadable read-back is a third state.
- Inbound is many-to-one, so outbound picks one name per level, and each choice must round-trip to the same level.
  Assert the round trip offline from one shared ladder definition.
- Compare in level space: map the mirror name down to a level before comparing. A mirror name off the ladder
  makes convergence undecidable, so decline rather than overwrite.
- `$lookup` on a miss yields undefined, and comparisons against undefined are falsy, so a missing mapping reads as
  "converged". Collapse it to `""`.
- A valuesList field reads back as `{id, value}`; unwrap `.value` before the lookup. Writes take the bare string.
- Check every literal in a mapping against the field's live `valuesList`. A string that matches no option looks
  like a correct negative, and the run stays green. Fixing the syntax is not fixing the mapping.

## Forms (ProForma)

The issue payload holds only a form UUID, never the answers.

1. `issue.fields.customfield_<FormsField>` = `[{"id":"<uuid>"}]`, or null or absent when there is no form.
2. `GET https://api.atlassian.com/jira/forms/cloud/{cloudId}/issue/{key}/form/{uuid}` with Basic auth and the
   header `X-ExperimentalApi: opt-in`.

The "get issue" and "get form" components are chained, not duplicates. Gate the form component on the forms field
so it makes zero Jira calls when absent.

Flatten without keying on a template. `design.questions[<id>]` = `{label, type, jiraField, choices[]}` pairs with
`state.answers[<same id>]`. Answer shapes: `cd` = `{choices:["<id>"]}` (resolve choice ids to labels),
`tl` = `{text}`, `dt` = `{date,time}`, `rt` = `{adf}` (join `**.text`), `at` = `{files:[{id}]}`.
Emit `"<label>: <answer>"` under a marker block. Jira copies a rich-text answer into `description`, so it can show twice.

Wire the form fetch with `on-complete` so a forms hiccup cannot drop ingestion. On a fresh ticket the forms field is
usually still null, so fold forms in on the enrich path or the refresh button.

## Attachments

- `attachment_created` cannot be correlated to an issue: neither the attachment metadata nor the content endpoint
  names a parent. Route the bare event to a terminal no-op; never run a case lookup with an empty key.
  Those events are unrecoverable by design.
- The workaround is a customer-side Automation rule that posts `{issueKey, issueId, attachmentId, filename, ...}`.
  It has no `webhookEvent`, so normalize on body shape.
- The reliable path is issue-first: read `issue.fields.attachment[].id` and download each from the content endpoint.
- `GET /rest/api/3/attachment/content/{id}` with `Accept: application/json` on a binary file returns
  `result.body = [{"file":"urn:swimlane:playbook-run-file:<uuid>","file_name":"<name>"}]`. A `recordAction` upsert
  with `appendValues: {"<attachment-field>": <that array>}` promotes it to a record attachment.
  - A text content type comes back as a raw string, which the attachment field rejects
    (`AttachmentFieldFormatError`). Skip non-file responses.
  - `Accept: application/octet-stream` returns 406.
  - Attachment values are blob references; a `patchValues` of base64 text does not create an attachment.
- Dedupe on the Jira attachment id, never the filename. Keep a list field of pulled ids and append the id in the
  same upsert as the file.
- Append-only beats clear-and-refill: a pre-clear wipes real files when every download fails.
  Make each pull fail-open inside the loop.
- Record reads omit empty fields. A missing attachment field means empty, not unreadable.

## Identity

| Direction | Mechanism | Determinism |
|---|---|---|
| Jira to Swimlane | write `assignee.emailAddress` into the owner field; the platform resolves a bare email | exact |
| Swimlane to Jira | the record holds a display name; search `GET /rest/api/3/user/search?query=` | fuzzy |

- **Display-name search is dangerous.** A common name can return many candidates, and a query can match inside an
  email domain. Assigning the wrong person in the customer's Jira is not cosmetic.
- Narrow, never rank: a trusted email; exactly one display-name hit; filter to the primary domain; drop admin or
  retired accounts. Ambiguity loses; there is no first-hit fallback. Log which rule fired.
- `/user/search` can return the same `accountId` twice. Dedupe by `accountId` before counting.
- The cheap exact fix: every inbound `assignee` carries `accountId`, `emailAddress` and `displayName`. Mirror the
  `accountId` onto the record, so outbound on that ticket needs no search. A persisted, customer-editable map built
  from those triples supplements the search.
- Writing a bare email into a user-group field works only for a Swimlane user. Otherwise
  `SingleUserGroupFieldFormatError` fails the whole record write. Put the owner write in its own fail-open
  `recordAction`. Jira agents with no Swimlane account are a provisioning question, not an integration defect.
