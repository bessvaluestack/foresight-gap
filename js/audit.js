// Drop a run record, solve it again, show what matches. The file is someone else's: it is only read, never trusted.
import { FIELDS } from '../engine/case.js';
import { whyUnreadable } from '../engine/record.js';
import { byId, html } from './draw.js';
import { inputValue, whole } from './format.js';

const mark = (kind) => html('span', { class: `mark ${kind}`, 'aria-hidden': 'true' }, { ok: '✓', no: '✕', note: '!' }[kind]);
const amount = (unit, v) => (v === null ? 'nothing' : unit === '$' ? inputValue('$', Math.round(v)).replace('$-', '−$') : `${Math.abs(v) < 1000 ? Number(v.toFixed(1)) : whole(v)} ${unit}`);
const MAX_BYTES = 200_000;

export function setUpAudit({ runner, market }) {
  const drop = byId('drop'), out = byId('verdict');
  let turn = 0;
  const say = (kind, title, ...more) => out.replaceChildren(html('h3', {}, kind && mark(kind), title), ...more.flat().filter(Boolean));

  async function audit(name, read) {
    const mine = ++turn;
    say(null, `Solving ${name} again…`);
    let record;
    try {
      const text = await read();
      if (text.length > MAX_BYTES) throw new Error('This file is too large to be a run record.');
      record = JSON.parse(text);
    } catch (e) {
      if (mine === turn) say('no', 'This file could not be read', html('p', {}, e instanceof SyntaxError ? 'It is not valid JSON.' : e.message));
      return;
    }
    const unreadable = whyUnreadable(record);
    if (unreadable) { if (mine === turn) say('no', 'This record cannot be checked', html('p', {}, unreadable)); return; }
    try {
      const a = await runner.run({ kind: 'audit', record, market });
      if (mine === turn) report(name, record, a);
    } catch (e) {
      if (mine === turn) say('no', 'The run could not be repeated', html('p', {}, e.message));
    }
  }

  function report(name, record, a) {
    if (a.verdict === 'unreadable') { say('no', 'This record cannot be checked', html('p', {}, a.reason)); return; }
    const wrong = a.figures.filter((f) => !f.match).length, title = typeof record.title === 'string' ? record.title.slice(0, 120) : name;
    const row = (cells) => html('tr', {}, cells.map((x, i) => html(i ? 'td' : 'th', i ? {} : { scope: 'row' }, x)));
    const status = (ok) => [mark(ok ? 'ok' : 'no'), ok ? ' match' : ' differs'];
    say(a.verdict === 'match' ? 'ok' : 'no', a.verdict === 'match' ? `All ${a.figures.length} figures match` : wrong ? `${wrong} of ${a.figures.length} figures ${wrong === 1 ? 'does' : 'do'} not match` : 'The repeated run fails its own checks',
      html('p', { class: 'quiet' }, title),
      a.notes.map((n) => html('p', {}, mark('note'), ` ${n}`)),
      html('div', { class: 'scroll' }, html('table', {}, html('thead', {}, html('tr', {}, ['Figure', 'In the record', 'Solved again', 'Result'].map((x) => html('th', { scope: 'col' }, x)))),
        html('tbody', {}, a.figures.map((f) => row([f.label, amount(f.unit, f.recorded), amount(f.unit, f.repeated), status(f.match)]))))),
      html('h4', {}, a.ownInputs.length ? 'What the author entered' : 'The author entered nothing: every input is a made-up market value'),
      a.ownInputs.length > 0 && html('div', { class: 'scroll' }, html('table', {}, html('thead', {}, html('tr', {}, ['Input', 'Value', 'Market value', 'Source'].map((x) => html('th', { scope: 'col' }, x)))),
        html('tbody', {}, a.ownInputs.map((c) => row([c.label, given(c, c.value), given(c, c.marketValue), c.source ?? [mark('note'), ' none given']]))))));
  }
  const units = new Map(FIELDS.map((f) => [f.path, f.unit]));
  const given = (c, v) => (c.path === 'battery.size' ? (typeof v === 'string' ? `optimal for ${{ best: 'perfect foresight', 'best-for-tracker': 'the bill tracker', 'best-for-simple': 'the simple controller' }[v]}` : `${whole(v.kw)} kW / ${whole(v.kwh)} kWh`) : inputValue(units.get(c.path), v));

  const file = byId('file'), take = (f) => { if (f) audit(f.name, () => (f.size > MAX_BYTES ? Promise.reject(new Error('This file is too large to be a run record.')) : f.text())); };
  file.addEventListener('change', () => { take(file.files[0]); file.value = ''; });
  for (const [type, over] of [['dragenter', true], ['dragover', true], ['dragleave', false], ['drop', false]]) drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.toggle('over', over); });
  drop.addEventListener('drop', (e) => take(e.dataTransfer.files[0]));
  for (const b of drop.querySelectorAll('[data-example]')) {
    b.addEventListener('click', () => audit(b.dataset.example, async () => {
      const r = await fetch(new URL(`../recipe/examples/${b.dataset.example}`, import.meta.url));
      if (!r.ok) throw new Error('The example could not be loaded.');
      return r.text();
    }));
  }
}
