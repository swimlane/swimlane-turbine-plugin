# Headless render check and behaviour checks

Contents: running the check; recorded host calls; behaviour scripts; answering tenant calls offline;
card clip check;
screenshots; stale builds; double mounts; Playwright's browser.

## Running it

From `tools/swimlane-lit-preview`, with `npm run dev` running:

```bash
node scripts/render-check.mjs --widget my_widget.js [--fixture ACR] [--type record|report] \
  [--width 900] [--out render-check.png] [--script checks.mjs]
```

- `--widget` is required: a file name under `widgets/` or a repo-relative path.
- `--fixture ACR` loads `fixtures/{record,context}.ACR.sample.json`; without it, the generic samples.
- `--type report` loads `fixtures/report[.ACR].sample.json` into `this.report` and sets the widget
  type, so record-only host methods throw as they do in Turbine.
- It mounts one widget in `render-check.html`, fails on mount errors and unhandled rejections,
  measures the shadow DOM, prints the recorded calls and writes the screenshot.

## Recorded host calls

`render-check.html` replaces every host method with a stub that resolves without touching a tenant
and appends to `window.__CALLS__`, in call order:

- every entry: `{ fn, args }`
- `updateRecordValue` and `addComment` also carry `key` and `value`
- `triggerButton` also carries `id`. The host matches buttons by id, so assert it is an `id` from
  `contextData.application.buttons`, not a button name.

Stubbed: `updateRecordValue`, `addComment`, `triggerButton`, `triggerSave`, `triggerIntegration`,
`triggerNotification`, `navigate`, `openRecord`, `newRecord`, `bulkCreate`, `bulkUpdate`,
`executeComponent`, `checkAuthorization`.

The real host coerces whatever a widget emits, so this is the only place to prove the emitted shape:
for example that a single-select writes a bare string, not `{id, value}` or an array.

## Behaviour scripts

`--script` loads a module whose default export receives `{ page, calls, ok, fail }`.
`window.__EL__` is the mounted element.

```javascript
export default async ({ page, calls, ok, fail }) => {
  const disabled = await page.evaluate(() =>
    window.__EL__.shadowRoot.querySelectorAll('option[disabled]').length);
  disabled === 7 ? ok('7 options disabled on a closed record') : fail(`disabled=${disabled}`);

  await page.evaluate(() => window.__EL__.shadowRoot.querySelector('button.run').click());
  const seq = (await calls()).map((c) => c.fn);
  const i = seq.indexOf('triggerSave');
  i > seq.indexOf('updateRecordValue') && i < seq.indexOf('triggerButton')
    ? ok(`order ${seq.join(' -> ')}`) : fail(`order ${seq.join(' -> ')}`);
};
```

- Compare indices, not just presence, when order matters. A button whose flow reads the record must
  fire after `triggerSave`, or it reads a stale value.
- Assert the rejected-input path explicitly. A widget that silently accepts bad input renders fine.
- The stubs do not change the fixture record. A widget that resets local state after saving shows the
  pre-save value, as a host that does not refresh `this.record` at once would.

## Answering tenant calls offline

A widget that fetches data can be tested offline by letting Playwright answer its requests:

- `page.route()` the tenant API paths and serve responses from the same generator your deploy script
  uses. Return selects as option ids and references the way Core returns them.
- Fail the check if a request carries an `Authorization` or `Private-Token` header, or the value
  `<<deprecated>>`. A widget must not send credentials.
- To test a button round trip, switch the record route to the flow's write-back once
  `triggerButton` has fired, then assert the widget re-reads and renders it.

## Card clip check

The harness mounts the widget in an unclipped page, so a full-height widget that overshoots its card
passes there and still loses its bottom rows on a dashboard. Rebuild the card in a behaviour script:
a fixed-height `overflow: hidden` box, a title bar, and a `height: 100%` body holding the widget.

```javascript
export default async ({ page, ok, fail }) => {
  const r = await page.evaluate(async () => {
    const el = window.__EL__;
    const card = document.createElement('div');
    card.style.cssText = 'height:900px;overflow:hidden;display:flex;flex-direction:column';
    const bar = document.createElement('div'); bar.style.cssText = 'height:44px;flex:none';
    const body = document.createElement('div'); body.style.height = '100%';
    card.append(bar, body); el.parentElement.insertBefore(card, el); body.append(el);
    window.dispatchEvent(new Event('resize'));
    await new Promise((res) => setTimeout(res, 700));
    el.scrollTop = el.scrollHeight;
    await new Promise((res) => setTimeout(res, 100));
    const last = [...el.shadowRoot.querySelectorAll('*')].pop().getBoundingClientRect().bottom;
    return { card: card.getBoundingClientRect().bottom, host: el.getBoundingClientRect().bottom, last };
  });
  r.host <= r.card && r.last <= r.card ? ok('bottom of the widget scrolls into view')
    : fail(`clipped: ${JSON.stringify(r)}`);
};
```

Moving the element into the box disconnects and reconnects it, which also proves the widget re-arms its
resize handling on connect.

## Screenshots

Screenshot the page, not the element. When a widget fails to mount, `#mount` has zero height and an
element screenshot waits for visibility instead of showing the failure.

## Stale builds

A long-running dev server can keep serving its earlier transform of a rebuilt file, so a check passes
on the previous build. Restarting the browser does not help. Cache-bust the import
(`--widget dist/widget.js?build=<mtime>`) and, before asserting anything, check for a per-build
marker in the served file. If you restart the server, wait for the port to free first.

## Double mount on the first run

When the first page pulls a dependency Vite has not optimized yet, Vite logs
`optimized dependencies changed. reloading` and the page reloads mid-test, so every call happens
twice. Warm the server with one throwaway run before trusting call counts.

## Playwright's browser

`npm install` does not download a browser. Install the headless shell once:

```bash
npx playwright install --only-shell chromium
```

"Executable doesn't exist" names the build Playwright wants. If you just installed it, compare that
build number with your browser cache, and check that `PLAYWRIGHT_BROWSERS_PATH`, if set, points at the
cache you installed into.
