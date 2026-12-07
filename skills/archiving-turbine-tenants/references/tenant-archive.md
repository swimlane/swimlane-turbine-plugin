# Tenant archive (snapshot, backup, unpack, restore)

Contents: Credentials, Verbs, Commands, Scope and gates, Tests, What to copy.

The Turbine archive tool, a Python CLI for a **Swimlane Turbine** tenant: take a content snapshot, export one
item, unpack one flow from a snapshot into a PUT-ready backup, and restore that flow's `playbookSrc`.

This is **content** (applications, flows, components, assets, sensors, schemas, Core application workflows). It is not
GitSync and not records. A snapshot is a restore bundle: `playbookSrc` YAML when present, ripped JSONata/Python from
compiled actions, widget Lit from `WidgetLayout`, Core application workflows, canvas annotations, and (live) the last 3
Application Audit dumps. Restore apply still PUTs `playbookSrc` only; it does not PUT widgets, apps, or schema bodies.

Use this module only:

```bash
python3 -m turbine_archive
```

Requires **Python 3.9+** and `requests` (`pip install -r requirements.txt` from `tools/turbine-archive`).

## Credentials

Personal access token from `.env` only. The default path reads a block in the repo-root `.env` that starts with `BASE_URL`:

```bash
BASE_URL=https://<your-tenant>.swimlane.app
SWIMLANE_ACCESS_TOKEN=<private-token>
SWIMLANE_ACCOUNT_ID=<account-uuid>
SWIMLANE_TENANT_ID=<tenant-uuid>
```

With one block, the tool uses it. With several blocks, set `TURBINE_ARCHIVE_ORIGIN=<your-tenant>.swimlane.app` to pick
one; otherwise the tool uses the first block that has a token.

Headless alternative: export the quartet from the same `.env` values. Once `ORIGIN` is set, the other three are required
and an incomplete set will not silently target another tenant:

```bash
export ORIGIN=https://<your-tenant>.swimlane.app
export ACCOUNT=<account-uuid>
export TENANT=<tenant-uuid>
export TOKEN=<private-token>
```

Optional write roots (default `local/snapshots` and `local/repairs` under the repo, or `TURBINE_ARCHIVE_WORK_ROOT`):

```bash
export TURBINE_ARCHIVE_SNAPSHOT_ROOT=./archives
export TURBINE_ARCHIVE_REPAIRS_ROOT=./repairs
```

Every request sends `User-Agent: Swimlane Agent Skills via turbine-archive`. To name the AI harness instead, set
`SWIMLANE_USER_AGENT="Swimlane Agent Skills via <AI harness>"`.

Snapshot and backup trees are tenant bodies. Keep them on-device. Do not commit or share them.

## Verbs

| Verb | What | Where |
|---|---|---|
| `snapshot` | Whole tenant restore bundle: `dump.json` + `manifest.json` + per-flow YAML (`playbookSrc`) + `jsonata/` + `python/` + widgets/app-workflows/annotations; live last-3 Application Audit dumps under `apps/` | `<snap-root>/<host>/snap-<stamp>/` (`*.swimlane.app` is stored as `*.swimlane.app.d` so macOS Finder treats it as a folder, not an application) |
| `backup --key` | One item's dump-side doc (**not** PUT-ready) | `<repairs-root>/<host>/` |
| `unpack --key` | One flow item out of a snapshot → PUT-ready `flow-backup` + `.put.json` | `<repairs-root>/<host>/` |
| `restore` | Dry-run (default) or PUT `playbookSrc` from a flow-backup / snapshot `--key` | tenant write only with `--confirm-tenant-id` |

`backup --key` is dump-side JSON. Restore needs `unpack` (or `restore --from <snap> --key`) so the file carries
`playbookSrc`. Snapshot schema bodies are not PUT (they may be `<redacted>`); apply builds `dependencies.schemas` from
the live tenant instead, because a PUT that omits a live schema drops it.

## Commands

From `tools/turbine-archive` with that directory on `PYTHONPATH` (or `cd` there):

```bash
# live snapshot
python3 -m turbine_archive snapshot

# offline snapshot from an existing dump.json
python3 -m turbine_archive snapshot --from path/to/dump.json --out ./archives

# dump-side item JSON (not restorable)
python3 -m turbine_archive backup --key component:<id>

# list restorable keys in a snapshot
python3 -m turbine_archive unpack --from path/to/snap-<stamp> --list

# one item → flow-backup JSON + sibling .put.json
python3 -m turbine_archive unpack --from path/to/snap-<stamp> --key component:<id>

# dry-run PUT (prints url/body, no write)
python3 -m turbine_archive restore --from path/to/flow-backup.json
python3 -m turbine_archive restore --from path/to/snap-<stamp> --key component:<id>

# apply (type the connected tenant UUID)
python3 -m turbine_archive restore --from path/to/flow-backup.json \
  --confirm-tenant-id <tenant-uuid>
```

A mismatched `--confirm-tenant-id` writes nothing. YAML that contains `<redacted>` is refused. A dump-side `backup
--key` file without `playbookSrc` is refused (unpack first).

## Scope and gates

- Restorable types: `component`, `ai_agent`, `playbook`, `workflow` with snapshot `playbookSrc`.
- Default restore is dry-run. Apply only when the user typed the connected tenant id.
- Apply reads the live flow (`GET …/v1/playbook/{playbookId}`) and writes a redacted pre-image first.
- Apply builds `dependencies.schemas` from `GET …/v1/schema/playbook/{playbookId}`, then fetches
  `GET …/v1/schema/{uid}` for each uid in the live `meta.schemas` that read missed. A uid that answers 404 has no body
  and is reported in `warning`. Any other failed read stops the restore before the PUT.
- Apply keeps the live flow's `meta.enabled`, so a restore never turns a flow on or off. The owner id
  (`componentId` or `solutionId`) comes from the live flow, else the snapshot.
- Apply PUTs `{playbookSrc, meta, dependencies}` to `PUT …/v2/playbook/{playbookId}`, then re-reads the flow.
- HTTP 200 with `validation.valid: false` (the PUT response's `playbookDocument.meta.validation`) is a failure.
- Do not PUT the `.put.json` sidecar by hand: its `dependencies.schemas` is empty and its `meta` is the snapshot's.

## Tests

From `tools/turbine-archive`: `python3 -m unittest discover -s tests`. The tests run the CLI against a local mock of the
Turbine API; they need no tenant.

## What to copy

Hand off the `tools/turbine-archive` folder (the `turbine_archive/` package, `requirements.txt` and `tests/`) and the
agent skill `.agents/skills/archiving-turbine-tenants/`.

