# Optional: sample records for a new app and dashboard

Contents:
- When to offer it
- What a sample record looks like
- How many, and which states
- How to seed
- A flag to skip it
- Removing the samples
- Using the samples to check the dashboard

A dashboard on a new, empty app renders zeros, which looks the same as a broken dashboard. A few
realistic sample records let you and the user check the dashboard on first look. Seeding is optional
and is not a condition for shipping a build.

## When to offer it

- Ask the user one question, with a recommended answer, before writing any sample record. Seed only on an
  explicit yes.
- Never seed into a production tenant. Confirm the tenant and whether it is production first.
- Check what record triggers on the app will fire for each create (see
  [record-writes.md](record-writes.md)); a sample record can start real outbound actions.
- Do not seed into an app that already holds real data.

## What a sample record looks like

Realistic values, recognisable to the people who will use the dashboard, and clearly marked as samples
in a text field (for example a summary that starts with "Sample:"). For a control-validation app:

```json
{
  "control_id": "SCV-002",
  "control_category": "Phishing-Linked Identity Attack",
  "cadence": "Monthly",
  "status": "Pass",
  "evidence_count": 7,
  "risk_score_delta": 66,
  "result_summary": "Sample: identity risk alert raised 4 minutes after credential entry."
}
```

A single `TEST-001` record with lorem ipsum proves the write path and nothing else: it does not exercise
tile counts, sorting, drill-down or color bindings.

## How many, and which states

Three to five records, at least one per state the dashboard renders (for example pass, fail, waiting and
error), with some variety in the fields people sort and filter on. More than that turns into a stress
test.

## How to seed

For a handful of records, single Core writes are simplest. Key `values` by field id (resolve ids from
`GET {CORE}/app/{appId}`), and follow the two-step write in [record-writes.md](record-writes.md) when a
record has value-list, list or reference values.

```javascript
async function seedSampleRecords({ c, appId, records }) {
  for (const values of records) {
    const resp = await c.post(`${c.CORE}/app/${appId}/record`, {
      $type: 'Core.Models.Record.Record, Core', applicationId: appId, values,
    });
    assertOk(resp, 'seed record');
  }
  const search = await c.post(`${c.CORE}/v2/record/search`, {
    applicationId: appId, limit: 100, offset: 0,
  });
  const found = search.body?.records?.length ?? 0;
  if (found < records.length) throw new Error(`seed verify: expected ${records.length}, got ${found}`);
  console.log(`seeded ${found} records into ${appId}`);
}
```

Search can trail a write by a moment; poll briefly before failing the check
(see [record-reads-search.md](record-reads-search.md)).

## A flag to skip it

A builder that can seed should seed only when asked, so a rebuild after real data starts flowing does not
add samples:

```javascript
const seed = process.argv.includes('--seed');
if (seed) await seedSampleRecords({ c, appId: state.app.id, records: SAMPLE_RECORDS });
```

## Removing the samples

Deleting the app removes its records. To keep the app and clear only the samples, delete each one with
`DELETE {CORE}/app/{appId}/record/{recordId}`, using the ids you recorded when you created them.
Remove the samples before real data starts flowing.

## Using the samples to check the dashboard

With known sample values, each card has an expected result:

- Tile counts match the states you seeded; a tile showing 0 means its field binding is wrong.
- Sorting a numeric column gives the order you expect; a wrong order means the widget coerces types.
- Opening a record shows its details; a blank panel means the record-fetch path is broken.
- A filter returns the expected rows; an off-by-one means it filters the wrong field.
