# Turbine MCP servers: publish components to AI clients

A Turbine MCP server publishes components you choose as MCP tools. Any MCP client that speaks
streamable HTTP and can send a custom header can call them. Vendor page:
[Turbine MCP Servers](https://docs.swimlane.com/turbine-user-guide/turbine-mcp-servers).

## Make components good tools

The client always calls a component, never a playbook or an application directly. To run a
playbook, publish a component that starts it; to work an application, publish components that
create, update or search its records.

- **Description.** The component description becomes the tool description, and it is all the model
  reads to decide when to call the tool. Say what the tool does, what input it expects, and when
  to use it.
- **Input schema.** The tool's input schema is the component's declared input schema. Declare
  every property the component reads, with a type and a description. An input the schema does not
  declare does not reach the component.
- **Outputs.** A call returns the component's published outputs. A component that publishes
  nothing returns an empty result even when its run succeeds.
- **Short runs.** A call waits for the run to finish, and runs past about five minutes are
  cancelled. For longer work, publish two components: one that queues the job and returns an id at
  once, and one that returns the job's status and result for that id. Give the queuing tool a
  request key so a client that retries does not start the job twice.
- **Few tools.** Publish only what the client needs. Every tool runs with the token owner's access.

## Names

| Item | Rule |
| --- | --- |
| Server name | 20 characters or fewer: letters, numbers, `_`, `-`, `.`; no spaces. Unique among Turbine MCP servers, ignoring case. |
| Reserved server names | `default`, `aisoc`, `marketplace`, `native-actions`, `documentation`, `orchestration`, `swimlane`, `tenant`, `validation`, `flow-fs`, `plan-validation`, `utils` (any case) |
| Advertised tool name | From the component display name: lowercase, spaces become `_`, other unsupported characters removed. 1 to 128 characters, unique on the server. |
| Client-prefixed name | Some clients call `mcp__{server}__{tool}` and reject it over 128 characters. Shorten the server or component name. |

There is no per-tool alias. To change a tool name, rename the component in Solution Builder. Empty
or duplicate advertised names block the server from saving.

## Server lifecycle

- Create: **HERO AI** > **Turbine MCP Servers** > **Create New Server**. Name it, copy the
  **MCP Server URL** and **JSON Configuration**, pick at least one component, review, create.
- The URL is generated: `https://<your-tenant-host>/account/<account-id>/tenant/<tenant-id>/server/external/<server-id>`.
  **Regenerate URL** exists only while creating, and it breaks every client using the old URL.
- Edit: change the name, description and tools. Saving a new tool list replaces the old one.
  Clients see the change only after they reconnect.
- If every published component is deleted, the server can no longer be enabled or disabled.
  Delete it, or add a tool again.

## Connect a client

Every client uses the same generated URL and a personal access token in the auth header
header. Create the token from the user profile. Keep `"type": "http"` where the client has a type
field. Do not put the token in the URL, and do not rely on a Bearer field.

```json
{
  "mcpServers": {
    "<server-name>": {
      "type": "http",
      "url": "https://<your-tenant-host>/account/<account-id>/tenant/<tenant-id>/server/external/<server-id>",
      "headers": { "auth header": "<personal access token>" }
    }
  }
}
```

| Client | Where it goes |
| --- | --- |
| Cursor | The project or user `mcp.json` under `mcpServers`, or **Tools & MCP** > **Add Custom MCP** |
| Claude Desktop, Claude Code | The client's MCP settings under `mcpServers`; keep `"type": "http"`; confirm with `/mcp` in Claude Code |
| Gemini CLI | The Gemini MCP config file under `mcpServers` |
| ChatGPT, Codex | The MCP server form: the URL, plus a custom header named the auth header |
| GitHub Copilot in VS Code | `.vscode/mcp.json` under `servers` (not `mcpServers`) |

When the client can read environment variables in its config, reference the token from one
instead of pasting it. Treat a config file that holds the token as a secret, and keep it out of
version control. Clients that only support OAuth catalog connectors cannot connect.

## Wire protocol

Useful when testing without a client, or when a client misbehaves.

- MCP streamable HTTP. Each JSON-RPC message is one `POST` to the server URL with
  `Content-Type: application/json` and `Accept: application/json, text/event-stream`.
- Replies come back as server-sent event frames (`data: {...}` lines), even for a single reply.
  `notifications/initialized` returns 202.
- `GET` is not supported (405), and no session id is issued: each request stands alone.
- `tools/list` returns each tool's `name` (advertised), `title` (display name), `description` and
  `inputSchema`. The output schema has `Status`, `Result`, `FailureMessage` and `PlaybookRunId`.
- `tools/call` runs the component and returns `Status`, `Result` (the published outputs) and
  `PlaybookRunId`, both as text content and as structured content.

## Test a connection

1. In the client, list the tools. The names should match the advertised names on the server.
2. Call one tool with a harmless input. Check `Status`, `Result`, and that the run appears in the
   tenant's run history.

Without a client, a short script can do the same over the protocol. The token comes from the
environment; the User-Agent identifies the request as the agent's own (setting-turbine-user-agent).

```js
const post = (body) => fetch(process.env.MCP_URL, {
  method: 'POST',
  body: JSON.stringify(body),
  headers: {
    '<auth-header>': process.env.SWIMLANE_ACCESS_TOKEN,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'User-Agent': 'Swimlane Agent Skills via <AI harness>',
  },
}).then((res) => res.text());
const frames = (text) => text.split('\n').filter((line) => line.startsWith('data:'))
  .map((line) => JSON.parse(line.slice(5)));

await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
  protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } } });
await post({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
const [list] = frames(await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }));
console.log(list.result.tools.map((tool) => tool.name));
```

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| **Turbine MCP Servers** missing under **HERO AI** | The capability is off. An administrator must turn it on. |
| Highlighted rows, cannot create | An advertised name is empty, duplicate or too long with the client prefix. Rename the component or shorten the server name. |
| 401 or the client does not connect | Token missing or sent as `Authorization: Bearer`. Send it as the auth header. |
| Connects, but no tools or old tools | The client has not reconnected since the last edit, the server is disabled, or its components were deleted. |
| Claude rejects the config | `"type": "http"` was removed. Put it back; do not replace the entry with a local proxy command. |
| Copilot ignores the server | The entry is under `mcpServers`. Move it under `servers`. |
| A call fails or returns nothing | The token's user cannot run the component, the component publishes no outputs, or the run took too long. Open the run by its `PlaybookRunId` (triaging-turbine-runs). |
