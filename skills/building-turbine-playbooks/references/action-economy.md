# Action economy: designing for what the customer is billed

Contents:
- What the meter counts
- The levers, in order of how much they save
- What not to cut
- Reporting cost to a customer

Customers are commonly billed on action count, so the shape of a playbook is a line
on their invoice. Treat it as a design constraint from the first sketch. Where saving
actions conflicts with the correctness rules in
[conditionals-failures.md](conditionals-failures.md) and
[record-writes.md](record-writes.md), correctness wins and you say what
the design costs.

## What the meter counts

The meter counts executions, not nodes. The
[Actions Dashboard](https://docs.swimlane.com/actions-dashboard.md) (Admin Panel,
Usage, Actions) reports "Total Action Runs: the total number of action executions"
per tenant, playbook, flow, action and connector, with failed runs and average
duration.

1. A node costs nothing until it runs, and costs again every time it runs. A 34-node
   flow firing twice a day is cheaper than a 6-node flow inside a loop over 500 items.
2. Native actions are metered too; the Connector column includes Swimlane. Record
   reads and writes are not free.
3. Failed runs are still runs. A flow retrying against a dead credential bills the
   whole time it fails.
4. A component call is not free and does not hide its inner work. The parent's
   `type: "playbook"` job counts as one `playbook` action, and the child run's inner
   actions count too. Count executed jobs across the parent run and every descendant
   run. Use components for their reusable contract, not to save executions.
5. Loop iterations produce per-item inner jobs; assume each one bills.

The customer's agreement is what actually bills; quote the dashboard, not a
remembered rate.

The job list is the closest observable proxy for the meter: only executed actions
emit a job ([runs-debugging.md](runs-debugging.md)). To measure a design, run it a
known number of times, then compare the Actions dashboard delta for that playbook and
date range with the job counts from `POST .../playbookrun/{runId}/job/rql`, paged
with `limit(100)` across the parent and child runs. Do not use `GET .../job`; it
returns only 10 jobs, and on a run with a loop the missing ones are the outer actions.

## The levers, in order of how much they save

### 1. Kill the multiplier before you kill the node

Fan-out dominates. When each item fans out through several nested levels, each a
separately queued run, removing one action from the innermost level saves one
execution per item per case, while removing an outer node saves one. Ask "how many
times does this run?" before "do I need this?".

### 2. One bulk transform instead of a loop

Process the whole array in one transform (`[ array.{...} ]`) rather than looping per
item ([connector-actions.md](connector-actions.md)). That collapses N executions
to one. Chunk only when a single output could approach the ~20 MB payload ceiling.

### 3. Gate before the expensive subtree

A skipped branch emits no job. A cheap `conditional` in front of a 20-action subtree
that only needs to run on 5% of events adds one execution and removes 19 on the other
95%. Fewer executions is the goal, not fewer nodes. Filter as early as the data allows,
ideally at the trigger or the first transform.

### 4. Condense writes

Prefer one upsert per record over several upserts to the same application in one run
([record-writes.md](record-writes.md)). Where the source is
append-only, a `create` is cheaper than an `upsert`. Inside a loop, each collapsed
write saves one execution per item.

### 5. Inline pure logic

Do not wrap pure, stateless logic in a sub-component; inline it as a `transformation`
([component-lifecycle.md](component-lifecycle.md)). Deterministic classification
belongs in one JSONata node, not a child run.

### 6. Delete nodes that were never load-bearing

Transforms added only to satisfy a validator complaint that turned out not to be a
platform rule run, and bill, on every run ([playbook-yaml-json.md](playbook-yaml-json.md)).
When you cannot say why a node exists it is a candidate, but verify before deleting.

## What not to cut

Removing any of these is a correctness regression that looks like a saving.

| Do not remove | Why | Source |
|---|---|---|
| The read-back after a write | Some APIs return 204 with no body, so the response cannot prove the write | integrating-turbine-with-jsm |
| The fresh read at each step of a state machine | IDs that depend on the current state go stale; re-reading live state is the retry | integrating-turbine-with-jsm |
| The fresh GET before a whole-document PUT | A PUT from a stale version fails | [applications-fields-layouts.md](applications-fields-layouts.md) |
| A duplicated terminal node per branch | Branches fan out and do not fan back in; merging is illegal in the designer even when the PUT validates | [conditionals-failures.md](conditionals-failures.md) |
| A deliberate `on-failure` or `on-complete` where a failure is expected and handled | Without one the failure fails the run; with one the run stays green, so the handler re-raises anything that must stay loud | [conditionals-failures.md](conditionals-failures.md) |
| The key field duplicated into `patchValues` | Otherwise the upsert never matches and creates a duplicate every run | [record-writes.md](record-writes.md) |

The last row is worth noting: a never-matching upsert creates a duplicate every run
and grows every later scan. A correctness bug is usually also a cost bug.

## Reporting cost to a customer

State a per-event action count and its multiplier, not a monthly total invented from
an assumed volume:

> "The create path runs 34 actions per ticket. The enrichment loop adds 4 per
> observable, so a case with 20 observables costs about 114. At your stated 1,200
> tickets a month that is roughly 137k action runs; confirm the volume and I will
> tighten it."

Do not present a modelled number as a measured one, and do not report a saving you
have not observed on the Actions dashboard.
