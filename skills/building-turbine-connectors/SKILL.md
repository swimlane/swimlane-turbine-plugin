---
name: building-turbine-connectors
description: 'Writes connector YAML (manifest, assets, actions) by hand. Use for "build a connector for X API", "add a GET action" or "OAuth2 asset". Not for tsdk build or push (use publishing-turbine-connectors).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Building Turbine connectors

Connectors are schema-driven HTTP integrations: the definition runner (PyPI `connector-def-runner`)
reads YAML and sends the requests, so most connectors need no Python.
This skill produces a `t_<vendor>_<product>` folder written by hand from the example template,
checked against the runner locally and ready for `tsdk connector validate`.

## When to use

- Creating a connector folder or editing one.
- Adding actions or assets, wiring authentication, writing `connector.yaml`, action or asset YAML.
- Adding a Python override when the schema cannot express the request.
- building-turbine-playbooks found no installed or Marketplace connector with the action you need,
  and the user chose to build one.

Not for: tsdk validate, generate, local run, build, sign or push (use publishing-turbine-connectors).
Installing a connector in a tenant or wiring its actions into a playbook (use building-turbine-playbooks).

## Inputs

- Vendor and product names. They form the folder name and `name: <vendor>_<product>`.
- The API base URL and auth scheme (`http_basic`, `http_bearer`, `apikey`,
  `oauth2_client_credentials`, `oauth2_password`), or confirmation that no asset is needed.
- For each action: endpoint path, HTTP method, which input groups it uses, and the response type
  (JSON, XML or a file download).
- One or two keywords from the category list in connector-yaml.md.
- The publishing values only the user can supply: author, license, homepage, bugs and repository
  URLs, image repository, and a logo PNG.
- Where the folder lives. Default: a new `t_<vendor>_<product>` folder in the working directory.

Ask one question at a time for anything missing, each with a recommended answer,
for example "No credentials are mentioned. Build it assetless? (recommended: yes)".

## When to read what

| Need | Read |
| --- | --- |
| Layout, `connector.yaml` required keys, keywords, actions, input groups, overrides, local runner test | [references/connector-yaml.md](references/connector-yaml.md) |
| Asset templates per auth type, headers and mustache, file upload and download, output and errors | [references/auth-files-runner.md](references/auth-files-runner.md) |
| A complete small connector to copy | [references/example-connector/](references/example-connector/TEMPLATE.md) |
| tsdk commands and flags | publishing-turbine-connectors |

## Process

Write every file by hand from the example template. Do not use `tsdk connector create`,
`tsdk asset add` or `tsdk action add`: they prompt interactively, and `connector create` fills in
Swimlane's own license, image repository and source repository.

1. **Copy the template.** Copy `references/example-connector/` to `t_<vendor>_<product>/`.
   Read its TEMPLATE.md, then delete it.
2. **Manifest.** Fill every required key in `connector/connector.yaml` (table in connector-yaml.md).
   Use the user's own author, license and URLs, or blank strings; never Swimlane's.
3. **Asset.** Skip for an assetless connector. Otherwise write `connector/config/assets/<scheme>.yaml`
   from auth-files-runner.md. The asset `name` must be the handler name. Include `url`,
   `verify_ssl` (`default: true`) and `http_proxy`.
4. **Actions.** Write `connector/config/actions/<action>.yaml` with `meta.endpoint`, `meta.method`,
   only the input groups the action uses, and an `output` schema. A download needs `output.properties.file`.
5. **Sample data.** Write `data/<action>.json`, and `data/asset.json` with a placeholder secret
   when there is an asset. Never author `data/<action>_output.json`.
6. **Overrides, only if needed.** Add `src/<action>.py` or `src/runner_override.py` and call `super()`.
   List extra dependencies in `requirements.txt`.
7. **Docs and logo.** Fill `docs/README.md` and `docs/CHANGELOG.md`. Ask the user for their logo
   and save it as `image/logo.png` (PNG, 1:1, at least 200x200). Never use a Swimlane logo.
8. **Local runner check.** If the user can give you a test key in `.env` and the API is reachable,
   run one action through `connector-def-runner` (connector-yaml.md, Testing with the runner
   locally). Read the output; a printed `::set-error` means the request failed.
9. **Validate.** Hand over to publishing-turbine-connectors for `tsdk connector validate`.
   Fix the YAML it points to and repeat.

Stop rule: stop and report when validation passes, or after three validate-fix rounds that do not
reduce the error count. If `tsdk` is not installed, stop after step 8 and say so.

## Output

- A `t_<vendor>_<product>/` folder with `connector/connector.yaml`, `connector/config/actions/*.yaml`,
  `connector/config/assets/*.yaml` (if any), `data/`, `docs/`, `image/logo.png`, and
  `requirements.txt` (only with override dependencies).
- A short report: files written, auth scheme (or "assetless"), each action's method and endpoint,
  the local runner result, the validate result, and the rung reached
  (written, run locally, validated).
- Done when `tsdk connector validate` passes, or the stop rule fired and the report says why.

## Verification

- Evidence: the validate output with its pass line, and the runner output for any action you ran.
  "Looks right" is not evidence.
- The asset `name` is one of the five handler names, and the runner sends the credential: with
  `format`, or with an input key equal to `meta.security.name`.
- A download action declares `output.properties.file`.
- No action mixes `json_body` and `data_body`; unused input groups are omitted.
- No Swimlane license, image repository, repository, certification keyword or logo remains.
- No real secret in `data/asset.json` or any committed file.

## Example

Request: "Build a connector for an API that takes an API key in a header and has a search endpoint."

1. Ask for the vendor name (recommended: the name the API docs use), then the product.
   Copy the example template to `t_<vendor>_<product>/` and fill `connector.yaml`.
2. Keep `config/assets/apikey.yaml`; set `meta.security.name` to the header the API documents.
3. Adapt `search_items.yaml`: `path_parameters.collection` fills `{{collection}}` in
   `meta.endpoint: api/v1/{{collection}}/search`, `method: POST`, query text in `json_body`.
4. With the user's test key in `.env`, run `search_items` through the runner and check `status_code`.
5. Hand over to publishing-turbine-connectors for validate. Report files, auth, runner and validate results.

## Gotchas

- **Asset name is the auth switch.** Only `http_basic`, `http_bearer`, `apikey`,
  `oauth2_client_credentials` and `oauth2_password` run a handler. An asset named anything else
  sends no credential.
- An `apikey` entry without `format` sends the input whose key equals `meta.security.name`.
  If the names differ, nothing is sent and nothing fails.
- The runner reads fixed input keys: `token` for bearer, `username` and `password` for basic.
  Rename only titles and descriptions.
- A download returns a file only under `output.properties.file`; the response must carry
  `Content-Disposition`, or the action fails.
- With no `verify_ssl` value the runner turns TLS verification off. Declare it with `default: true`.
- `{{name}}` HTML-escapes the value. Use `{{{name}}}` for keys and other values with `&`, `<`, `>` or quotes.
- HTTP 400 and above fail the action with the error, so the output schema describes success only.
- Start from the example template, not another connector: other connectors carry their publisher's
  license, image repository and keywords.
- Prefer the default runner. Skipping `super().__init__` in an override skips authentication too.
- The runner does not import on Python 3.13 or later; test locally with 3.10 to 3.12.

## Related skills

- Before: building-turbine-playbooks (confirms no installed or Marketplace connector has the action,
  and the user chose to build).
- After: publishing-turbine-connectors (generate, validate, local run, build, sign, push), then
  building-turbine-playbooks to install the connector and wire its actions into a playbook.

## Requirements

- `tsdk` for validation (see publishing-turbine-connectors, Requirements). Without it, steps 1 to 8 still work.
- Python 3.10 to 3.12 and network access for the local runner check.

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review
  it, and remove customer names, tenant or account IDs and secrets first. Bump metadata.version.
