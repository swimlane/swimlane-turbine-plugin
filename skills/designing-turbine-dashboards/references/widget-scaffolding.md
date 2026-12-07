# Widget scaffolding, data sources and snippets

Contents: where a dashboard widget gets data; a starting scaffold; snippets for tiles, a sortable
table, search, PDF export and running a component.

## Where a dashboard widget gets data

| Source | How | Use when |
| --- | --- | --- |
| Report data | read `this.report.data` / `this.report.rawData` | a nicer chart over the report's own aggregate |
| Baked data | the builder computes a dataset at deploy time and substitutes it as `const DATA = …` | per-record or multi-field content; the data is a snapshot |
| Host methods | `openRecord`, `newRecord`, `executeComponent`, `navigate`, `triggerNotification` | the card must act, not just read |

What the docs say a report widget receives
([Report Widgets](https://docs.swimlane.com/turbine-user-guide/report-widgets.md)):

- `data`: user-friendly rows, `{ name, value }`, with ids replaced by values.
- `rawData`: rows as the API returns them, `{ "$type": "…ExpandoObject…", count, <groupByFieldId>: <id> }`.
- `query`: `dimensions` (groupBys) and `measures` (aggregates).

Bind defensively: take the value from `value ?? count`, the label from `name` or the groupBy field id,
and skip `$type`.

There is no supported token for live API reads ([widget-data-and-actions.md](widget-data-and-actions.md)).
A widget that fetches the tenant API itself sends no credential header and relies on the runtime's
session; test that on your tenant before you depend on it, and fall back to report or baked data.

The baked-data builder runs outside the browser with your own PAT from `.env`. Never put a PAT or
any other secret in widget code: the code is exported with the app
([Create Widgets](https://docs.swimlane.com/turbine-user-guide/create-widgets.md)).

## Scaffold

```javascript
import { SwimlaneElement, css, html } from '@swimlane/swimlane-element@2';

export default class extends SwimlaneElement {
  static get styles() {
    return [super.styles, css`
      :host { display: flex; flex-direction: column; height: 100%; min-height: 0; }
      .tiles { display: flex; gap: var(--spacing-8, 8px); }
      .tile { background: var(--grey-750, #232837); border-radius: var(--radius-4, 4px); }
      .empty { color: var(--grey-350, #9c9fa7); }
    `];
  }

  get rows() {
    return (this.report?.data || []).map((r) => ({
      label: r.name ?? '(none)',
      value: Number(r.value ?? r.count ?? 0),
    }));
  }

  render() {
    if (!this.report) return html`<div class="empty">Loading…</div>`;
    if (!this.rows.length) return html`<div class="empty">No records match this report.</div>`;
    return html`<div class="tiles">
      ${this.rows.map((r) => html`<div class="tile"><b>${r.value}</b> ${r.label}</div>`)}
    </div>`;
  }
}
```

Rules the scaffold follows:

- Import only `@swimlane/swimlane-element@2`. Runtime CDN imports are not reliable on a dashboard card.
- Style with swim-ui variables and a hex fallback, so light and dark themes both work.
- `min-height: 0` on flex children, so the widget scrolls inside a fixed-height card.
- Handle loading and empty states; a blank card looks broken.
- Refresh comes from the card's `autoRefreshMilliseconds`, not from a widget timer.

## Snippets

Status tiles:

```javascript
${this.statusCounts.map(({ status, count, color }) => html`
  <div class="tile" style="border-left: 3px solid ${color};">
    <div class="tile-count">${count}</div>
    <div class="tile-label">${status}</div>
  </div>`)}
```

Sortable table with row click. `DATA` is baked; each row carries its `appId` and record `id`:

```javascript
<table>
  <thead><tr>${this.columns.map((c) => html`
    <th @click=${() => this.sortBy(c.key)}>${c.label}</th>`)}</tr></thead>
  <tbody>${this.sortedRows.map((r) => html`
    <tr @click=${() => this.openRecord(r.appId, r.id)}>
      ${this.columns.map((c) => html`<td>${r[c.key]}</td>`)}
    </tr>`)}</tbody>
</table>
```

Search box. Make `filteredRows` a getter that filters on `this.searchQuery`:

```javascript
<input type="search" .value=${this.searchQuery} placeholder="Search…"
  @input=${(e) => { this.searchQuery = e.target.value; }} />
```

PDF export. Import the library inside the click handler, so the card still loads without it.
Widget cards are left out of the dashboard's own PDF export.

```javascript
async exportPdf() {
  const { default: html2pdf } = await import('https://cdn.jsdelivr.net/npm/html2pdf.js/dist/html2pdf.bundle.min.js');
  html2pdf().from(this.renderRoot.querySelector('.export-target')).save('report.pdf');
}
```

Run a component from the card. See [widget-data-and-actions.md](widget-data-and-actions.md) first:
it needs the HeroAI feature flag and leaves a run record.

```javascript
async runComponent(componentId, inputs) {
  try {
    const outputs = await this.executeComponent(componentId, inputs, 'Dashboard card');
    this.triggerNotification('success', 'Done', 'The component run finished.');
    return outputs;
  } catch (error) {
    this.triggerNotification('error', 'Run failed', String(error?.message ?? error));
  }
}
```
