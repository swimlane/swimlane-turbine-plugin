# Flow decomposition: when a use case needs more than one flow

Contents:
- The rule
- Signals in the request
- The decomposition pass
- Split, wait in place, or sweep
- Triggers for downstream flows
- Proposing the split
- Anti-patterns
- Worked example

[flows-solutions.md](flows-solutions.md) covers how to put two flows in one solution.
This file covers whether the request needs it. Run this pass before proposing any
artifact; the requestor should not need to know Turbine's trigger model to describe
the use case.

## The rule

A flow's steps run back to back from one trigger. When a step's success depends on
something the flow cannot cause to complete (a person off-platform, an external
system's asynchronous processing, or an external batch), that step belongs on the far
side of a boundary with its own trigger.

The test at every step: can this flow, by executing, cause this step to succeed? If
not, split before the step.

## Signals in the request

Requestors name boundaries with everyday words. One of these is a prompt to run the
pass; two or more usually mean split.

- Verify or confirm: "verify the alert is raised", "confirm in the console", "ensure
  the ticket was created", "wait for the correlation", "check the indicator ingested".
- A person acts: "user clicks, submits or approves", "analyst reviews or closes",
  "lead signs off".
- An external system reacts with latency: a detection product raises or correlates,
  an ITSM tool opens or assigns a ticket, an indexer commits, a vendor syncs.
- Time words: "after", "once", "when", "the next day", "eventually", or any duration.
- Cause and effect across systems: "do X, then verify Y appears in Z".

## The decomposition pass

Tabulate the steps by owner and expected wait, copying the requestor's wording so the
pass can be checked.

| # | Step (verbatim) | Owner | Max wait | Wait kind |
|---|---|---|---|---|
| 1 | Send a simulated phishing message | agent | seconds | none |
| 2 | User enters credentials on the test page | human | minutes to hours | human decision |
| 3 | Identity product raises a risk alert | vendor | seconds to minutes | asynchronous detection |
| 4 | Confirm the alert and its risk score | agent | seconds | none |

Owners are agent (the flow itself), human (anyone off-platform), vendor (any
off-platform system) and time (a pure elapsed wait with no observable event).

A change of owner between adjacent steps is a candidate split. Here the owner changes
at 1 to 2 and 2 to 3; both collapse into one split point. Everything before the human
step ships in the first flow, everything after it in the second.

## Split, wait in place, or sweep

Pick the cheapest response that fits each boundary.

| Response | When |
|---|---|
| Stay in one flow with a bounded wait | Owner is not a human, the wait is under about 30 seconds, it fits a small retry-with-backoff loop, and the extra actions fit the cost budget ([action-economy.md](action-economy.md)) |
| Split into a new flow with its own trigger | Owner is a human, or the wait exceeds a few minutes, or it is unbounded |
| Move the wait into a scheduled sweep | The same check applies to many records; for example, a nightly sweep reads every record in a "waiting" state and checks each |

A human owner is a hard vote for split: nothing in a flow can wait on a person's
decision without holding a worker hostage. Vendor detection without a time bound is
also a vote for split: a bounded wait inside one flow means the flow reports a wrong
answer when the vendor is slow.

## Triggers for downstream flows

Mechanics are in [triggers.md](triggers.md).

| Trigger | Fits |
|---|---|
| Cron | A bounded, predictable wait, or a recurring schedule |
| Manual `/run` | A person decides when the wait ends |
| OrchestrationTask button with a record trigger | One click from a case; the record carries the context ([flows-solutions.md](flows-solutions.md)) |
| Sensor or webhook | The external system notifies Turbine |
| Record-update trigger | The downstream flow keys off a status field changing |

## Proposing the split

The decomposition is a proposal, not a decision. The requestor knows the operational
reality, so state your assumption about human and vendor latency where they can
correct it:

1. Restate the request as the owner and wait table.
2. Name the boundaries where the owner changes, and why.
3. Propose one flow per segment, each with its trigger.
4. Offer the wait-in-place alternative only when it is viable (short wait, no human).
5. Ask one consolidated question before writing any `playbookSrc`.

> The four steps split at two boundaries: step 2 hands control to a person, and step 3
> waits for the identity product to detect, which takes seconds to minutes.
> I recommend two flows in one solution: `launch` (cron) sends the message and ends
> with a "waiting for the user" marker; `verify` (manual, run after the tester acts)
> queries the alert and checks the score.
> The alternative is one flow with a wait-and-poll loop. It is simpler to author but
> runs longer, costs actions per poll, and still has nowhere for step 2 to happen.
> OK to proceed with the split?

If every step is owned by the agent, say so and go straight to the artifact plan; do
not invent a split.

## Anti-patterns

- Verifying straight after doing, in the same flow. The read runs before the target
  system has processed the write; the job reports success and proves nothing. This is
  the most common shape of a failed control validation.
- `time.sleep` in a Python node instead of a second trigger. It ties the run to the
  wait, blocks a worker, and still cannot cover a person. It is acceptable only for
  short deliberate delays, as the skill's Python rule allows.
- An in-flow wait used as a scheduler for waits longer than about 30 seconds.
- `on-failure` used as "retry on empty". If a query is empty because the vendor has not
  detected yet, retrying in the same run loops until timeout, while a later run would
  succeed. See [conditionals-failures.md](conditionals-failures.md).
- Reading an empty result as "no alert". Distinguish "too early" from a negative
  result; if the second flow finds nothing seconds after the first launched, that is
  too early.
- Merging two flows to make a demo easier. The demo shows a green run that proved
  nothing; demo the split and narrate the pause.

## Worked example

Control: an email-driven identity-threat test.

1. Send a simulated phishing message to a test mailbox.
2. The tester enters credentials on the test page.
3. The identity-protection product raises a risk alert linked to the event.
4. Confirm the alert and its risk-score change.

Two owner changes give one split:

- `launch_flow`: cron trigger; `Config`, then the send action, then a terminal
  transform that publishes a "waiting for the tester" marker.
- `verify_flow`: manual trigger (optionally a later cron once the tester's window is
  reliable); `Config`, then query alerts, read alert details, and validate and
  publish.

Both live in one solution.
