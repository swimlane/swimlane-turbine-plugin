# Write-back: mirror + intent fields and loop control

Contents:
- The mirror + intent field pattern
  - Firing a hidden playbook button from a widget
- Bidirectional loop control
  - 1. Value convergence
  - 2. Terminal guard
  - 3. Event scoping with `previous`

How to let analysts change Jira from Turbine without the two systems fighting each other.

## The mirror + intent field pattern

Any field you both read from Jira and let an analyst set needs two record fields:

| Field | Role |
|---|---|
| `<thing>` mirror | inbound, rewritten from Jira on every enrich |
| `set-<thing>` intent | analyst input, read by a record-triggered flow |

**One field cannot do both.** The mirror is overwritten on every comment webhook, which reverts the analyst's choice.

- Only the intent field belongs in the outbound trigger. A mirror in the trigger condition creates a
  Jira, record, flow, Jira cycle.
- A closed option set can be a valuesList. An open one (for example, any Jira user, with no `allowedValues`)
  cannot; use multiline text and have the widget refuse malformed input.
- Keep the Jira call in a server-side playbook: a record-triggered flow, or a hidden playbook button the widget fires.
  `executeComponent` from a widget does leave a run record, but it needs the HeroAI feature flag, and the button keeps
  the write in the record's own automation.

### Firing a hidden playbook button from a widget

`updateRecordValue(...)` the inputs, `await triggerSave()`, then `triggerButton(buttonId)`. The flow reads
`$event.data.record.values`, so the button id is the only argument.

- **The order matters.** `triggerSave()` returns a Promise that resolves on the record-update event; await it.
  `setTimeout(triggerSave, 0)` followed by a synchronous trigger fires the button before the commit lands and posts
  an empty or stale value. Assert the call sequence offline; a passing run does not show it.
- The host matches `triggerButton` by button id, not by name. Look the id up by name in
  `contextData.application.buttons` (`[{id, name}]`) and pass the id; passing the name matches nothing.
- `triggerButton` resolves with a trigger acknowledgement, not the run's outputs, so the widget must not claim the
  write succeeded. Show a pending state that clears when the value reappears through ingest.
- Do not clear the staged field after firing unless you know whether the run snapshots the trigger payload or
  re-reads the record; a clear can race the flow. Overwrite the field before every fire instead.
- Hide the staging field and the button on the layout, or a manual click posts whatever is staged. A layout rebuild
  that searches only the top level can drop a nested button; verify the button survives every apply.
- Resolve field ids at runtime from a live app read. A concurrent whole-app PUT can re-create fields with new ids.
- If the target Jira field rides a transition screen, pushing it transitions the issue. Say so in the widget copy.

## Bidirectional loop control

Once both directions run, the integration can drive itself. Three guards fix that.

### 1. Value convergence

Inbound mirrors Jira's values onto the record, so the record agreeing with the mirror means the value came from Jira.
Push only on disagreement:

```jsonata
$statusNeedsPush   := ($target != "" and $lowercase($target) != $lowercase($statusMirror));
$assigneeNeedsPush := ($ownerName != "" and $lowercase($ownerName) != $assigneeMirror);
"should_push": ($key != "" and $target != "" and ($statusNeedsPush or $assigneeNeedsPush))
```

Two alternatives that do not work:

- `modifiedByMeta` appears on a record read but not in a record-update event. The trigger payload is
  `{application, currentUser, record, previous}`. An in-flow re-fetch reflects whatever wrote last.
- An actor gate ("ignore system-authored writes") blocks the real work. `currentUser.isSystemUser` exists, but a
  human action emits a sequence of events and the write carrying the change is usually authored by the button's
  playbook. Publish `actor_is_system` for the audit trail; do not decide on it.

Inside the gate: compare a display-name mirror against a display name, not an email, or every enrich pushes an echo.
A claim hop needs its own guard (mirror empty, or at the untriaged status), or an owner change drags a moved ticket
backwards.

### 2. Terminal guard

Once Jira reaches a terminal status there is no transition back, so the push applies zero hops, the mirror never
moves, and the next record write fires the same push again, every run green.

```jsonata
$terminal := ["closed", "cancelled", "done"];
$reopenBlocked := ($lowercase($statusMirror) in $terminal
                   and $target != "" and $not($lowercase($target) in $terminal));
```

- A resolved but reopenable status is not terminal.
- Terminal to terminal still pushes (cancelled to closed is legitimate). Only terminal to working is blocked.
- A manual override is subject to the guard too.
- Priority is exempt: it is editable on a closed issue, so it converges.

### 3. Event scoping with `previous`

A trigger that is an `$:or` of several fields evaluates every leg when any branch fires, so an owner change
re-evaluates priority and pushes whatever the record holds. Pairing a create-only seed with an always-refreshed
mirror makes a divergence with no human involved, and the gate then pushes the stale value over the customer's change.

Scope each leg to whether its own field changed in this event. A transformation sees only its own `inputs.data`,
so map `previous` explicitly. Its shape:

- Keyed by field key, like `record.values`.
- A full prior snapshot, not a delta.
- An empty value is absent (key omitted), never null, so absent means "was empty". Collapse with `$pick`.
- Some record-triggered events carry no `previous`. Fail closed with its own decline reason, and use a key count to
  tell a real snapshot from an unresolved `$:ref`.

Dropping the mapping does not error: every read is undefined, the gate concludes nothing changed, and the leg never
fires again while runs stay green. Assert the mapping and its use in an offline test.

Trigger conditions need two branches per field: first-set or changed. Empty to set does not satisfy a plain
"changed" test. Set to empty fires nothing if both branches require a non-empty value; decide whether a clear
should push.
