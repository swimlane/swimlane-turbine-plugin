---
name: annotating-turbine-canvases
description: 'Writes canvas notes and picks HTML that survives TinyMCE edits. Use for "add notes to the canvas" or "formatting vanished after an edit". Not for backups (use your own snapshot tooling).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Canvas annotations and rich text

Reads and writes canvas annotations, the rich-text sticky notes on a Solution Builder canvas,
through the Core API, and predicts which HTML Turbine's TinyMCE editors keep or strip.
Produces anchored, correctly sized cards on a component or solution document, read back and checked.

Annotations are an optional convention. A build without them is not a failed build.

## When to use

- Documenting a component or solution on its canvas (runbook cards, "what is this" notes), by hand
  or from a build script.
- Reading back which notes a canvas holds, or why notes stacked into one pile.
- Choosing HTML for a canvas card or a record rich-text field, or working out why formatting,
  a diagram or a `<style>` block disappeared after someone edited it.
- The user mentions canvas annotations, sticky notes, TinyMCE, `extended_valid_elements` or
  rich-text fields.

Not for: snapshots and restores (use your own snapshot tooling), copying content between tenants
(use cloning-turbine-tenants), or building the playbook itself (use building-turbine-playbooks).

## Inputs

- The whole canvas URL (preferred), or origin, account id, tenant id and the component or solution
  id. The URL carries host, account and tenant, so a bare id invites a wrong-tenant write.
- A PAT from `.env`, sent as the auth header. Never in code or chat. The `{CORE}` and `{ORCH}` base
  paths are defined in [references/storage-and-envelope.md](references/storage-and-envelope.md).
- The card text, and which action each card anchors to. Default: the entrypoint action.
- Whether the tenant is production. Ask; do not assume.
- For an HTML question: the HTML and the surface (annotation card by default, record rich-text
  field, or record grid), and whether a person will edit it (default: assume yes).

## Process

1. **Resolve the document.** Read the URL with the table in
   [references/storage-and-envelope.md](references/storage-and-envelope.md). A 24-hex
   `playbook-editor` id is a flow playbook, which never holds annotations. Stop and ask: "Can you
   send the component or solution canvas link instead? (recommended: yes, the whole URL)".
2. **Read the action names** with `GET {ORCH}/v1/playbook/{id}`. Every `elementId` needs a real action.
3. **Confirm the target and snapshot.** Ask one question at a time with a recommended answer:
   "Write to `<tenant name>` (`<tenant-uuid>`)? (recommended: yes, if that is the tenant in your
   canvas URL)", then "Is it production? (recommended: treat it as production until you say
   otherwise)". Snapshot with your own snapshot tooling, and save the GET from step 4 as a local
   "before" file.
4. **GET the whole Core document** (`{CORE}/solution-builder/components/{id}` or
   `…/solutions/{id}`).
5. **Build each card.** Stable `id` per card, `nodeType:"action"`,
   `elementId:"<playbookId>-<actionName>"`, `playbookId`, and a distinct
   `(elementId, offsetX, offsetY)` so the first UI save does not stack them. Fields:
   [references/storage-and-envelope.md](references/storage-and-envelope.md).
6. **Size each card** with the numbers in [references/geometry.md](references/geometry.md).
7. **Write durable HTML.** Inline `style` only, `color` and `background` set together, no inline
   SVG for anything that matters. Patterns: [references/authoring-patterns.md](references/authoring-patterns.md);
   what each editor keeps: [references/rich-text-editors.md](references/rich-text-editors.md).
8. **Merge and PUT the whole document.** Replace only the cards you own (same id or marker), keep
   every other annotation, and PUT `{...before, annotations:[…]}`. Never send `{annotations:[…]}`
   alone. From a script: [references/build-script.md](references/build-script.md).
9. **Read back and verify** (see Verification).
10. **Stop and report** when every card verifies, or at the first failed check. Do not retry a
    failed PUT with a different payload shape without telling the user.

For an HTML-only question, skip the writes: name the surface, classify the markup with
[references/rich-text-editors.md](references/rich-text-editors.md), and offer durable replacements.

## Output

- The updated Core document on the tenant, with one annotation per card and no duplicates.
- A short report: document id, tenant (confirmed), card count, each card's `elementId` and offsets,
  the verification results, and the rung reached (built, deployed, verified by GET-back).
- For an HTML question: each element's outcome on edit (kept, reformatted, lost) and replacement
  HTML for anything lost that matters.
- Done when the read-back passes every check below.

## Verification

- **Read-back:** GET the document again. Each card `id` you wrote appears once, and its `content`
  matches byte for byte.
- **Anchors resolve:** intersect the playbook's action names with every `elementId`. A dangling
  `elementId` stores and returns 200, so the write alone proves nothing.
- **Offsets distinct:** no two cards share `(elementId, offsetX, offsetY)`.
- **Others untouched:** every annotation you did not own is still there.
- **Fits:** the check in [references/geometry.md](references/geometry.md). Byte-exact content and
  visible content are separate claims.
- **Durability (optional):** on a non-production canvas, type one character in a test copy of the
  card, save, GET it back and compare the element structure with what you wrote.

## Example

```json
{
  "id": "<stable id from document id and key>",
  "content": "<div data-sas-card=\"ingest-gate\" style=\"border-left: 3px solid #d13438; padding: 6px 10px; background: #fde7e9; color: #1b1b1b;\"><strong>Ingest gate</strong><div style=\"font-size: 12px;\">Disabled until the customer supplies the API asset.</div></div>",
  "elementId": "<playbookId>-transformation",
  "nodeType": "action",
  "playbookId": "<playbookId>",
  "offsetX": -200,
  "offsetY": -50,
  "width": 480,
  "height": 120
}
```

GET the component, replace any card with this `id` or marker, PUT the whole document, then GET it
back and confirm the `id` appears once, the content is byte-exact and `transformation` is a real
action name.

## When to read what

| Need | Read |
|---|---|
| Storage, URL ids, finding a component, envelope fields, coercion trap, clone remap | [references/storage-and-envelope.md](references/storage-and-envelope.md) |
| Size clamp, chrome reserve, declared height, maximum content height | [references/geometry.md](references/geometry.md) |
| View path vs edit path, the three editor surfaces, what survives, security posture | [references/rich-text-editors.md](references/rich-text-editors.md) |
| Card content and HTML patterns that survive an edit | [references/authoring-patterns.md](references/authoring-patterns.md) |
| Idempotent cards from a build script, and verifying them | [references/build-script.md](references/build-script.md) |

## Gotchas

- **Annotations are not in the playbook.** A playbook PUT can never create, change or delete one.
- **The Core PUT is a whole-document write.** `{annotations}` alone wipes `name`, `uid`,
  `playbookId` and the heroAI flags.
- **Random ids plus append means duplicates.** Use a stable id and a `data-sas-card` marker, and
  replace your own cards on every run.
- **There is no durable free-floating note.** `nodeType:"playbook"` becomes `action` on the first
  UI save, and cards nobody dragged land on one shared offset.
- **Nothing is validated.** Wrong `nodeType`, wrong `playbookId`, dangling `elementId` and unknown
  keys all store with 200. `position` and `dimension` objects do not exist.
- **Clone trap.** `elementId` and `playbookId` embed source ids; remap them or every note orphans.
- **One keystroke in the annotation editor removes inline SVG**, and its toolbar cannot rebuild a
  rich card. If a canvas depends on API-written cards, say so on the canvas.
- **The surfaces differ.** The annotation editor, the record rich-text editor and the record grid
  each keep different markup; do not generalise from one.
- **Re-PUTting a scripted layout can discard manual drags.** Reuse stored offsets and sizes for
  cards that already exist.
- **Do not call the content safe.** Treat annotation and rich-text content as untrusted HTML.

## Undo

- **Before writing:** snapshot with your own snapshot tooling and keep the GET of the Core document
  as a local "before" file.
- **To revert:** PUT the saved "before" document back whole, then GET it and compare `annotations`.
  The archive restore path writes `playbookSrc`, not annotations, so the saved Core document is the
  way back.
- **Cannot be undone:** a manual layout a scripted re-PUT overwrote, unless it is in the "before"
  file, and content a person gutted in the UI editor. Regenerate that from the build script.

## Related skills

- Before: building-turbine-playbooks (creating the component or playbook the cards anchor to);
  your own snapshot tooling (snapshot).
- After: validating-turbine-content (validate the build); cloning-turbine-tenants (remapping
  annotations when recreating content in another tenant).
- With: setting-turbine-user-agent (the User-Agent header on the build script's tenant requests).

## Learnings

- After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review
  it, and scrub customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
