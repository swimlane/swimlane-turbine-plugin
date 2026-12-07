# Card patterns that survive an edit

Contents: the two rules; what to say on a card; durable building blocks; pictures; avoid.

Every pattern here renders in view mode and keeps its structure when a person clicks in and types
(see [rich-text-editors.md](rich-text-editors.md)). Size limits are in [geometry.md](geometry.md).

## The two rules that cause most rework

1. Set `color` and `background` together on every coloured block. The annotation editor loads no
   stylesheet, so a card inherits the canvas theme, and one that relies on inherited text colour is
   unreadable in the other theme.
2. Do not rely on inline `<svg>` for anything that matters. It renders, then disappears the first
   time someone edits the note.

## What to say on a card

A useful card answers these, in order. Keep a flow card to about 500 characters and a solution
summary to about 1,000.

1. What is it? A bold name and a one-sentence purpose.
2. How does it work? Numbered steps or an `A → B → C` action chain.
3. What triggers it? Cron, manual, sensor or record update, stated explicitly.
4. What does it need to be armed? Assets, connectors and inputs by name, each in `<code>` so they
   can be searched.
5. What does it publish? Output keys, or the application it writes to.

## Durable building blocks

Accent callout, the workhorse:

```html
<div style="border-left: 3px solid #d13438; padding: 6px 10px; background: #fde7e9; color: #1b1b1b;">
  <strong>Ingest gate</strong>
  <div style="font-size: 12px;">Disabled until the customer supplies the API asset.</div>
</div>
```

Solution summary:

```html
<div style="color: #111; background: #f7f8fa; padding: 10px; border-left: 4px solid #005f99;">
  <p style="margin: 0 0 6px 0;"><strong>[Solution name]</strong>: [one-sentence purpose]</p>
  <p style="margin: 0 0 6px 0;"><strong>Flows</strong></p>
  <ol style="margin: 0 0 6px 18px;">
    <li><code>[flow_1]</code>: [trigger], [purpose]</li>
    <li><code>[flow_2]</code>: [trigger], [purpose]</li>
  </ol>
  <p style="margin: 0 0 6px 0;"><strong>To arm</strong></p>
  <ul style="margin: 0 0 0 18px;">
    <li><code>[asset_1]</code>: [what to fill in]</li>
  </ul>
</div>
```

Badge row with `display: flex`:

```html
<div style="display: flex; gap: 6px; align-items: center;">
  <span style="background: #107c10; color: #fff; padding: 2px 8px; border-radius: 10px;
               font-size: 11px;">armed</span>
  <span style="background: #fff4ce; color: #3b3b00; padding: 2px 8px; border-radius: 10px;
               font-size: 11px;">needs creds</span>
</div>
```

Also durable:

- A `linear-gradient` header strip (set the text colour with it).
- A two- or three-column `display: grid` metric row. More than three columns does not fit 500 px.
- A small `border-collapse` table with two or three columns. The editor inserts `<tbody>`, which is
  harmless.

Collapsed runbook, the way to carry more than fits in a card. `<details>` draws its own disclosure
marker, so do not add a `▶`:

```html
<details>
  <summary><strong>Remediation steps</strong></summary>
  <div style="font-size: 12px;">1. Contain. 2. Eradicate. 3. Recover.</div>
</details>
```

## Pictures and diagrams

`<img>` survives an edit, including `data:` URIs. If a card needs a diagram, use an image (hosted or
`<img src="data:image/svg+xml;base64,…">`) rather than inline `<svg>`. Inside an attribute, the SVG
is not markup the editor parses. Base64 adds about a third to the size, which does not matter here.
Give the `<img>` an explicit height that fits the card ([geometry.md](geometry.md)).

## Avoid

- `<style>` blocks: dropped. Put `style` on the elements themselves.
- `<font>` and `<marquee>`: stripped.
- Inline `<svg>`: see above.
- Unescaped template placeholders: content is stored exactly as sent, so a `[Placeholder]` left by
  a template shows up on the canvas.
