# External MCP servers: remote tools for Hero AI

An External MCP server registers a remote MCP server so Hero AI can call its tools, in Companion
chat or in a Hero AI native action. Vendor pages:
[External MCP Servers](https://docs.swimlane.com/turbine-user-guide/external-mcp-servers),
[Hero AI Companion Configuration](https://docs.swimlane.com/turbine-user-guide/hero-ai-companion-configuration),
[Hero AI Native Action](https://docs.swimlane.com/turbine-user-guide/hero-ai-native-action).

## Register a server

**HERO AI** > **External MCP Servers** > **Add New Server**. The wizard has two steps:
**Configure Server**, then **View Tools**, which runs discovery against the remote server.

| Field | Rule |
| --- | --- |
| Name | Same rules as a Turbine MCP server name: 20 characters or fewer, letters, numbers, `_`, `-`, `.`, no spaces, unique ignoring case, and none of the reserved names. |
| URL | HTTPS, 2000 characters or fewer, no user name or password in the URL, no loopback or link-local host. An existing HTTP URL stays only until it is edited. |
| Authentication | **No Auth**, **API Key** (header name, default `X-API-Key`, and the key), **Bearer Token**, or **Basic Auth**. No OAuth. |
| Parameters and headers | Optional extra query parameters and request headers the remote server needs. |

- Turbine calls the remote server itself, so the URL must be reachable from the tenant, not only
  from the user's machine.
- Credentials are stored in Turbine, separate from any personal access token, and are not shown
  again when the server is edited.
- Only tools are used. The remote server's resources and prompts are ignored.

## Status and discovery

- If discovery fails, the server can still be saved; it is saved with limited connectivity and no
  tools. Fix the URL or credentials, then use **Refresh Tools**.
- **Connected** means discovery succeeded. **Error** means it did not: check the URL is reachable
  from the tenant, the authentication type and value, and any required header.
- Use **Refresh Tools** after the remote server adds, removes or renames tools. Tools are allowed
  by name, so a renamed remote tool has to be allowed again under its new name.

## Allow the tools

Registering a server does not let Hero AI use it. Allow tools in each place that should use them;
the lists are separate.

### Companion

**Hero AI Companion Configuration** > **External Tools**. Tools are grouped by server, labelled
`{server name}/{tool name}`, and each server shows allowed out of discovered.

- **Requires User Confirmation** is on for newly allowed tools: Companion asks the user before it
  runs the tool. Turn it off only for tools that only read.
- Keep the whole Companion list, Turbine tools and External tools together, near 15. More tools
  make tool choice worse. The page recommends this but does not enforce it.

### A Hero AI native action

Open the action's **Tools** tab and add the external tools there. One action can mix components
and tools from several External MCP servers.

- Keep tool names within the model's limit: 128 characters for Haiku and Sonnet, 64 for gpt-oss
  and Qwen. Turbine sends the bare tool name with no client prefix. A name over the limit makes
  the model call fail.
- The remote tool's description is passed to the model as is, so it steers when the tool is
  called. A vague remote description is a reason to pick another tool or a clearer prompt.
- Hero AI does not fail the action when a tool call fails. The error goes back to the model.
  Check the run's turn-by-turn details to confirm the tool was called and what it returned.
- In the playbook source, the action lists external tools in `inputs.externalTools` as
  `<external server id>:<tool name>`. The server id belongs to one tenant. A playbook copied or
  cloned to another tenant needs the server registered there and each entry re-pointed; prefer
  re-adding the tools on the **Tools** tab.

## Remove a server

The remove dialog lists the playbooks and components that use the server. Removing it deletes the
stored credentials and removes its tools from Companion and from those playbooks and components.
It cannot be undone.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| **External MCP Servers** missing under **HERO AI** | The capability is off. An administrator must turn it on. |
| URL rejected | Not HTTPS, credentials in the URL, or a loopback or link-local host. |
| Status **Error** or limited connectivity | Remote not reachable from the tenant, wrong authentication, or a missing required header. Fix it, then **Refresh Tools**. |
| Companion does not offer the tools | They were registered but not allowed. Add them on **External Tools**. |
| The native action never calls the tool | Not on the action's **Tools** tab (Companion's list does not apply), a vague tool description, or a prompt that never needs it. |
| Model call error naming a tool | The tool name is over the model's limit. Use a model with a higher limit or a tool with a shorter name. |
| A tool disappeared from an action | The remote server renamed or dropped it, or the server was removed. **Refresh Tools**, then re-add it. |
