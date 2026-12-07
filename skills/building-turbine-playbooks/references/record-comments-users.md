# Comments and user fields

Contents:
- Write a comment
- Who a comment is attributed to
- Read comments
- `userGroup` fields: read shape and write shapes
- Find a Swimlane user from a playbook
- Group scope on a user field

Other record writes are in [record-writes.md](record-writes.md).

## Write a comment

Two paths write comments, and both append:

- Core append endpoint: `POST {CORE}/app/{appId}/record/{recordId}/{fieldId}/comment` with body
  `{"message":"…"}` returns 204 and adds one comment. The last path segment takes the comments field id
  or its key. It is atomic, so it is the right choice for a text box.
- From a flow: a `recordAction` `upsert` or `patch` with `appendValues: {"<comments-field-key>":"text"}`.
  Only a bare string works; comment objects in `appendValues`, and anything in `patchValues`, are
  silently ignored. An empty string writes nothing, so an optional note can ride on an existing patch
  node without a gate.

Keying on the tracking field works even when the app has no declared key field:
`keyFieldKey: "tracking-id"`, `keyFieldValue: "<CASE-N>"`.

Use one of these two paths. Do not write comments through a full record `PUT`.

## Who a comment is attributed to

The server stamps the author and time; you send only the message.

| Write path | Author |
|---|---|
| Core append endpoint | the identity of the PAT making the call |
| `recordAction` `appendValues` | the playbook engine identity ("Swimlane System") |

So an automation-posted comment shows the service identity, not the person who triggered it. If
attribution matters, put the person's name in the message text
(for example `"<analyst> (via chat): …"`).

## Read comments

- A record GET has them on the record root, not under `values`: `record.comments` is a map keyed by the
  comments field id, each entry a list of `{message, createdDate, createdByUser, isRichText}`.
- A `recordAction` search returns them flattened under the field key as a plain array of strings, with no
  `message` or author. To carry the text into a transform:

  ```jsonata
  $c := parent.records[0].`investigation-comments`;
  $type($c) = "array" ? $join($c, "\n") : ($type($c) = "string" ? $c : "")
  ```

  Reading `$c.message` (the GET shape) yields `""` and the copy silently does nothing.

## `userGroup` fields: read shape and write shapes

A populated value reads back as
`{"$type":"Core.Models.Utilities.UserGroupSelection, Core","id":"<user id>","name":"<display name>"}`.
`name` is the display name, not the username or email.

The two write paths have different contracts. Test with a user whose username, email and display name all
differ, or every candidate passes.

| Path | What works |
|---|---|
| Core `PUT {CORE}/app/{appId}/record/{id}` | only the object `{$type: UserGroupSelection, id}`; every string fails with 5008 |
| `recordAction` `patchValues` | the email, username or display name as a string, resolved server-side |

- A `recordAction` with an unresolvable user string fails the job and the run and leaves the field
  null. Resolve and assert upstream when you need a clear failure.
- Do not invent an identity to fill an owner field. Omit the key and publish that the field was not
  assigned.
- `$event.data.currentUser` carries only `{id, isSystemUser, username}`. For human users `username` is
  their email; check `isSystemUser` before generalizing from a service account.

## Find a Swimlane user from a playbook

- `GET {CORE}/user/search?query=<term>` is the user lookup. It returns `ApplicationUser` objects
  (`id, userName, name, email, firstName, lastName, displayName, disabled, active, isSystemUser, …`)
  plus a large base64 `avatar`: strip it before logging.
- Matching is broad and case-insensitive across names, email and email local part.
- At most 10 results come back, and paging parameters are ignored. There is no wildcard listing, so it
  is a lookup, not a directory dump. Treat a 10-hit response as possibly truncated.
- `groups` and `roles` come back empty, and there is no group route, so you cannot check group
  membership over the API.
- `active` can be `false` on working users; use `!disabled && !isSystemUser` for "can be assigned".
- A 404 on a user route means the path is wrong; a bad token gets 401. Some identity paths return the
  web app's HTML with 200: check the body is not HTML.

To call the API back from a playbook: a transform builds the URL, an `http` action bound to a
`turbine.http_apikey` asset (injecting `Private-Token`) calls it, and a transform resolves the result.
Bake the absolute tenant URL at deploy time, and put the query string in `endpoint` with
`$encodeUrlComponent` (`queryParameters[]` is dropped). Make it fail closed: no `on-failure` or
`on-complete` edges, and `$assert` on zero or ambiguous matches, so a blank never reaches a record write.

## Group scope on a user field

`showAllUsers:false` or `showAllGroups:false` scopes the field: `members[]` lists what may be assigned.
A user outside that scope is not assignable however correct the string is. Check `members`,
`showAllUsers` and `showAllGroups` on the field definition before designing an auto-assignment.
`reverseValueMap` on the field maps lowercased labels to ids, which suggests label resolution on write is
case-insensitive.
