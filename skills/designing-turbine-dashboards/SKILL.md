---
name: designing-turbine-dashboards
description: 'Maps a dashboard ask to Turbine dashboard, report and chart primitives. Use for "build a dashboard". Not for widget code preview (use your own widget preview tooling).'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
---

# Designing Turbine dashboards

Turns what someone wants to see into Turbine's stack: dashboard, card, report and chart type,
plus a Lit widget only when no native chart covers the ask.
You produce a one-paragraph plan, then the report, the dashboard and any widget source.

## When to use

- The user asks for a dashboard, chart, report, card, tiles, KPI, metrics view or a sortable table.
- The user names data and says "show it", describing the outcome rather than the object.
- You must decide between a native `chartType` and a widget.

Not for previewing or debugging an existing widget file (use your own widget preview tooling).
Not for the report and dashboard API in depth (use building-turbine-playbooks).

## Inputs

- The ask, in the requestor's words.
- The application that holds the records. It decides whether a native report can work at all.
- What they want to do from the card: open a record, run something, export.
- The target tenant, and whether it is production. Treat it as production until told otherwise.

## The stack

| Layer | Object | Holds |
| --- | --- | --- |
| Page | `Dashboard` | name, workspace, `items[]` |
| Tile | `ReportCard` | `reportId`, `row`, `col`, `sizeX`, `sizeY` |
| Data | `StatsReport` (or a table `Report`) | `applicationIds`, `groupBys`, `aggregates`, `columns` |
| Render | `chartOptions.chartType` | a native chart, or `"widget"` with Lit code in `chartOptions.code` |

## Native chart types

The docs page [Chart Types](https://docs.swimlane.com/turbine-user-guide/chart-types.md) lists the UI
choices: bar (vertical and horizontal, grouped, stacked, 100%), line, multi-series line, radar,
Sankey, area (stacked, 100%), pie, donut, pie grid, advanced pie, number card, heat map, gauges
(linear, gauge, percentage), bubble and report widgets.

`chartType` enum values to use over the API:

`area`, `number`, `verticalBar`, `horizontalBar`, `pie`, `advancedPie`, `line`, `sankey`, `heat`,
`bubble`, `linearGauge`, `gauge`, `map`, `widget`.

- `"bar"` is rejected with a 400; use `verticalBar` or `horizontalBar`.
- For any other variant (grouped, stacked, donut, radar, percentage gauge) or for `map`, build one
  report in the UI first, then read its `chartType` and `chartOptions` back. Do not guess names.

## Vocabulary map

| User says | Maps to |
| --- | --- |
| "count", "how many" | `count` aggregate on the tracking field |
| "sum of", "average" | `sum` or `average` aggregate on a numeric field |
| "by", "broken down by" | `groupBys: [{fieldId, groupByType: "groupBy"}]` |
| "over time", "per day", "trend" | `line` or `area`, grouped by a date field (per calendar day: a day text field, see Gotchas) |
| "breakdown", "share" | `verticalBar`, `horizontalBar`, `pie`, `advancedPie` |
| "flow from A to B" | `sankey` |
| "big number", "KPI" | `number` |
| "progress to target", "percent closed" | `gauge` or `linearGauge` |
| "on a map", "by country" | `map` first; a widget only for custom markers or layers |
| "table of records" | the default table `Report`; a widget if it needs sort, filter or actions |
| "status pills", "branded", "themed" | widget |
| "sortable", "searchable", "paged" | widget |
| "click to open" | widget calling `openRecord(appId, recordId)` |
| "click to run" | widget calling `executeComponent` (see Gotchas) |
| "export to PDF" | widget with a print path; widget cards are left out of dashboard PDF export |

## Native or widget?

Native costs nothing to maintain and follows the dashboard's filters and exports.

- Native when the ask is a count, sum or average; a trend; a breakdown by one or two fields; a KPI;
  a gauge; a flow; or a map.
- Widget when the ask needs custom layout or branding, sort, filter or search on the card, row actions,
  several visualizations on one card, or per-record detail (a `StatsReport` returns aggregates only).
- One chart on one dimension never gets a widget.

## Process

1. Read the ask literally: what to see, what to do from the card, which data.
2. Mark every vocabulary-map hit. Each one is a constraint.
3. Resolve the application. If no app holds the data, stop and say so.
4. Decide native or widget yourself. Never ask the requestor "widget or native?".
5. Pick the report shape: `StatsReport` for aggregates, a table `Report` for record lists.
6. For a widget, pick the data source and start from
   [references/widget-scaffolding.md](references/widget-scaffolding.md).
   For buttons that create records or run components, read
   [references/widget-data-and-actions.md](references/widget-data-and-actions.md).
7. State the plan in one paragraph: report, chart type, card position, widget or not.
   Ask one question with a recommended answer, for example
   "OK to build this on the `Alerts` app? (recommended: yes)".
8. Before any write, confirm the tenant and whether it is production, one question at a time.
   Snapshot with your own snapshot tooling.
9. Create the report, then the dashboard, with the shapes in building-turbine-playbooks
   (its dashboards and reports reference). Copy a full `chartOptions` from an existing report.
10. Verify by effect: `POST {CORE}/search/stats` with the report body returns the rows the card shows
    (`{CORE}` is `{origin}/api/account/{acc}/tenant/{ten}`). Then open the card in the UI.
11. Preview any widget with your own widget preview tooling.
12. Stop and report the rung reached: planned, built, deployed, verified.

If the app is empty and the card would show nothing, you may offer sample records.
This is optional and never a gate: it needs the user's explicit yes, never goes into production,
and the records are deleted afterwards (building-turbine-playbooks covers seeding).

## Output

- The plan paragraph, confirmed by the requestor.
- The report body, the dashboard body with its card, and the widget source if any.
- A short report: report id, dashboard id, chart type, card position, widget or not and its data
  source, and the `/search/stats` rows.
- Done when the plan is confirmed, the objects exist on GET-back, `/search/stats` returns the expected
  rows, and any widget passed a preview check.

## Verification

- `/search/stats` returns rows shaped like `{count, <groupByFieldId>: label}`.
- `chartType` is an enum value from the list above.
- The stored `chartOptions` is complete, so the dashboard page does not crash.
- A widget handles loading and empty states, uses swim-ui variables, and rendered real data in preview.
- A widget button that writes or runs something was clicked once in the UI on a non-production tenant.
  Only that click proves the viewer can do it.

## Example

Ask: "How many alerts do we get per day, and how many are still open?"

- Hits: "how many" is a count, "per day" is a trend, "still open" is a KPI.
- Decision: native. Two `StatsReport`s on the `Alerts` app:
  - `line` grouped by a `YYYY-MM-DD` day field written at ingest, `count` on the tracking field.
  - `number` with a filter on status = Open, `count` on the tracking field.
- Plan stated back: dashboard `Alert Volume` with two cards, a daily trend line and an open-alert
  number. Ask: "OK to build this on the `Alerts` app? (recommended: yes)".
- After the write: `/search/stats` for each report returns per-day counts and one open count.

## Gotchas

- A widget for "alerts per day" is waste. It is a `line` chart grouped by a day field.
- No date `groupByType` buckets by calendar day: `groupByDay` is the day of the week. Write a
  `YYYY-MM-DD` text field at ingest and group by it (building-turbine-playbooks, dashboards and reports
  reference, lists the date group-by types).
- An ask with an action ("with a button to escalate") needs a widget; native charts have no buttons.
- A widget holds no credential (widget data and actions reference). Use the report's data, baked data or
  host methods instead (see the scaffolding reference).
- Widget cards do not follow dashboard All Filters, and are left out of PDF, email and scheduled
  exports ([Dashboards](https://docs.swimlane.com/turbine-user-guide/dashboards.md)). Say so when a
  filter or PDF ask lands on a widget, and offer a native-chart companion dashboard for exports.
- Report widgets cannot write to the current record: `updateRecordValue`, `triggerButton`,
  `triggerSave` and `bulkCreate` throw. Use `openRecord` or `newRecord` to hand off to the record form.
- `executeComponent` from a widget leaves a playbook run record and needs the HeroAI feature flag on
  the tenant. Plan for both, and check the run in the run history.
- Runtime CDN imports are not reliable on a dashboard card. Import optional libraries inside the
  handler that needs them, and keep the widget working without them.
- Two aggregates of the same type in one report collide on the result key and fail.
- Hard-coded hex colours and pixel sizes break the dark theme. Use swim-ui variables with fallbacks.
- More widget craft lessons: [references/anti-patterns.md](references/anti-patterns.md).

## Undo

- Before writing, confirm the tenant and production status, and snapshot with your own snapshot tooling.
- To revert, remove the new card and report, or restore the dashboard from the snapshot.
- A builder that re-runs must keep cards someone else added. If a re-run wiped them, only the
  snapshot brings them back.
- Delete any sample or test records you created.

## Related skills

- Before: building-turbine-playbooks (application and field ids, report and dashboard API).
- After: your own widget preview tooling (preview and render-check a widget).
- If a playbook feeds the dashboard: validating-turbine-content before and after the write.

## Learnings

- After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it,
  and remove customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
