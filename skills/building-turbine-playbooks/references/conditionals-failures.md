# Conditionals, NOOP and failure design

Contents:
- Conditional and NOOP shape
- One inbound edge, one outbound target
- Continuing after a conditional
- `on-complete`, `on-failure` and terminal actions
- Test both sides
- Front-door a late-update path
- Prefer hard-fail over soft-fail

## Conditional and NOOP shape

A `type: conditional` action routes by a `conditions:` list plus `else:`, with no
`on-success` target:

```yaml
  Check_X:
    type: conditional
    conditions:
    - action: True_Branch_Action
      condition:
        $:and:
        - - $:ref: $actions.Solve_X.result.block_1
          - $:eq: 233168
    else: False_Branch_Action
```

- Operators include `$:and`, `$:or`, `$:ref`, `$:eq` and `$:gt`. They parse in flow
  YAML because YAML splits only on a colon followed by a space
  ([playbook-yaml-json.md](playbook-yaml-json.md)).
- The conditional's job result is the name of the branch taken.
- A NOOP is a transformation with `transformations: {}` and `entrypoint: ""`, titled
  `NOOP`. A skipped branch has no job, so the job list shows which side ran (read the
  whole list; see [runs-debugging.md](runs-debugging.md)).
- `else: ""` means the false side ends there. That is the legal terminal encoding,
  not a dangling edge.

## One inbound edge, one outbound target

Branches fan out; they do not fan back in. Every node has exactly one inbound edge, so
a conditional's true path and its `else` path cannot both route to the same next
node. The designer rejects that as illegal.

Each action also has at most one `on-success` target. A two-entry `on-success` list is
illegal even though each target has one inbound edge. To run two things off one step,
chain them, or use a `parallelGroup` when they are independent.

Both shapes can PUT with `validation.valid: true`, because the API validator does not
model designer legality. Check them yourself before every PUT with the graph lint in
[playbook-graph-merge-pitfalls.md](playbook-graph-merge-pitfalls.md).

## Continuing after a conditional

Reorder first. If nothing runs after the branches, there is nothing to merge onto.
Before duplicating a tail or adding a parallel, ask whether anything downstream
actually depends on the branching work running first. Moving an independent
sub-chain behind the shared tail often removes every merge without adding a node.

Otherwise, three legal shapes:

1. Terminal branches. Let each branch end: true goes to its actions and stops, `else`
   goes to a NOOP and stops. When both branches need the same side-effecting terminal
   and the same outputs, duplicate the terminal per branch (for example
   `Apply_From_Baseline` and `Apply_From_Live`) and publish the outputs at the action
   level on each, with the same keys. Keep the playbook-level `publish` empty, since a
   playbook-level `$:ref` to the branch that did not run dangles.
2. A gate inside a transform. When the next step is always the same, put the decision
   logic in JSONata blocks of a multi-block transform and keep one linear mainline,
   instead of a conditional that rejoins it.
3. `parallelGroup`. When two or more independent actions may each need to run on the
   same item, put one conditional gate per branch inside a `parallelGroup`
   (each branch ends in its action or a NOOP). The group's completion is the single
   join point, and the mainline resumes after it. Do not chain independent checks as
   `conditional -> else -> next check`; that serializes them and usually creates a
   merge.

The same applies to routing by type: a serial chain of "if type is A, else if type is
B..." conditionals is lossy and hard to extend. Prefer emitting one event per item to
a child flow per type, where a `parallelGroup` of `Check_<target>` gates runs each
target's action or a NOOP, followed by one record update.

## `on-complete`, `on-failure` and terminal actions

- An action that fails with only an `on-complete` edge keeps the run green, and the
  successor runs. `on-failure` alone also keeps it green.
- A terminal action with no outbound edge does not absorb its own failure; the run
  goes red. Deleting a "skip" node after a failable action turns the run red. That is
  the default you want (see Prefer hard-fail over soft-fail below).
- `on-complete` removes a merge only when the failing action is the sole feeder of
  the shared node; a conditional `else` to that node still merges.
- An `on-complete` successor can tell the outcome: on failure `$actions.X.result` is
  absent and `$actions.X.error` is set. Check it before the successor asserts
  something, such as "skipped", that would be false on success.
- A failed `http` action has no `result` document. Its status code is at
  `$actions.X.error.api.status_code`, which resolves inside the `on-failure` node. Not
  every failure carries `api`: a 401 with a `text/plain` body has `error.code` and no
  status code, so read an absent status as `0`.

## Test both sides

A one-sided test is not a test.

- True branch: input that satisfies the condition; assert the true action ran and the
  `else` action has no job.
- False branch: input that fails the condition; assert the `else` action ran and the
  true action has no job.
- `on-failure`: force the failure (bad input, endpoint or auth) and confirm the
  failure action runs.
- For a `parallelGroup` of gates, test a target enabled (its action runs, its NOOP
  does not), a target disabled (the reverse), and all targets disabled (the step after
  the group still runs). A run where every gate took its NOOP is a failed test, not a
  pass.

Until both sides have run, do not call a conditional verified.

## Front-door a late-update path

When a record-triggered flow already does claim-time work and you need a later field
change to do something else on the same record, put a conditional at the entry rather
than a node on the tail of the claim chain. A tail splice re-runs the claim work on
every later update. The true branch does the new work and ends; `else` is the existing
path, unchanged. If you change `triggers.records[].if`, the OrchestrationTask
`conditions[].value` must match ([triggers.md](triggers.md),
[flows-solutions.md](flows-solutions.md)).

A gate on a multi-block transform must read `result.<entrypoint>.<flag>`. If the
deciding transform's entrypoint block is `out`, its result is `{out: {...}}`, and
`$actions.<Decide>.result.<flag>` is null even though the node ran. The conditional
then takes `else` every time with a green run. Reference
`$actions.<Decide>.result.out.<flag>` and prove the true branch with a real event.

Before calling a skipped front door a miss, read the deciding transform's job result.
When every flag is false, a green run that stops on the `else` path is the expected
no-op.

## Prefer hard-fail over soft-fail

An `on-failure` branch is a soft fail: it catches the error and lets the run succeed,
hiding the problem. Default to no `on-failure`, so a broken action fails the run
visibly.

- Add `on-failure` or `on-complete` only for a deliberate compensating action, such as
  cleanup or a fallback the consumer wants, and test it by forcing the failure.
- A handled branch that must still fail the run has to re-raise: `$assert(false,
  <message>)` throws (JSONata `D3141`) and propagates to the run status.
- When rewiring cloned actions, reset `on-failure: []`, which also avoids
  dangling-reference validation errors ([component-lifecycle.md](component-lifecycle.md)).
