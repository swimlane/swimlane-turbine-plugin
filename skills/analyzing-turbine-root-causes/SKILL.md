---
name: analyzing-turbine-root-causes
description: 'Finds root causes with Five Whys, fishbone or a postmortem. Use for "why does this keep failing". Not for single-run triage (use triaging-turbine-runs).'
metadata:
  version: "2.1.0"
  pack: external
  status: experimental
---

# Root cause analysis

Structured incident and defect investigation: find the contributing factors and latent conditions that made a failure possible, not just the proximate trigger.
Produces an RCA write-up with the method used, the causal chain, the root cause(s) and actions.

The full method workflows are not shipped in Swimlane Agent Skills (see Requirements). This file carries the method picker and core rules.

## When to use

- The user asks for a root cause, RCA, 5 whys, fishbone, postmortem, fault tree or blameless review.
- "Why did this happen", "why does this keep failing", or a recurring bug.
- Pre-launch risk inversion ("what could fail before it does"): FMEA-style use of Fishbone or Fault Tree.

Not for: first-pass severity triage of failed Swimlane runs (use triaging-turbine-runs first).

## Inputs

- The failure: what happened, when, where, and the evidence (logs, run ids, tickets, timeline).
- For Swimlane playbook or connector failures: the triaging-turbine-runs output (severity, evidence, proximate cause).
- Whether this is a single incident, a recurring defect, or a pre-launch review. Default: single incident.

## Process

1. **Say what you are working from.** The full method workflows are not shipped (see Requirements). Tell the user, and
   ask one question: "Continue with the method picker and core rules only? (recommended: yes, and I will say so in the
   write-up)"
2. **Swimlane failures:** run triaging-turbine-runs first so severity and evidence are classified.
3. **Pick the method:**

   | Situation | Method |
   |---|---|
   | Single incident, one causal thread | Five Whys |
   | Several suspected areas; map categories (6 M's or 4 P's) | Fishbone (Ishikawa) |
   | Wrap-up of an incident with timeline and actions | Blameless Postmortem (can wrap the others) |
   | Safety-critical, multiple failure paths, AND/OR logic | Fault Tree |
   | Subtle defect, hard to reproduce, "why here and not there" | Kepner-Tregoe IS / IS-NOT |

4. **Run the method** the picker chose, producing the artifact the Output section lists for it (causal chain, category
   map, timeline, fault tree or IS / IS-NOT table).
5. **Test each candidate root cause** against the core rules: a person is never the root cause, because if a person
   could make the mistake, the system allowed it; a cause is root enough when it is actionable.
6. **Stop rule.** Stop when every root cause is actionable and backed by evidence, or when evidence runs out. Then report what is still unknown.

## Output

An RCA write-up with:

- Method used, and why it fits (from the picker).
- The failure and its evidence.
- The causal chain (or category map, timeline, fault tree, IS / IS-NOT table, as the method requires).
- Root cause(s): actionable, system-level, not a person.
- Contributing factors and latent conditions.
- Actions, each tied to a root cause.
- A note that the full method workflows were not used.

Done when each root cause is actionable and has an action.

## Verification

- No root cause names a person. If a person could make the mistake, the system allowed it.
- Each root cause is actionable and has at least one action.
- Each link in the chain cites evidence, not ticket prose or guesses.

## Example

A Swimlane playbook keeps failing. triaging-turbine-runs has already tagged the cluster with its evidence. The failures
share one causal thread, so the picker selects Five Whys. Each "why" stops at the first actionable, system-level cause.

## Gotchas

- A human is never a root cause. Keep asking why until you reach the condition that let the mistake happen.
- Do not stop at the proximate trigger. The goal is the latent condition that made the failure possible.
- Postmortem can wrap the other methods; it is not a substitute for finding the cause.

## Related skills

- Before: triaging-turbine-runs (classify severity and evidence for Swimlane failures).
- After: building-turbine-playbooks (apply the fix).

## Requirements

- The full method workflows (Five Whys, Fishbone, Postmortem, Fault Tree, Kepner-Tregoe, with method selection and
  grounding notes): not shipped in Swimlane Agent Skills. At step 1 tell the user and continue with the method picker
  and core rules in this skill, and say so in the write-up.

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review it, and scrub
  customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
