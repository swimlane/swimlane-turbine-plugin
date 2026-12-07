# Dashboards and chart reports (API mechanics)

Contents:
- Chart reports
- Dashboards and cards
- The default report shows only the tracking column
- HTML cards
- Widget report cards
- Dashboard-sandbox caveat
- Baked-data and baked-projection widgets
- Verify the data a card will get

Choosing which card, report and chart type fits a request is the `designing-turbine-dashboards` skill;
this file is the API mechanics. Reports live at `{CORE}/reports`, dashboards at `{CORE}/dashboard`
(singular).

## Chart reports

A pie, bar or line card is a saved application report of type `StatsReport` whose
`chartOptions.chartType` is a built-in chart, placed on a dashboard as a `ReportCard`
([Create a Chart-view of the Records](https://docs.swimlane.com/turbine-user-guide/create-a-chart-view-of-the-records.md),
[Dashboard Card Operations](https://docs.swimlane.com/turbine-user-guide/dashboard-card-operations.md)).

```jsonc
{ "$type":"Core.Models.Search.StatsReport, Core",
  "groupBys":[{"$type":"Core.Models.Search.GroupBy, Core","fieldId":"<fieldId>","groupByType":"groupBy"}],
  "aggregates":[{"$type":"Core.Models.Search.Aggregate, Core","fieldId":"<trackingFieldId>","aggregateType":"count"}],
  "applicationIds":["<appId>"], "columns":["<trackingFieldId>","<groupById>"], "sorts":{}, "filters":[],
  "chartOptions":{"$type":"Core.Models.Search.ChartOptions, Core","chartType":"verticalBar", … },
  "name":"…","disabled":false }
```

- `POST {CORE}/reports`. `groupBys`, `aggregates` and `columns` take field ids, not keys. Count records
  per group with `aggregateType:"count"` on the tracking field.
- Aggregate result keys are the aggregate type, not the field, so two aggregates of the same type
  collide: two `sum` aggregates in one report fail with 500. Use distinct types or aggregate client-side.
- `chartType` is an enum; `"bar"` fails with `400 errorCode 5018`. Values include `area`, `number`,
  `verticalBar`, `horizontalBar`, `pie`, `advancedPie`, `line`, `sankey`, `heat`, `bubble`,
  `linearGauge`, `gauge`, `map` and `widget`.
- Copy a full `chartOptions` object from an existing `StatsReport`. A stub with only `chartType` and
  `code` saves, then crashes the dashboard page (`Cannot read properties of undefined (reading
  'includes')`). Keep at least `colorScheme`, `sort.entriesD0` and `sort.entriesD1` as arrays,
  `xAxisLabelText`, `yAxisLabelText` and `curveType`.
- A date field groups by `groupByType`: `groupByHour` (hour of the day), `groupByDay` (day of the week,
  1 is Sunday), `groupByWeek` (`"44 2026"`) or `groupByMonth` (`"November 2026"`). Other names fail with
  `400 errorCode 5018`. None of them buckets by calendar date, so a daily trend from `groupByDay` folds
  every week onto seven bars. For a per-day trend, write a `YYYY-MM-DD` text field when the record is
  created and group by it with `groupBy`; the labels then sort in date order.

## Dashboards and cards

- Create: `POST {CORE}/dashboard` with
  `{"$type":"Core.Models.Workspaces.Dashboard, Core","workspaces":["<wsId>"],"items":[…],"name":"…","disabled":false}`.
  A dashboard belongs to one workspace, and its cards can show reports from any app. The POST also adds
  the dashboard to that workspace's `dashboards[]`; read the workspace back instead of PUTting it.
- Cards in `items[]`: a `ReportCard` (`cardType:"report"`, `reportId`) or an `HtmlCard`
  (`cardType:"html"`, `src`). Each needs `id` (24-hex), `row`, `col`, `sizeX`, `sizeY` and a
  `dateTimeFilterConfig`
  (`{"$type":"Core.Models.Search.CardDateTimeFilterConfig, Core","dateTimeFieldId":"","defaultSelection":{"$type":"Core.Models.Search.DateTimeRange, Core","start":"","end":""}}`).
- A `ReportCard` needs `name` (`400 ErrorCode 5010 "Name"` otherwise). Clone a card shape from an
  existing card: `$type`, `cardType`, `reportId`, `id`, `name`, `description`,
  `autoRefreshMilliseconds`, the grid keys, `useDashboardDateTimeFilter` and `dateTimeFilterConfig`.
- Measure the grid width on the tenant before sizing a card: read the largest `col + sizeX` on an
  existing dashboard. Height is limited too; an oversized card is auto-positioned with a console warning.
- `timelineFilters` and `dateTimeFilterConfig.applicationFieldMap` are dictionaries: pass an object
  carrying the dictionary `$type`, not `[]` ("Cannot deserialize … array … into type Dictionary").
  `dashboardFilters` and `allowed` are arrays.
- Add or update a card by re-fetching the dashboard, changing `items`, and `PUT {CORE}/dashboard/{id}`
  with the whole doc. Upsert reports and dashboards by name, preserving `id`, `uid` and `version`, and
  keep cards added out of band when a builder re-runs.
- Widget cards do not follow the dashboard's All Filters the way built-in charts do, and are left out of
  PDF, email and scheduled exports
  ([Dashboards](https://docs.swimlane.com/turbine-user-guide/dashboards.md)). A relative default
  such as `{start:"now/M", end:"now"}` means this month so far
  ([Custom and Relative Date Ranges](https://docs.swimlane.com/turbine-user-guide/custom-and-relative-date-ranges-with-time-units.md)).

## The default report shows only the tracking column

A new app's default report (`defaultSearchReport:true`) has `columns: [trackingFieldId]`, so records look
empty in the UI after a successful write. Fix the report, not the write: `GET {CORE}/reports`, find the
report with `applicationIds:[appId]` and `defaultSearchReport:true`, set `columns` to the tracking field
id plus field ids in display order, and `PUT {CORE}/reports/{id}` with the whole doc. Keep `columns`
free of duplicates (see [record-reads-search.md](record-reads-search.md)).

## HTML cards

JavaScript in an `HtmlCard` runs in the viewer's browser
([Create or Edit Cards](https://docs.swimlane.com/user-guide-10x/create-or-edit-cards.md)), and inline
`<svg>` and `<style>` render too. Treat its
content as code you ship. A rich graphic works best baked at build time: compute the data and any map
projection when you build, emit static SVG and CSS, and make no runtime requests from the card.

## Widget report cards

A report with `chartOptions.chartType:"widget"` carries a Lit widget in `chartOptions.code`, bound to the
report's query, and sits behind an ordinary `ReportCard`. Create it as a `StatsReport` with a groupBy
and a count (needed for it to save), copy a full `chartOptions`, and set `chartType` and `code`.

- The widget gets `this.report` (`data`, `rawData`, `query`) and `this.contextData`
  ([Widget Code Structure](https://docs.swimlane.com/turbine-user-guide/widget-code-structure.md)).
- `this.report.data` rows are user-friendly `{name, value}` pairs with ids replaced by values.
  `this.report.rawData` rows are the `/search/stats` shape,
  `{"$type":"…ExpandoObject…","count":2,"<groupByFieldId>":"<id>"}`; if you bind `rawData`, take the value
  from `count` and skip `$type`, or the type string becomes a label
  ([Report Widgets](https://docs.swimlane.com/turbine-user-guide/report-widgets.md)).

## Dashboard-sandbox caveat

A widget on a dashboard card renders reliably only when it is self-contained: it binds `this.report.data`
or baked data and imports only `@swimlane/swimlane-element`. Runtime CDN imports are not reliable there.
A card has no credential for authenticated API calls
([applications-fields-layouts.md](applications-fields-layouts.md)).

## Baked-data and baked-projection widgets

When one groupBy and one sum cannot express what the card needs, compute the dataset at deploy time in
the builder (with your own PAT, outside the browser), substitute it into the widget as a constant, and
render from that. The data is a snapshot: re-run the builder, or schedule it, to refresh.

For a map, bake the land path and the projection's scale and translate at build time, and reproduce the
same projection at runtime so plotted points line up without shipping a map atlas to the browser.
The same works for per-region nodes: bake the region coordinates alongside the projection.

Rule of thumb: `this.report.data` when one aggregation is enough; a baked-data widget for richer,
per-record content; an HTML card for raw SVG or HTML with no Lit.

## Verify the data a card will get

The report definition and card persist over the API, but there is no route that runs a saved report.
`POST {CORE}/search/stats` with the `StatsReport` body returns the rows the widget will render, and
`POST {CORE}/search/count` returns the total. Check those, then look at the card in the UI.
