# tsdk command reference

Contents: Connector, Action, Asset, Turbine instance and signing keys, Migration, CLI utilities,
Build templates, Environment variables.

Source: the public Turbine SDK docs, https://swimlane.github.io/turbine-sdk/.
Flags change between versions; `tsdk <command> --help` is authoritative for the installed one.
Most commands take `-d, --directory` (default `./`, the connector folder) and `-h, --help`.

## Connector

| Command | Purpose and main flags |
| --- | --- |
| `tsdk connector validate` | Validates the connector against the schema. `-c` (default `connector`), `--signed --key <public key>`, `-i/--image`, `-s/--skip-pull`. |
| `tsdk connector lint` | Lints the connector. `-a/--action`, `--verify`, `--debug`, `-i`, `-s`. |
| `tsdk connector build` | Builds a local Docker image. `--template`, `--save` (signed `.tar`), `--key-name`, `--signing-password`, `--registry` (default `localhost:5000`), `-o/--output`, `-f/--force-rebuild`. |
| `tsdk connector sign` | Signs an existing image. `--image` and `--key-name` required; `--signing-password`, `--save`, `--registry`, `-o`. |
| `tsdk connector update` | Sets a new connector version. `-v/--version`, `-f/--manifest-path`. |
| `tsdk connector logo` | Sets the logo. `-p/--path` to a PNG file or URL. |
| `tsdk connector create`, `create openapi`, `create source` | Scaffolders. Do not use them; write the files by hand (building-turbine-connectors). |

## Action

| Command | Purpose and main flags |
| --- | --- |
| `tsdk action generate data` | Writes sample asset and action files under `data/` to fill in. `-a`, `--asset`, `--inputs`, `--include-optional`, `--force`. |
| `tsdk action generate input` | Updates the action's input schema from sample data. `-a`, `--amend`, `--action-config-path`, `--input-path`. Check `--help` for the file it reads by default. |
| `tsdk action generate output` | Updates the action's output schema from `data/<action>_output.json` (`--output-path` to change it). `-a`, `--amend`, `--action-config-path`. Run the action locally first. |
| `tsdk action run local` | Runs one action in Docker. `-a`, `--asset-path` (default `data/asset.json`), `--input-path` (default `data/<action>.json`), `--output-path`, `--error-path`, `--template`, `-f/--force-rebuild`. Writes `data/<action>_output.json` or `data/<action>_error.json`. |
| `tsdk action add` | Scaffolder. Do not use it; write the action YAML by hand. |

## Asset

| Command | Purpose |
| --- | --- |
| `tsdk asset add` | Scaffolder. Do not use it; write the asset YAML by hand. |

## Turbine instance and signing keys

`keys push` and `connector push` write to a live tenant. Follow Process step 8 in SKILL.md first.

| Command | Purpose and main flags |
| --- | --- |
| `tsdk turbine config set <url>` | Logs in to a Turbine instance. `-u`, `-p`, `-c/--otp-code`, `--default`, `--skip-check`. Never use `-b`. |
| `tsdk turbine config list` | Lists configured instances. |
| `tsdk turbine config use <url>` | Sets the active instance. |
| `tsdk turbine config remove <url>` | Removes a configured instance. |
| `tsdk turbine connector keys generate <url>` | Generates signing keys and stores them in Turbine. `--key-name`, `--signing-password`, `-u`, `-p`, `-c`. |
| `tsdk turbine connector keys list local` | Lists local keys. |
| `tsdk turbine connector keys list remote <url>` | Lists keys in the instance. |
| `tsdk turbine connector keys push <url>` | Pushes a signing key. `--keyName`. |
| `tsdk turbine connector push <file> <url>` | Pushes a built connector `.tar`. |

## Migration

| Command | Purpose |
| --- | --- |
| `tsdk migrator convert` | Converts Swimlane 10x scripts or forked plugins to connectors. `-t/--toDirectory` required. |
| `tsdk migrator export` | Exports Python scripts from a Swimlane 10x instance. |

## CLI utilities

`tsdk commands`, `tsdk help [command]`, `tsdk version`, `tsdk which <command>`,
`tsdk autocomplete [shell]`, `tsdk plugins ...`.

## Build templates

`connector build --template`: `python_37_swimlane`, `node_18`, `node_20`, `python_39_definition`,
`python_39_turbine`, `python_310_definition`, `python_311_definition`, `python_312_definition`,
`native_python_custom`. `action run local --template` accepts the same list without
`python_39_turbine` and `native_python_custom`.
Without `--template`, `connector build` uses `meta.buildConfig.template` from `connector.yaml`.

## Environment variables

| Variable | Used for |
| --- | --- |
| `TURBINE_PASSWORD` | `-p` on login, keys and push commands. Keep it in `.env`. |
| `TURBINE_SIGNING_PASSWORD` | `--signing-password` on keys and build. Keep it in `.env`. |
| `DOCKER_HOST` | Points Docker-backed commands at the running Docker daemon. |
| `TURBINE_BYPASS_CERTIFICATE_CHECK` | Never set it: TLS checks stay on. |
