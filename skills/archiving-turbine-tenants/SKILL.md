---
name: archiving-turbine-tenants
description: 'Snapshots or backs up a tenant and restores a flow. Use for "snapshot the tenant", "back up before I edit" or "restore the flow". Not for cross-tenant copies (use cloning-turbine-tenants).'
metadata:
  version: "2.2.0"
  pack: external
  status: stable
  compatibility: Python 3.9+ and the requests package; network access for live snapshot and restore apply.
---

# Tenant archive

Takes an on-device snapshot of a Turbine tenant's content before anyone writes to it, and restores one flow's `playbookSrc` from that snapshot.
Produces a snapshot dir (`dump.json`, `manifest.json`, per-flow YAML) and, on restore, a dry-run plan or an applied PUT with a pre-image backup.

This is the undo path other skills cite. Two contracts matter: **snapshot before write** and **restore**.

## When to read what

| File | Read when |
|---|---|
| [references/tenant-archive.md](references/tenant-archive.md) | You need the full CLI, write roots (`TURBINE_ARCHIVE_SNAPSHOT_ROOT`, `TURBINE_ARCHIVE_REPAIRS_ROOT`, `TURBINE_ARCHIVE_WORK_ROOT`), offline snapshots from a `dump.json`, exactly what restore apply reads and sends, the tests, or what to copy when handing the tool to someone. |

## When to use

- Before any write to a live tenant (another skill says "snapshot first").
- The user asks for a snapshot, or a backup deeper than GitSync.
- Unpacking one item from a snapshot, or restoring a drifted flow from an archive.
- The user mentions `python3 -m turbine_archive` or the Turbine archive tool.

Not for: copying content or records to another tenant (use cloning-turbine-tenants), records, schema-only fixes or `.ssp` import.

## Inputs

- Tenant: exact name or UUID. Default: the tenant your credentials point at; say its name and UUID before dumping.
- Credentials from `.env` only. Default: a block in the repo-root `.env` that starts with `BASE_URL` and carries
  `SWIMLANE_ACCESS_TOKEN`, `SWIMLANE_ACCOUNT_ID` and `SWIMLANE_TENANT_ID`. With several blocks, set
  `TURBINE_ARCHIVE_ORIGIN=<your-tenant-host>` to pick one; otherwise the tool uses the first block that has a token. For
  a headless run you can instead export the quartet `ORIGIN`, `ACCOUNT`, `TENANT`, `TOKEN` from the same `.env` values.
  Once `ORIGIN` is set, a missing value stops the run; it will not fall through to another tenant.
- For one item: the item key (`component:<id>`, `ai_agent:<id>`, `playbook:<id>`, `workflow:<id>`).
- For restore: the snapshot dir (`local/snapshots/<host>/snap-<stamp>/`) or a flow-backup JSON.
- Python 3.9+ and `requests` (`pip install -r requirements.txt` in `tools/turbine-archive`).

## Process

Run from `tools/turbine-archive` (or with it on `PYTHONPATH`).

### A. Snapshot before write

1. **Resolve the tenant exactly.** Match exact name or UUID. Near-name (typo, case, one letter): list the hits (id and
   name) and stop. No hit: say so; do not fall through to another tenant.
2. **Snapshot:** `python3 -m turbine_archive snapshot`. For one item as well: `python3 -m turbine_archive backup --key
   component:<id>` (dump-side JSON, not PUT-ready).
3. **Check it landed:** `dump.json` and `manifest.json` exist under `local/snapshots/<host>/snap-<stamp>/`. Report that
   path. Only then let the write go ahead, so the write has an undo path.

### B. Restore one flow

4. **List keys:** `python3 -m turbine_archive unpack --from <snap-dir> --list`.
5. **Unpack:** `python3 -m turbine_archive unpack --from <snap-dir> --key component:<id>`. This writes a `flow-backup`
   JSON plus a sibling `.put.json` under `local/repairs/<host>/`.
6. **Dry run (always first):** `python3 -m turbine_archive restore --from <flow-backup.json>`. Output has `"applied": false`. Show the plan to the user.
7. **Confirm gate.** Restore is a live write. Ask one question at a time and wait for each answer:
   - Ask: "Is `<tenant name>` (`<tenant-uuid>`) a production tenant? (recommended: treat it as production until you say otherwise)"
   - Then ask: "Apply the restore of `<key>` onto `<tenant name>` now? (recommended: yes, only if you have read the dry-run plan above)"
   Never apply unprompted.
8. **Apply:** `python3 -m turbine_archive restore --from <flow-backup.json> --confirm-tenant-id <tenant-uuid>`. The tool
   checks the typed id against the connected tenant and the backup's tenant, writes a redacted pre-image to
   `local/repairs/<host>/pre-restore-…json`, reads the live schemas (and stops before the PUT if any read fails), keeps
   the live flow's `meta.enabled`, PUTs `{playbookSrc, meta, dependencies}` to `…/v2/playbook/{playbookId}`, then
   re-reads.
9. **Stop rule.** Stop after the snapshot (A) or after the dry run (B6) unless the user asked for more. Stop and report
   on any near-name, missing file, `<redacted>` refusal or failed PUT.

### What restore covers

| Restored by apply | Not restored |
|---|---|
| `playbookSrc` (with `meta` and live-fetched `dependencies.schemas`) for `component`, `ai_agent`, `playbook`, `workflow` items | Applications, schema bodies, connectors, assets and secrets, records, Lit widgets, Application Audit history, sensors |

A snapshot also carries `jsonata/`, `python/`, `widgets/`, `app-workflows/`, `annotations/` and (live only) the last 3
Application Audit dumps per app under `apps/`. These are for reading and rebuilding by hand; apply does not PUT them.

## Output

- Snapshot: the snap dir path, file and byte counts, and the tenant name and UUID.
- Unpack: the `flow-backup` path and `.put.json` path.
- Restore: the dry-run JSON, or the apply JSON (`applied`, `backupPath`, `plan`, `verify`, `schemaCount`, any `warning`).

Done when the Verification line for that verb holds.

## Verification

- Snapshot: `dump.json` and `manifest.json` exist. Host dirs for `*.swimlane.app` end in `.d`. Offline snaps have
  `extras.appHistory: "offline"` and no `apps/` dir; live snaps write at most 3 `apps/<id>/rev-*.json` per app. JSONata
  and Python land under `jsonata/` and `python/` even when `playbookSrc` is empty.
- Unpack: `kind` is `flow-backup` and a sibling `.put.json` exists.
- Dry run: JSON has `"applied": false`.
- Apply: `"applied": true`, `verify` says live `playbookSrc` matches the backup, and `meta.audit.modified` moved. A
  same-src match alone is not proof the PUT ran. HTTP 200 with `validation.valid: false` is a failure.

## Example

Roll back a drifted component from last week's snapshot (placeholders from this skill):

1. `python3 -m turbine_archive unpack --from local/snapshots/<host>/snap-<stamp> --key component:<your-component-id>`
2. `python3 -m turbine_archive restore --from local/repairs/<host>/flow-backup__….json` shows `"applied": false`.
3. The user confirms the tenant and that it is not production.
4. `python3 -m turbine_archive restore --from local/repairs/<host>/flow-backup__….json --confirm-tenant-id
   <your-tenant-uuid>` returns `"applied": true` and a `backupPath`.

## Gotchas

- Do not PUT dump-side `backup --key` JSON. It has no `playbookSrc`; unpack first.
- Do not PUT snapshot schema bodies, widget Lit, or Application Audit dumps. Snapshot schema bodies can be redacted and are not a restore source.
- Do not PUT a `.put.json` by hand. Its `dependencies.schemas` is empty, and a PUT that omits live schemas drops them;
  `restore` apply fills them from the live tenant.
- Do not claim apps, connectors, records or Lit widgets were restored by a `playbookSrc` PUT, because apply PUTs `playbookSrc` only.
- YAML containing `<redacted>` is refused; secrets were masked on write.
- A `*.swimlane.app` host folder is stored as `*.swimlane.app.d`, because macOS treats a dir ending in `.app` as an
  application bundle. Never `mkdir` a host folder ending in `.app`.
- Never commit `local/snapshots/` or `local/repairs/` (or the `TURBINE_ARCHIVE_SNAPSHOT_ROOT` /
  `TURBINE_ARCHIVE_REPAIRS_ROOT` dirs). They are full tenant bodies even after redaction. Keep them on-device.

## Undo

- **Undo a tenant write:** restore the affected flow from the snapshot taken in step 2 (steps 4 to 8).
- **Undo a restore:** the automatic pre-image under `local/repairs/<host>/pre-restore-…json` is a redacted record of the
  live playbook. It is not in the `flow-backup` shape that `restore --from` accepts. To roll back a restore, take a
  fresh snapshot before applying (step 2), then unpack and restore from that.
- **Cannot be undone with this skill:** changes to applications, schema bodies, connectors, assets and secrets, records,
  Lit widgets, sensors, and anything deleted from the tenant. Values masked as `<redacted>` cannot be restored. Rebuild
  those by hand (from the snapshot's `widgets/`, `app-workflows/` and `apps/` files) or with cloning-turbine-tenants.

## Related skills

- Before: any skill about to write to a tenant (building-turbine-playbooks, cloning-turbine-tenants, validating-turbine-content repair) calls section A first.
- After: validating-turbine-content (check the restored flow offline); triaging-turbine-runs (if the restored flow still fails).

## Learnings

- After a verified fix, add the lesson to Gotchas (or the right reference file). Have a person review it, and scrub
  customer names, tenant or account IDs and secrets first. Bump `metadata.version`.
