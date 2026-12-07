---
name: connecting-turbine-mcp-servers
description: 'Publishes components to AI clients over MCP and adds remote MCP tools to Hero AI. Use for "connect Cursor to Turbine" or "add an MCP server". Not for agent builds (use building-turbine-ai-agents).'
metadata:
  version: "2.0.0"
  pack: external
  status: stable
---

# Turbine MCP servers

Turbine speaks the Model Context Protocol (MCP) in two directions. A **Turbine MCP server** publishes
components you choose to an AI client outside Turbine. An **External MCP server** gives Hero AI the
tools of a remote MCP server. You produce a working connection the user has tested end to end.

## When to use

- The user wants Cursor, Claude, Codex, Gemini CLI, GitHub Copilot or another MCP client to run
  Turbine components ("connect Cursor to my tenant", "expose this component as an MCP tool").
- The user wants Hero AI Companion or a Hero AI native action to call a remote MCP server ("add the
  vendor's MCP server to Hero AI").
- A connection fails: no tools listed, 401, server shows **Error**, Hero AI ignores a tool.

Not for building the component behind a tool (use building-turbine-playbooks or
creating-turbine-components).
Not for heroAI agent design, prompts or dictionary components (use building-turbine-ai-agents).

## Inputs

- The direction: publish out (Turbine MCP server) or call out (External MCP server). Ask if unclear.
- Publish out: the components to publish, and the AI client the user will connect.
- Call out: the remote server's HTTPS URL, its authentication, and where Hero AI should use it
  (Companion, a native action, or both).
- A role that can administer Hero AI. The **Turbine MCP Servers** and **External MCP Servers**
  pages under **HERO AI** must be visible; if a page is missing, that capability is off and an
  administrator has to turn it on.

## Pick the direction

| The user wants | Use | Read |
| --- | --- | --- |
| An AI client outside Turbine to run tenant components | Turbine MCP server | [references/turbine-mcp-servers.md](references/turbine-mcp-servers.md) |
| Hero AI (Companion or a native action) to call a remote MCP server | External MCP server | [references/external-mcp-servers.md](references/external-mcp-servers.md) |
| Both, in one flow | A Turbine MCP server publishing a component whose playbook has a Hero AI native action with External MCP tools | both |

The two do not feed each other. Publishing a Turbine MCP server adds nothing to Companion or to a
native action, and allowing a tool in Companion does not add it to a native action.

## Process

Servers are created and edited in the Turbine UI under **HERO AI**. There is no public API for
managing them, so guide the user through the UI steps rather than scripting calls you found in the
web app.

1. Confirm the tenant, whether it is production, and the direction. Stop and ask if any is unclear.
2. **Publish out:**
   1. Check each component is a good tool before publishing: a description that says what it does
      and when to call it, a fully declared input schema, and published outputs. See
      [references/turbine-mcp-servers.md](references/turbine-mcp-servers.md), "Make components good tools".
   2. Have the user create the server (**HERO AI** > **Turbine MCP Servers** > **Create New Server**),
      add only the components the client needs, and copy the **JSON Configuration**.
   3. Install the configuration in the user's client with the token in the auth header,
      read from an environment variable where the client supports it.
   4. Test: the client lists the tools, then runs one with a harmless input.
3. **Call out:**
   1. Have the user add the server (**HERO AI** > **External MCP Servers** > **Add New Server**) with
      the HTTPS URL and authentication, and wait for **View Tools** to finish discovery.
   2. Allow the tools where they are needed: **Hero AI Companion Configuration** > **External Tools**,
      or the native action's **Tools** tab. Each is configured separately.
   3. Test: run the native action (or ask Companion) with a prompt that needs the tool, then confirm
      in the run output that the tool was called.
4. Stop when the test in step 2.4 or 3.3 passes, and report what was connected and how it was tested.

## When to read what

| Question | File |
| --- | --- |
| Tool design, names, client configuration, the wire protocol, testing a connection | [references/turbine-mcp-servers.md](references/turbine-mcp-servers.md) |
| URL and authentication rules, discovery, Companion, native action tools, name limits per model | [references/external-mcp-servers.md](references/external-mcp-servers.md) |

## Output

- Publish out: the server name, the published tools by their advertised names, the client it is
  connected to, and the test result (tools listed, one call returned `Status` and `Result`).
- Call out: the server name and status, the tools allowed and where, and the run that shows the
  tool was called.
- Done when that test has passed. A server nobody has connected to, or a registered server with
  status **Error**, is deployed but not verified.

## Verification

- Publish out: the client's tool list matches the components published, and one call returns the
  component's published outputs. The run appears in the tenant's run history.
- Call out: the server shows **Connected** with a tool count above zero, and the run output shows
  the external tool was called. A configured tool is not proof it was used.

## Example

- Request: "Let Claude Code run our IP enrichment component." Check the component's description and
  input schema, have the user create a server publishing only that component, paste the
  **JSON Configuration** into the Claude Code settings with the token in the auth header, confirm
  with `/mcp`, then ask Claude to list tools and enrich one test IP.

## Gotchas

- The token goes in the auth header, never in the URL and never only in a Bearer field.
  `Authorization: Bearer` is rejected.
- The tool runs as the token's owner, under that user's access. Use a dedicated identity with only
  the access the published components need.
- Tool changes reach a client only after it reconnects. The server does not announce changes.
- A tool call waits for the component run to finish, and long runs are cancelled after about five
  minutes. Keep published components short, or split long work into a submit tool and a status
  tool the client polls.
- Regenerating the MCP URL breaks every client already configured with the old one.
- An External MCP server's tools are only tools: its resources and prompts are not used.
- Hero AI does not fail a native action when a tool call fails; the error goes to the model. Read
  the run output to confirm the call happened and succeeded.

| Excuse | Reality |
| --- | --- |
| "The client connected, so it works." | Connecting proves the URL and token. Only a tool call proves the component runs. |
| "I allowed it in Companion, so the action can use it." | Companion and each native action have separate tool lists. |
| "Publish everything, the model will choose." | More tools lower accuracy, and every published tool runs with the token owner's access. |

## Undo

- Publish out: remove tools on **Edit Server** > **Tools**, turn the server off with **Enabled**, or
  delete it. Clients lose access at once. Deleting the server does not delete the components.
- Call out: remove the tool from Companion or the action, or remove the server. Removing a server
  cannot be undone: it deletes the stored credentials and removes its tools from Companion and from
  the playbooks and components that use them. The remove dialog lists those; read it first.
  Re-adding the server needs the credentials again.

## Related skills

- Before: building-turbine-playbooks or creating-turbine-components (build the component a tool
  runs), building-turbine-ai-agents (design the heroAI action that uses External MCP tools).
- After: triaging-turbine-runs (a tool's run failed), searching-turbine-docs (the vendor pages).

## Learnings

- After a verified fix, add the lesson to Gotchas or the right reference file. Have a person review
  it, and remove customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
