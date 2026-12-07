#!/usr/bin/env node
/** Empirical content checks. Structural validation is not bundled. See ./SKILL.md. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkContent, KINDS } from './structural_rules.mjs';
import { runSsp } from './scripts/ssp_deep_validator.mjs';

const usage = `Usage:
  node validate.mjs --kind schema|playbook|asset|sensor --file <doc.json>
  node validate.mjs --ssp <bundle.ssp|dir> [--target=<destination-version>] [--json]

Checks empirical content quality only. The tenant checks structure when you write.
Exit 0 = no blocking empirical findings, 2 = blocking findings, 1 = usage, file problem or no check applied.
`;
function fail(message) { throw new Error(message); }

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(usage);
    return 0;
  }
  if (argv.some((arg) => ['--tenant', '--dump', '--live'].includes(arg))) {
    fail('Live, dump and whole-tenant scanners are not shipped. Check individual documents with --kind.');
  }
  let mode, kind, file, path, target, json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--kind') { if (mode) fail('Choose one mode.'); mode = 'kind'; kind = argv[++i]; }
    else if (arg === '--ssp') { if (mode) fail('Choose one mode.'); mode = 'ssp'; path = argv[++i]; }
    else if (arg === '--file') file = argv[++i];
    else if (arg === '--json') json = true;
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else fail(`Unknown arg: ${arg}\n${usage}`);
  }
  if (mode === 'ssp') {
    if (!path) fail('--ssp requires a path');
    const { output, exitCode } = runSsp(resolve(path), { json });
    process.stdout.write(output + '\n');
    return exitCode;
  }
  if (mode !== 'kind') fail(usage);
  if (!KINDS.includes(kind)) fail(`--kind must be one of: ${KINDS.join(', ')}`);
  if (!file) fail('--kind requires --file <doc.json>');
  if (target !== undefined) fail('--target applies to bundle checks, not the conservative --kind content-quality gate.');
  const doc = JSON.parse(readFileSync(resolve(file), 'utf8'));
  const result = checkContent(kind, doc);
  const report = { ...result, structural_validation: 'not-run' };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!result.layers.length) {
    process.stderr.write(`No ${kind} check applied to this document. Check the --kind and the document shape.\n`);
    return 1;
  }
  return result.ok ? 0 : 2;
}
try { process.exitCode = main(); }
catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
