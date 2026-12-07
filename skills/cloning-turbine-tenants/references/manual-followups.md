# Scoping a reporting closure, and follow-ups specific to cloning

The general list of what a recreate does not carry (secrets, http-action asset bindings, webhook sensors, record-trigger
tasks, extra flows, schedules, connector versions) is in the building-turbine-playbooks skill,
`references/content-recreate.md`. This file adds what is specific to cloning dashboards and their data.

## Scoping a reporting closure

To clone "these dashboards and whatever they need", build the closure before you write anything:

1. Seed it with the dashboards and reports the user named.
2. Expand to a fixpoint: dashboard to its card reports to their apps; standalone reports to their apps; solutions whose
   flows or components touch a closure app (`inputs.applicationId` on a `recordAction`).
3. Add what the expansion cannot see, after asking the user:
   - A scheduled seeder flow has no `inputs.applicationId` on its trigger, so it is not found. Ask which flow fills the app.
   - A standalone AI agent component and its dictionary and tool components (`content-recreate.md`, "AI agents and their tools").
4. Before the recreate, compare each bound connector's `meta.manifest.version` on both tenants and install the same
   version on the target.

## Not carried, specific to cloning

- **Scheduled seeder cron.** A cloned seeder's cron trigger is in `playbookSrc.triggers.schedules`.
  Check on the target that the schedule fires after the PUT, and that its assets resolve.
- **The default report view.** The target app's `Default` report starts with one column. PUT the source default's
  columns, sorts, groupings and aggregates onto it, field ids remapped; remapping only the card `reportId` is not enough.
- **Widget reports with a baked app schema.** A `chartType:"widget"` report may embed
  `const <PREFIX>_BAKED_APP = {id, acronym, name, fields:[{id,key,name,fieldType,values:[{id,name}]}]}`.
  The card falls back to it when the dashboard gives it no schema. Field ids may match across tenants from the
  same bundle, but the app id and any field the target lacks do not, so a straight copy points report mode at
  the source app.
  - Re-bake that line from the target app (same keys, target ids and option ids) and assert the source app id
    no longer appears in the code.
  - Before cloning, diff the field keys the widget reads against the target app.
  - Search the code for things it looks up by name at runtime (components, groups, routing rules).
    A missing one fails or empties out quietly rather than erroring.
- **Record fields that do not port:** `reference`, `userGroup`, `attachment`, `history`, `comments` and `tracking`
  (building-turbine-playbooks, `references/record-copy.md`).
