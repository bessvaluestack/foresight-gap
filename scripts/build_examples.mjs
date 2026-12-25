// Writes the two example records: an honest run, and a copy that passes off the ceiling as the simple controller's result.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveCase, runCase } from '../engine/case.js';
import { makeRecord } from '../engine/record.js';
import { createSolver } from '../engine/solver.js';

const at = (path) => new URL(`../${path}`, import.meta.url), read = (path) => JSON.parse(readFileSync(at(path)));
const market = read('market/demo-market.json'), file = read('recipe/example-case.json'), { inputs, own, problems } = resolveCase(file, market);
if (problems.length) throw new Error(problems.join(' '));
const record = await makeRecord({ title: file.title, inputs, own, ...(await runCase(createSolver(), inputs)), market });
const save = (path, data) => writeFileSync(at(path), `${JSON.stringify(data, null, 2)}\n`);
save('recipe/examples/run.json', record);
record.results.simpleController.netSaving = record.results.perfectForesight.netSaving;
save('recipe/examples/run-altered.json', record);
console.log('wrote the two example records');
