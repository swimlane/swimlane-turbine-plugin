# Preview data, fixtures and sample records

Contents: what preview data is; building fixtures from your tenant; `buttons`; stale fixtures;
fixture variants; keeping customer data out of git; sample records.

Shipped fixtures live in `tools/swimlane-lit-preview/fixtures/`.

## What preview data is

The widget editor's Preview Context Data and Preview Record Data are `contextData` and `record`.
`contextData` carries `application` (`id`, `name`, `fields[]`), `currentUser` and `origin`
([Widget Code Structure](https://docs.swimlane.com/turbine-user-guide/widget-code-structure.md)).
Widgets read `this.record[fieldKey]`.

Every fixture sets `contextData.token` to `'<<deprecated>>'`, as Turbine does (SKILL.md, How widget auth works).

A report widget gets `this.report` instead of a record: `data`, `rawData` and `query`
([Report Widgets](https://docs.swimlane.com/turbine-user-guide/report-widgets.md)).
`fixtures/report.sample.json` has that shape.

## Building fixtures from your tenant

There is no single preview endpoint. Assemble the data from three reads with your PAT, outside the
browser. `{CORE}` is `{origin}/api/account/{acc}/tenant/{ten}`.

1. `GET {CORE}/app/{appId}` for the real `application.fields`.
2. `POST {CORE}/v2/record/search` to find candidate records. Search results are a sparse projection.
3. `GET {CORE}/app/{appId}/record/{id}` for the full record.

Pick a well-populated record, resolve selection values to their display `value` as the editor does,
strip `$type`, and write `context.<ACR>.sample.json` and `record.<ACR>.sample.json`. Use placeholder
ids for the account and tenant, and never write a token into a fixture.

## `contextData.application.buttons`

It must be an array of `{id, name}`, not `true`.

- Widgets call `.find(({ name }) => …)` on it to resolve a playbook button. A boolean makes that
  unreachable, and the widget falls back to a hard-coded id: a green test that never ran the resolver.
- A non-empty array is truthy, so it also satisfies widgets that only check it as a flag.

## Stale fixtures

A widget that reads its options from `contextData.application.fields[…].values` renders an empty
picker if the fixture predates the field. The check still mounts cleanly. Rebuild the context fixture
after any app schema change, and use the shadow-DOM size or option count as the tell.

## Fixture variants

The most-populated record is rarely the interesting one. Copy a fixture pair and change one or two
record keys to reach each branch (for example one record `Closed`, one `In Progress`), so disabled
states and guards actually render.

## Keeping tenant data out of git

A fixture built from your tenant holds live data, even with credentials stripped.

- Add an ignore rule such as `tools/swimlane-lit-preview/fixtures/*.<ACR>*.sample.json`. The `*` after
  the acronym matters: hand-made variants (`record.<ACR>DONE`) carry the same record body.
- After creating any fixture, run `git check-ignore -v <file>`. Do not assume the folder is covered;
  the shipped fixtures are tracked, so no blanket rule exists.

## Sample records in a tenant

The default is offline fixtures. Creating records changes a live tenant, so it is optional and never
a gate for a preview.

- Only with the user's explicit yes in that turn, and never in production. Ask one question:
  "Create `<n>` records labelled `TEST-` in `<tenant>`? It must not be production.
  (recommended: no, use fixtures)".
- Confirm the tenant and snapshot with archiving-turbine-tenants first.
- Use the seeding guidance in building-turbine-playbooks, keep the returned record ids, and delete
  the records when you are done.
