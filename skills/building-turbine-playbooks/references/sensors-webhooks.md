# Sensors and webhooks

Contents:
- Routes
- Identity: type, name and sharingUid
- Create, update and copy a webhook sensor
- Webhook security
- What a webhook request looks like in `$event`
- Flow-event sensors
- A sensor can disappear after a flow save

Sensors live only on orchestration (`{ORCH}`, defined in [tenant-inventory-api.md](tenant-inventory-api.md)).
There is no Core `/sensor` and no `/v2/sensor`. Import collisions on sensors (`21012`) are in
[content-exchange-issues.md](content-exchange-issues.md).

## Routes

| Call | Result |
| --- | --- |
| `GET {ORCH}/v1/sensor`, `POST {ORCH}/v1/sensor/rql` | List (page RQL as in [tenant-inventory-api.md](tenant-inventory-api.md)). |
| `GET {ORCH}/v1/sensor/{id}` | Read one. |
| `POST {ORCH}/v1/sensor` | Create, 201. |
| `PUT {ORCH}/v1/sensor/{id}` | Update in place, 200; the id stays and `meta.audit.version` increases. |
| `DELETE {ORCH}/v1/sensor/{id}` | Delete, 200. |

Bulk and copy routes also exist on current versions. If a PUT answers
`400 OpenApiInvalidRequestException`, the body does not match the request schema; start from a GET
of the same sensor and change only what you mean to.

## Identity: type, name and sharingUid

- **`sensor.name` is the type** (`custom_webhook`, `flow_event`). The name a person gave it is
  `meta.name`, with the label in `meta.title`. "They're all called custom_webhook" means you read the
  wrong field.
- **A flow binds a sensor by the `meta.name` string,** not by id:
  `"triggers": {"sensors": [{"Receive_Record": {"if": true}}]}`. Two flows that name the same string
  share one webhook. Renaming a sensor orphans every flow that names it, so check `triggers.sensors`
  across all flows first. The two must match byte for byte or the flow never fires.
- **`meta.sharingUid` is the cross-tenant identity, and the server assigns it.** Sending one on
  create is a 400. A replacement for a lost sensor gets a fresh uid, so content packages later treat
  it as new content and create a duplicate on each destination instead of updating.
- **The callback URL embeds `meta.sharingUid`:**
  `…/tenant/{ten}/webhooks/v1/webhook/{sharingUid}/{meta.name}`. Use the sharingUid, not the record id.
- **POST does not upsert, and duplicate `meta.name` values are allowed.** A same-named create is not
  refused for you.
- Deleting and recreating a webhook on the canvas does not rewrite downstream nodes (which read
  `$event.data.body…`, not the sensor name). What goes stale is the flow's `triggers.sensors` entry.

## Create, update and copy a webhook sensor

A `custom_webhook` sensor is a self-contained document: `docSchemaVersion`, `id`, `meta` (the
instance: name, title, enabled, auth, connector, sharingUid), and `sensor` (the template:
`schema: "sensor/1"`, `name: "custom_webhook"`, `inputs`, `events.request`, `type: "webhook"`).
It does not need an owning flow (`meta.triggeredPlaybooks` can be null).

To create one, clone a live webhook sensor from the same tenant:

1. `GET` or RQL an existing `custom_webhook` sensor and deep-copy it.
2. Remove `id`, `meta.sharingUid`, `meta.audit` and `eventLastReceivedDate`.
3. Set `meta.name`, `meta.title`, `meta.enabled: true`, and `meta.inputs` (`{}` or a complete auth
   object; see below).
4. Keep `sensor` and `meta.connector` from the target tenant's own documents (the `turbine`
   connector from `POST {ORCH}/v1/connector/rql`); they can differ between tenants.
5. `POST {ORCH}/v1/sensor`. The 201 response carries the new `meta.sharingUid`.

To copy a sensor to another tenant: POST the clone in the target, then use `PUT` with the target
sensor's id to overwrite it later. Remap `meta.triggeredPlaybooks`, which holds same-tenant
playbook ids that dangle in the target, or omit it. A lone sensor has no `.ssp` export entry point.

`meta.inputs` is validated against the sensor's own `inputs` schema. `basic` auth needs both
`username` and `password`; setting one gives `400 SchemaError "must have required property 'password'"`.

## Webhook security

- `meta.inputs: {}` means no authentication: anyone with the URL can post. The schema offers
  `basic` and `sharedSecret` (in a body field or a header; plaintext, base64 or JWT). Configure one
  whenever the sender supports it.
- The sensor does not verify vendor request signatures. When signature checking is not available,
  gate the flow's `if` on stable payload fields (an app or team id) as a weak extra check.
- Parse a JSON string from the request with `$stringJsonParse($string(...))`, never `$eval`.
  `$eval` evaluates its input as a JSONata expression, so on an open endpoint it lets anyone run
  expressions. `$stringJsonParse` returns undefined on malformed input; guard for that.

## What a webhook request looks like in `$event`

The event schema is `request.{url: {href, protocol, hostname, port, pathname, query, hash}, headers, body, method}`,
with `method` either `GET` or `POST`. Decide which one the sender uses before you write the parse
transform:

- **POST with JSON** lands in `$event.data.body`.
- **GET** (a browser link click) lands in `$event.data.url.query`, and `body` is empty.
- **POST `application/x-www-form-urlencoded`** is decoded into `$event.data.body` as an object of
  strings. A field that carries JSON (for example a single `payload` field) is still a string and
  needs `$stringJsonParse`.

A transform `data` ref that resolves to undefined is dropped without an error, so reading the wrong
place gives a transform that silently returns `{}`. Button-specific payloads (Slack, Teams) are in
[messaging-buttons.md](messaging-buttons.md).

## Flow-event sensors

A `flows` trigger and an `emitEvent` action reference a flow-event sensor by name. If it does not
exist, both `POST` and `PUT /v2/playbook` return 404 `Sensor "X" could not be found`, and a
hand-built `POST /v1/sensor` is rejected. The sensor is provisioned only by the playbook create:

```json
"dependencies": {
  "schemas": [ { "jsonSchema": "{...event payload schema...}", "sharingUid": "<uuid>" } ],
  "sensors": [ {
    "docSchemaVersion": 1,
    "sensor": { "schema": "sensor/1", "name": "flow_event", "title": "Flow Event",
                "inputs": {"type": "object"}, "events": {"flow": {"type": "object"}}, "type": "flow" },
    "meta": { "enabled": true, "name": "Block_Sender_Event", "title": "…",
              "connector": { "name": "turbine", "containerImage": {
                "name": "<from this tenant's turbine connector>", "digest": "<same>" } } },
    "eventSchemaReferenceIds": { "flow": "<same uuid as schemas[].sharingUid>" }
  } ]
}
```

- `meta.name` is the event name that the trigger and `sensorName` use.
- `meta.connector` must match the tenant's installed `turbine` connector. Copy it from an existing
  `flow_event` sensor (filter on `meta.connector.name === "turbine"`); a wrong value is a 400.
- Create with `POST /v2/playbook` carrying `dependencies.sensors`, then attach the flow to its
  solution as in [flows-solutions.md](flows-solutions.md) (Create a flow inside a solution).
- A `PUT` does not provision the sensor. The emitter only needs `sensorName` to match.
- **Cascade trap:** the sensor belongs to the flows that declared it. Deleting every declaring flow
  deletes the sensor, and deleting a solution's last flow deletes the solution. Keep at least one
  owning flow.
- For some packaged sender flows, the sensor's `meta.enabled` is what lets the flow consume events;
  set it with `PUT /v1/sensor/{id}`.

## A sensor can disappear after a flow save

A webhook named by two flows can return 404 after one of those flows is re-PUT to point at a
new sensor, while the other flow still names it. Re-PUTting the still-referencing flow does not bring
it back. Nothing errors: the PUT is a clean 200 and ingestion simply
stops.

- Snapshot sensors (your own snapshot tooling) before any trigger change, and re-list
  `…/v1/sensor` after every flow PUT.
- Repair with a fresh POST cloned from the snapshot (drop `sharingUid`, `audit`,
  `eventLastReceivedDate`). That restores function but not identity (see sharingUid above).
