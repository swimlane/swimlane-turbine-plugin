# Diagnosing OAuth2 connector assets

Contents:
- Read the failure off the job, not the run
- Which endpoint rejected you
- Azure AD error codes and the field each one names
- `complete` means filled, not valid
- Choose the auth type before asking for access

The examples use Azure AD (Microsoft Entra ID), but the shape applies to any connector that fetches a
token before calling the vendor API.

## Read the failure off the job, not the run

A connector action that cannot get a token reports the vendor's token-endpoint response.
Many connectors return a 4xx body instead of failing, so the run and the job both read `success`.
The connector's `published.error` is generic (for example `the platform returned HTTP 400: Bad Request`).
The vendor's own text is only on the job: `GET …/v2/playbookrun/{run}/job/{jid}/result`, under
`json_body.error_description`. Surface that text, or the verdict is unexplained.

## Which endpoint rejected you

Read the connector job's `response_headers` before blaming the playbook.

- An origin such as `microsoftonline.com`, with `x-ms-request-id` or `x-ms-ests-server` headers, means
  the token endpoint rejected the credential. Read the `AADSTS` code in the body.
- A 401 whose body is a resource API error (Graph, for example) means auth succeeded and the resource or
  permission failed.

A wrong password on the resource-owner password grant (ROPC) is HTTP 400 `invalid_grant`, not 401.
A classifier keyed on 401 therefore calls a dead credential "auth fine, bad request".
Match on the `AADSTS` marker anywhere in the body and branch on the number.

To prove a credential authenticates without side effects, call a read action with an id that does not exist and
require a past-auth 4xx (400 or 404), never a 401.

A 403 means the server accepted who you are but considers the credential insufficient for that request
([RFC 9110, 403 Forbidden](https://www.rfc-editor.org/rfc/rfc9110#name-403-forbidden)). Report it as
"authenticates, missing permission", not as a pass and not as a bad credential. Some APIs return 403 for a
credential they could not parse (Jira does for a Bearer token), so read the body before you trust a 403.

## Azure AD error codes and the field each one names

The code tells you which credential to fix, and rotating the wrong one costs a round trip with whoever
owns it. Meanings are from Microsoft's
[error code reference](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes).

| Code | What is wrong |
|---|---|
| 50126 | the service-account username or password (ROPC), not the client secret |
| 50034 | the user account does not exist in the directory |
| 7000215 | an invalid client secret was sent |
| 7000222 | the client secret has expired; rotate it in Azure and re-enter it on the asset |
| 700016 | the `client_id` is not an app in this directory |
| 65001 | the app has no consent for the requested scope |
| 50076 / 50079 | the account requires multi-factor authentication; ROPC cannot satisfy it |
| 53003 | blocked by Conditional Access |

The last two change the plan, not the password: the ROPC asset type is the wrong choice for that
identity. Switch to a refresh-token asset (below).

One Azure app registration often backs several assets, so an expired secret can be a tenant-wide outage
rather than a fault in one flow.

## `complete` means filled, not valid

An asset can read `paramCompletion` `complete` on every param and still fail auth.
Completion is a local fill check, not a token test.
Settle "does this credential work?" by effect: run an action and read the job result
(see the by-effect credential test in [consistency-repairs.md](consistency-repairs.md)).

## Choose the auth type before asking for access

Enumerate the connector's asset types (`connector.meta.assets`) before designing around one.
Connector actions often declare no asset-type restriction, so any asset of the connector can bind to any
of its actions, and the auth type is your choice.

- A client-credentials (app-only) asset needs no user, but some vendor operations are delegated-only.
  Microsoft Graph, for example, rejects an app-only token posting a chat message outside import mode
  ([Import external messages](https://learn.microsoft.com/en-us/microsoftteams/platform/graph-api/import-messages/import-external-messages-to-teams)),
  even though the same token can create the chat.
- A password (ROPC) asset is delegated, but MFA and most Conditional Access policies block it, so it
  usually needs an identity exception that someone has to own.
- A refresh-token asset is delegated without storing a password: consent once interactively as the
  service account, then enter the refresh token on the asset.

Prefer the refresh-token type when you need delegated access, and reuse an existing armed asset rather
than creating a parallel credential. Changing the auth story is then a rebind of `asset` by name, not a
node rewrite.
When the create and send halves need different identities, bind them to different assets and read
`meta.assets` back on each component after the PUT.
