# Case app lessons (Classic SOC, AI SOC)

Field conventions for case apps built on Turbine schema bundles.

Contents:
- The `blank` base-case field
- No native checkbox or boolean field type
- AI SOC Case Management: writing a Case Timeline entry
- Custom and one-off fields

## The `blank` base-case field

A Classic SOC case app (CIM and similar) drives analyst show/hide through Application Workflows
as a record moves Signal, Case, Incident, Case. Those workflows need a base-case stage that is always true.
The convention is a hidden, always-empty text field named `blank`: a Stage condition
`{fieldId:<blank>, conditionType:"equals"}` tested against an empty value is always true,
so it fires the default field set before any state-specific stage.

**A Classic SOC app that uses Workflows needs this field.** Dropping it, or leaving it out of a clone,
silently breaks the default show/hide.

Application Workflows are a separate document (`GET …/workflow?applicationId={appId}`), not part of the app GET,
and a fields-and-layout clone does not copy them. For the document shape, the clone trap and editing show/hide
on an existing CIM, see the building-turbine-playbooks skill, `references/application-workflows.md`.

The `blank` convention applies to CIM and Classic SOC case apps, not to AI SOC Case Management
or VRM Vulnerability Case Management.

## No checkbox or boolean field type

There is no `CheckBoxField` or `BooleanField`. Field `$type` values you will see are `TextField`,
`List.ListField`, `ValuesListField`, `Date.DateField`, `NumericField`, `Reference.ReferenceField`,
`AttachmentField`, `UserGroupField`, `History.HistoryField`, `CommentsField` and `TrackingField`.

Model a flag as a `Core.Models.Fields.ValuesListField` with `selectionType:"single"`, `controlType:"select"`
and two values, `Yes` and `No`. Each value is a `Core.Models.Fields.ValuesList.ValuesListValues` object
with a 24-hex `id`. That is distinct from the field's own `a`-plus-4-character `id`, and from a layout node id
(also 24-hex).

`controlType:"checkbox"` exists, but it is a multi-select display of a values list, not a boolean.
When a requester asks for "a checkbox", build a single-select Yes/No field.

## AI SOC Case Management: writing a Case Timeline entry

The case `timeline` field is a `List.ListField` of strings. Each item's `value` is a JSON string
that the Case Timeline widget parses:

```json
{"timestamp":"<ISO>","playbook_name":"<source>","title":"<one line>","details":"<optional>","added_by":"<user or automation>"}
```

An item that is plain text, or JSON without `title` and `timestamp`, does not render as an event.

Append by sending the whole list back, with existing items untouched and one new item:

```json
{ "$type": "Core.Models.Record.ListItem`1[[System.String, System.Private.CoreLib]], Core", "id": "a<16 base62>", "value": "<JSON string>" }
```

Send it with `PATCH …/app/{appId}/record/{id}/values`
`{fieldReferenceType:0, patchValues:{<timelineFieldId>: [...]}}`.
If that returns 5014, fall back to a GET plus a whole-record PUT.

A free-text companion goes to the comments field with
`POST …/app/{appId}/record/{id}/{commentsFieldId}/comment {"message": "…"}` (204).

For idempotency, embed a stable marker in `details` and in the comment, and skip the write when it is
already present. Any write stamps `last-updated` and `last-updated-by`.

Before writing from automation, list the app's record triggers (`GET …/orchestrationtask`) and confirm
none watches the field you touch. Read the record back afterwards: one new entry, prior items unchanged.

## Custom and one-off fields are allowed

Turbine schema field sets are the baseline, not a ceiling. A provider- or use-case-specific custom key is
fine when a downstream consumer expects it, for example `enrichment_zscaler_ip` on a Zscaler `enrichment` item.
Scope it to the one object that needs it and do not displace the standard keys.

A strict schema validator flags custom keys as unknown. That is informational, not a failure to fix.
Prefer a documented field when one fits.
