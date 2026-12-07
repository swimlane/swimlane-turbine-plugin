# Threaded two-way messaging (the conversation-handle pattern)

Contents:
- Shape
- The correlation layer
- Message identity and dedupe
- Thread lifecycle
- Inbound transports
- Unauthenticated click endpoints
- Verifying it

Use this when Turbine sends a message to a person on an external channel (chat, channel, email), the
person replies, and the reply has to land on the same conversation record so the next turn continues it.
Credential and auth-type choices for the channel connector are in
[diagnosing-oauth2-assets.md](diagnosing-oauth2-assets.md).

## Shape

- Apps: a Thread app (one record per conversation), a Message app (one record per message) and,
  optionally, a Template app.
- Hub components own the logic and the record writes: resolve-or-open thread, render template,
  ingest message, close thread.
- One spoke component per channel only talks to the vendor. It returns a conversation handle and writes
  no records.
- An outbound flow sits between them: it calls the spoke, then writes the returned handle back onto the
  thread the hub opened. Without that write-back, the inbound side has nothing to match on, even though
  every component validates.

## The correlation layer

Three fields, each doing a job the others cannot.

1. Conversation handle: the vendor's own identifier for the conversation, stored on the thread as JSON
   and handed back to the spoke on every later send (for example `{"chatId":"…"}`,
   `{"channel":"…","thread_ts":"…"}`, or `{"conversationId":"…"}` for email). The hub stores and returns
   it but never parses it, which is what keeps the hub vendor-neutral.
2. Conversation key: the handle flattened to a canonical, key-sorted `k=v|k=v` string in its own field,
   used for matching. Do not match by searching the JSON: key order is not guaranteed.
3. Correlation token: a short stamp written into the visible message and indexed on the thread. It is the
   fallback when a recipient composes a new message or forwards instead of replying in place.
   Define the token's alphabet and pattern in one place that both the minter and the extractor use, and
   test the round trip (`extract(render(mint())) === mint()`).

Never derive conversation identity from template plus recipient: two messages from the same template to
the same person collide, and a reordered recipient list does not match itself.

Match inbound in this order: handle or key, then token, then unmatched. An unmatched inbound is stored
but must not open a thread; only an unmatched outbound creates one, so a closed thread stays closed.
When you close a thread, clear its key and handle (write `"{}"` to a JSON text field, which rejects `""`),
or a later conversation that reuses the same vendor handle matches the closed row.

## Message identity and dedupe

- Key each message on the vendor's own message id, never on a timestamp.
- A transport with no vendor id (a button click is a browser GET) needs a synthesized id that is a pure
  function of the request: thread key, token and action id. Adding the receive time makes a replay a
  new message. Pressing the same button twice on the same thread is one message.
- On a dedupe hit, also leave the thread untouched: carry the current state, count and timestamps through
  and publish `thread_changed:false`. Otherwise a replayed URL keeps re-stamping the last-inbound time
  and the thread never ages out. Test it by its effect on the thread, not only on the message set.
- Drop your own sends (match the sending account's id), system messages and anything without a vendor
  message id before ingest. A webhook has no high-water mark, so the self-filter is its only defence:
  test it against a conversation that contains both your sends and a real reply.

## Thread lifecycle

`Awaiting Reply`, then `Active` on inbound, `Idle` after a configurable silence, then `Closed`.

- Measure silence from the later of last-inbound and last-outbound, so a thread where you just sent a
  follow-up is not idled while your message is unread.
- Stamp last-outbound when the thread is opened, not only on a successful send. A thread born with both
  clocks empty is skipped by the sweeper forever. Use a field you control, not the platform's
  `first-created`.
- Sweep in one batch expression that emits only the transitions plus a `has_changes` flag, and skip the
  loop when nothing changed.
- Close by thread key, not by a record id the caller passes in, and publish the same output keys on every
  path. Closing twice reports `closed:false`.
- If one thread can serve several source records, accumulate the association on every successful send,
  not only when the thread is minted, and decide what closing one of them does to the others.

## Inbound transports

All transports normalize into the same hub event, so the hub owns dedupe, attach and state in one place.

- Poll: a cron per open thread. It knows the thread key because it read the thread first.
  It is only as good as the handle the outbound flow wrote back; a green poll that never runs its
  per-thread read job is the symptom of a missing write-back.
  Assert the read job's `status_code` is 200 and that it returned messages, not only the run status.
- Webhook: the upstream posts each message as it arrives. It carries the vendor handle, not your thread
  key, so match on the canonical key. Upstreams wrap payloads differently (a raw API object, a workflow
  tool's envelope): select the first recognized message object, publish which shape you found, and test
  each shape offline.
- Button click: an unauthenticated GET carrying the thread key and token. It carries no identity.

Poll versus webhook is a cost decision: a poll runs per open thread every cycle, a webhook only on a
real message (see [action-economy.md](action-economy.md)). Keep the poll flow disabled rather than
deleted if you switch.
Bind the poll's read to the same armed delegated asset as the send, not to a separate inbound asset
that nobody arms.

To update an interactive message after a click (for example to clear an input block), use the response
URL the vendor sends with the interaction, inside the same run
([Slack: handling user interaction](https://docs.slack.dev/interactivity/handling-user-interaction)).
Do it after the record write it confirms, so a failed re-render cannot lose the real work.
Give each interactive block an id that is unique per message, or input state from one card can arrive
on another.

## Unauthenticated click endpoints

Correlating a click to a thread is not validating it.

- Check the clicked action against the template's allowed actions on ingest and drop non-members with a
  logged reason; otherwise a recipient can edit the URL and record a decision that was never offered.
- For clicks, require the thread key and the token to resolve the same thread.
- The thread holds every click, not a verdict, so the consumer must define which click wins.
- Rate-limit the endpoint (each GET starts a run), and treat a click as an unattributed signal, never as
  an approval of record.

## Verifying it

- Validate every expression offline at n=0, n=1 and n>1, including the lifecycle boundaries.
- Assert output shape, never run status: a transform whose keys all resolve to undefined returns `{}`
  and the run is still green (see [runs-debugging.md](runs-debugging.md)).
- Drive the hub with a seeded fake inbound, and round-trip the correlation layer as three cases:
  handle hit, token fallback, unmatched.
- Enable component playbooks before running them: a run against a disabled playbook returns 201 and
  creates no run.
- Assert on this run's vendor message id, never on a fixed probe body: a thread with history already
  contains last week's probe.
- Until a real send and a real reply have gone through, describe the state as built and verified
  offline, first live run pending.
