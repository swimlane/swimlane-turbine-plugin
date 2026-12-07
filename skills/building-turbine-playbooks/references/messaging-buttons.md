# Messaging buttons and chat connectors

Contents:
- Link buttons carry no identity
- Interactive buttons (Slack)
- Attribution in Microsoft Teams
- Sending chat messages needs a delegated credential
- The installed connector decides what you can do

How the request lands in `$event` is in [sensors-webhooks.md](sensors-webhooks.md). Full threaded
conversation designs are in [threaded-messaging.md](threaded-messaging.md).

## Link buttons carry no identity

A link button (a Slack button with `url`, a Teams Adaptive Card `Action.OpenUrl`) is an
unauthenticated browser GET. Parameters land in `$event.data.url.query`, `body` is empty, and the
vendor does not say who clicked.

- Put what you need in the query string: a thread key and a correlation token are enough to attach
  the click to the right conversation.
- Treat a click as a structured inbound message appended to the thread, not as a field overwrite on
  a record.
- Never fill a "responded by" field with something that is not a person, such as a channel or
  webhook id. An empty field is honest; a wrong one looks answered.
- The URL is replayable by anyone who has it, and mail or chat clients may prefetch it. Dedupe on a
  vendor message id (or a stable id you mint per click), and drop a GET that carries no correlation
  data.

## Interactive buttons (Slack)

An interactive button (`action_id`, no `url`) does carry identity, but Slack posts it to the Slack
app's Interactivity Request URL as `application/x-www-form-urlencoded` with a single `payload`
field holding JSON, and expects an HTTP 200 within 3 seconds
([Slack: handling user interaction](https://api.slack.com/interactivity/handling)). Pointed at a
webhook sensor, the payload arrives as the string `$event.data.body.payload`; parse it with
`$stringJsonParse`.

- The payload gives `user.id` and `user.username` (not email), `actions[0].value`,
  `actions[0].action_id`, `channel.id`, `message.ts`, and a `response_url` for updating the original
  message.
- `message.ts` is the source message's timestamp, so a claim handler can store it from the click
  instead of persisting it when the message was posted.
- Mapping a clicker to an email needs `users.info` on `user.id` and the `users:read.email` scope.

## Attribution in Microsoft Teams

Teams has no interactive-button equivalent that posts the clicker's identity to a plain webhook.
Real attribution comes only from polled messages (`from.user.id`, `from.user.displayName` on a
chat-message list action). So free-text replies attribute and button clicks do not. Model that
asymmetry: record the actor when polling supplies one, leave it empty on a click, and never infer it.

## Sending chat messages needs a delegated credential

Microsoft Graph has no application permission for sending ordinary chat messages; the only
application permission is for migration
([Microsoft Graph: send message in a chat](https://learn.microsoft.com/en-us/graph/api/chat-post-messages)).
A Teams chat send therefore needs a delegated asset bound to an account with a Teams licence.

- Read `meta.assets` on the installed connector before you design around one auth type. Connectors
  can offer both a password grant and a refresh-token type.
- Prefer the refresh-token type: consent once as the service account and store only the refresh
  token. The password grant is blocked by MFA and most Conditional Access policies, so it needs an
  exempted account holding a password.
- Actions that declare no `assets` key accept any asset of the connector, so the auth choice is a
  one-line rebind of the node's `asset`.

## The installed connector decides what you can do

Two connectors for the same vendor can split the feature set: one can send but not read chats, the
other can also poll. Check the installed action list, not the connector name.

- Two-way threading needs a connector with a message-read action. A connector that can only send
  can never receive replies.
- Before you port a component to another tenant, compare `meta.actions` on both. An older connector
  version can lack an action, and the port fails at validation before any credential matters.
