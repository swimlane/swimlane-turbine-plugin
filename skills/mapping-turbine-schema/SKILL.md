---
name: mapping-turbine-schema
description: 'Maps and validates data against Turbine schema (TEDS). Use for "TEDS" or "Turbine schema". Not for JSONata syntax (use writing-turbine-jsonata).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Turbine schema (TEDS): Classic SOC, AI SOC, VRM

Maps source data to the right Turbine schema bundle and checks payloads against its exact field names.
It produces a field mapping (source key to Turbine key) or a payload that uses the bundle's wire-format keys, with the raw source kept.

TEDS was the former name for Turbine extensible data schema; product docs now say "Turbine schema". The three bundles
are different field sets for different solutions. Do not assume one alert shape fits all.

## When to use

- Normalizing SIEM, XDR, email or vulnerability-scanner data into Turbine objects.
- Writing JSONata or playbooks that must populate `alert`, `email`, `observable`, `vulnerability_finding` and similar objects.
- Choosing between Classic SOC and AI SOC alert or email shapes (AI SOC adds fields).
- VRM: findings, assets, remediation items, ITSM ticket interfaces.
- Case app field conventions: the `blank` base-case field, Yes/No flags, Case Timeline entries.

Not for: JSONata syntax and Turbine helper functions (use writing-turbine-jsonata); building the flow that carries the payload (use building-turbine-playbooks).

## Inputs

- The solution bundle: Classic SOC, AI SOC or VRM. If the user names "AI SOC", use AI SOC plus Classic for shared
  sub-objects. Otherwise ask: "Which bundle, Classic SOC, AI SOC or VRM? (recommended: the one the "Choosing a bundle"
  table picks for this source)".
- A sample of the source data (vendor JSON).
- The consumer contract: the app, connector or component that reads the payload.
- For record writes: tenant, app id, field ids, and whether the tenant is production.

## Process

1. Identify the solution bundle (Classic SOC, AI SOC or VRM). Use the "Choosing a bundle" table in
   [teds-schema-reference.md](references/turbine/teds-schema-reference.md).
2. Open that bundle's field tables on docs.swimlane.com (links in the reference). To read a page as text, append `.md` to its URL.
3. For AI SOC, check whether a shared sub-object (observable, enrichment, file, and others) is defined in the Classic
   SOC reference. The AI SOC page defers to Classic for many common types.
4. Map each source field to the exact `lowercase_with_underscores` key. Keep `raw_alert`, `raw_email` or the scanner raw
   JSON where the schema marks it required or recommended.
5. Add a custom key only when a downstream consumer expects it, scoped to the one object that needs it.
6. For JSONata that uses Turbine helpers, pair with the writing-turbine-jsonata skill.
7. Before writing to a live record (for example a Case Timeline entry), snapshot with the archiving-turbine-tenants
   skill, then ask, one at a time: "Write to tenant `<name>` (`<uuid>`)? (recommended: yes, if it is the tenant you just
   snapshotted)", then "Is this tenant production? (recommended: treat it as production until you say otherwise)". Stop
   until you get an explicit yes to the first.

Stop rule: when the bundle is unclear, stop and ask the bundle question from Inputs. When a required field has no source
value and no documented default, stop and ask: "Mark `<field>` as missing in the mapping? (recommended: yes)".

## When to read what

| Need | Read |
|---|---|
| Docs page links, naming rules, object lists per bundle, bundle differences | [teds-schema-reference.md](references/turbine/teds-schema-reference.md) |
| `blank` field, Yes/No flag fields, Case Timeline write, custom keys | [case-app-lessons.md](references/case-app-lessons.md) |
| Application Workflows show/hide and editing an existing CIM | building-turbine-playbooks skill, `references/application-workflows.md` |

## Output

- A mapping table: source path, Turbine key, type, required or optional, notes.
- Or a payload using exact Turbine keys, with the raw source preserved.
- A list of any custom keys and the consumer that needs each.

Done when every required key for the chosen bundle is mapped or explicitly marked missing, and keys match the reference exactly.

## Verification

- Each key is checked against the bundle's field table on the docs page, case-sensitive.
- `raw_alert` / `raw_email` / raw scanner JSON is present where required.
- For AI SOC payloads, shared sub-objects were checked against the Classic SOC reference.
- For a record write: read the record back and confirm prior items are unchanged.

## Example

From the vendor transformation pattern in [teds-schema-reference.md](references/turbine/teds-schema-reference.md): a
SIEM alert's SID plus a prefix becomes `alert_uid`, the search name becomes `alert_title`, and the full vendor blob is
kept under `raw_alert`.

## Gotchas

- Wire-format keys are `lowercase_with_underscores` (`alert_uid`, `raw_alert`, `alert_created_timestamp`). Tables in docs may show spaces; payloads must not.
- A Classic SOC case app that uses Application Workflows needs a hidden, always-empty text field named `blank`. Its absence silently breaks default show/hide.
- Application Workflows are a separate document (`GET …/workflow?applicationId={appId}`). A fields-and-layout clone does not copy them.
- There is no checkbox or boolean field type. A flag is a single-select `ValuesListField` with `Yes` and `No`.
  `controlType:"checkbox"` is a multi-select display.
- Three id shapes coexist: field ids (`a` plus 4 characters), values-list value ids (24-hex) and layout node ids (24-hex).
- A Case Timeline item is a JSON string with `timestamp` and `title` at least. Plain text does not render. Append by sending the whole list back.
- A strict validator flags custom keys as unknown. That is informational, not a failure.

## Undo

- Snapshot first with the archiving-turbine-tenants skill before a record write.
- A Case Timeline append is a whole-list write. To remove an appended item, send the whole list back without it, then
  read back. Any write still stamps `last-updated` and `last-updated-by`.
- A comment posted through the comments endpoint has no removal path documented in this skill.

## Related skills

- Before: building-turbine-playbooks (the source flow, including the AI SOC Graph alerts example).
- Alongside: writing-turbine-jsonata (Turbine helpers and portable JSONata).
- After: validating-turbine-content (schema checks before import), building-turbine-playbooks (deploy).

## Learnings

After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it, and scrub customer
names, tenant or account IDs and secrets first. Bump `metadata.version`.
