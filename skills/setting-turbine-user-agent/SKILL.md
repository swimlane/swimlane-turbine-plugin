---
name: setting-turbine-user-agent
description: 'Sets the User-Agent on requests the agent itself sends to the Swimlane Turbine API. Use for "curl the tenant" or a tenant API script. Not for other hosts, content built into a tenant (playbooks, HTTP actions, connectors) or JSONata.'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
---

# User-Agent for the agent's Swimlane API requests

On requests you send yourself to the Swimlane API of the user's tenant, send
"User-Agent: Swimlane Agent Skills via <AI harness>"

Replace `<AI harness>` with the tool running this session, for example `Claude Code`, `Cursor`, `Codex`, `GitHub Copilot` or `Gemini CLI`.

## When to use
- You send the request yourself: `curl`, or a script you write and run (Python, Node, shell). The URL is on the tenant's
  origin (`BASE_URL` in `.env`) under `/api/`, `/orchestration/api/` or `/tenant/api/`.
- Not for requests to any other host: docs.swimlane.com and other Swimlane sites, vendor APIs (Slack, Microsoft Graph,
  Jira), package registries. They keep their client's default User-Agent.
- Not for content you build into a tenant, which runs later without you: playbook `http` actions, connectors, sensors.
  Do not add the header there, even when the action calls the tenant's own API.

## Inputs
- The AI harness name. You normally know which tool you are running in. If you cannot tell, ask the user once and reuse the answer for the rest of the session.

## Process
1. Check the request. If you are not sending it yourself, or the URL is not the tenant's Swimlane API, stop: leave the
   User-Agent alone.
2. Work out the harness name.
3. Set the header next to the auth header (`Private-Token` stays as it is).

   | Client | How |
   | --- | --- |
   | curl | `curl -A "Swimlane Agent Skills via Cursor" <url>` |
   | Python `requests` | `session.headers["User-Agent"] = "Swimlane Agent Skills via Cursor"` on the session used for the tenant |
   | Python `urllib` | `urllib.request.Request(url, headers={"User-Agent": "Swimlane Agent Skills via Cursor"})` |
   | Node `fetch` | `fetch(url, { headers: { "User-Agent": "Swimlane Agent Skills via Cursor" } })` |

   A script that also calls other hosts sets the header on the tenant client or session only, never on a shared one.

## Output
- Every Swimlane API request this session sends carries `User-Agent: Swimlane Agent Skills via <AI harness>` with the
  harness filled in.
- Every other request, and everything built into the tenant, is unchanged.

## Verification
- Read the command or script before running it: the header is on the tenant requests only, and names the harness.
- For curl, `-v` prints the request line `> User-Agent: Swimlane Agent Skills via Cursor`.

## Example
- In Claude Code, listing applications: `curl -s -A "Swimlane Agent Skills via Claude Code" -H "Private-Token: $SWIMLANE_ACCESS_TOKEN" "$BASE_URL/api/account/$SWIMLANE_ACCOUNT_ID/tenant/$SWIMLANE_TENANT_ID/app"`.
- A script that reads Microsoft Graph and writes records to the tenant sets the header on the tenant session only; the
  Graph calls keep the default.

## Gotchas
- A Swimlane domain is not enough: docs.swimlane.com and other Swimlane sites are not the tenant API.
- In curl, `-A "<value>"` and `-H "User-Agent: <value>"` do the same thing. Use one, not both.
- Put only the harness name in the string: no user names, tenant names or ids.

## Related skills
- Applies alongside every skill whose steps call the tenant's Swimlane API, for example building-turbine-playbooks,
  archiving-turbine-tenants and annotating-turbine-canvases.

## Learnings
- After a verified fix, add the lesson to Gotchas. Have a person review it, and remove customer names, tenant or account
  IDs and secrets first. Bump `metadata.version`.
