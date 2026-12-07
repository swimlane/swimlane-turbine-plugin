# Auth types, files and runner output

Contents: Common asset inputs, http_basic, http_bearer, apikey, oauth2_client_credentials,
oauth2_password, Headers and mustache, File uploads, File downloads, Output and errors.

Behaviour described here is that of the `connector-def-runner` package (PyPI).

## Common asset inputs

Every asset that calls an API declares `url`, `verify_ssl` and `http_proxy`:

```yaml
    url: { title: URL, type: string, default: https://api.example.com }
    verify_ssl: { title: Verify SSL Certificates, type: boolean, default: true }
    http_proxy: { title: HTTP(s) Proxy, type: string }
```

The runner turns TLS verification off when the asset has no `verify_ssl` value, so always declare it
with `default: true` and set `"verify_ssl": true` in `data/asset.json`. Only a host with a
self-signed certificate sets it to `false`, explicitly.
For an API with one fixed base URL you can set `meta.url` on the asset instead of a `url` input.

The snippets below show only the auth-specific parts; add the common inputs to each.

## http_basic

The runner sends the `username` and `password` inputs as HTTP Basic auth. Do not rename them.

```yaml
schema: asset/1
name: http_basic
title: HTTP Basic Authentication
description: Authenticates with a username and password.
inputs:
  type: object
  properties:
    username: { title: Username, type: string }
    password: { title: Password, type: string, format: password }
  required: [url, username, password]
meta:
  security: { type: http, scheme: basic }
```

## http_bearer

The runner sends `Authorization: Bearer <token>` from the input named `token`.
Never rename `token`; change only its title and description.

```yaml
schema: asset/1
name: http_bearer
title: HTTP Bearer Authentication
description: Authenticates with a bearer token.
inputs:
  type: object
  properties:
    token: { title: Token, type: string, format: password }
  required: [url, token]
meta:
  security: { type: http, scheme: bearer }
```

## apikey

`meta.security` is one object or a list of objects. Each sends one value, in a header, the query
string or a cookie (`in: header | query | cookie`), under `meta.security.name`.
The value comes from one of two places:

- With `format`, the runner renders the mustache template against the asset inputs.
  The input can have any name.
- Without `format`, the runner sends the input whose key equals `meta.security.name`.
  If no input has that key, nothing is sent and no error is raised.

The [example asset](example-connector/connector/config/assets/apikey.yaml) uses `format`:

```yaml
schema: asset/1
name: apikey
title: API Key Authentication
description: Authenticates with an API key.
inputs:
  type: object
  properties:
    api_key: { title: API Key, type: string, format: password }
  required: [url, api_key]
meta:
  security:
    type: apiKey
    name: X-API-Key            # or the query parameter name, with in: query
    in: header
    format: '{{{api_key}}}'    # for a prefix: 'ApiToken {{{api_key}}}'
```

## oauth2_client_credentials

The runner posts `grant_type`, `client_id`, `client_secret` and `scope` (space-joined) as a form to
the token URL, then sends `Authorization: Bearer <access_token>`.
The token URL is the `token_url` input when it is set; otherwise `meta.security.token_endpoint`
joined to `url`. Use one of the two.

```yaml
schema: asset/1
name: oauth2_client_credentials
title: OAuth 2.0 Client Credentials
description: Authenticates with OAuth 2.0 client credentials.
inputs:
  type: object
  properties:
    token_url: { title: Token URL, type: string, default: https://api.example.com/oauth/token }
    client_id: { title: Client ID, type: string }
    client_secret: { title: Client Secret, type: string, format: password }
    scope: { title: Scope, type: array, items: { type: string }, default: [] }
  required: [url, token_url, client_id, client_secret]
meta:
  security: { type: oauth2, flow: client_credentials }
```

## oauth2_password

Same as client credentials plus `oauth2_username` and `oauth2_password`, which the runner sends
as `username` and `password` with `grant_type=password`.

```yaml
schema: asset/1
name: oauth2_password
title: OAuth 2.0 Password Grant
description: Authenticates with the OAuth 2.0 password grant.
inputs:
  type: object
  properties:
    token_url: { title: Token URL, type: string, default: https://api.example.com/oauth/token }
    oauth2_username: { title: Username, type: string }
    oauth2_password: { title: Password, type: string, format: password }
    client_id: { title: Client ID, type: string }
    client_secret: { title: Client Secret, type: string, format: password }
    scope: { title: Scope, type: array, items: { type: string }, default: [] }
  required: [url, token_url, oauth2_username, oauth2_password]
meta:
  security: { type: oauth2, flow: password }
```

If the token endpoint answers with an HTTP error, the runner raises while it authenticates,
so the action fails before it sends its own request.

## Headers and mustache

`meta.headers` on the asset is rendered against the asset inputs and sent on every request:

```yaml
meta:
  headers:
    X-Tenant: '{{{tenant_id}}}'
```

`meta.headers` on an action works the same way, rendered against the action inputs.
Mustache `{{name}}` HTML-escapes the value (`&` becomes `&amp;`); use `{{{name}}}` for secrets and
any value that can contain `&`, `<`, `>` or quotes. Path values in `meta.endpoint` are escaped too.

## File uploads

The default runner passes the `files` input group to `requests` as the multipart body.
Items carry `contentDisposition: attachment`; extra item properties become extra multipart fields.

```yaml
inputs:
  type: object
  properties:
    files:
      type: array
      items:
        contentDisposition: attachment
        type: object
        properties:
          file: { type: string, format: binary }
          file_name: { type: string }
  required: [files]
```

Check an upload with `tsdk action run local` before you rely on it.

## File downloads

The runner returns a file only when `output.properties` has a key named exactly `file`.
Any other name (for example `attachments`) returns no file.
See [download_file.yaml](example-connector/connector/config/actions/download_file.yaml):

```yaml
output:
  type: object
  properties:
    file:
      type: array                # array: a list with one file; object: the file itself
      items:
        contentDisposition: attachment
        type: object
        properties:
          filename: { type: string }
          file_data: { type: string, format: binary }
```

Each file comes back as `filename` (parsed from the `Content-Disposition` response header)
and `file_data` (the bytes). The response must carry `Content-Disposition`, or the action fails.
The runner adds the file only for responses below 300.

## Output and errors

On success (status below 400) the output has:

| Field | Meaning |
| --- | --- |
| `status_code` | HTTP status code |
| `response_headers` | Response headers |
| `reason` | Status text, e.g. `OK` |
| `json_body` | Parsed JSON, or XML as a dict when `meta.outputType: xml` |
| `response_text` | Raw body when it is not JSON and no `file` is returned |
| `file` | Only when the output schema declares `file` |

On HTTP 400 and above, or any exception, the runner writes `::set-error <json>` to stderr and
exits 1, so the action fails with that error instead of returning output.
`tsdk action run local` writes it to `data/<action>_error.json`.
