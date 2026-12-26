#!/usr/bin/env node
// Command line for people and agents. Needs Node 20 or later and nothing else.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FIELDS, marketProblems, readPath, resolveCase, runCase } from './engine/case.js';
import { auditRecord, makeRecord } from './engine/record.js';
import { createSolver } from './engine/solver.js';

const USAGE = `Simulated savings calculator for C&I Storage - a foresight gap demo

  node foresight.mjs check                     run the cases with known answers
  node foresight.mjs fields [market]           list every input, its range and its market value
  node foresight.mjs run <case.json> [-o out]  run a case and write a run record
  node foresight.mjs audit <run.json>          repeat a recorded run and compare the figures

A case uses market/demo-market.json unless it names another: "market": "my-market".`;

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const money = (x) => `${x < 0 ? '-' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`;
const solver = createSolver({ timeLimit: 120 });
const SIZED = { best: 'Best battery, perfect foresight   ', 'best-for-tracker': 'Best battery, bill tracker        ', 'best-for-simple': 'Best battery, simple controller   ' };

function readJson(path) {
  if (!path) throw new Error('Name a file. Run without arguments for help.');
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { throw new Error(`Cannot read ${path}.`); }
  try { return JSON.parse(text); } catch (e) { throw new Error(`${path} is not valid JSON: ${e.message}`); }
}

function loadMarket(name = 'demo-market') {
  if (typeof name !== 'string' || !/^[a-z0-9-]+$/.test(name) || !existsSync(here(`./market/${name}.json`))) throw new Error(`There is no market file "market/${name}.json".`);
  const market = readJson(here(`./market/${name}.json`)), problems = marketProblems(market);
  if (market.id !== name) problems.push(`its id must be "${name}", like its file name.`);
  if (problems.length) throw new Error(`market/${name}.json cannot be used:\n  - ${problems.slice(0, 12).join('\n  - ')}${problems.length > 12 ? `\n  - and ${problems.length - 12} more` : ''}`);
  return market;
}

async function runFile(file, market) {
  const { inputs, own, problems } = resolveCase(file, market);
  if (problems.length) throw new Error(`The case cannot run:\n  - ${problems.join('\n  - ')}`);
  return { inputs, own, ...(await runCase(solver, inputs)) };
}

const commands = {
  async run([path, flag, target]) {
    const file = readJson(path), market = loadMarket(file?.market), { inputs, own, result: r, checks } = await runFile(file, market);
    const record = await makeRecord({ title: file.title, inputs, own, result: r, checks, market });
    const out = flag === '-o' && target ? target : 'run.json';
    writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
    const b = r.battery, near = r.nearMiss, unsourced = own.filter((c) => !c.source).length;
    const none = near ? `none saves money; the closest, ${near.kw.toFixed(0)} kW / ${near.kwh.toFixed(0)} kWh, would lose ${money(-near.netSaving)} a year` : 'none saves money';
    console.log(`${record.title}
  Bill without a battery               ${money(r.billBefore.total)} a year
  ${SIZED[inputs.battery.size] ?? 'Your battery                      '}   ${b.kw ? `${b.kw.toFixed(0)} kW / ${b.kwh.toFixed(0)} kWh, ${money(b.installedCost)} installed` : none}
${b.kw ? `  Net saving, perfect foresight        ${money(r.perfectForesight.netSaving)} a year (the ceiling)
  Net saving, bill tracker             ${money(r.billTracker.netSaving)} a year (same battery)
  Net saving, simple controller        ${money(r.simpleController.netSaving)} a year (same battery)
` : ''}  Best size for the bill tracker       ${r.bestForTracker.kw ? `${r.bestForTracker.kw.toFixed(0)} kW / ${r.bestForTracker.kwh.toFixed(0)} kWh, ${money(r.bestForTracker.netSaving)} a year` : 'no size saves money'}
  Checks passed                        ${checks.filter((c) => c.pass).length} of ${checks.length}
  Your inputs without a source         ${unsourced} of ${own.length}
Wrote ${out}`);
    return checks.every((c) => c.pass) ? 0 : 1;
  },

  async audit([path]) {
    const record = readJson(path), known = typeof record?.market?.id === 'string' && /^[a-z0-9-]+$/.test(record.market.id) && existsSync(here(`./market/${record.market.id}.json`));
    const a = await auditRecord(solver, record, loadMarket(known ? record.market.id : undefined));
    if (a.verdict === 'unreadable') throw new Error(a.reason);
    for (const f of a.figures) console.log(`  ${f.match ? 'match ' : 'DIFFER'}  ${f.label.padEnd(50)} recorded ${f.recorded === null ? 'nothing' : f.recorded.toFixed(1)}, repeated ${f.repeated.toFixed(1)} ${f.unit}`);
    for (const c of a.ownInputs) console.log(`  input   ${c.path} = ${JSON.stringify(c.value)} (market: ${JSON.stringify(c.marketValue)}), source: ${c.source ?? 'none given'}`);
    for (const n of a.notes) console.log(`  note    ${n}`);
    console.log(a.verdict === 'match' ? 'The figures match. That shows the arithmetic can be repeated, not that the inputs are right.' : 'The figures do not match this record.');
    return a.verdict === 'match' ? 0 : 1;
  },

  fields([name]) {
    const market = loadMarket(name), first = (table) => Object.keys(table)[0];
    const types = (table) => Object.entries(table).map(([k, v]) => `${k} (${v.label})`).join(', ');
    console.log(`building.type: ${types(market.buildings)}\ntariff.type: ${types(market.tariffs)}\nbattery.size: "best" (for perfect foresight), "best-for-tracker", "best-for-simple", or { "kw": 100, "kwh": 200 }\n`);
    const base = { building: market.buildings[first(market.buildings)], tariff: market.tariffs[first(market.tariffs)], solar: market.solar, battery: market.battery };
    for (const f of FIELDS) console.log(`${f.path.padEnd(28)} ${`${f.min} to ${f.max} ${f.unit}`.padEnd(26)} default ${String(readPath(base, f.path)).padEnd(7)} ${f.label}: ${f.note}`);
    console.log(`\nDefaults shown are for "${first(market.buildings)}" and "${first(market.tariffs)}". Each type has its own.`);
    return 0;
  },

  async check() {
    let failed = 0;
    for (const name of readdirSync(here('./recipe/cases/')).filter((f) => f.endsWith('.json')).sort()) {
      const { title, why, expect, ...file } = JSON.parse(readFileSync(here(`./recipe/cases/${name}`), 'utf8'));
      const { result, checks } = await runFile(file, loadMarket(file.market));
      const wrong = Object.entries(expect).filter(([path, want]) => !(Math.abs(readPath(result, path) - want) <= Math.max(0.05, 0.002 * Math.abs(want))));
      const ok = !wrong.length && checks.every((c) => c.pass);
      console.log(`  ${ok ? 'pass' : 'FAIL'}  ${title}${wrong.map(([p, want]) => `\n        ${p}: expected ${want}, got ${readPath(result, p)}`).join('')}`);
      if (!ok) failed++;
    }
    console.log(failed ? `${failed} known-answer case(s) failed. Do not use the results.` : 'All known answers reproduced.');
    return failed ? 1 : 0;
  },
};

const [name, ...args] = process.argv.slice(2);
if (!commands[name]) {
  console.log(USAGE);
  process.exitCode = name ? 2 : 0;
} else {
  try { process.exitCode = await commands[name](args); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
