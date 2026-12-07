# AI harness pattern (summary)

A pattern for keeping agent knowledge out of a single `heroAI` prompt. The full write-up is in
the building-turbine-playbooks skill, `references/ai-harness.md`. The bootstrap tool that
deployed it is not shipped in Swimlane Agent Skills; if you are asked to run it, stop and say so.

## Dictionary plus Skill Vault

- Dictionary components hold a short-term, key-addressable corpus, the same primitive as the
  OTA Threat Scoring Dictionary (see [agent-reference.md](agent-reference.md)).
- An application "Skill Vault" holds long-term records keyed by `skill-key` (`kind`,
  `markdown-body`, `json-blob`, `status` and provenance fields).
- A deterministic JSONata writer step is the boundary: `heroAI` proposes a draft, and the flow
  writes it. The model never writes records directly.

## When to use

- You want harness-shaped agent behavior (observe, plan, act, verify) without a bloated
  `heroAI` prompt.
- Ingress: if a flow webhook URL returns 404, trigger the flow with
  `POST …/v1/playbook/{id}/run` using a PAT while you check the webhook routing.
