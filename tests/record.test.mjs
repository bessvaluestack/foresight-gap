import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRecord, whyUnreadable } from '../engine/record.js';
import { createSolver } from '../engine/solver.js';

const root = fileURLToPath(new URL('..', import.meta.url)), read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const market = read('market/demo-market.json'), solver = createSolver({ timeLimit: 120 });
const cli = (...args) => spawnSync(process.execPath, [join(root, 'foresight.mjs'), ...args], { encoding: 'utf8' });

test('the example record repeats, and lists its changed inputs with their sources', async () => {
  const a = await auditRecord(solver, read('recipe/examples/run.json'), market);
  assert.equal(a.verdict, 'match');
  assert.equal(a.untouched, true);
  assert.deepEqual(a.notes, []);
  assert.deepEqual(a.ownInputs.map((c) => c.path), ['building.spikeShare', 'tariff.demandCharge']);
  assert.ok(a.ownInputs.every((c) => c.source));
});

test('the altered example is caught, and only its altered figure differs', async () => {
  const a = await auditRecord(solver, read('recipe/examples/run-altered.json'), market);
  assert.equal(a.verdict, 'differ');
  assert.equal(a.untouched, false);
  assert.deepEqual(a.figures.filter((f) => !f.match).map((f) => f.path), ['simpleController.netSaving']);
});

test('a changed input is caught by its results and by the fingerprint', async () => {
  const r = read('recipe/examples/run.json');
  r.inputs.tariff.demandCharge = 40;
  const a = await auditRecord(solver, r, market);
  assert.equal(a.verdict, 'differ');
  assert.equal(a.untouched, false);
  assert.ok(a.ownInputs.some((c) => c.path === 'tariff.demandCharge' && c.value === 40));
});

test('files that are not run records are refused with a reason', async () => {
  for (const bad of [null, [], 'text', {}, { format: 'other' }, { format: 'foresight-gap/run', formatVersion: 9 }, { format: 'foresight-gap/run', formatVersion: 1 }]) assert.ok(whyUnreadable(bad));
  const r = read('recipe/examples/run.json');
  r.inputs.building.peakKw = 'many';
  const a = await auditRecord(solver, r, market);
  assert.equal(a.verdict, 'unreadable');
  assert.match(a.reason, /peakKw/);
});

test('the command line runs a case, audits it, and signals trouble in its exit code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'foresight-')), out = join(dir, 'run.json');
  const run = cli('run', join(root, 'recipe/example-case.json'), '-o', out);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Checks passed +6 of 6/);
  assert.equal(cli('audit', out).status, 0);
  assert.equal(cli('audit', join(root, 'recipe/examples/run-altered.json')).status, 1);
  writeFileSync(join(dir, 'bad.json'), '{ "building": { "peakKw": 1 } }');
  const bad = cli('run', join(dir, 'bad.json'));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /between 50 and 5000/);
  assert.equal(cli('run', join(dir, 'missing.json')).status, 2);
  assert.equal(cli('nonsense').status, 2);
  assert.match(cli('fields').stdout, /tariff\.demandCharge/);
});

test('a new market needs a new file and no new code', () => {
  const copy = mkdtempSync(join(tmpdir(), 'foresight-copy-')), run = (...args) => spawnSync(process.execPath, [join(copy, 'foresight.mjs'), ...args], { encoding: 'utf8', cwd: copy });
  for (const part of ['engine', 'vendor', 'market', 'recipe', 'foresight.mjs', 'package.json']) cpSync(join(root, part), join(copy, part), { recursive: true });
  const mine = { ...structuredClone(market), id: 'test-market', tariffs: { flat: { ...market.tariffs.mixed, label: 'Flat', demandCharge: 35 } } };
  writeFileSync(join(copy, 'market/test-market.json'), JSON.stringify(mine));
  writeFileSync(join(copy, 'case.json'), JSON.stringify({ market: 'test-market', tariff: { type: 'flat' } }));
  assert.equal(run('run', 'case.json').status, 0);
  assert.equal(JSON.parse(readFileSync(join(copy, 'run.json'), 'utf8')).market.id, 'test-market');
  assert.equal(run('audit', 'run.json').status, 0);
  writeFileSync(join(copy, 'market/test-market.json'), JSON.stringify({ ...mine, fictional: false }));
  assert.match(run('run', 'case.json').stderr, /Every number in a real market needs one/);
  for (const market of ['nowhere', '../recipe/example-case', 7]) {
    writeFileSync(join(copy, 'case.json'), JSON.stringify({ market }));
    assert.equal(run('run', 'case.json').status, 2);
  }
});

test('the known answers pass', () => {
  const r = cli('check');
  assert.equal(r.status, 0, r.stdout);
});
