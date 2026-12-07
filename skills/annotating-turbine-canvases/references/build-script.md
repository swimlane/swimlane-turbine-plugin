# Writing cards from a build script

Contents: what makes a rebuild safe; the recipe; verifying; common failures.

Annotations are an optional convention. If you add them as part of a build, write them so that
running the build again replaces its own cards instead of adding copies.

## What makes a rebuild safe

- **A stable key per card.** Name each card for its purpose (`summary`, `flow-ingest`,
  `prereqs`). The key never changes between runs.
- **A stable id from the document and the key.** Derive the annotation `id` from
  `<documentId>:<key>` instead of minting a random UUID each run. The same card gets the same id
  every time.
- **A marker in the content.** Put `data-sas-card="<key>"` on the card's outer element. `data-*`
  attributes survive a UI edit, so you can still recognise the card if its id ever changes.
- **Read, merge, write the whole document.** GET the Core document, drop the cards this build owns
  (matching id or marker), add the new ones, and PUT the whole document back. Leave every other
  annotation exactly as you read it.
- **Keep human layout.** When a card already exists, reuse its stored `offsetX`, `offsetY`, `width`
  and `height`, so a person's drag or resize survives the rebuild.

## The recipe

Node 18 or later. The token and ids come from `.env` (loaded into the environment), never from code.
Set the User-Agent to name your AI harness.

```javascript
import { createHash } from 'node:crypto';

const { BASE_URL, SWIMLANE_ACCOUNT_ID: ACC, SWIMLANE_TENANT_ID: TEN, SWIMLANE_ACCESS_TOKEN: TOKEN } = process.env;
const CORE = `${BASE_URL}/api/account/${ACC}/tenant/${TEN}`;
const ORCH = `${BASE_URL}/orchestration/api/account/${ACC}/tenant/${TEN}`;
const HEADERS = {
  '<auth-header>': TOKEN,
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'User-Agent': 'Swimlane Agent Skills via <AI harness>',
};

async function call(method, url, body) {
  const r = await fetch(url, { method, headers: HEADERS, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

// Same document and key give the same UUID-shaped id on every run.
function cardId(docId, key) {
  const h = createHash('sha1').update(`${docId}:${key}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const MARKER = /data-sas-card="([^"]+)"/;

// cards: [{ key, playbookId, action, offsetX, offsetY, width, height, html }]
// html must start with an outer element that carries data-sas-card="<key>".
async function writeCards(docPath, docId, cards) {
  const doc = await call('GET', `${CORE}/solution-builder/${docPath}/${docId}`);
  const ids = new Map(cards.map((c) => [cardId(docId, c.key), c.key]));
  const prior = new Map();
  const others = [];
  for (const a of doc.annotations ?? []) {
    const key = ids.get(a.id) ?? a.content?.match(MARKER)?.[1];
    if (key) prior.set(key, a);
    else others.push(a);
  }
  const ours = cards.map((c) => {
    const p = prior.get(c.key);
    return {
      id: cardId(docId, c.key),
      content: c.html,
      elementId: `${c.playbookId}-${c.action}`,
      nodeType: 'action',
      playbookId: c.playbookId,
      offsetX: p?.offsetX ?? c.offsetX,
      offsetY: p?.offsetY ?? c.offsetY,
      width: p?.width ?? c.width,
      height: p?.height ?? c.height,
    };
  });
  await call('PUT', `${CORE}/solution-builder/${docPath}/${docId}`, { ...doc, annotations: [...others, ...ours] });
  return ours;
}
```

Call it with `docPath` set to `components` or `solutions`. Before calling it, read the real action
names with `GET {ORCH}/v1/playbook/{playbookId}` and pick each anchor from `Object.keys(pb.actions)` by
name. Do not assume the first key is the entrypoint.

Any card that carries the marker but is no longer in `cards` is removed, because this build owns it.
If two different builds write to one document, give their keys distinct prefixes.

Give new cards distinct offsets (for example, step `offsetY` by the previous card's height plus a
gap) and size them by [geometry.md](geometry.md).

## Verifying in the same run

GET the document again and check, for every card you wrote:

- Its `id` appears exactly once, and no other annotation carries its marker.
- `content` matches what you sent, byte for byte.
- `elementId` resolves to a real action name on that playbook.
- No two annotations share `(elementId, offsetX, offsetY)`.
- `width` and `height` are inside the clamp, and the content fits ([geometry.md](geometry.md)).
- Every annotation you did not own is still present and unchanged.

Fail the build step loudly if any check fails. Without the read-back, a swallowed error on the PUT
looks the same as a successful write.

## Common failures

| Symptom | Cause |
|---|---|
| Two copies of every card after a rebuild | Random ids each run and a plain append. Use the stable id and marker merge above. |
| The document lost its name or flags | The PUT sent `{annotations:[…]}` alone instead of the whole document. |
| Cards in one pile after a UI save | Shared `(elementId, offsetX, offsetY)`, or `nodeType:"playbook"`. |
| A card floats or vanishes | `elementId` names an action that does not exist; it stores without error. |
| Cards orphaned in another tenant | `elementId` and `playbookId` were not remapped (see [storage-and-envelope.md](storage-and-envelope.md)). |
