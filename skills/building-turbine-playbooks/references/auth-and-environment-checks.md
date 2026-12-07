# Auth and environment checks

Contents:
- Auth header
- Map `.env` names to script names
- Tenant discovery
- Smoke-test before the first write
- Credentials live in assets

For a connector action that fails on an OAuth2 token, see
[diagnosing-oauth2-assets.md](diagnosing-oauth2-assets.md).

## Auth header

A Swimlane personal access token (PAT) authenticates with the `Private-Token` header.
`Authorization: Bearer <pat>` returns a fast 401, even though the API advertises a bearer scheme:
the PAT is not a JWT.
The `creating-turbine-components` create script defaults to `Private-Token`; set
`SWIMLANE_AUTH_SCHEME=bearer` only for a tenant that issues a real bearer JWT.

## Map `.env` names to script names

The repo `.env` uses `BASE_URL`, `SWIMLANE_ACCESS_TOKEN`, `SWIMLANE_ACCOUNT_ID` and
`SWIMLANE_TENANT_ID`.
The create script expects `SWIMLANE_BASE_URL`, `SWIMLANE_API_TOKEN`, `SWIMLANE_ACCOUNT_UUID` and
`SWIMLANE_TENANT_UUID`.
Source and re-export them so the token never appears on the command line:

```bash
set -a && . ./.env && set +a
export SWIMLANE_BASE_URL="$BASE_URL" SWIMLANE_API_TOKEN="$SWIMLANE_ACCESS_TOKEN" \
       SWIMLANE_ACCOUNT_UUID="$SWIMLANE_ACCOUNT_ID" SWIMLANE_TENANT_UUID="$SWIMLANE_TENANT_ID"
```

A `.env` that defines the same names more than once (one block per environment) gives different
tenants to different readers.
Shell sourcing takes the last occurrence; many Node `.env` readers take the first.
The call then succeeds against the wrong environment and returns plausible, near-empty results.
Keep one environment per `.env`, or pass the origin, account and tenant ids explicitly.
Sourcing also fails under zsh when a value contains `&`.

Secrets stay in `.env`: never commit a PAT or paste it into a tracked file.

## Tenant discovery

You need the account and tenant ids before any `…/api/account/{acc}/tenant/{ten}` call.

- `GET {origin}/tenant/api/accounts/{accountId}/tenants` returns
  `{viewModels:[{name, id, userCount, isTenantReady, disabled, isHybrid, createdDateTime}]}`.
  This account-admin route is the authoritative membership list.
  Not every PAT is account-admin: an ordinary tenant PAT can read `GET {CORE}/app` and still get 401
  here. There is no PAT "whoami", so take the ids from the user or `.env`, and try `/app` with the
  known pair before calling a 401 an expired token.
- `GET {origin}/tenant/api/tenants` can return platform-wide rows even for an account-scoped PAT.
  Do not filter it by `accountId` to enumerate an account: rows from other accounts appear, and each
  one answers `…/tenant/{ten}/app` with an empty-body 500, the same response a made-up tenant id gets.
  An empty-body 500 there means "not addressable", not a transient error worth retrying.
- `GET {origin}/iam/api/tenants` is a client route that returns the web app's HTML shell, not JSON.
- Prove a tenant id and auth with `GET {origin}/api/account/{acc}/tenant/{ten}/app` (200).
  Run it across the whole list before you claim to have covered every tenant.
- There is no PAT-readable per-tenant name or settings route; resolve names through the account route.
- `GET {origin}/api/settings/version` returns the platform version and build hash as a bare JSON
  string (`"<version>+<build hash>"`) with an ordinary tenant PAT.
  Quote it on a bug report instead of inferring the version.
  `{origin}/api/health` returns `{mongoDbCheck, apiCheck, apiPoolCheck, errors[]}`.

## Smoke-test before the first write

With correct auth, calls return in a few seconds. Treat a long run with no output as hung.

- Use a dry run first to confirm URLs, then one cheap call to confirm auth.
  A 401 means the wrong auth header, not a connectivity problem.
- Use short timeouts (`curl -m 25`) so a stall fails fast.
- Reaching `*.swimlane.app` needs network access.
- Every probe `POST` creates a real object. Delete throwaway probe components
  (`DELETE …/components/{id}`) and assets (`DELETE …/v1/asset/{id}`) when you are done.

## Credentials live in assets

HTTP actions do not carry inline tokens; they reference an asset (for example `turbine.http_apikey`)
that injects the header server-side.
A stale token there makes the action fail with 401 "Not authenticated" (visible at
`…/job/{jid}/error`) even though the playbook validates.
Fix it by updating the asset in place; see [assets-pools.md](assets-pools.md).

Bind the asset on the action rather than building an auth header yourself in a transform.
If an action input does carry sensitive data, tick "Contains sensitive data" in the designer so it is
not shown in the UI or the logs
([Conditions Native Action](https://docs.swimlane.com/turbine-user-guide/conditions-native-action.md)).
Marking hides the value from display; it does not remove it from the run.
