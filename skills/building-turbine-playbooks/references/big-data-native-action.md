# Big Data native action and Bulk record actions

Use Big Data (`type: batchScript`) for PySpark batch processing of file attachments,
then feed the output file to a Bulk record action on an existing, reviewed Performance
Application. Both features need enablement through Swimlane Support and are not
available on Turbine On-Prem. Check the runtime details below on your own tenant.

## Stop before creating or modifying a Performance Application

Before creating or modifying a Performance Application, get the user's confirmation
that Swimlane engineering has reviewed the proposed use and change. Never create or
modify a Performance Application in production.

That covers app creation or import, field additions, removals and type changes,
changes to searchable or unique fields, and whole-app PUTs for layouts or buttons. A
successful PUT does not show that a change is supported or safe. This reference gives
no workaround for creating or modifying one.

Reading or searching an existing app, and Bulk-writing records into an existing,
reviewed app, are not app-document changes. The worked pattern below writes records
only.

## Choose Big Data, not a per-row Script loop

Big Data is a separate native action, not a mode of the Script (`type: python`) node.
Use it for file-sized filter, join, count or reshape work whose output is a file for a
Bulk record action. One execution replaces N per-row Script executions. Small payloads
still belong in native actions and JSONata.

## Compiled node shapes

Copy per-block schemas from a GUI-authored flow in your tenant; do not guess their sharing UIDs.

```yaml
bigData_x:
  type: batchScript
  inputs:
    code: "<your-PySpark-source>"
    inputs:
      attachment_x: { $:ref: "<expression resolving to one attachment object>" }
  inputSchemaReferenceId: <your-input-schema-sharing-uid>
  publish: {}
createRecord_x:
  type: bulkRecordAction
  inputs:
    applicationId: <your-reviewed-perf-app-id>
    applicationName: ""
    bulkRecordActionType: create
    fileFormat: csv
    file: { $:ref: "$actions.bigData_x.result.output_file" }
    fields: { text: "$input.text" }
  inputSchemaReferenceId: <your-create-fields-schema-sharing-uid>
```

The Big Data input property's schema is an attachment object:

```json
{
  "type": "object",
  "contentDisposition": "attachment",
  "properties": {
    "file": { "type": "string", "format": "binary" },
    "file_name": { "type": "string" }
  }
}
```

- Bulk Create accepts a file source. Search uses `type: recordAction`,
  `recordActionType: search`; Search has no Bulk mode.
- `fields` values are per-row template strings such as `"$input.text"`, not `$:ref`
  expressions. The GUI pre-fills `$input.<field-key>` mappings; emit matching CSV
  headers. If a hyphenated column makes the template ambiguous, rename it in PySpark
  and map the new name.
- Big Data has no Promote Outputs option. Read outputs from
  `$actions.<your-big-data-node>.result.<output-key>`, not a `published` path.
- A playbook PUT keeps both node types and the canvas layout when you change only the
  intended input properties and carry both per-block schemas, stringified, in
  `dependencies.schemas`. Validate and GET back as usual.

## Attachment and script runtime contract

| Surface | Value |
|---|---|
| Classic-app record event input, `$event.data.record.values.<attachment-field>[0]` | `{"file":"urn:swimlane:record-attachment:<uuid>","file_name":"input.csv"}` |
| `action_inputs["attachment_x"]` inside PySpark | An `InputAttachment` object, not a dict; it has `ensure_local_path()` |
| `helpers.csv.read(action_inputs["attachment_x"])` | Spark DataFrame with headers preserved |
| `helpers.csv.write(df, "/tmp/out.csv")` assigned to `action_outputs["output_file"]` | `{"file":"urn:swimlane:playbook-run-file:<uuid>","file_name":"out.csv"}` |
| Job result endpoint | The whole `action_outputs` map, including counts and nested values |
| User-code exception | Job failure with `{message, type, traceback}` from `…/job/{jid}/error` |

Available globals include `action_inputs`, `action_outputs`, `action_error`, `spark`,
`output_attachment` and `helpers.csv|json.read/write`. Setting
`action_error["message"]` fails the action. `helpers.csv|json.load` uses pandas and
suits small files only. There is no Test tab; test with a playbook run.

Do not reject the attachment with an `isinstance(value, dict)` check; the runtime
replaces the input object before your script runs. Guard for absent or empty input and
pass a valid value to the helper. For hyphenated Spark headers, use backticks, for
example ``F.col("`source-column`")``.

The bootstrap resolves attachment inputs before your code runs, so a malformed value
fails in input resolution (for example a `TypeError` with no `<batch_script>` frame)
where your guard cannot catch it. Inspect the resolved job input and its `$:ref` first.

## Supply the file from a classic app

Do not feed Big Data from a search on a Performance Application. Its search and record
reads return attachment fields as the literal string
`["Core.Models.Record.Attachment"]`, not a file object, even for files attached in the
UI. The search envelope also reports `pageNumber: 0` where a classic search reports 1.

Use a record trigger on a classic (non-Performance) app as the source:

```text
$event.data.record.values.<your-attachment-field-key>[0]
```

A playbook button on the classic app supplies the attachment the same way. A headless
button execution (`POST {CORE}/orchestrationtask/<your-task-id>/execute` with the full
record GET document) works too. Clicking a button does not save the record, so it does
not also fire the record trigger.

A blank trigger manifest does not rule out a button. A button is a Core
`OrchestrationTask` with `triggers: []` plus an `OrchestrationTaskLayout` on the app.
Read `GET {CORE}/orchestrationtask` and filter by `playbookId` before concluding
`$event` is empty. A manual `/run` does not supply a clicked record.

Re-pointing a flow does not remove its old button. To remove a classic-app button,
first remove its layout element using a fresh whole-app document, then delete the
task; the reverse order leaves a dangling form reference. The same layout edit on a
Performance Application is an app modification and falls under the stop gate above.

## Bulk success requires count assertions

Bulk Create can drop rows while both the job and the run report `success`. For
example:

```json
{
  "status": "partialSuccess",
  "processedCount": 400,
  "successCount": 357,
  "failedCount": 43,
  "skippedCount": 0,
  "upsertedCount": 0,
  "updatedCount": 0,
  "trackingIdRange": "3-402"
}
```

The successful job's `…/job/{jid}/error` also contained:

```json
{
  "failedFile": {
    "file": "urn:swimlane:playbook-run-file:<uuid>",
    "file_name": "<your-failed-rows-file>.csv"
  }
}
```

Assert `failedCount == 0`, or an explicitly expected count, before reporting success.
When every row fails, the result is `status: "failed"` and the job and run fail. A
green run distinguishes neither complete nor partial success.

A unique business key rejects duplicate rows one by one. Check
`GET {CORE}/app/<your-app-id>` for `businessKey` and `fields[].unique`. In the example
above, 400 rows with 357 distinct values created 357 records and failed 43, and a
rerun failed every row. Use `dropDuplicates([<your-key-column>])` when repeats are
expected, or use Update/Create bulk when reruns must converge.

Big Data plus Bulk Create can take a minute or more for a few hundred rows while the
run stays `active`. Poll rather than declaring it hung.

## Worked pattern: CSV column to records

Preconditions: feature enablement is confirmed, and the destination Performance
Application already exists and has been reviewed with Swimlane engineering. Do not
change its app document.

1. A classic-app record trigger supplies the CSV attachment.
2. Big Data reads it, projects the source column to a target column, drops blanks,
   and writes one output file with `coalesce(1)` and `helpers.csv.write`.
3. Bulk Create reads that file and maps `fields: {text: "$input.text"}` to the
   destination field.
4. The script records outputs such as `row_count`, `source_rows`, `skipped_blank` and
   `source_file` in `action_outputs` for inspection.
5. Compare `row_count` with an offline count of the CSV. For a unique target field,
   compare Bulk `successCount` with the expected distinct count. Assert the failed-row
   count and the destination count change through Core `POST /search` scoped to the
   app.

### Create the classic source record by API

This writes a record and fires the record trigger, so get the user's explicit yes and
never do it in production. Upload with
`POST {CORE}/attachment/<your-classic-app-id>/<your-field-id>` using multipart `file`.
When creating the source record, use the stored attachment shape:

```json
[
  {
    "$type": "Core.Models.Record.Attachment, Core",
    "fileId": "<your-file-id>",
    "filename": "input.csv",
    "uploadDate": "<ISO-8601 timestamp with Z>"
  }
]
```

Do not pass the upload response through verbatim: its extra `size` field and a
timestamp without `Z` can produce a blank 500, which consumes a tracking number but
creates no record. A successful create fires the record trigger, so check the enabled
downstream effects first.

## Undo and evidence

Snapshot before changing the flow or the classic source app, following
[the main process](../SKILL.md). Restore the prior playbook source in place if needed.
A playbook restore does not undo Bulk-created records; reconcile the records actually
created before purging them. Report the Bulk result, the failed-file reference and the
target count change, including any partial success.
