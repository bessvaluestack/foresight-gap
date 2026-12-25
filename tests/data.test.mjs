import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINE_VERSION } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';
import { explainer } from '../scripts/build_explainer.mjs';
import { CHARGES, ROWS, SOLAR, runCell } from '../scripts/build_map.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const map = read('../data/map.json'), comstock = read('../data/comstock.json'), solver = createSolver({ timeLimit: 120 });

test('the savings map is complete and was made by this engine', () => {
  assert.equal(map.engine, ENGINE_VERSION);
  assert.deepEqual([map.rows, map.charges, map.solar], [ROWS, CHARGES, SOLAR]);
  assert.equal(map.cells.length, ROWS.length * CHARGES.length * SOLAR.length);
  for (const c of map.cells) assert.ok(c.best >= Math.max(0, c.tracker) && c.tracker <= c.perfect + 1 && c.simple <= c.perfect + 1, 'a size chosen for the tracker is never worse for it');
});

test('sample cells of the map come out the same when run again', async () => {
  for (const [row, charge, solar] of [[1, 5, 0], [3, 8, 0], [7, 6, 1], [6, 1, 0]]) {
    const saved = map.cells.find((c) => c.row === row && c.charge === charge && c.solar === solar);
    assert.deepEqual(await runCell(solver, { row, charge, solar }), saved);
  }
});

test('the sample days on how.html come out the same, and still show what the page says', async () => {
  const saved = read('../data/explainer.json'), top = (a) => Math.max(...a);
  assert.deepEqual(JSON.parse(JSON.stringify(await explainer(solver))).days, saved.days);
  const [all, high, empty] = saved.days, cut = (d, kind) => top(d.load) - top(d[kind].grid);
  for (const kind of ['perfect', 'tracker', 'simple']) assert.ok(cut(all, kind) > 18);
  assert.ok(cut(high, 'tracker') > 18 && cut(high, 'simple') < 0.5 && top(high.load) < high.simple.aim[0]);
  assert.ok(cut(empty, 'tracker') < 0.5 && cut(empty, 'simple') > 10 && empty.tracker.stored[16] === 0);
  assert.ok(empty.simple.aim[0] - empty.tracker.aim[0] < 3 && empty.simple.aim[0] > empty.tracker.aim[0]);
});

test('a longer peak never makes a battery pay more, and a higher demand charge never less (perfect foresight, no solar)', () => {
  const at = (row, charge) => map.cells.find((c) => c.row === row && c.charge === charge && c.solar === 0);
  for (let r = 0; r < ROWS.length; r++) {
    for (let c = 1; c < CHARGES.length; c++) assert.ok(at(r, c).perfect >= at(r, c - 1).perfect - 1);
    if (r) for (let c = 0; c < CHARGES.length; c++) assert.ok(at(r, c).perfect <= at(r - 1, c).perfect + 1);
  }
});

test('the ComStock file holds 40 buildings, credit for the source, and no controller above its ceiling', () => {
  assert.equal(comstock.engine, ENGINE_VERSION);
  assert.equal(comstock.buildings.length, 40);
  assert.match(comstock.source, /CC BY 4\.0/);
  for (const b of comstock.buildings) for (const r of b.runs) assert.ok(Math.max(r.simple, r.tracker) <= r.perfect + 1);
  for (const t of Object.values(comstock.typical)) for (const day of Object.values(t)) assert.equal(day.length, 24);
});
