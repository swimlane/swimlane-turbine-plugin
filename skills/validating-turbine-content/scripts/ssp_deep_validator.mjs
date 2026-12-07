/**
 * ssp_deep_validator: offline validation of a native content export bundle (`.ssp`) before import.
 *
 * Import can fail with an opaque, repeated `2012 PlaybookValidationException` that names no offender.
 * The cause is a schema record that is already broken in the source tenant and is re-emitted broken
 * into the bundle; import is all-or-nothing, so one offending playbook fails the whole batch.
 *
 * Detection:
 *  - broken-schema-prop: a `jsonSchema.properties[*]` with no type-declaring key
 *    (type/$ref/anyOf/oneOf/allOf/enum/const); the corruption leaves only `{isSensitive}`.
 *  - empty-object-schema: `type:"object"` with no `properties` key, so `$inputs.X` reads undefined.
 *  - unparseable or null schema body.
 *  - dangling schema ref: a playbook's `meta.schemas` names a schema absent from the bundle (warning only).
 *
 * The report names the offenders (playbooks that reference a broken schema) and counts the rest as
 * collateral, which is what the opaque `2012` hides.
 *
 * Usage:
 *   node ssp_deep_validator.mjs <bundle.ssp | extracted-dir> [--json]
 * Exit code: 0 = no blockers, 2 = blockers found, 1 = usage/IO error.
 *
 * Importable: validateBundle({ schemas, playbooks }) with parsed records, and runSsp(path, { json }).
 */

import { readFileSync, readdirSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyJsonSchema } from '../structural_rules.mjs';

/**
 * @param {object} rec a Schema/*.json record
 * @returns {{ uid: string, id: string, jsonSchema: unknown }}
 */
function normalizeSchemaRecord(rec) {
  return {
    uid: rec?.meta?.sharingUid || rec?.sharingUid || '',
    id: rec?.id || rec?._id || '',
    jsonSchema: rec?.jsonSchema
  };
}

/**
 * @param {object} rec a Playbook/*.json record
 * @returns {{ uid: string, id: string, name: string, title: string, body: object }}
 */
function normalizePlaybookRecord(rec) {
  const p = rec?.playbook || rec;
  return {
    uid: rec?.meta?.sharingUid || p?.uuid || rec?.id || '',
    id: rec?.id || '',
    name: p?.name || rec?.name || rec?.id || '(unnamed)',
    title: p?.title || '',
    metaSchemas: Array.isArray(rec?.meta?.schemas) ? rec.meta.schemas.map(String) : [],
    body: rec
  };
}

/**
 * Deep-validate a parsed bundle.
 * @param {{ schemas: object[], playbooks: object[] }} bundle
 */
export function validateBundle({ schemas = [], playbooks = [] }) {
  const schemaRecs = schemas.map(normalizeSchemaRecord);
  const pbRecs = playbooks.map(normalizePlaybookRecord);

  const schemaByToken = new Map(); // uid AND id -> schema classification
  const brokenSchemas = [];
  for (const s of schemaRecs) {
    const cls = classifyJsonSchema(s.jsonSchema);
    const entry = { ...s, ...cls };
    if (s.uid) schemaByToken.set(s.uid, entry);
    if (s.id) schemaByToken.set(s.id, entry);
    if (!cls.ok) brokenSchemas.push(entry);
  }
  const brokenTokens = new Set();
  for (const b of brokenSchemas) {
    if (b.uid) brokenTokens.add(b.uid);
    if (b.id) brokenTokens.add(b.id);
  }
  const allTokens = new Set([...schemaByToken.keys()]);

  // Which schema tokens does each playbook reference? Robust: meta.schemas + substring sweep
  // of the record body for any known schema uid/id (covers *SchemaReferenceId, inline refs, etc).
  const offenders = []; // playbooks that reference a broken or dangling schema
  const dangling = [];
  for (const pb of pbRecs) {
    const bodyStr = JSON.stringify(pb.body);
    const referenced = new Set(pb.metaSchemas.filter(Boolean));
    for (const tok of allTokens) if (bodyStr.includes(tok)) referenced.add(tok);
    for (const tok of brokenTokens) if (bodyStr.includes(tok)) referenced.add(tok);

    const brokenRefs = [...referenced].filter(t => brokenTokens.has(t));
    const danglingRefs = [...pb.metaSchemas].filter(t => t && !schemaByToken.has(t));
    if (danglingRefs.length) dangling.push({ playbook: pb.name, playbookUid: pb.uid, refs: danglingRefs });
    if (brokenRefs.length) {
      offenders.push({
        playbook: pb.name,
        playbookUid: pb.uid,
        brokenSchemas: brokenRefs.map(t => {
          const s = schemaByToken.get(t);
          return { token: t, kind: s?.kind, brokenProps: s?.brokenProps || [] };
        })
      });
    }
  }

  // Only a referenced broken schema body blocks import. A dangling `meta.schemas` entry is a
  // warning: action input/output schema refs often have no standalone record and import fine.
  const importWillFail = offenders.length > 0;

  // A broken schema record only fails the atomic import when a playbook REFERENCES it (that is
  // what turns it into an offender). Broken-but-unreferenced records — orphans — are re-emitted
  // broken on export but block nothing, and tenants accumulate them by the hundred. Split them
  // out so the verdict never claims "no broken schemas" while orphans remain, and never blocks a
  // clean import over them.
  const referencedBrokenTokens = new Set();
  for (const o of offenders) for (const s of o.brokenSchemas) referencedBrokenTokens.add(s.token);
  const unreferencedBroken = brokenSchemas.filter(
    b => !((b.uid && referencedBrokenTokens.has(b.uid)) || (b.id && referencedBrokenTokens.has(b.id)))
  );

  return {
    importWillFail,
    totalSchemas: schemaRecs.length,
    totalPlaybooks: pbRecs.length,
    brokenSchemaCount: brokenSchemas.length,
    brokenSchemas: brokenSchemas.map(b => ({ uid: b.uid, id: b.id, kind: b.kind, brokenProps: b.brokenProps })),
    unreferencedBrokenCount: unreferencedBroken.length,
    unreferencedBroken: unreferencedBroken.map(b => ({ uid: b.uid, id: b.id, kind: b.kind, brokenProps: b.brokenProps })),
    offenderCount: offenders.length,
    offenders,
    danglingCount: dangling.length,
    dangling,
    // atomic all-or-nothing: every playbook fails the batch when any offender exists
    collateralCount: importWillFail ? Math.max(0, pbRecs.length - offenders.length) : 0
  };
}

/** @param {ReturnType<typeof validateBundle>} r */
export function formatReport(r) {
  const L = [];
  L.push(`schemas=${r.totalSchemas}  playbooks=${r.totalPlaybooks}`);
  const appendNotes = () => {
    if (r.unreferencedBrokenCount > 0) {
      L.push(`NOTE: ${r.unreferencedBrokenCount} broken but UNREFERENCED schema record(s) — nothing references them, so they do not block import. Orphaned schemas accumulate normally; safe to leave or repair later:`);
      for (const b of r.unreferencedBroken) {
        const props = b.brokenProps && b.brokenProps.length ? ` — type-less props: ${b.brokenProps.slice(0, 12).join(', ')}${b.brokenProps.length > 12 ? ` …+${b.brokenProps.length - 12}` : ''}` : '';
        L.push(`  [${b.kind}] ${b.uid || b.id}${props}`);
      }
    }
    if (r.danglingCount > 0) {
      L.push(`WARNING: ${r.danglingCount} playbook(s) reference a schema with no record (dangling). NOT a proven import blocker — live tenants carry the same (action input/output schema refs) and run fine. Reported, not gated:`);
      for (const d of r.dangling) L.push(`  ${d.playbook}  ->  ${d.refs.join(', ')}`);
    }
  };
  if (!r.importWillFail) {
    if (r.unreferencedBrokenCount === 0 && r.danglingCount === 0) {
      L.push('PASS — no broken schemas or dangling schema references. Import should not fail on this class of defect.');
      return L.join('\n');
    }
    L.push('PASS for import — 0 offending playbooks (no playbook references a broken schema body). Import will NOT fail on this class of defect.');
    appendNotes();
    return L.join('\n');
  }
  L.push(`FAIL — import will fail (atomic all-or-nothing). ${r.offenderCount} offending playbook(s) reference a broken schema body.`);
  L.push(`  => those ${r.offenderCount} are the REAL cause; the other ${r.collateralCount} fail as collateral (this is what the opaque repeated "2012" hides).`);
  if (r.brokenSchemas.length) {
    L.push('\nBroken schema records:');
    for (const b of r.brokenSchemas) {
      const props = b.brokenProps.length ? ` — type-less props: ${b.brokenProps.slice(0, 12).join(', ')}${b.brokenProps.length > 12 ? ` …+${b.brokenProps.length - 12}` : ''}` : '';
      L.push(`  [${b.kind}] ${b.uid || b.id}${props}`);
    }
  }
  if (r.offenders.length) {
    L.push('\nOffending playbooks (reference a broken schema):');
    for (const o of r.offenders) L.push(`  ${o.playbook}  ->  ${o.brokenSchemas.map(s => `${s.token}(${s.kind})`).join(', ')}`);
  }
  if (r.dangling.length) {
    L.push('\nWARNING: dangling schema references (schema absent) — NOT a proven import blocker (live tenants carry the same; action I/O schema refs). Reported, not gated:');
    for (const d of r.dangling) L.push(`  ${d.playbook}  ->  ${d.refs.join(', ')}`);
  }
  return L.join('\n');
}

/** Read all *.json records from a bundle sub-folder. @returns {object[]} */
function readFolder(dir, sub) {
  const p = join(dir, sub);
  if (!existsSync(p)) return [];
  return readdirSync(p)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try {
        return JSON.parse(readFileSync(join(p, f), 'utf8'));
      } catch {
        return { __unparseable: f };
      }
    });
}

/** Extract a .ssp (zip) to a temp dir via the system `unzip`. @returns {string} dir */
function extractSsp(sspPath) {
  const dir = mkdtempSync(join(tmpdir(), 'ssp_validate_'));
  const res = spawnSync('unzip', ['-o', '-q', sspPath, '-d', dir], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`unzip failed (${res.status}): ${res.stderr || res.stdout}`);
  return dir;
}

/**
 * Validate a bundle file or extracted folder.
 * @returns {{ output: string, exitCode: number }}
 */
export function runSsp(target, { json = false } = {}) {
  let dir = target;
  let extracted = null;
  try {
    if (statSync(target).isFile()) dir = extracted = extractSsp(target);
  } catch (e) {
    return { output: `cannot read ${target}: ${e.message}`, exitCode: 1 };
  }
  try {
    const schemas = readFolder(dir, 'Schema');
    const playbooks = readFolder(dir, 'Playbook');
    if (!schemas.length && !playbooks.length) {
      return { output: `no Schema/ or Playbook/ records found in ${target}`, exitCode: 1 };
    }
    const report = validateBundle({ schemas, playbooks });
    return { output: json ? JSON.stringify(report, null, 2) : formatReport(report), exitCode: report.importWillFail ? 2 : 0 };
  } finally {
    if (extracted) rmSync(extracted, { recursive: true, force: true });
  }
}

function main() {
  const args = process.argv.slice(2);
  const target = args.find(a => !a.startsWith('--'));
  if (!target) {
    process.stderr.write('usage: node ssp_deep_validator.mjs <bundle.ssp | extracted-dir> [--json]\n');
    return 1;
  }
  const { output, exitCode } = runSsp(target, { json: args.includes('--json') });
  (exitCode === 1 ? process.stderr : process.stdout).write(output + '\n');
  return exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
