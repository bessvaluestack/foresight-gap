import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENGINE_VERSION } from '../engine/case.js';
import { createSolver } from '../engine/solver.js';
import { explainer } from '../scripts/build_explainer.mjs';
import { resolveCase, runCase } from '../engine/case.js';
import { CHARGES, COSTS, ROWS, SIZES, SOLAR, cellCase, points } from '../scripts/build_map.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const market = read('../market/demo-market.json'), index = read('../data/map/index.json'), files = SOLAR.map((x) => read(`../data/map/solar-${Math.round(100 * x)}.json`));
const comstock = read('../data/comstock.json'), solver = createSolver({ timeLimit: 120 });
const run = (row, charge, solar, size, kw, kwh) => files[solar][row * CHARGES.length + charge][SIZES.indexOf(size)][COSTS.indexOf(kw) * COSTS.length + COSTS.indexOf(kwh)];
const each = (list, fn) => list.forEach((_, i) => fn(i));

test("the savings map is complete, was made by this engine and holds the market's own costs", () => {
  assert.equal(index.engine, ENGINE_VERSION);
  assert.equal(index.market, `${market.id} ${market.version}`);
  assert.deepEqual([index.rows, index.charges, index.solar, index.costs, index.sizes], [ROWS, CHARGES, SOLAR, COSTS, SIZES]);
  assert.ok(COSTS.includes(market.battery.costPerKw) && COSTS.includes(market.battery.costPerKwh));
  for (const cells of files) {
    assert.equal(cells.length, ROWS.length * CHARGES.length);
    for (const sizes of cells) assert.deepEqual(sizes.map((x) => x.length), SIZES.map(() => COSTS.length ** 2));
  }
});

test('on the map no controller beats perfect foresight, and each size suits the one it was chosen for', () => {
  const net = (x, k) => (x ? x[k] : 0);
  for (const cells of files) for (const [best, tracker, simple] of cells) each(best, (i) => {
    for (const x of [best[i], tracker[i], simple[i]]) assert.ok(!x || Math.max(x[3], x[4]) <= x[2] + 5);
    assert.ok(net(best[i], 2) >= Math.max(net(tracker[i], 2), net(simple[i], 2)) - 1);
    assert.ok(net(tracker[i], 3) >= net(best[i], 3) && net(simple[i], 4) >= net(best[i], 4));
    assert.ok((!best[i] || best[i][2] > 0) && (!tracker[i] || tracker[i][3] > 0) && (!simple[i] || simple[i][4] > 0));
  });
});

for (const [row, charge, solar, size, costPerKw, costPerKwh] of [[2, 5, 0, 'best', 300, 350], [1, 8, 0, 'best-for-tracker', 150, 400], [7, 6, 2, 'best-for-simple', 200, 150], [4, 1, 0, 'best', 400, 400]]) {
  test(`a cell of the map comes out the same when run on its own: ${size}, $${costPerKw} and $${costPerKwh}`, async () => {
    const { inputs, problems } = resolveCase(cellCase(row, charge, solar, { size, costPerKw, costPerKwh }), market), saved = run(row, charge, solar, size, costPerKw, costPerKwh);
    assert.deepEqual(problems, []);
    const { result: r } = await runCase(solver, inputs), nets = [r.perfectForesight, r.billTracker, r.simpleController].map((x) => points(x.netSaving, r.billBefore.total));
    if (!saved) { assert.equal(r.battery.kw, 0); return; }
    [r.battery.kw, r.battery.kwh, ...nets].forEach((x, i) => assert.ok(Math.abs(x - saved[i]) <= 1.01, `${[r.battery.kw, r.battery.kwh, ...nets]} against ${saved}`));
  });
}

test('the sample days on how.html come out the same, and still show what the page says', async () => {
  const saved = read('../data/explainer.json'), top = (a) => Math.max(...a);
  assert.deepEqual(JSON.parse(JSON.stringify(await explainer(solver))).days, saved.days);
  const [all, high, empty] = saved.days, cut = (d, kind) => top(d.load) - top(d[kind].grid);
  for (const kind of ['perfect', 'tracker', 'simple']) assert.ok(cut(all, kind) > 18);
  assert.ok(cut(high, 'tracker') > 18 && cut(high, 'simple') < 0.5 && top(high.load) < high.simple.aim[0]);
  assert.ok(cut(empty, 'tracker') < 0.5 && cut(empty, 'simple') > 10 && empty.tracker.stored[16] === 0);
  assert.ok(empty.simple.aim[0] - empty.tracker.aim[0] < 3 && empty.simple.aim[0] > empty.tracker.aim[0]);
});

test('a longer peak or a dearer battery never makes one save more, and a higher demand charge never less (perfect foresight, no solar)', () => {
  // Savings are shares of the bill, and the bill changes with the building and the charge, so across those compare only whether a battery saves at all.
  const at = (row, charge, i, j) => run(row, charge, 0, 'best', COSTS[i], COSTS[j]), saves = (...x) => (at(...x) ? 1 : 0), net = (...x) => (at(...x) ? at(...x)[2] : 0);
  each(ROWS, (r) => each(CHARGES, (c) => each(COSTS, (i) => each(COSTS, (j) => {
    if (c) assert.ok(saves(r, c, i, j) >= saves(r, c - 1, i, j));
    if (r) assert.ok(saves(r, c, i, j) <= saves(r - 1, c, i, j));
    if (i) assert.ok(net(r, c, i, j) <= net(r, c, i - 1, j));
    if (j) assert.ok(net(r, c, i, j) <= net(r, c, i, j - 1));
  }))));
});

test('the ComStock file holds 40 buildings, credit for the source, and no controller above its ceiling', () => {
  assert.equal(comstock.engine, ENGINE_VERSION);
  assert.equal(comstock.buildings.length, 40);
  assert.match(comstock.source, /CC BY 4\.0/);
  for (const b of comstock.buildings) for (const r of b.runs) assert.ok(Math.max(r.simple, r.tracker) <= r.perfect + 1);
  for (const t of Object.values(comstock.typical)) for (const day of Object.values(t)) assert.equal(day.length, 24);
});
