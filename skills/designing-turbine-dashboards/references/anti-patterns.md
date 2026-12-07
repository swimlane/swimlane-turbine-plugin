# Widget craft: anti-patterns and fixes

## Layout and story

- One layout cloned across unrelated apps. A price catalog, an exception queue and a training queue
  need three layouts. A management card defaults to one story plus at most three numbers; put extra
  ratios behind tabs and ranking behind search. Do not draw dozens of unlabelled bars.
- Two scopes on one card with bare labels. When a card shows two populations (for example case SLAs
  and task SLAs), give each its own labelled band and filter state, and prefix every tile, panel
  title, banner and CSV header with its scope. A summary pill across both should say
  "open past due", not "breached", or it contradicts the per-band totals.
  A render check can fail when a band's labels lack their scope word.
- Trusting a stored formula keyed on a start time. An SLA field computed from "time started" is empty
  for every task nobody has started, which are the ones most likely to breach. Recompute from the
  record's `createdDate` against its due date.

- A full-page widget card whose last rows cannot be scrolled into view. A host styled
  `height: 100%; overflow: auto` can be taller than the card's clipped body, because the card's title
  bar takes part of the height, so the bottom of the widget sits under the clip where no scroll reaches
  it. On connect and on resize, find the nearest ancestor with `overflow: hidden` and set the host's
  height to that ancestor's bottom minus the host's top. Check it with the card clip check in the
  render check.
- Time windows ("last 24 h", SLA countdowns) on sample records drift to zero within days of seeding.
  When every record is marked as a sample, pin the widget's clock to the newest event and show that in
  a visible pill. Use the real clock once real records arrive.

## Colour and theme

- A custom palette makes a widget look foreign. Use the swim-ui tokens
  ([swim-ui demo](https://swimlane.github.io/ngx-ui/swim-ui/#home)): `--blue-*`, `--green-*`,
  `--orange-*`, `--red-*`, `--grey-*`, `--font-family`, `--spacing-*` and `--radius-*`.
- The native look is flat `--grey-750` cards, `--grey-650` lines, a transparent host, one blue accent,
  and green, orange and red kept for status. No gradients, and no hues outside that set.
- Write `var(--token, <hex>)` with a fallback, in case the card does not inherit the variables.
- Distinguish scopes by label and badge, not by a new hue.
- A palette check in the render check can fail on any gradient, any saturated hue outside red, orange,
  green and blue, or a font other than the swim-ui font.

## Lit and SVG

- Interpolating plain JS strings into Lit `css` throws
  ("Value passed to 'css' function must be a 'css' function result"). Write the literal value or wrap
  it with `unsafeCSS`.
- SVG hover through `<title>` or per-mark listeners is slow, unstyled and hard to hit on small marks.
  Instead keep one hover-index state, draw a transparent full-height hit `rect` per time slot last
  (so it sits above the marks), toggle classes on the column, and position one HTML tooltip over a
  `position: relative` wrapper. Clear the state on `mouseleave` of the `<svg>`.
- Reusing an HTML class name on SVG shapes. In SVG 2, `width`, `height`, `x`, `y` and `r` are CSS
  properties, so `.bar { height: 7px }` written for an HTML progress bar also squashes
  `<rect class="bar">`. Give SVG classes their own names, and have the render check compare each bar's
  rendered height with its `height` attribute.
- Test hover in the render check with a real pointer move onto a hit rect over a non-empty slot.
- Arm window listeners and `ResizeObserver`s in `connectedCallback` and remove them in
  `disconnectedCallback`, not in `firstUpdated`. When the host moves a card in the DOM, the element
  disconnects and reconnects without a second first update, so listeners set up once are gone.
