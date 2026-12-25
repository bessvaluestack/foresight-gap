// The run record: everything needed to repeat a run, and the audit that repeats it.

import { ENGINE_VERSION, FIELDS, readPath, resolveCase, runCase } from './case.js';

export const FORMAT = 'foresight-gap/run';
export const FORMAT_VERSION = 1;

const LIMITS = [
  'The load and the hourly supply prices are generated, not metered or quoted.',
  'Hourly steps: a 15-minute meter would see higher peaks.',
  'One year, repeated: no battery fade, price trend or tax.',
];
const RATES = { made: 'The rates and costs come from a made-up market unless a source is given.', real: 'The rates and costs are only as good as the sources in the market file.' };

// The figures an audit compares, with the smallest difference that counts.
const COMPARED = [
  ['site.annualUse', 'Yearly use', 'kWh', 1],
  ['billBefore.total', 'Bill without a battery', '$', 1],
  ['battery.kw', 'Battery power', 'kW', 0.1],
  ['battery.kwh', 'Battery energy', 'kWh', 0.1],
  ['battery.yearlyCost', 'Yearly cost of the battery', '$', 1],
  ['perfectForesight.netSaving', 'Net saving, perfect foresight', '$', 1],
  ['billTracker.netSaving', 'Net saving, bill tracker', '$', 1],
  ['simpleController.netSaving', 'Net saving, simple controller', '$', 1],
  ['bestForTracker.netSaving', 'Net saving, best size for the bill tracker', '$', 1],
];

// JSON with sorted keys, so the same content always gives the same text.
function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  return JSON.stringify(x ?? null);
}

async function fingerprint(record) {
  const { fingerprint: _, ...rest } = record;
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(rest)));
  return 'sha256:' + [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const tidy = (x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)])) : x);

/** Pack a finished run into a record. `own` comes from resolveCase. */
export async function makeRecord({ title, inputs, own, result, checks, market }) {
  const record = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    title: title || 'Untitled case',
    createdAt: new Date().toISOString(),
    engine: ENGINE_VERSION,
    market: { id: market.id, version: market.version, fictional: market.fictional },
    inputs,
    ownInputs: own,
    results: tidy(result),
    checks: checks.map(({ id, label, pass }) => ({ id, label, pass })),
    limits: [...LIMITS, market.fictional ? RATES.made : RATES.real],
  };
  record.fingerprint = await fingerprint(record);
  return record;
}

/** Why a file is not a readable run record, or null if it is one. */
export function whyUnreadable(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return 'This file is not a run record.';
  if (record.format !== FORMAT) return `This file is not a run record: its "format" should be "${FORMAT}".`;
  if (record.formatVersion !== FORMAT_VERSION) return `This record uses format version ${record.formatVersion}; this page reads version ${FORMAT_VERSION}.`;
  if (!record.inputs || typeof record.inputs !== 'object') return 'This record has no inputs, so the run cannot be repeated.';
  if (!record.results || typeof record.results !== 'object') return 'This record has no results to compare.';
  return null;
}

/**
 * Repeat a recorded run from its inputs and compare. A match shows the arithmetic can be repeated. It says
 * nothing about whether the inputs are right, so the case's own inputs are listed too. Which inputs differ from
 * the market file is worked out afresh; the sources are the author's words, taken from the record.
 */
export async function auditRecord(solver, record, market) {
  const unreadable = whyUnreadable(record);
  if (unreadable) return { verdict: 'unreadable', reason: unreadable };
  const told = Array.isArray(record.ownInputs) ? record.ownInputs : [];
  const sources = Object.fromEntries(told.filter((c) => typeof c?.path === 'string' && typeof c.source === 'string').map((c) => [c.path, c.source.slice(0, 300)]));
  const { inputs, own, problems } = resolveCase({ ...record.inputs, sources }, market);
  if (problems.length) return { verdict: 'unreadable', reason: `The recorded inputs cannot be run: ${problems.join(' ')}` };

  const { result, checks } = await runCase(solver, inputs);
  const figures = COMPARED.map(([path, label, unit, least]) => {
    const recorded = readPath(record.results, path), repeated = readPath(result, path);
    const close = typeof recorded === 'number' && Math.abs(recorded - repeated) <= Math.max(least, 0.001 * Math.abs(repeated));
    return { path, label, unit, recorded: typeof recorded === 'number' ? recorded : null, repeated, match: close };
  });

  const fields = new Map(FIELDS.map((f) => [f.path, f]));
  const ownInputs = own.map((c) => ({ ...c, label: fields.get(c.path)?.label ?? 'Battery size', unit: fields.get(c.path)?.unit ?? '' }));

  const notes = [];
  const untouched = record.fingerprint === (await fingerprint(record));
  if (!untouched) notes.push('The file was edited after the run: its fingerprint no longer fits its content.');
  if (record.engine !== ENGINE_VERSION) notes.push(`The record was made with engine ${record.engine}; this is ${ENGINE_VERSION}.`);
  if (record.market?.id !== market.id || record.market?.version !== market.version) notes.push('The record names a different market file from the one used here.');
  const failed = checks.filter((c) => !c.pass);
  if (failed.length) notes.push(`The repeated run fails ${failed.length} of its own checks.`);
  return { verdict: figures.every((x) => x.match) && !failed.length ? 'match' : 'differ', untouched, figures, ownInputs, checks, notes };
}
