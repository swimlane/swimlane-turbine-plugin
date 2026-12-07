# Rules (full text)

The full wording of the building-turbine-playbooks rules. SKILL.md carries one line per rule; this file adds the reason and where to read more.

## Rules 1 to 14

1. **Validate every JSONata expression on its own and assert the value before deploy.**
   A clean parse is not the right answer. Test `n=1` and `n>1` for anything an array consumer reads.
   See the writing-turbine-jsonata skill and [jsonata-in-playbooks.md](jsonata-in-playbooks.md).
2. **Edit in place; never delete and recreate.**
   One `POST` mints the shell; every later change is a `PUT` to the same `id` or `playbookId`.
   A re-POST mints a new id and breaks every reference to the old one. Error `25007` (duplicate name) means update the existing item.
   See [component-lifecycle.md](component-lifecycle.md).
3. **Verify by effect and job result, not `validation.valid`.**
   A save only proves the document was stored. Run it, then read the job result and `…/job/{jid}/error`.
   See [runs-debugging.md](runs-debugging.md).
4. **Test both sides of every conditional and force every `on-failure`.**
   Prefer hard-fail (no `on-failure`) over soft-fail, so a broken step stops the run where you can see it.
   See [conditionals-failures.md](conditionals-failures.md).
5. **Document every Component Input and Output, and wire outputs through `publish:`.**
   Give each property a `title`, `description` and `type`. Placeholder names and empty descriptions do not ship.
   See [inputs-schemas.md](inputs-schemas.md).
6. **Authenticate with `Private-Token` from `.env`, and prove it with one read before the first write.**
   `GET {CORE}/app` must return 200. On 401 or 500, stop and ask; do not guess the token.
   A 500 with an empty body on a tenant id can mean "no such tenant", so do not retry it as transient.
   See [auth-and-environment-checks.md](auth-and-environment-checks.md).
7. **Work independent resources in parallel; serialize edits to the same id.**
   Different solutions, flows, components or assets can be built side by side if your agent supports it.
   Two writers on one id overwrite each other.
8. **Use native actions and JSONata first; a Python Script node is a last resort.**
   Python is acceptable in two cases: a temporary workaround for a connector or size limit that no native chain can meet, and a deliberate delay (`time.sleep`) with no native equivalent.
   Python and Transformation actions do not run on remote agents. A wrong Script node shape gets an opaque 400, so copy a known-good node: `{type: 'python', inputs: {code: '<script>', inputs: {<key>: <value>}}}`.
9. **Design to the action meter: it counts executions, not nodes.**
   Usage reports every action execution, native and failed ones included. A loop is N executions of everything inside it, and a cheap conditional in front of an expensive branch lowers the count.
   Prefer one bulk transform to a loop. Never drop a read-back to save an action.
   See [action-economy.md](action-economy.md).
10. **Resolve the vendor first, then search before you build.**
    If a step names a task but no vendor ("raise a ticket", "query the EDR"), ask which vendor. Never copy the vendor from an earlier build.
    Then check the installed connectors and the Marketplace, read the connector's action list to confirm the action exists, and offer, in order: a connector action, a raw `swimlane_http` call, or a new connector built with tsdk. Ask before committing.
    See [connector-resolution.md](connector-resolution.md).
11. **Decompose before you build: one flow per trigger, one trigger per bounded wait.**
    Tabulate the steps by owner (agent, human, vendor, time) and expected wait. A change of owner, a human approval, or vendor detection latency is a candidate split.
    Propose one flow per segment and ask one question before writing `playbookSrc`.
    See [flow-decomposition.md](flow-decomposition.md).
12. **No copied constants: ask for, or lift to `$inputs`, every environment, identity or business value.**
    Route each person, mailbox, host, URL, tenant, schedule and threshold through one of four sources: ask the user, `$inputs` on the trigger, a `Config` transform at the top of the flow, or an asset field for credential-adjacent values.
    A constant copied from a neighbouring build over-fits the new one. Run the grep self-check in [deployment-parameters.md](deployment-parameters.md).
13. **Validate before and after every create or substantial edit, then prove it by a run.**
    Run validating-turbine-content on the payload before the write and on the GET-back copy after it. A clean validate is not proof the flow works; rule 3 is.
14. **Snapshot first, then confirm the tenant and whether it is production, before any write.**
    Snapshot with the archiving-turbine-tenants skill, then ask the user to confirm the host, account and tenant id, and whether it is production. Wait for an explicit yes.
    A yes for one tenant does not carry over to another.

## Optional conventions

- **Canvas notes.** Offer at least one note per solution or component you build, naming the flow, its purpose, what arms it and what it publishes.
  Write them idempotently: read the Core document, replace the notes you own, and PUT it back, so a rebuild does not add copies. See the annotating-turbine-canvases skill.
- **Sample records.** A dashboard on an empty App renders "0 / 0 / 0", which can look broken. You may offer to create three to five realistic records, one per dashboard state.
  Only with the user's explicit yes, never in production, and with a clean-up step. See [sample-records-seeding.md](sample-records-seeding.md).
