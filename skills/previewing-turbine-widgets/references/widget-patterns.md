# Record-form widget patterns

Contents: hiding the layout slot; widgets whose constructor touches the element; reference tables;
inlined engines; extending a hosted widget; what a PAT cannot prove.

## A widget that hides itself must hide its layout slot

Returning an empty template, or setting `this.hidden`, leaves the record layout's widget wrapper and
its top margin in place. In a block container the empty margin collapses into its neighbour's; in a
flex column it doubles the gap.

- Walk up from the host, crossing shadow roots with `getRootNode().host`, to the first layout wrapper,
  and set `style.display = 'none'`.
- Clear it when the widget shows again, and in `disconnectedCallback`.
- Start hidden until `this.record` arrives, so no empty card flashes.
- Lit keeps updating a host inside a hidden slot, so it can un-hide itself when the gating field changes.
- Prove it offline in block and flex containers, with a baseline empty slot the check expects to fail.

The record form's class names are not a public contract. Bail out quietly if the wrapper is not found,
and look at the live form before calling it verified.

## A constructor that touches the element cannot mount through `createElement`

A widget whose constructor sets attributes or styles on itself makes `document.createElement(tag)`
throw `NotSupportedError: The result must not have attributes`. That is the harness, not the widget.
Mount it through the parser instead: define a subclass under a new tag
(`customElements.define(newTag, class extends Widget {})`), set `mount.innerHTML = '<new-tag></new-tag>'`,
then assign `record` and `contextData`. Clear the errors from the harness's failed first mount.

## A reference-field table is one call

With `{CORE}` = `{origin}/api/account/{acc}/tenant/{ten}`,
`POST {CORE}/app/{targetAppId}/record/{thisRecordId}/references` with `{ fieldIds, recordIds }`
returns `[{ recordId, applicationId, values: { <fieldId>: value } }]`, limited to `fieldIds`.

- Selection values come back as `{ id, value }`; display `.value`.
- Get `targetAppId` from the reference field's `targetId` in `contextData.application.fields`, and
  resolve column keys to field ids from the target app.
- A reference value can be bare ids (record GET) or `[id, appId, name]` tuples (search). Accept both.
- The call has no supported widget token. It relies on the runtime's session; test it on your tenant,
  and render a clear empty state when it fails.

## An inlined engine only changes when the widget code is redeployed

A widget that re-analyses a saved field on open shows panels from its current engine, while the
saved score fields stay as written. A fix to the engine is invisible on existing records until the
widget's `code` is replaced. Redeploy by swapping only that widget's `code` in the fetched app
document, and check that the rest of the layout is unchanged.

When you add rows to a generated demo dataset, timestamp them at or before its latest event, never
"now", or engines that anchor time windows on the latest event slide every existing demo out of range.

## Extending a hosted widget

The docs describe importing a hosted widget from its CDN URL and overriding settings in `setConfig()`
([Widget Code Structure](https://docs.swimlane.com/turbine-user-guide/widget-code-structure.md)).

- To restyle it, extend `static get styles()` and return `[super.styles, css\`…\`]`.
  Hosted styles may need `!important` to override inline values.
- To clone one into inline code, inline every relative module it imports. Code that builds URLs from
  `import.meta.url` breaks once pasted; use absolute URLs instead.

## A PAT does not sign the web app in

Sending `Private-Token` from Playwright does not create a UI session, so the live record form cannot
be inspected headless. Offline proofs must say that the live form was not checked.
