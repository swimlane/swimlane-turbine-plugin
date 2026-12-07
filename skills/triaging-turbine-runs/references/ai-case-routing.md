# Automated AI SOC case appears stuck with no failing run

## Recognize the symptom

The Flow Execution Tracker holds Hero AI Analysis at yellow "Analyzing — awaiting verdict and confidence", but you find no failed or active run.

That tracker state is field-driven: `correlation-status` and `threat-intelligence-status` are Complete, while
`ai-verdict` and `ai-verdict-confidence` are empty. The tracker does not evaluate runs, so this state can mean that
analysis never started.

## Check the routing chain

When `analysis-mode = Automated`, the verdict follows this chain rather than being produced by a button or hidden AI worker widget:

1. The rules engine matches a Routing Rule record and writes its `rule-uuid` to the case's `rule-matched` field.
2. It emits a `Rule_Execute` flow event containing `Rule_UUID`.
3. A use-case flow whose trigger lists that literal UUID runs. Its verdict step writes `ai-verdict`.

Duplicating or re-creating a routing rule gives it a new UUID. If no flow trigger lists that UUID, the rule can match
and the event can report `Execute_Rule:success` without starting the intended flow. Near-identical rule names can be a
clue, but are not sufficient evidence.

## Diagnose read-only

1. Read the case's `rule-matched` value.
2. Find that `rule-uuid` in your Routing Rule app. List the rules with their names, order and UUIDs to identify possible duplicates.
3. Search every playbook's `triggers` for the matched UUID. Page `/v1/playbook/rql` to the end
   (paging rules: building-turbine-playbooks, `references/tenant-inventory-api.md`); one page is not a complete tenant inventory.
4. Read the rules-engine component's run for the case. Query `v2/playbookrun/<your-run-id>/job/rql`, then read each
   job's `/inputs`. The `Execute_Rule` job's inputs contain the emitted `Rule_UUID`.
5. Compare the case's matched UUID, the emitted UUID and the trigger configurations. Stop and report the cause as
   unknown if you cannot collect the complete evidence.

Do not treat `Execute_Rule:success` alone as evidence that the downstream flow ran.

## Recommend an owner-approved configuration fix

Record the evidence and ask the configuration owner to choose the appropriate correction:

- Add the new UUID to the intended use-case flow's `Rule_Execute` trigger.
- Delete or disable the duplicate rule and correct the original rule's condition.
- Correct the signal name.

These are configuration choices, not a code change. Hand the chosen fix to building-turbine-playbooks; snapshot with
your own snapshot tooling before any write. After the correction, re-run the rules engine or use the case's "AI Case
Analysis" button. Verify that the intended flow ran and its verdict step wrote `ai-verdict` before calling the fix
verified.
