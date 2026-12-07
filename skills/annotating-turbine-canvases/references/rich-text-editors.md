# Rich text: what Turbine's editors keep or strip

Contents: two paths over one string; the three surfaces; why inline SVG dies; what survives an edit;
security posture; re-checking after an upgrade.

## Two paths over one string

The same stored HTML is shown two ways:

| | View mode (the card as displayed) | Edit mode (someone clicked in) |
|---|---|---|
| What runs | The stored HTML is rendered as-is | Inline TinyMCE parses and re-serializes it |
| Schema applied | None | TinyMCE's schema plus its bundled sanitizer |
| Effect | Inline styles, tables, images and inline SVG all render | Anything off-schema is dropped |

So an API-written card renders at full fidelity and is one keystroke from being flattened.

- Typing one character rewrites the whole note through the editor's serializer, not just the edited
  text.
- Opening a note and clicking away without typing does not re-serialize it.
- The loss is silent. There is no diff, no warning and no undo once saved.

## The three surfaces

Do not carry one surface's behaviour over to another.

| Surface | Editor setup | What it means for you |
|---|---|---|
| Canvas annotation editor | Inline TinyMCE, `content_css: false`, plugins `lists link code`, toolbar `bold italic underline \| bullist numlist \| link code`, no `extended_valid_elements` | Cards inherit the canvas theme. Inline SVG is gutted on edit. A person can only add bold, italic, underline, lists and links, so they cannot rebuild a rich card they broke. |
| Record rich-text field (Text field, `inputType: rich`) | TinyMCE with `content_css: "swimlane"`, table, image, lists, link and code plugins, and an `extended_valid_elements` list for SVG elements | Inline SVG structure survives; SVG animation elements do not. People can author tables and images here. Keeping more markup does not make it the stricter editor. |
| Record grid | No editor; a standalone sanitizer that allows `target` and forbids `<style>` | Scripts, event handler attributes and `<iframe>` are removed for display. |

The `code` toolbar button opens a source dialog, but its output still goes through the schema.

## Why inline SVG dies in the annotation editor

TinyMCE's default HTML5 schema knows `svg` but allows it no child elements. Every child (`path`,
`circle`, `defs`, `animate`) is stripped, and the empty `<svg>` is then discarded. The record editor
avoids this with its `extended_valid_elements` list; the annotation editor sets none. Neither list
includes the SVG animation elements, so SVG animation only ever survives on the view path.

## What survives an edit in the annotation editor

| Outcome | Markup |
|---|---|
| Kept (may be reformatted) | Paragraphs, headings, `strong` / `em` / `u` / `s` / `sub` / `sup`, links, nested `ul` / `ol`, `blockquote`, `pre` / `code`, `hr`, entities, emoji and CJK text, inline `style` (colour, background, font size and family, alignment, gradients, flex, grid, shadows, borders, radius), `class`, `data-*`, tables, `<img>` including `data:` URIs, `<details>` / `<summary>`, `<progress>`, `<meter>`, `<button>` |
| Lost on edit | Inline `<svg>` and everything inside it, SVG animation |
| Lost on both paths, or never useful | `<style>` blocks, `<font>`, `<marquee>`, `<script>` |

"Reformatted" means the string changes while nothing is lost: newlines between blocks, numeric
entities turned into named ones, attributes expanded and sorted, `font-weight: 700` written as
`bold`, a `<tbody>` inserted into a table. Compare the element structure, not the bytes, when you
decide whether a card was damaged.

On the edit path an `<iframe>` is kept but gains `sandbox=""`.

For durable replacements (callouts, badges, grids, `<details>`, images instead of inline SVG), see
[authoring-patterns.md](authoring-patterns.md).

## Security posture

Treat annotation `content` and record rich-text values as untrusted HTML. The API stores them
verbatim, view mode renders them without the editor's schema, and any other consumer that renders
them (an export, a report, a downstream view) inherits whatever they contain.

Do not tell a user the canvas or a rich-text field is safe. If a security team asks, say the content
is stored verbatim, treat it as untrusted, and report concerns through the repository's
`SECURITY.md` or Swimlane support rather than testing payloads on a tenant.

## Re-checking after an upgrade

Editor configs ship in the tenant's front-end bundles and can change on any upgrade. The TinyMCE
build is a public static asset at `{origin}/assets/tinymce/tinymce.min.js`; its banner names the
version. To confirm what an edit does today, use a test card on a non-production canvas: write it by
API, open it in the UI, type one character, save, GET the document back, and compare the element
structure with what you wrote.
