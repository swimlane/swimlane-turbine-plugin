# Connector layout and YAML

Contents: Directory layout, connector.yaml, Keyword categories, Assets, Actions, Input groups,
Sample data, Python overrides, How the runner executes, Testing with the runner locally.

The working template is [example-connector](example-connector/TEMPLATE.md). Auth, file and output
details are in [auth-files-runner.md](auth-files-runner.md).
The runtime is the public PyPI package `connector-def-runner` (import name `connector_definition_runner`).
If the runner behaves differently from these notes, read the installed package's source.

## Directory layout

```
t_<vendor>_<product>/
├── connector/
│   ├── connector.yaml              # connector manifest
│   ├── config/
│   │   ├── actions/<action>.yaml   # one file per action
│   │   └── assets/<asset>.yaml     # optional; one per auth scheme
│   └── src/                        # optional Python overrides
│       ├── runner_override.py      # applies to every action
│       └── <action>.py             # applies to one action
├── data/
│   ├── asset.json                  # only when there is an asset; never commit a real secret
│   ├── <action>.json               # sample input
│   └── <action>_output.json        # written by tsdk action run local; do not author
├── docs/README.md, docs/CHANGELOG.md
├── image/logo.png                  # you supply it; tsdk connector build reads it
└── requirements.txt                # extra pip deps for overrides only
```

A `src/<action>.py` override must match its `config/actions/<action>.yaml` name.

## connector.yaml

Copy [example-connector/connector/connector.yaml](example-connector/connector/connector.yaml).
Schema `connector/1` requires every one of these keys:

| Key | Rule |
| --- | --- |
| `schema` | `connector/1` |
| `name` | letters, digits and `_` only, 50 chars max, e.g. `acme_widgets` |
| `title` | 50 chars max |
| `description` | 255 chars max |
| `vendor`, `product`, `author` | 1 to 255 chars |
| `version` | e.g. `1.0.0` |
| `iconImage` | path to the logo, normally `../image/logo.png` |
| `keywords` | list; each 1 to 50 chars; pick from the categories below |
| `license` | an SPDX id such as `MIT`, or `''` |
| `homepage`, `bugs`, `repository` | a URI, or `''` |
| `meta` | free-form; `meta.buildConfig.template` is the default `tsdk connector build` template |
| `runConfig.inputs.type` | `stdin` for definition-runner connectors |

Fill `license`, `homepage`, `bugs`, `repository` and `meta.imageRepository` with your own values.

## Keyword categories

The category list the tsdk scaffolder offers:
AI & ML; Authentication; Case & Ticket Management; Cloud Services & Security;
Communication & Collaboration; Data Enrichment & Threat Intelligence; DevOps & Application Security;
Email & Email Security; Endpoint Security & Management; Forensics & Malware Analysis;
Governance & Risk Management; Identity & Access Management; Infrastructure & IT Services;
Miscellaneous; Network Security & Management; SIEM & Log Management; Swimlane Utilities;
Vulnerability & Patch Management.

Do not add Swimlane's certification keyword; it marks Swimlane's own content.

## Assets

An asset holds the connection settings and credentials. Its `name` selects the runner's auth handler:
`http_basic`, `http_bearer`, `apikey`, `oauth2_client_credentials` or `oauth2_password`.
Any other name runs no handler. Every asset needs `schema: asset/1`, `name`, `title`, `description`,
`inputs` (`type: object`) and `meta`.
Templates for each auth type are in [auth-files-runner.md](auth-files-runner.md).

Assets are optional. A connector with no credentials, no base URL and no other user settings
(for example one whose actions only transform inputs in a Python override) has no
`config/assets/` folder and no `data/asset.json`.

## Actions

An action maps inputs to one HTTP request. `meta.endpoint` is joined to the asset `url`;
`meta.method` is the HTTP verb; `meta.outputType` is `json` (default) or `xml`.
Every action needs `schema: action/1`, `name`, `title`, `description`, `inputs`, `output` and `meta`.
See [search_items.yaml](example-connector/connector/config/actions/search_items.yaml).

### Input groups

Top-level keys of `inputs.properties` that the default runner reads:

| Key | Becomes |
| --- | --- |
| `path_parameters` | Mustache values for `{{name}}` in `meta.endpoint` |
| `parameters` | Query string |
| `json_body` | JSON body |
| `data_body` | Form-encoded body; do not combine with `json_body` |
| `headers` | Request headers |
| `files` | Multipart upload (see auth-files-runner.md) |

Omit any group the action does not use.

## Sample data

Write `data/<action>.json` with the action's input groups, for example
`{ "path_parameters": { "collection": "widgets" }, "json_body": { "query": "blue" } }`.
Write `data/asset.json` only when there is an asset, and keep a placeholder in it in git.
Do not author `data/<action>_output.json`.

## Python overrides

Use one only when the schema cannot express the request: several calls in one action,
custom auth, or a Python library.

- `src/runner_override.py`: changes every action, typically custom auth.
- `src/<action>.py`: replaces one action.

Both define a class named `RunnerOverride`. Whatever `run()` returns is the action output.

```python
from connector_definition_runner import Runner

class RunnerOverride(Runner):
    def __init__(self, asset, asset_schema, http_proxy):
        super().__init__(asset, asset_schema, http_proxy)  # keeps default auth

    def run(self, inputs, action_schema):
        return super().run(inputs, action_schema)
```

In `__init__`, after `super()`, you can change `self.session` (headers, cookies, auth),
`self.url` and `self.params`. Skipping `super().__init__` skips authentication too.
List extra dependencies in `requirements.txt`; tsdk picks them up from there, so do not
`pip install` them for a tsdk build.

## How the runner executes

`Runner(asset, asset_schema, http_proxy)` builds a `requests` session and authenticates.
`run(inputs, action_schema)` then:

1. Takes the method from `meta.method`.
2. Joins the asset `url` and the mustache-rendered `meta.endpoint`.
3. Sends `parameters`, `json_body`, `data_body`, `files` and `headers`.
4. Returns the parsed response, or fails the action on HTTP 400 and above
   (see Output and errors in auth-files-runner.md).

## Testing with the runner locally

This checks the YAML against the real runner without Docker or tsdk. It needs network access
to install the package and to reach the API.
Use Python 3.10 to 3.12: the package imports `cgi`, which Python 3.13 removed.

```shell
python3.12 -m venv .venv && . .venv/bin/activate
pip install connector-def-runner
```

Put the real key in `.env` (for example `CONNECTOR_API_KEY=...`), export it, and run from the
connector folder:

```python
import json, os, yaml
from connector_definition_runner import Runner

asset_schema = yaml.safe_load(open("connector/config/assets/apikey.yaml"))
action_schema = yaml.safe_load(open("connector/config/actions/search_items.yaml"))
asset = json.load(open("data/asset.json"))
asset["api_key"] = os.environ["CONNECTOR_API_KEY"]
inputs = json.load(open("data/search_items.json"))

runner = Runner(asset, asset_schema, asset.get("http_proxy"))
print(runner.run(inputs, action_schema))
```

On HTTP 400 and above the script prints `::set-error {...}` to stderr and exits 1.
The runner inside your build template can be a different version, so confirm with
`tsdk action run local` (publishing-turbine-connectors) before you publish.
