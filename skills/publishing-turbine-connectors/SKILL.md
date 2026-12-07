---
name: publishing-turbine-connectors
description: 'Validates, builds, signs and pushes connectors with tsdk. Use for "push the connector" or "tsdk connector validate". Not for writing connector YAML (use building-turbine-connectors).'
metadata:
  version: "2.1.0"
  pack: external
  status: stable
---

# Publishing Turbine connectors with tsdk

`tsdk` (npm `@swimlane/turbine-sdk`) is the CLI for Turbine connectors. It generates schemas and
test data, validates, runs actions locally in Docker, and builds, signs and pushes connectors.
This skill produces a validated connector and, on request, a signed image pushed to a confirmed tenant.

## When to use

- The user mentions `tsdk` or the Turbine SDK.
- Validating or linting a connector, generating schemas or test data, running an action locally.
- Building, signing or pushing a connector, or managing signing keys and Turbine logins for tsdk.

Not for: writing or scaffolding connector YAML (use building-turbine-connectors).
Installing a Marketplace connector or wiring connector actions into a playbook (use building-turbine-playbooks).

## Inputs

- The connector folder (`t_<vendor>_<product>`). Default: the current directory; most commands take `-d`.
- The step the user needs: validate, generate, run locally, build, sign or push.
- For a local run: the action name (`-a`).
- For build and push: the Turbine URL, the signing key name, and whether the tenant is production.
  Cloud URLs include the account and tenant:
  `https://<your-host>.swimlane.app/account/<account-id>/tenant/<tenant-id>`.

## When to read what

| Need | Read |
| --- | --- |
| Every tsdk command with its main flags, build templates, env vars | [references/tsdk-commands.md](references/tsdk-commands.md) |
| Connector YAML that tsdk validates | building-turbine-connectors |
| Authoritative flags for the installed version | `tsdk <command> --help` |

## Process

1. **Check prerequisites.** `tsdk --version` works, Node 20 or later, Docker Desktop or Colima
   running, and a local registry for builds (see Requirements). If `tsdk` is missing, stop and tell
   the user; do not guess output.
2. **Docker host.** If a Docker-backed command (`connector build`, `action run local`,
   `connector validate`) cannot reach Docker, ask the user to set `DOCKER_HOST` to their Docker
   daemon socket. `docker context inspect --format '{{.Endpoints.docker.Host}}'` prints it for the
   active context.
3. **Scaffold by hand.** If connector, asset or action files are missing, hand over to
   building-turbine-connectors. Do not run tsdk's scaffolding commands.
4. **Generate** (optional, from the connector folder):
   - `tsdk action generate data -a <action>`: writes sample `data/` files to fill in.
   - `tsdk action generate input -a <action>`: updates the action's input schema from sample data.
   - `tsdk action generate output -a <action>`: updates the output schema from
     `data/<action>_output.json`, so run the action locally first.
5. **Run locally** (optional): `tsdk action run local -a <action>` (`-f` rebuilds without cache).
   It reads `data/asset.json` and `data/<action>.json`, and writes `data/<action>_output.json`
   or `data/<action>_error.json`.
6. **Validate:** `tsdk connector validate`, then `tsdk connector lint`. Fix the YAML each error points
   to (building-turbine-connectors) and re-run until validate passes.
   Stop rule: report after it passes, or after three rounds that do not reduce the error count.
7. **Build and sign** (only if asked). Log in once with `tsdk turbine config set <url>` and create
   keys with `tsdk turbine connector keys generate <url>`. Then
   `tsdk connector build --save --key-name <key>` writes a signed `.tar`.
8. **Push** (only if asked). This writes to a live tenant:
   1. Snapshot the tenant first with your own snapshot tooling.
   2. Ask, one at a time: "Push to `<turbine-url>`? (recommended: yes, if it is the tenant you just
      snapshotted)", then "Is this tenant production? (recommended: treat it as production until you
      say otherwise)". Wait for a yes to the first.
   3. `tsdk turbine connector push <file.tar> <turbine-url>`.
   4. Stop and report the push result.

## Output

- Validate or lint: the command, its pass or fail line, and each error with the file and field.
- Local run: the path of `data/<action>_output.json` or `_error.json` and a one-line result summary.
- Build and push: the `.tar` path, the key name, the confirmed tenant, the snapshot reference,
  the push result, and the rung reached (built, pushed, verified in the tenant).
- Done when the requested step's command succeeded and its output was read.

## Verification

- Evidence is the command output, not the exit code alone. Never trust an exit code seen through a pipe.
- After `action run local`, open `data/<action>_output.json` (or `_error.json`) and check
  `status_code` and the body.
- After a push, confirm the connector and version appear in the tenant before calling it deployed.
- Before a push: a snapshot exists, and the user confirmed tenant and production status in this session.
- TLS stays on: no `-b/--bypass-certificate-check`, no `TURBINE_BYPASS_CERTIFICATE_CHECK`.

## Example

Request: "Validate my connector and run the search action locally."

1. From the connector folder, run `tsdk connector validate`. It flags `name: acme-widgets` in
   `connector.yaml` (only letters, digits and `_` are allowed); change it to `acme_widgets` and
   re-run until it passes.
2. `tsdk action run local -a search_items`. Docker is unreachable, so ask the user to set
   `DOCKER_HOST`, then re-run.
3. Read `data/search_items_output.json` and report `status_code` and a body summary.

## Gotchas

- `tsdk action generate output` reads `data/<action>_output.json`; it does not create it.
  `tsdk action run local` writes that file.
- Keep `data/asset.json` out of git once it holds a real secret (add it to `.gitignore`).
  Keep `TURBINE_PASSWORD` and `TURBINE_SIGNING_PASSWORD` in `.env`, never in code.
- `tsdk connector build` reads `image/logo.png`; a missing logo fails the build.
- Builds are linux/amd64. On Apple Silicon, `exec /bin/sh: no such file or directory` means Docker
  cannot emulate amd64; enable Rosetta in Docker Desktop, or start Colima with `--vz-rosetta`.
- A signed connector runs only in tenants that trust its signing key
  (Settings, Tenant-specific, Connector Key).
- Do not `pip install` connector dependencies; tsdk reads `requirements.txt`.

## Undo

- Before any push, snapshot with your own snapshot tooling and restore content through its restore path.
- This skill documents no tsdk command that removes a pushed connector. Before pushing to production,
  ask: "Do you have a way to roll back this connector version? (recommended: do not push to
  production until you do)".
- A pushed signing key can be deleted in the tenant under Settings, Tenant-specific, Connector Key.
  That cannot be undone and disables every connector signed with the key.
- Local builds, `.tar` files and generated `data/` files can be deleted or regenerated.

## Related skills

- Before: building-turbine-connectors (connector, asset and action YAML, local runner check).
- After: building-turbine-playbooks (check the connector in the tenant and wire its actions into a playbook).

## Requirements

- `tsdk`: `npm install -g @swimlane/turbine-sdk@latest`, with Node 20 or later.
- Docker Desktop or Colima, able to build linux/amd64 images.
- A local registry for builds: `docker run -d -p 5000:5000 --name registry registry:2`.
- None of these ship with Swimlane Agent Skills. If `tsdk` is missing, stop at Process step 1.

## Learnings

- After a verified fix, add the lesson to Gotchas (or tsdk-commands.md). Have a person review it, and
  remove customer names, tenant or account IDs and secrets first. Bump metadata.version.
