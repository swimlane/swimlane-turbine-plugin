# ServiceNow work notes and queued email from a component

Use your installed connector's action schemas and your own ServiceNow instance, and check the behaviors
below on it. Resolve the vendor and credentials before wiring actions, as described in
[connector-resolution.md](connector-resolution.md).

## Append a work note

A component chain that works:

1. A transform validates the incident number, failing with `$error` unless it has the expected
   incident-number form, such as `INC0012345`.
2. `servicenow.get_all_incidents` looks up `number=<your-incident-number>` through
   `parameters.sysparm_query`, requesting `sysparm_fields: sys_id,number` and `sysparm_limit: 1`.
3. `servicenow.update_incident` takes `path_parameters.sys_id` from
   `$actions.<your-find-node>.result.json_body.result[0].sys_id` and sends the work note in a typed
   `json_body` object.

For the note value, use an object-form ref:

```json
{
  "json_body": {
    "work_notes": { "$:ref": "$inputs.Narrative" }
  }
}
```

Do not splice the note into a JSON string: raw multiline text then requires pre-escaping. The
object-form ref keeps a long multiline note intact, apart from CRLF/LF normalization.

Declare every `$inputs` key in the component input schema ([inputs-schemas.md](inputs-schemas.md)). A widget can
call the component with `executeComponent(<your-component-id>, { Ticket_Number, Narrative,
Case_Tracking_ID }, '<your-trigger-name>')`; declare whichever of these inputs your component uses. See
[inputs-schemas.md](inputs-schemas.md). `executeComponent` needs the HeroAI feature flag and leaves a run
record; a button-fired flow is the alternative (see [agnostic-chat-widget.md](agnostic-chat-widget.md)).

## Verify the journal entry, not the incident field

`work_notes` is a journal field: each PATCH appends an entry rather than overwriting prior notes. Read
the newest entry with:

```text
GET /api/now/table/sys_journal_field?sysparm_query=element_id=<your-incident-sys-id>^element=work_notes^ORDERBYDESCsys_created_on&sysparm_limit=1
```

A plain incident GET requesting `work_notes` returns `""` even immediately after a successful post.
`sysparm_display_value=true` returns a rendered journal, but adds timestamp and author headers; it is
not suitable for byte comparison with your submitted text.

REST read-back proves storage, not visual rendering. If browser verification stops at MFA or a login
page, report "rendering not visually verified" rather than treating that page as evidence.

## Image-bearing work notes

Rendering HTML images in `[code]…[/code]` requires `glide.ui.security.allow_codetag=true`, readable from
`sys_properties`. Check the property rather than assuming it is enabled. An image reference of the form
`<img src="sys_attachment.do?sys_id=<your-attachment-id>">` inside a code block renders in the activity
stream when that property is on.

ServiceNow rewrites PNG data-URI sources to stored `/<sys_id>.iix` image references. A much shorter
stored note is therefore not necessarily truncation. Inline SVG was stored unchanged; storage alone does
not establish rendering.

A component input of a few hundred KB with text and PNG data URIs can pass through `executeComponent`, a
JSONata transform and `servicenow.update_incident`; the images end up as attachments. No size limit is
documented, so test your largest expected input.

To generate a PNG from a widget's SVG, a sequence that works is `Blob` → object URL → `Image` → canvas
→ `toDataURL('image/png')`. Whether blob images load depends on the tenant's Content Security Policy;
check yours. Keep any Swimlane-side archive copy text-only so a comments field does
not fill with base64.

### Verify transformed images

Normalize both submitted `data:image/png;base64,…` sources and stored `/<sys_id>.iix` sources to the
same token, then compare the text. Check that each stored image id corresponds to a `sys_attachment` row
whose `table_sys_id` matches the journal row. Image notes cannot pass a raw byte-equality check after
the rewrite.

Image attachments were stored with `table_name=sys_journal_field` and names of the form
`inlined_journal_<journal>_<n>`. Deleting the incident or journal row did not remove those attachments;
track them separately for any explicitly authorized cleanup.

## Queue email through ServiceNow

If you choose ServiceNow as the email path, the connector action is
`servicenow.create_table_row`:

```yaml
path_parameters:
  tableName: sys_email
parameters:
  sysparm_display_value: false
  sysparm_input_display_value: false
json_body:
  type: send-ready
  content_type: text/html
  target_table: incident
  instance: <your-incident-sys-id>
  recipients: "user@example.com,another@example.com"
  subject: <your-subject>
  body: <your-HTML-body>
```

The row lands in the Outbox with state Ready, linked to the incident; `mailbox` is populated
automatically. Publish `$actions.<your-queue-node>.result.json_body.result.sys_id` so you can locate the
row later.

Read `glide.email.smtp.active` before reporting that email sending is armed. Personal developer
instances can have it set to `false`, leaving `send-ready` rows queued without sending. Never enable it
unprompted: it is instance-wide configuration controlled by the instance owner. An Outbox row proves
queuing, not delivery.

Use tables or divs with inline styles for the HTML email body. Mail clients do not render SVG or
data-URI images; keep the PNG embedding for the work note.

## Undo

Follow [the main snapshot and confirmation process](../SKILL.md) before changing the component or
writing external data. Restoring the playbook does not remove appended notes, image attachments or
queued email, and cannot recall mail already sent. Retain the incident, journal, attachment and email
row ids in the build report for any separately authorized cleanup; do not reset instance audit or
history data as part of verifying a note.
