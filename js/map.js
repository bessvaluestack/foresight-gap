// The savings map: eight buildings by nine demand charges. The reader picks who runs the battery, whom it is sized for,
// what it costs and how much solar there is. Every combination was solved in advance (scripts/build_map.mjs).
import { byId, chart, hover, html, legend, scale, svg, table, tip } from './draw.js';
import { term } from './terms.js';
import { batterySize, capital, percent } from './format.js';

// Who runs the battery: the key in a cell, then the label around the term it explains.
const VIEWS = [
  ['perfect', 'save with perfect foresight '],
  ['tracker', 'save when the bill tracker ', ' runs the battery'],
  ['simple', 'save when the simple controller ', ' runs the battery'],
];
const NAMES = { best: 'perfect foresight', 'best-for-tracker': 'the bill tracker', 'best-for-simple': 'the simple controller' };

// Net saving as a share of the bill: two steps of loss, none, three steps of saving.
const paint = (x) => (!x ? '' : x > 0 ? `save-${x < 0.02 ? 1 : x < 0.05 ? 2 : 3}` : `lose-${x > -0.02 ? 1 : 2}`);
// The smallest savings and losses get a second decimal, so that none reads as zero.
const share = (x) => percent(x, x !== 0 && Math.abs(x) < 0.0005 ? 2 : 1);

/**
 * `index` describes the map and `first` holds its cells without solar; `load(share)` fetches those of another solar
 * share. `onOpen(row, charge, solar, battery)` is called when a cell is chosen. Returns { mark } to outline the open case.
 */
export function savingsMap({ index, first, load, comstock, battery, onOpen }) {
  const { rows, charges, solar, costs, sizes, peakLasts: lasts } = index, grid = byId('map'), files = new Map([[0, first]]);
  const pick = { size: 'best', costPerKw: battery.costPerKw, costPerKwh: battery.costPerKwh };
  let view = 'perfect', sun = 0, open = null, focus = null;

  /** One cell as chosen above the map: the battery and three net savings as shares of the bill, or null if no battery saves. */
  const at = (r, c) => {
    const run = files.get(sun)[r * charges.length + c][sizes.indexOf(pick.size)][costs.indexOf(pick.costPerKw) * costs.length + costs.indexOf(pick.costPerKwh)];
    return run ? { kw: run[0], kwh: run[1], perfect: run[2] / 10000, tracker: run[3] / 10000, simple: run[4] / 10000 } : null;
  };
  const describe = (r, c) => {
    const cell = at(r, c);
    return [`$${charges[c]} demand charge, peak lasts ${lasts[r].toFixed(1)} h`, cell
      ? ['Net saving, as a share of the yearly bill', [null, share(cell.perfect), 'with perfect foresight'], [null, share(cell.tracker), 'with the bill tracker'], [null, share(cell.simple), 'with the simple controller'], [null, batterySize(cell), 'battery']]
      : [[null, 'No battery', `saves here with ${NAMES[pick.size]}`]]];
  };

  function drawCells() {
    const button = (r, c) => {
      const cell = at(r, c), [title, lines] = describe(r, c), show = (e) => tip.at(e.currentTarget, title, lines), isOpen = open?.row === r && open?.charge === c;
      return html('button', {
        type: 'button', role: 'gridcell', class: `cell ${paint(cell?.[view])} ${isOpen ? 'open' : ''}`, 'data-at': `${r},${c}`, 'aria-selected': isOpen ? 'true' : 'false',
        tabindex: (open ?? { row: 0, charge: 0 }).row === r && (open ?? { row: 0, charge: 0 }).charge === c ? 0 : -1,
        'aria-label': `${title}. ${lines.map((x) => (typeof x === 'string' ? x : `${x[1]} ${x[2]}`)).join(', ')}.`,
        click: () => { tip.hide(); onOpen(r, c, sun, { ...pick }); }, ...hover(show),
      });
    };
    const body = html('div', { class: 'grid', role: 'grid', 'aria-label': 'Net saving by peak duration and demand charge', keydown: move },
      html('span', { class: 'top', 'aria-hidden': 'true' }, 'Peak lasts'),
      rows.map((_, r) => html('div', { role: 'row' }, html('span', { class: 'side', role: 'rowheader', 'aria-label': `Peak lasts ${lasts[r].toFixed(1)} hours` }, `${lasts[r].toFixed(1)} h`), charges.map((_, c) => button(r, c)))),
      html('div', { role: 'row' }, html('span', { class: 'foot' }), charges.map((x) => html('span', { class: 'foot', role: 'columnheader', 'aria-label': `$${x} demand charge` }, `$${x}`))),
      html('span', { class: 'axis', 'aria-hidden': 'true' }, 'Demand charge, $ per kW each month'));
    grid.replaceChildren(body);
    if (focus) { grid.querySelector(`[data-at="${focus}"]`)?.focus({ preventScroll: true }); focus = null; }
    table(byId('map-table'), ['Peak lasts', ...charges.map((x) => `$${x}`)], rows.map((_, r) => [`${lasts[r].toFixed(1)} h`, ...charges.map((_, c) => { const cell = at(r, c); return cell ? share(cell[view]) : 'none'; })]));
  }

  function move(e) {
    const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!by || !e.target.dataset.at) return;
    e.preventDefault();
    const [r, c] = e.target.dataset.at.split(',').map(Number);
    grid.querySelector(`[data-at="${r + by[0]},${c + by[1]}"]`)?.focus();
  }

  const tiles = VIEWS.map(([id, before, after]) => {
    const count = html('b', {});
    byId('views').append(html('label', {}, html('input', { type: 'radio', name: 'view', value: id, checked: id === view, change: () => { view = id; drawCells(); } }), count, html('span', {}, before, term(id), after)));
    return [id, count];
  });
  function draw() {
    const now = rows.flatMap((_, r) => charges.map((_, c) => at(r, c)));
    for (const [id, count] of tiles) count.replaceChildren(`${now.filter((x) => x?.[id] > 0).length} `, html('small', {}, `of ${now.length}`));
    drawCells();
  }

  // Which rows the ComStock buildings belong to: each building is one dot, in the row whose peak is closest to its own.
  const near = (list, x) => list.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(list[best] - x) ? i : best), 0);
  const types = Object.keys(comstock.typical).map((type) => {
    const all = comstock.buildings.filter((b) => b.type === type).map((b) => b.peakLasts).sort((a, b) => a - b);
    return { type, mid: all[Math.floor(all.length / 2)], rows: lasts.map((_, r) => all.filter((x) => near(lasts, x) === r)) };
  }).sort((a, b) => a.mid - b.mid);
  const drawTypes = chart(byId('types'), (_, w) => {
    const top = 64, pitch = 34, right = 40, x = scale(0, types.length, 0, w - right), end = top + pitch * lasts.length;
    return svg('svg', { width: w, height: end + 4 },
      lasts.map((v, r) => svg('g', {}, svg('line', { class: 'gridline', x1: 0, x2: w, y1: top + pitch * (r + 1) - 1, y2: top + pitch * (r + 1) - 1 }), svg('text', { x: w, y: top + pitch * r + 20, 'text-anchor': 'end', class: 'tick' }, `${v.toFixed(1)} h`))),
      types.map((t, i) => svg('g', {},
        svg('text', { x: x(i + 0.5), y: top - 8, transform: `rotate(-48 ${x(i + 0.5)} ${top - 8})` }, capital(t.type)),
        t.rows.map((list, r) => {
          const mid = top + pitch * r + 16, wide = Math.min(3, list.length), lines = Math.ceil(list.length / 3);
          const show = (e) => tip.at(e.currentTarget, capital(t.type), [['load', `${list.length} building${list.length > 1 ? 's' : ''}`, list.length > 1 ? `with peaks of ${list[0].toFixed(1)} to ${list[list.length - 1].toFixed(1)} h` : `with a peak of ${list[0].toFixed(1)} h`]]);
          return list.length > 0 && svg('g', {}, svg('rect', { x: x(i), y: top + pitch * r, width: x(1), height: 32, fill: 'transparent', pointerenter: show, pointerleave: tip.hide }),
            list.map((_, k) => svg('circle', { class: 'f-load', 'pointer-events': 'none', cx: x(i + 0.5) + ((k % 3) - (wide - 1) / 2) * 9, cy: mid + (Math.floor(k / 3) - (lines - 1) / 2) * 9, r: 3.5 })));
        }))));
  });

  legend(byId('map-legend'), [['lose-2', 'cell', 'Loses over 2% of the bill'], ['lose-1', 'cell', 'Loses less'], ['', 'cell', 'No battery saves'], ['save-1', 'cell', 'Saves under 2%'], ['save-2', 'cell', '2 to 5%'], ['save-3', 'cell', 'Over 5%']]);

  // The controls above the map. They start from whatever the form holds, since a reload can keep it as it was.
  const size = byId('size-for'), withSolar = byId('with-solar'), portion = byId('solar-share'), problem = byId('map-problem');
  size.addEventListener('change', () => { pick.size = size.value; draw(); });
  for (const [id, key] of [['cost-kw', 'costPerKw'], ['cost-kwh', 'costPerKwh']]) {
    const slider = byId(id), read = () => { pick[key] = costs[slider.value]; byId(`${id}-shown`).value = `$${pick[key]}`; slider.setAttribute('aria-valuetext', `$${pick[key]}`); };
    slider.max = costs.length - 1;
    slider.value = costs.indexOf(battery[key]);
    slider.addEventListener('input', () => { read(); draw(); });
    read();
  }
  async function setSolar() {
    const wanted = () => (withSolar.checked ? solar.indexOf(Number(portion.value) / 100) : 0), next = wanted();
    problem.textContent = '';
    try { if (!files.has(next)) files.set(next, await load(solar[next])); } catch { problem.textContent = 'The map for this solar share could not be loaded. Try again.'; return; }
    if (next === wanted()) { sun = next; draw(); } // the reader may have moved on while it loaded
  }
  withSolar.addEventListener('change', setSolar);
  portion.addEventListener('change', () => { withSolar.checked = true; setSolar(); });
  pick.size = size.value;
  draw();
  if (withSolar.checked) setSolar();
  drawTypes(types);

  return {
    /** Outline the cell nearest to the open case. `peak` is how long the peak lasts before solar. */
    mark(peak, charge) {
      const next = { row: near(lasts, peak), charge: near(charges, charge) };
      if (open && next.row === open.row && next.charge === open.charge) return;
      open = next;
      focus = grid.contains(document.activeElement) ? `${next.row},${next.charge}` : null;
      drawCells();
    },
    types,
  };
}
