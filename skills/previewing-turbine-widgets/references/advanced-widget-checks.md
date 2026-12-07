# Advanced widget checks

Contents: posting to external services; editable content; print to PDF; Word export; attachment bytes.
These checks stay offline. They do not authorize live posts or tenant writes.

## Posting to an external service

Never call an external webhook from widget code. Its URL often carries a credential (a `sig` or key
query parameter), and anyone who can load the app can read the widget's code.

- Call a component with `executeComponent(componentId, inputs, triggerName?)` and let its action hold
  the credential in an asset. It needs the HeroAI feature flag and leaves a playbook run record.
- If the component's `http` action builds a JSON body as a string and substitutes `{$:ref: $inputs.message}`
  raw, escape the input in the widget with `JSON.stringify(text).slice(1, -1)`.
  In the offline check, substitute the input into the real template and assert the body parses.
- Stub the component call in the preview. Do not send real messages from a check.

## Editable content

Do not put a Lit text binding inside a `contenteditable` element. Typing replaces the text node Lit
owns, and a later render can write into a detached node or throw.

Render the box empty, set `textContent` from `updated()` only while the box is not
`shadowRoot.activeElement`, and store edits on `blur`. Test typing, a re-render while focused, blur
and a later render.

For generated SVG strings, `holder.innerHTML = svg` avoids depending on `lit/directives/unsafe-*`
imports the tenant may not map.

## Print to PDF

A widget can print a hidden iframe with `srcdoc` without a PDF library; the user picks Save as PDF.

- Inline SVG markup in the print document rather than `data:` images, which the page's CSP may block.
- Keep the generated HTML on the element (for example `this.lastPrintHtml`). The check can
  `page.setContent(html)`, `page.pdf()` and count pages. Headless `print()` does nothing, so it does
  not prove the user's dialog works.
- Chromium supports `@page` margin boxes, including `counter(page) " of " counter(pages)`.

## Word export

A `.docx` is a ZIP of WordprocessingML parts. A stored ZIP (no compression) with CRC-32 values, local
headers, a central directory and an end record is enough. The minimum parts are
`[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/_rels/document.xml.rels` and
`word/styles.xml`.

- Build one document model and render preview, print HTML and `.docx` from it, so they do not drift.
- Put `w:tblBorders` on each table's own `tblPr`; some viewers ignore borders from a table style.
- Tracked changes are `<w:ins>` and `<w:del>` around runs, each with a unique `w:id`, `w:author` and
  ISO `w:date`; deleted text goes in `<w:delText>`.
- Capture the download with `page.waitForEvent('download')`. If you parse it with `python-docx`, note
  that `paragraph.text` skips runs inside `w:ins`.
- Say which viewers you checked. Structure checks do not prove desktop Word's layout.

## Attachment bytes

`GET {CORE}/attachment/{recordId}/{fieldId}/{fileId}` returns the raw file
(`{CORE}` is `{origin}/api/account/{acc}/tenant/{ten}`). From a widget there is no
supported token for it; the call relies on the runtime's session, so test it on your tenant.

`crypto.subtle.digest('SHA-256', …)` works in the browser and in Node, so the same hashing function
can be checked offline against stored bytes. That does not prove live attachment access.
