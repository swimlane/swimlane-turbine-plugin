#!/usr/bin/env node
/** Empirical-check tests only; these do not establish platform-schema conformance. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkContent } from './structural_rules.mjs';

const codes = (result) => result.findings.map((f) => f.code);

const valid = { jsonSchema: { type: 'object', properties: { value: { type: 'string' } } } };
assert.equal(checkContent('schema', valid).ok, true);
const broken = { jsonSchema: { type: 'object', properties: { value: { isSensitive: true } } } };
assert.equal(checkContent('schema', broken).findings[0].code, 'broken-schema-prop');
assert.equal(checkContent('schema', { jsonSchema: { type: 'object' } }).findings[0].code, 'empty-object-schema');

const headers = { jsonSchema: { type: 'object', properties: {
  headers: { properties: { Authorization: { type: 'string', isSensitive: true } } }
} } };
assert(codes(checkContent('schema', headers)).includes('schema-sensitive-header-ignored'));
headers.jsonSchema.properties.headers.type = 'array';
assert(!codes(checkContent('schema', headers)).includes('schema-sensitive-header-ignored'));

const masked = checkContent('asset', {
  completionStatus: 'complete', paramCompletion: { client_secret: '<redacted>' },
  paramSchema: { type: 'object', properties: { client_secret: '<masked>' } }
});
assert.equal(masked.variant, 'asset-with-completion');
assert(codes(masked).includes('masked-schema-unproven'));
assert(codes(masked).includes('masked-completion-unproven'));
assert.equal(masked.ok, true);
assert.equal(checkContent('schema', { jsonSchema: '<redacted>' }).ok, true);

// Playbook: GET envelope, PUT body with dependencies, and the limits.
const goodPlaybook = { playbook: { schema: 'playbook/2', title: 'Enrich', description: 'ok', pool: '',
  actions: { Step: { description: 'short', pool: '$default' } } } };
const goodResult = checkContent('playbook', goodPlaybook);
assert.equal(goodResult.ok, true);
assert(goodResult.layers.includes('playbook-limits'));
const badPlaybook = { playbook: { title: 'x'.repeat(51), description: '\u2014'.repeat(90), pool: null,
  actions: { Step: { description: 'y'.repeat(256), pool: null } } } };
const badCodes = codes(checkContent('playbook', badPlaybook));
for (const code of ['title-too-long', 'description-too-long', 'pool-not-string']) assert(badCodes.includes(code), code);
assert.equal(badCodes.filter((c) => c === 'description-too-long').length, 2);
const putBody = { playbookSrc: JSON.stringify({ schema: 'playbook/2', actions: {} }),
  dependencies: { schemas: [{ sharingUid: 'u1', jsonSchema: { type: 'object', properties: { a: { isSensitive: true } } } }] } };
const putCodes = codes(checkContent('playbook', putBody));
assert(putCodes.includes('json-schema-not-string'));
assert(putCodes.includes('broken-schema-prop'));
assert(codes(checkContent('playbook', { playbookSrc: 'schema: playbook/2\n' })).includes('playbook-src-not-json'));

// Sensor.
const sensor = { sensor: { name: 'custom_webhook' }, meta: { name: 'Receive_Record', inputs: {} } };
const sensorResult = checkContent('sensor', sensor);
assert.equal(sensorResult.ok, true);
assert(codes(sensorResult).includes('webhook-no-auth'));
assert.deepEqual(codes(checkContent('sensor', { meta: {} })).sort(), ['sensor-name-missing', 'sensor-type-missing']);

const here = dirname(fileURLToPath(import.meta.url));
const run = (...args) => spawnSync(process.execPath, [join(here, 'validate.mjs'), ...args], { encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'content validate test '));
try {
  const file = join(dir, 'schema.json');
  writeFileSync(file, JSON.stringify(broken));
  const schemaRun = run('--kind', 'schema', '--file', file);
  assert.equal(schemaRun.status, 2, schemaRun.stderr);
  assert.equal(JSON.parse(schemaRun.stdout).structural_validation, 'not-run');

  const noCheck = join(dir, 'not-a-playbook.json');
  writeFileSync(noCheck, JSON.stringify({ hello: 'world' }));
  assert.equal(run('--kind', 'playbook', '--file', noCheck).status, 1);

  // A bundle folder whose path contains spaces must still be scanned.
  const bundle = join(dir, 'my bundle');
  mkdirSync(join(bundle, 'Schema'), { recursive: true });
  mkdirSync(join(bundle, 'Playbook'), { recursive: true });
  writeFileSync(join(bundle, 'Schema', 's.json'), JSON.stringify({ id: 's1', jsonSchema: broken.jsonSchema }));
  writeFileSync(join(bundle, 'Playbook', 'p.json'), JSON.stringify({ id: 'p1', meta: { schemas: ['s1'] }, playbook: { name: 'p' } }));
  const sspRun = run('--ssp', bundle);
  assert.equal(sspRun.status, 2, sspRun.stdout + sspRun.stderr);
  assert.match(sspRun.stdout, /FAIL/);
  const direct = spawnSync(process.execPath, [join(here, 'scripts', 'ssp_deep_validator.mjs'), bundle], { encoding: 'utf8' });
  assert.equal(direct.status, 2, direct.stdout + direct.stderr);

  const empty = join(dir, 'empty dir');
  mkdirSync(empty);
  assert.equal(run('--ssp', empty).status, 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.stdout.write('Empirical-check tests passed; structural validation was not tested.\n');
