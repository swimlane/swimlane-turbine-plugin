# swimlane-turbine

Connects Claude to Swimlane Turbine through its public API MCP server, and bundles the Swimlane Agent Skills that help Claude use it.

## Setup

1. Install this plugin.
2. Configure the connector. While configuring it:
   - Select **Sign-in method** as **No sign-in**.
   - In the URL, replace `your-region` with your region code from the table below, for example `us1`.
   - Click **Add extra header** and add a `Private-Token` header. For its value, use your Turbine personal access token in place of `your-turbine-pat`.
   - Follow the on-screen instructions to connect to the server.
3. Ask Claude for a Turbine task.

The endpoint accepts only a personal access token in `Private-Token`. It doesn't accept JWTs or an `Authorization` header.

## Data

The plugin doesn't store any data. When Claude uses this plugin, it sends requests to the Swimlane Turbine public API at the URL you configure, authenticated with your Turbine personal access token. Responses come back to Claude to answer your request. Your data is handled under the privacy policy in [PRIVACY.md](https://github.com/swimlane/swimlane-turbine-plugin/blob/main/PRIVACY.md).

## Endpoint

`https://your-region.swimlane.app/mcp/public/v1`

## Regions

| Region | Host |
| --- | --- |
| us1 | `us1.swimlane.app` |
| usn | `usn.swimlane.app` |
| uk1 | `uk1.swimlane.app` |
| de1 | `de1.swimlane.app` |
| sg1 | `sg1.swimlane.app` |
| au1 | `au1.swimlane.app` |
| jp1 | `jp1.swimlane.app` |
| ca1 | `ca1.swimlane.app` |
| gov1 | `gov1.swimlane.app` |

## Security

Never commit a real token to source control. Store and rotate it according to your organization's secrets policy.
