// Drawing helpers: elements, scales, one shared tooltip, legends and table views.
// Text always goes in as text nodes, never as markup.

const fill = (node, attrs, kids) => {
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === 'function') node.addEventListener(k, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return node;
};
export const html = (tag, attrs, ...kids) => fill(document.createElement(tag), attrs, kids);
export const svg = (tag, attrs, ...kids) => fill(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, kids);
export const byId = (id) => document.getElementById(id);

export const scale = (from, to, a, b) => (x) => Math.round((a + ((x - from) / (to - from || 1)) * (b - a)) * 10) / 10;

/** Round values that cover lo to hi in about `count` steps. */
export function ticks(lo, hi, count = 4) {
  const raw = (hi - lo) / count || 1, pow = 10 ** Math.floor(Math.log10(raw)), step = pow * [1, 2, 2.5, 5, 10].find((k) => k * pow >= raw * 0.999);
  const out = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/** Redraw into `node` whenever its data or its width changes. `draw(data, width)` returns an element. */
export function chart(node, draw) {
  let data = null, width = 0;
  const run = () => {
    if (data === null || !node.clientWidth) return;
    width = node.clientWidth;
    node.replaceChildren(draw(data, width));
  };
  new ResizeObserver(() => { if (node.clientWidth !== width) run(); }).observe(node);
  return (next) => { data = next; run(); };
}

export const key = (kind, shape = '') => html('i', { class: `key ${shape} ${kind}`, 'aria-hidden': 'true' });
export const legend = (node, items) => node.replaceChildren(...items.map(([kind, shape, label]) => html('li', {}, key(kind, shape), label)));

const box = html('div', { id: 'tip', hidden: true, 'aria-hidden': 'true' });
let anchor = null; // the element a tooltip belongs to, if it has one
document.body.append(box);
/** One tooltip for every chart. Rows are [series or null, value, label], or a sentence. */
export const tip = {
  show(x, y, title, rows) {
    anchor = null;
    box.replaceChildren(html('p', {}, title), ...rows.map((row) => (typeof row === 'string' ? html('div', {}, row) : html('div', {}, row[0] && key(row[0], 'line'), html('b', {}, row[1]), row[2]))));
    box.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = box;
    box.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth - 8 ? x - w - 14 : x + 14))}px`;
    box.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y - h / 2))}px`;
  },
  at(node, title, rows) {
    const r = node.getBoundingClientRect();
    tip.show(r.right - 6, r.top + r.height / 2, title, rows);
    anchor = { node, title, rows };
  },
  hide() { box.hidden = true; anchor = null; },
};
/** Handlers that show a mark's tooltip on hover, and on keyboard focus but not on a mouse click. */
export const hover = (show) => ({ pointerenter: show, pointerleave: tip.hide, focus: (e) => { if (e.currentTarget.matches(':focus-visible')) show(e); }, blur: tip.hide });
// On scroll a tooltip follows the mark that has keyboard focus while that is on screen; any other one goes away.
addEventListener('scroll', () => {
  const r = anchor?.node.getBoundingClientRect();
  if (r && r.bottom > 0 && r.top < innerHeight && anchor.node.matches(':focus-visible')) tip.at(anchor.node, anchor.title, anchor.rows); else tip.hide();
}, { passive: true });

/** The table behind a chart. Numbers are right-aligned; the first column names the row. */
export function table(node, head, rows) {
  const cell = (tag, x, first, attrs = {}) => html(tag, { class: first ? null : 'n', ...attrs }, x);
  node.replaceChildren(html('table', {},
    html('thead', {}, html('tr', {}, head.map((x, i) => cell('th', x, i === 0, { scope: 'col' })))),
    html('tbody', {}, rows.map((r) => html('tr', {}, r.map((x, i) => (i === 0 ? cell('th', x, true, { scope: 'row' }) : cell('td', x, false))))))));
}
