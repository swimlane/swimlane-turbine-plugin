# Where annotations live, and the envelope

Contents: storage; which id the canvas URL gives you; finding a component; the envelope; anchoring
and the coercion trap; nothing is validated; clones.

Base paths used below:

```text
CORE  {origin}/api/account/{accountId}/tenant/{tenantId}
ORCH  {origin}/orchestration/api/account/{accountId}/tenant/{tenantId}
```

## Annotations are not in the playbook

Annotations are an `annotations[]` array on the Core Solution Builder document:

- Component: `GET` / `PUT {CORE}/solution-builder/components/{componentId}`
- Solution: `GET` / `PUT {CORE}/solution-builder/solutions/{solutionId}`

They are not in `playbookSrc`, not in `meta.src`, and not in the compiled playbook from
`GET {ORCH}/v1/playbook/{id}`. There is no separate annotation route. So:

- A playbook PUT can never create, change or delete an annotation.
- The Core PUT is a whole-document write. GET the document, change `annotations`, and PUT the whole
  document back. Sending `{annotations:[…]}` alone wipes `name`, `uid`, `playbookId`, the heroAI
  flags and every other field.
- Annotations have no 255-character cap (unlike playbook and action `description`), so the canvas is
  a good home for runbook prose, within the card size in [geometry.md](geometry.md).

## The canvas URL tells you which id you have

| URL | Trailing id | Annotations? |
|---|---|---|
| `…/canvas/component-editor/<id>` | component id (17 chars, leading `a`) | Yes, on the component document |
| `…/canvas/playbook-editor/<solutionId>` | solution id (base62, leading `a`) | Yes, on the solution document |
| `…/canvas/playbook-editor/<24-hex>` | flow playbook id | Never |

Take the whole link, not just the id. It also carries the host, account and tenant, and reusing a
bare id against default connection settings can write to the wrong tenant.

## Finding a component or solution without a URL

`POST {CORE}/solution-builder/components/filter` (and `…/solutions/filter`) takes a filter object in
the body, not an RQL string. It accepts more than `name` (ids, intents and flags too), and `name`
also matches the description, so confirm the exact `name` in the results before you pick an id.
Paging uses the `page` and `size` query parameters (defaults `page=1`, `size=100`), not body fields.
Read `totalCount` and keep paging until you have that many items.

## The envelope

```json
{
  "id": "<uuid>",
  "content": "<p>Rich <strong>HTML</strong> body</p>",
  "elementId": "<playbookId>-<actionName>",
  "nodeType": "action",
  "playbookId": "<playbookId>",
  "offsetX": -400,
  "offsetY": 0,
  "width": 480,
  "height": 220
}
```

| Field | Behaviour |
|---|---|
| `id` | Client-minted UUID. The server does not generate one. Use a stable id per card so a rebuild replaces it (see [build-script.md](build-script.md)). |
| `content` | HTML string, stored byte-identical. Omitting it stores a card with no `content` key and no error. |
| `elementId` | The anchor: `"<playbookId>-<actionName>"`. |
| `nodeType` | Use `"action"`. |
| `playbookId` | The playbook the card belongs to. |
| `offsetX` / `offsetY` | Position relative to the anchored node (negative is left or above). Floats; the UI writes fractional values. |
| `width` / `height` | Flat fields, persisted. Optional. Limits in [geometry.md](geometry.md). |
| `$type` | Added by the server and returned on read. Do not send it on new cards; leave it on cards you read back. |

There is no `position:{x,y}` and no `dimension:{width,height}`. Unknown keys are dropped silently,
so a misspelled field fails without an error.

## Anchoring and the coercion trap

- `nodeType:"playbook"` with hand-picked offsets stores fine, but the first UI save rewrites it to
  `nodeType:"action"` anchored to one node.
- Cards a person did not drag by hand land on one shared offset after that save and render as one
  pile. Cards that were dragged keep their own offsets.

So anchor every card as `action` to a real action, and give each card a distinct
`(elementId, offsetX, offsetY)`.

## Nothing is validated

A wrong `nodeType`, a wrong `playbookId`, a dangling `elementId` and unknown keys all store and
return 200. A successful PUT proves nothing about anchors; intersect every `elementId` with the
playbook's action names after the write.

## Clones

`elementId` and `playbookId` embed the source playbook id. When you recreate content in another
tenant, remap both through the same id map as action references, or every card orphans silently.
Annotations travel on the Core document, so a playbook-only copy never carries them. For the full
clone path, use the cloning-turbine-tenants skill.
