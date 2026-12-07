---
name: previewing-turbine-widgets
description: 'Previews and checks Lit widgets offline. Use for "preview this widget" or "render check says clean but it looks empty". Not for dashboard design (use designing-turbine-dashboards).'
metadata:
  version: "2.1.1"
  pack: external
  status: stable
---

# Previewing Turbine widgets

Renders a Swimlane Lit widget offline with Turbine-style Preview Record Data and Preview Context Data.
You produce a mounted widget, a log of the host calls it made, and a render-check verdict with a
screenshot.

## When to use

- Rendering, debugging or QA-ing a Lit widget before it goes to a tenant.
- The user mentions Preview Record or Context Data, or host methods such as `updateRecordValue`,
  `triggerSave`, `triggerButton`, `openRecord` or `executeComponent`.
- A widget won't load locally, or a render check says clean but the widget looks empty.
- Proving which host calls an action widget makes, without touching a tenant.

Not for deciding whether a dashboard needs a widget, or writing one from a plain-language ask
(use designing-turbine-dashboards).

## Inputs

- The widget's `.js` source.
- Preview record and context JSON. Use synthetic data, or a redacted copy from your own tenant
  ([references/preview-data-and-fixtures.md](references/preview-data-and-fixtures.md)).
- What should be visible, what should be disabled, and which host calls an action should make.
- Default: offline, no tenant writes, no credentials in preview JSON or widget code.

## How widget auth works

`contextData.token` is the literal string `'<<deprecated>>'`. Never send it as a credential, and
never put a PAT in widget code: the code is exported with the app.

- Writes and actions go through host methods (`updateRecordValue`, `triggerSave`, `bulkCreate`,
  `openRecord`, `newRecord`, `executeComponent` and others). The Turbine app performs them.
- A widget that fetches the tenant API itself sends no credential header and relies on the runtime's
  session. Test that on your tenant before you depend on it.
- In the local harness, the dev server's proxy adds `Private-Token` from `.env` on the server side.
  The browser never sees the PAT.

## Process

1. Start the harness. With this repo checked out:
   `cd tools/swimlane-lit-preview && npm install && npm run dev` (port 7676).
   Without the repo, use your own page with an importmap for `@swimlane/swimlane-element@2` and `lit@2`.
   If you have neither, stop and say what is missing.
2. Load the widget: upload or paste it, or pick it from Repo widgets (`.js` files in `widgets/`).
3. Load preview data: pick a sample, or edit the context and record JSON and apply it.
   Stop on any parse error, exception or unhandled rejection. A blank page is not a result.
4. Interact. Every host method is stubbed and logged in the QA log; nothing reaches a tenant.
5. Run the headless check with a behaviour script
   ([references/render-check.md](references/render-check.md)):
   `node scripts/render-check.mjs --widget <file> [--fixture ACR] [--type report] --script checks.mjs`.
   It needs Playwright's browser once: `npx playwright install --only-shell chromium`.
6. For action widgets, assert behaviour, not mounting: what is disabled, the order and arguments of
   recorded calls, and that the rejected-input path makes no prohibited call.
7. Stop and report when the checks pass and the screenshot shows real data, or at the first failure.
   Say what is proven (mounts, sizes, makes the right calls) and what is not (the live tenant form).

When you need to ask something, ask one question with a recommended answer, for example
"Use synthetic record data for this offline check? (recommended: yes)".

## Output

- `render-check.png`, a screenshot of the page after the last change.
- The QA log or check output: preview data used, recorded host calls, errors, each check's result.
- A short report: widget, preview data, verdict, measured size, recorded calls and known gaps.
- Done when the checks pass, the screenshot shows populated content, and an action widget's calls
  are asserted, including the rejected path.

## Verification

- No mount errors or unhandled rejections during the check.
- Content is really there: shadow-DOM size or option counts match what the data should produce.
- For action widgets, `window.__CALLS__` order and arguments are asserted, including the rejected path.
- The preview data matches the app's current fields.
- The check ran against the current build (cache-busted import, a per-build marker).
- No tenant writes were made.

## Example

Check a record widget with a button picker:

1. Set `contextData.application.buttons` to an array such as `[{"id":"preview-button-id","name":"Run action"}]`.
2. Write `checks.mjs` that opens the picker, chooses "Run action" and clicks Run, then asserts
   `calls()` equals `updateRecordValue`, `triggerSave`, `triggerButton` in that order, and that the
   `triggerButton` entry's `id` is `preview-button-id`, not `Run action`.
3. Add a second case with an invalid input and assert no `triggerButton` call.
4. Run `node scripts/render-check.mjs --widget my_widget.js --script checks.mjs`, keep the screenshot,
   and report that this proves offline behaviour, not the live form.

## When to read what

| Need | Read |
| --- | --- |
| The check script, `__CALLS__`, answering tenant calls offline, stale builds, Playwright | [references/render-check.md](references/render-check.md) |
| Import resolution, importmap prefixes, two copies of Lit, the tenant proxy | [references/harness-internals.md](references/harness-internals.md) |
| Preview data shape, `buttons`, fixture variants, keeping tenant data out of git, sample records | [references/preview-data-and-fixtures.md](references/preview-data-and-fixtures.md) |
| Record-form patterns: hiding the slot, constructor traps, reference tables | [references/widget-patterns.md](references/widget-patterns.md) |
| Exports (print, Word), editable content, external posts, attachment hashing | [references/advanced-widget-checks.md](references/advanced-widget-checks.md) |

## Gotchas

- "It won't load" depends on how it was loaded. Vite's resolver and the page importmap resolve the
  same import differently.
- A syntax check is not enough. Measure the DOM.
- A stale context fixture renders an empty picker and still reads "render clean". Refresh preview
  data after any app schema change.
- `contextData.application.buttons` must be an array of `{id, name}`, not `true`.
- A missing path can come back as `200 text/html` (the dev server's fallback). Check the content type.
- The first check after the dev server starts can mount twice. Warm it before trusting call counts.
- A long-running dev server can serve a stale build. Cache-bust the import and assert a build marker.
- A PAT does not sign the tenant web app in, so the live form cannot be inspected headless.
- Fixtures built from your tenant hold live data. Redact them and check `git check-ignore -v` before
  committing.

| Excuse | Reality |
| --- | --- |
| "It parses, so it works." | Parse-clean code can still render wrong. |
| "The checker said render clean." | A dropdown with zero options passes a mount check. |
| "It rendered, so the guard works." | A widget with the guard deleted renders too. |
| "I restarted the browser." | The stale copy can be in the dev server's cache. |

## Related skills

- Before: designing-turbine-dashboards (native chart or widget, and the first widget source).
- With: building-turbine-playbooks (deploying the widget to an app or report).
- After, if the widget ships inside a component or flow: validating-turbine-content.

## Requirements

- The harness lives in this repo at `tools/swimlane-lit-preview`; a plugin install of the skills does
  not include it. Without it, use your own page and say so in the report.
- Node.js and npm. Playwright's browser is optional and only needed for the headless check.

## Learnings

- After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review it,
  and remove customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
