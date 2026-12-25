// The savings map: eight buildings by nine demand charges, seen four ways.
import { byId, chart, hover, html, legend, scale, svg, table, tip } from './draw.js';
import { term } from './terms.js';
import { batterySize, capital, percent } from './format.js';

// Each view: its key in the data, then its label as text, a term to explain, and more text.
const VIEWS = [
  ['perfect', ['pay with perfect foresight ', 'perfect']],
  ['tracker', ['still pay when a bill tracker ', 'tracker', ' runs the same battery']],
  ['simple', ['still pay when a simple controller ', 'simple', ' runs the same battery']],
  ['best', ['pay when the battery is sized for the bill tracker']],
];

// Net saving as a share of the bill: two steps of loss, none, three steps of saving.
const paint = (cell, view) => {
  const x = cell[view] / cell.bill;
  if (x === 0) return '';
  return x > 0 ? `pay-${x < 0.02 ? 1 : x < 0.05 ? 2 : 3}` : `lose-${x > -0.02 ? 1 : 2}`;
};

/** `onOpen(row, charge, solar)` is called when a cell is chosen. Returns { mark } to outline the open case. */
export function savingsMap({ map, comstock, onOpen }) {
  const { rows, charges, solar, cells } = map, grid = byId('map'), at = (r, c, s) => cells.find((x) => x.row === r && x.charge === c && x.solar === s);
  let view = 'perfect', sun = 0, open = null, focus = null;
  const lasts = rows.map((_, r) => at(r, 0, 0).peakLasts);

  // Every saving here is a share of the yearly bill without a battery; the smallest ones get a second decimal.
  const ofBill = (cell, key) => { const x = cell[key] / cell.bill; return percent(x, x !== 0 && Math.abs(x) < 0.0005 ? 2 : 1); };
  const describe = (cell) => [
    `$${charges[cell.charge]} demand charge, peak lasts ${lasts[cell.row].toFixed(1)} h`,
    cell.kw > 0
      ? [[null, ofBill(cell, 'perfect'), 'with perfect foresight'], [null, ofBill(cell, 'tracker'), 'with the bill tracker'], [null, ofBill(cell, 'simple'), 'with the simple controller'], [null, batterySize(cell), 'battery'],
        [null, cell.best > 0 ? ofBill(cell, 'best') : 'No size', cell.best > 0 ? `with ${batterySize({ kw: cell.bestKw, kwh: cell.bestKwh })} and the bill tracker` : 'pays with the bill tracker'], [null, 'Net saving', 'as a share of the yearly bill']]
      : [[null, 'No battery', 'pays here']],
  ];

  function drawCells() {
    const button = (r, c) => {
      const cell = at(r, c, sun), [title, lines] = describe(cell), show = (e) => tip.at(e.currentTarget, title, lines), isOpen = open?.row === r && open?.charge === c;
      return html('button', {
        type: 'button', role: 'gridcell', class: `cell ${paint(cell, view)} ${isOpen ? 'open' : ''}`, 'data-at': `${r},${c}`, 'aria-selected': isOpen ? 'true' : 'false',
        tabindex: (open ?? { row: 0, charge: 0 }).row === r && (open ?? { row: 0, charge: 0 }).charge === c ? 0 : -1,
        'aria-label': `${title}. ${lines.map(([, value, label]) => `${value} ${label}`).join(', ')}.`,
        click: () => { tip.hide(); onOpen(r, c, sun); }, ...hover(show),
      });
    };
    const body = html('div', { class: 'grid', role: 'grid', 'aria-label': 'Net saving by peak duration and demand charge', keydown: move },
      html('span', { class: 'top', 'aria-hidden': 'true' }, 'Peak lasts'),
      rows.map((_, r) => html('div', { role: 'row' }, html('span', { class: 'side', role: 'rowheader', 'aria-label': `Peak lasts ${lasts[r].toFixed(1)} hours` }, `${lasts[r].toFixed(1)} h`), charges.map((_, c) => button(r, c)))),
      html('div', { role: 'row' }, html('span', { class: 'foot' }), charges.map((x) => html('span', { class: 'foot', role: 'columnheader', 'aria-label': `$${x} demand charge` }, `$${x}`))),
      html('span', { class: 'axis', 'aria-hidden': 'true' }, 'Demand charge, $ per kW each month'));
    grid.replaceChildren(body);
    if (focus) { grid.querySelector(`[data-at="${focus}"]`)?.focus({ preventScroll: true }); focus = null; }
    const pct = (cell) => (cell[view] === 0 ? 'none' : ofBill(cell, view));
    table(byId('map-table'), ['Peak lasts', ...charges.map((x) => `$${x}`)], rows.map((_, r) => [`${lasts[r].toFixed(1)} h`, ...charges.map((_, c) => pct(at(r, c, sun)))]));
  }

  function move(e) {
    const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!by || !e.target.dataset.at) return;
    e.preventDefault();
    const [r, c] = e.target.dataset.at.split(',').map(Number);
    grid.querySelector(`[data-at="${r + by[0]},${c + by[1]}"]`)?.focus();
  }

  function drawTiles() {
    const now = cells.filter((x) => x.solar === sun);
    byId('views').replaceChildren(byId('views').querySelector('legend'), ...VIEWS.map(([id, label]) => html('label', {},
      html('input', { type: 'radio', name: 'view', value: id, checked: id === view, change: () => { view = id; drawCells(); } }),
      html('b', {}, `${now.filter((x) => x[id] > 0).length} `, html('small', {}, `of ${now.length}`)), html('span', {}, label[0], label[1] && term(label[1]), label[2]))));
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

  legend(byId('map-legend'), [['lose-2', 'cell', 'Loses over 2% of the bill'], ['lose-1', 'cell', 'Loses less'], ['', 'cell', 'No battery pays'], ['pay-1', 'cell', 'Saves under 2%'], ['pay-2', 'cell', '2 to 5%'], ['pay-3', 'cell', 'Over 5%']]);
  const withSolar = byId('with-solar'), share = byId('solar-share');
  const setSolar = () => { sun = withSolar.checked ? solar.indexOf(Number(share.value) / 100) : 0; drawTiles(); drawCells(); };
  withSolar.addEventListener('change', setSolar);
  share.addEventListener('change', () => { withSolar.checked = true; setSolar(); });
  if (withSolar.checked) sun = solar.indexOf(Number(share.value) / 100); // a reload can keep the form as it was
  drawTiles();
  drawCells();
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
