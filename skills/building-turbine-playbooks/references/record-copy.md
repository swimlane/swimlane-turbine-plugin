# Copying records between apps and tenants

Contents:
- The write path
- What to drop
- Field ids and option ids
- A copy script outside Swimlane
- The same copy as an in-Swimlane component
- Sizing runs under the platform timeout
- Resuming without duplicates

Both ends are live tenants: snapshot the destination, confirm it with the user (including whether it is
production), and remember that record triggers on the destination app fire on every write
(see [record-writes.md](record-writes.md)).

## The write path

Copy with the two-step Core write from [record-writes.md](record-writes.md): `POST` to mint the record
and its tracking value, merge the source values into the minted doc's `values`, then `PUT`.

- Read the source with `GET {CORE}/app/{appId}/record/{id}`; it is the lossless shape and the
  destination accepts it on `PUT`.
- Enumerate source ids with `POST {CORE}/search` (see [record-reads-search.md](record-reads-search.md)).
- The mint already contains server-computed values for formula, expression and `calculatedDiff` fields,
  and the `PUT` rejects writing them back (`5008 "Field <name> has wrong data type."`). Strip those keys
  from `minted.values` before the `PUT`; keep the tracking value, or the `PUT` fails with
  "Tracking value is missing".
- `createdDate`, `modifiedDate`, `createdByUser` and `modifiedByUser` are top-level record properties
  restamped on save; that is expected.
- On a failed `PUT`, delete the minted record before continuing.

## What to drop

- Field types that do not port: `reference` (records in other apps), `userGroup` (per-tenant users),
  `attachment` (blob ids; re-upload instead), `comments`, `history` and `tracking`.
- Calculated fields (`formula`, `expression`, or `calculatedDiff:true`): the destination recomputes them.
  Drop a mapped pair if either side is calculated, so schema drift cannot map a value into a computed
  field. A plain `readOnly:true` field is not calculated and copies fine.
- Relax `unique` on a copy target: source rows can share a value the source never enforced
  (`400 ErrorCode 3000`).

## Field ids and option ids

- Cloning an app by appending the source's field objects verbatim preserves field ids and value-list
  option ids, so record values map one to one.
- An app built independently has different field ids, even for the same keys. Map source to destination
  by field name (or key) instead, and never copy field objects wholesale onto it: that rewrites every id
  and breaks its layout and workflows.
- A single-select value whose option id differs resolves by its value name on save, so the destination
  only needs an option with the same name. Keep the destination's option list a superset of the source.

## A copy script outside Swimlane

- About three requests per record (GET source, POST mint, PUT save). Pace it slowly and retry transient
  500s and 429s with backoff.
- One bad record must not abort the run: catch per record, log, checkpoint failed ids for retry, and add
  a circuit breaker for consecutive failures.
- A multi-hour run must survive your session: launch it as a detached process with a log file and a PID
  file, and keep no state in the driver so a restart is harmless.

## The same copy as an in-Swimlane component

The mint, merge and PUT steps port into a native `http`, `transformation` and `loop` component:
build URLs, read the source and destination app schemas, enumerate ids, prepare a field map, then loop
(read source, mint, merge, put) and publish a summary.

- Bind every `http` action to a `turbine.http_apikey` asset that injects the auth header. Do not pass a
  PAT as a run input: it lands in the run payload. The export then lists the Turbine connector, which is
  expected.
- Build the field map by name: for each portable source field, `{src: id, dst: $lookup($dstByName,
  name)}`. Bind destination fields to a variable before mapping over source fields; inside the map the
  context is a source field.
- Remap with `$merge([field_map.{ dst: $lookup(source.values, src) }])` (constructor keys are
  evaluated), then `$merge([minted.values, remapped])` after stripping computed keys.
- An `http` body ref that resolves to an object is sent as JSON; no `$string()` needed.
- Run one source page per run: a `Chunk_Index` input (0-based `/search` page) and a `Page_Size`, with
  `Done` published when a page comes back short.
- There is no `on-failure`, so a bad record fails the chunk, and `create` is not idempotent: re-running a
  chunk duplicates what it already wrote. Resume as below.
- Leave `parallel:false` on the loop unless you have proven the write path holds; parallel writes hit
  500s under load.

## Sizing runs under the platform timeout

`timeout:0` in `playbookSrc` does not mean no timeout: the platform caps a run (about 60 minutes), and a
run past it ends with `status:"timeout"`. Measure the per-record cost on the actual tenant (it depends on
region and load, plus a fixed cost per run for the schema reads and enumeration), then size `Page_Size`
so a page finishes well inside the cap. A page of 1000 records commonly does not.

## Resuming without duplicates

Run history cannot tell you what a timed-out run wrote (inputs are elided to a size stub), so reconcile
from the data:

- Pick a business key and verify it is unique on the source first; a single id field may not be. A
  composite (for example id plus first-created) often is.
- Before every run, project that key from source and destination (`/search` with `columns`), find the
  first missing source record, and derive `Chunk_Index` and a start-tracking floor from it. A
  `Start_Tracking_Number` input that filters the page client-side (sort by numeric `trackingId`, keep
  `>= floor`) lets the next run skip what already landed.
- The rank-to-tracking arithmetic only holds if source tracking ids are contiguous
  (`last - first + 1 == count`); otherwise map the chunk from the enumerated order.
- Refuse to fire when the floor falls outside the chunk's range, and after each run assert rows written
  equal distinct records gained.
- Stopping the driver does not stop a run: once triggered, the component runs to completion server-side.
  Check for an in-flight run before triggering (in-flight status can read `active`, not only `running` or
  `queued`), and wait for it rather than starting a second one that writes the same records.
