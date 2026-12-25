// The charts of one case, and the ComStock strip. Each takes its data and a width and returns an SVG.
import { DAY, HOUR, HOURS, MONTH, MONTHS, DAY_OFF, dayLabel } from '../engine/calendar.js';
import { hover, scale, svg, ticks, tip } from './draw.js';
import { capital, cents, money, percent, whole } from './format.js';

export const canvas = (w, h, label, ...kids) => svg('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label }, ...kids);
const grouped = (node) => { node.setAttribute('role', 'group'); return node; }; // for charts with buttons inside
export const text = (x, y, content, attrs = {}) => svg('text', { x, y, ...attrs }, content);
export const yAxis = (y, values, x0, x1, show = whole) => values.map((v) => svg('g', {},
  svg('line', { class: 'gridline', x1: x0, x2: x1, y1: y(v), y2: y(v) }), text(x0 - 8, y(v) + 4, show(v), { class: 'tick', 'text-anchor': 'end' })));
// Each value holds for its whole hour, so lines are drawn as steps.
export const steps = (values, x, y) => values.map((v, i) => `${i ? 'V' : `M${x(0)},`}${y(v)}H${x(i + 1)}`).join('');

/** Yearly bill saving of each controller against the battery's yearly cost. */
export function savingBars({ battery, perfectForesight, billTracker, simpleController }, w) {
  const rows = [['perfect', 'Perfect foresight saves', perfectForesight.billSaving], ['tracker', 'Bill tracker saves', billTracker.billSaving], ['simple', 'Simple controller saves', simpleController.billSaving]];
  const narrow = w < 480, left = narrow ? 0 : 168, pitch = narrow ? 50 : 36, top = 30, cost = battery.yearlyCost;
  const x = scale(Math.min(0, billTracker.billSaving, simpleController.billSaving), Math.max(cost, perfectForesight.billSaving, 1), left, w - 72), h = top + pitch * rows.length + 6;
  const costX = x(cost), note = `The battery costs ${money(cost)} a year`, noteW = 6.5 * note.length;
  return canvas(w, h, `Perfect foresight saves ${money(rows[0][2])} a year, the bill tracker ${money(rows[1][2])}, the simple controller ${money(rows[2][2])}, and the battery costs ${money(cost)} a year.`,
    svg('line', { class: 'baseline', x1: x(0), x2: x(0), y1: top, y2: h }),
    rows.map(([kind, label, v], i) => {
      const y = top + pitch * i + (narrow ? 20 : 6), a = Math.min(x(0), x(v)), len = Math.max(0, Math.abs(x(v) - x(0))), r = Math.min(4, len);
      const bar = v >= 0 ? `M${a},${y}h${len - r}q${r},0 ${r},${r}v${20 - 2 * r}q0,${r} ${-r},${r}h${r - len}z` : `M${a + len},${y}h${r - len}q${-r},0 ${-r},${r}v${20 - 2 * r}q0,${r} ${r},${r}h${len - r}z`;
      return svg('g', {}, text(narrow ? 0 : left - 14, narrow ? y - 6 : y + 14.5, label, { 'text-anchor': narrow ? 'start' : 'end' }), svg('path', { class: `f-${kind}`, d: bar }));
    }),
    svg('line', { class: 'ref', x1: costX, x2: costX, y1: 19, y2: h }),
    rows.map(([, , v], i) => {
      const at = (v >= 0 ? x(v) : x(0)) + 8, y = top + pitch * i + (narrow ? 34.5 : 20.5), label = money(v);
      return [svg('rect', { class: 'gap', x: at - 3, y: y - 13, width: 7.6 * label.length + 14, height: 18 }), text(at, y, label, { class: 'strong' })]; // the gap keeps the cost line off the number
    }),
    text(Math.max(0, Math.min(w - noteW, costX - noteW / 2)), 12, note));
}

/** Each month's highest hour: without a battery and with each of the three controllers. */
export function monthlyPeaks({ peaks, selected, onSelect }, w) {
  const { none, simple, tracker, perfect } = peaks, all = [...none, ...(simple ?? []), ...(tracker ?? []), ...(perfect ?? [])], span = Math.max(...all) - Math.min(...all) || 1;
  const h = 304, left = 44, lo = Math.max(0, Math.min(...all) - 0.1 * span), hi = Math.max(...all) + 0.08 * span, y = scale(lo, hi, h - 26, 8), slot = (w - left) / 12;
  return grouped(canvas(w, h, 'Monthly peaks in kW', yAxis(y, ticks(lo, hi, 4), left, w),
    MONTHS.map((name, m) => {
      const mid = left + slot * (m + 0.5), away = Math.min(9, slot / 3.6), r = Math.min(5, slot / 6);
      const lines = [['load', `${whole(none[m])} kW`, 'without a battery'], perfect && ['perfect', `${whole(perfect[m])} kW`, 'perfect foresight'], tracker && ['tracker', `${whole(tracker[m])} kW`, 'bill tracker'], simple && ['simple', `${whole(simple[m])} kW`, 'simple controller']].filter(Boolean);
      const show = (e) => tip.at(e.currentTarget, name, lines);
      return svg('g', {},
        svg('rect', { class: `pick ${m === selected ? 'on' : ''}`, x: left + slot * m, y: 0, width: slot, height: h, rx: 6, tabindex: 0, role: 'button', 'aria-pressed': m === selected ? 'true' : 'false',
          'aria-label': `${name}: ${lines.map(([, v, l]) => `${v} ${l}`).join(', ')}`, ...hover(show),
          click: () => onSelect(m), keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(m); } } }),
        svg('g', { 'pointer-events': 'none' },
          simple && svg('line', { class: 'stem', x1: mid, x2: mid, y1: y(none[m]), y2: y(Math.min(simple[m], tracker[m], perfect[m])) }),
          svg('line', { class: 'line s-load', x1: mid - away - 4, x2: mid + away + 4, y1: y(none[m]), y2: y(none[m]) }),
          perfect && svg('circle', { class: 'f-perfect ring', cx: mid - away, cy: y(perfect[m]), r }),
          tracker && svg('circle', { class: 'f-tracker ring', cx: mid, cy: y(tracker[m]), r }),
          simple && svg('circle', { class: 'f-simple ring', cx: mid + away, cy: y(simple[m]), r }),
          text(mid, h - 8, w < 420 ? name[0] : name, { 'text-anchor': 'middle', class: m === selected ? 'strong' : null })));
    })));
}

/** Three days around one: grid power on top, energy in the battery below, on one time axis. */
export function dayChart({ hours, day, price }, w) {
  const from = Math.max(0, Math.min(362, day - 1)) * 24, n = 72, cut = (a) => Array.from(a.subarray(from, from + n)), { net, simple, tracker, perfect } = hours;
  const load = cut(net), s = simple && cut(simple.grid), b = tracker && cut(tracker.grid), p = perfect && cut(perfect.grid), aim = tracker && Number.isFinite(tracker.cap[from]) ? cut(tracker.cap) : null;
  const left = 44, x = scale(0, n, left, w - 1), top = 8, mid = 190, all = [...load, ...(s ?? []), ...(b ?? []), ...(p ?? [])], min = Math.min(...all), max = Math.max(...all), pad = 0.06 * (max - min || 1);
  const y = scale(min - pad, max + pad, mid, top), h = simple ? 304 : mid + 40, foot = h - 26, e = simple && scale(0, simple.kwh, foot, mid + 38);
  const cross = svg('line', { class: 'cross', y1: top, y2: foot, visibility: 'hidden' });
  const show = (event) => {
    const box = event.currentTarget.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.floor(((event.clientX - box.left) / box.width) * n))), t = from + i, at = x(i + 0.5);
    cross.setAttribute('x1', at); cross.setAttribute('x2', at); cross.setAttribute('visibility', 'visible');
    tip.show(event.clientX, event.clientY, `${dayLabel(DAY[t])}, ${HOUR[t]}:00`, [['load', `${whole(net[t])} kW`, hoursLabel(net[t])], ...(s ? [['perfect', perfect, 'perfect foresight'], ['tracker', tracker, 'bill tracker'], ['simple', simple, 'simple controller']].map(([kind, run, name]) => [kind, `${whole(run.grid[t] - run.sold[t])} kW`, `${name}, ${whole(run.stored[t])} kWh stored`]) : []),
      aim && [null, `${whole(aim[i])} kW`, 'bill tracker’s aim'], [null, cents(price[t], 1), 'price of a kWh']].filter(Boolean));
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); };
  return canvas(w, h, `Hourly power from the grid around ${dayLabel(day)}`,
    yAxis(y, ticks(min - pad, max + pad, 4), left, w),
    [1, 2].map((k) => svg('line', { class: 'gridline', x1: x(24 * k), x2: x(24 * k), y1: top, y2: foot })),
    svg('path', { class: 'line s-load', d: steps(load, x, y) }),
    aim && svg('path', { class: 'ref', d: steps(aim, x, y) }),
    s && svg('path', { class: 'line s-simple', d: steps(s, x, y) }), b && svg('path', { class: 'line s-tracker', d: steps(b, x, y) }), p && svg('path', { class: 'line s-perfect', d: steps(p, x, y) }),
    simple && [text(left, mid + 26, 'Energy in the battery, kWh'), yAxis(e, [0, simple.kwh], left, w), svg('path', { class: 'line s-simple', d: steps(cut(simple.stored), x, e) }), svg('path', { class: 'line s-tracker', d: steps(cut(tracker.stored), x, e) }), svg('path', { class: 'line s-perfect', d: steps(cut(perfect.stored), x, e) })],
    [0, 1, 2].map((k) => text(x(24 * k + 12), h - 8, dayLabel(from / 24 + k), { 'text-anchor': 'middle', class: from / 24 + k === day ? 'strong' : null })),
    cross, svg('rect', { x: left, y: 0, width: Math.max(0, w - left), height: foot, fill: 'transparent', pointermove: show, pointerleave: hide }));
}
const hoursLabel = (v) => (v < 0 ? 'spare solar without a battery' : 'without a battery');

const KINDS = [['summer', 'Summer weekday', (t) => !DAY_OFF[t] && MONTH[t] >= 5 && MONTH[t] <= 7], ['winter', 'Winter weekday', (t) => !DAY_OFF[t] && (MONTH[t] === 11 || MONTH[t] <= 1)], ['weekend', 'Weekend/Holiday', (t) => DAY_OFF[t]]];

/** Mean, lowest and highest load by hour of day, for three kinds of day. `typical` is ComStock's, against its mean load. */
export function dayShapes(load, typical) {
  const mean = load.reduce((a, b) => a + b, 0) / HOURS;
  return KINDS.map(([id, label, test]) => {
    const sum = Array(24).fill(0), low = Array(24).fill(Infinity), high = Array(24).fill(0);
    let days = 0;
    for (let t = 0; t < HOURS; t++) {
      if (!test(t)) continue;
      const h = HOUR[t];
      if (h === 0) days++;
      sum[h] += load[t]; low[h] = Math.min(low[h], load[t]); high[h] = Math.max(high[h], load[t]);
    }
    return { label, mean: sum.map((v) => v / days), low, high, reference: typical ? typical[id].map((v) => v * mean) : null };
  });
}

/** The price of a kWh by hour of day, for the same three kinds of day: its mean, its usual range and the delivery part. */
export function priceShapes({ price, delivery }) {
  return KINDS.map(([, label, test]) => {
    const at = Array.from({ length: 24 }, () => []), part = Array(24).fill(0);
    for (let t = 0; t < HOURS; t++) if (test(t)) { at[HOUR[t]].push(price[t]); part[HOUR[t]] += delivery[t]; }
    at.forEach((list) => list.sort((a, b) => a - b));
    const share = (p) => at.map((list) => list[Math.round(p * (list.length - 1))]);
    return { label, mean: at.map((list) => list.reduce((a, b) => a + b, 0) / list.length), low: share(0.05), high: share(0.95), reference: part.map((v, h) => v / at[h].length) };
  });
}

const LOAD = { title: 'Average load by hour of day', show: whole, value: (v) => `${whole(v)} kW`, range: 'over the year', reference: 'ComStock average' };
const PRICE = { title: 'Average price of a kWh by hour of day', show: (v) => cents(v), value: (v) => cents(v, 1), range: 'on nine days in ten', reference: 'of it for delivery' };
export const loadShapes = (shapes, w) => shapeChart(shapes, w, LOAD);
export const priceChart = (shapes, w) => shapeChart(shapes, w, PRICE);

/** Three kinds of day side by side: a mean, a band around it and an optional dashed line to compare it with. */
function shapeChart(shapes, w, { title, show: tick, value, range, reference }) {
  const left = 44, gap = w < 560 ? 12 : 28, h = 214, each = (w - left - 2 * gap) / 3, hi = Math.max(...shapes.flatMap((s) => [...s.high, ...(s.reference ?? [])])) * 1.04, y = scale(0, hi, h - 26, 30), levels = ticks(0, hi, 4);
  return canvas(w, h, title, shapes.map((s, k) => {
    const x0 = left + k * (each + gap), x = scale(0, 24, x0, x0 + each), hours = each < 150 ? [0, 12, 24] : [0, 6, 12, 18, 24];
    const band = `${steps(s.high, x, y)}${s.low.map((v, i) => `${i ? 'H' + x(24 - i) : 'L' + x(24) + ',' + y(s.low[23])}V${y(s.low[23 - i])}`).join('')}H${x(0)}z`;
    const cross = svg('line', { class: 'cross', y1: 30, y2: h - 26, visibility: 'hidden' });
    const show = (e) => {
      const box = e.currentTarget.getBoundingClientRect(), i = Math.max(0, Math.min(23, Math.floor(((e.clientX - box.left) / box.width) * 24)));
      cross.setAttribute('x1', x(i + 0.5)); cross.setAttribute('x2', x(i + 0.5)); cross.setAttribute('visibility', 'visible');
      tip.show(e.clientX, e.clientY, `${s.label}, ${i}:00`, [['load', value(s.mean[i]), 'on average'], [null, `${tick(s.low[i])} to ${value(s.high[i])}`, range], s.reference && [null, value(s.reference[i]), reference]].filter(Boolean));
    };
    return svg('g', {},
      levels.map((v) => svg('line', { class: 'gridline', x1: x0, x2: x0 + each, y1: y(v), y2: y(v) })), k === 0 && levels.map((v) => text(left - 8, y(v) + 4, tick(v), { class: 'tick', 'text-anchor': 'end' })),
      text(x0, 14, each < 110 ? s.label.split(' ')[0].replace('Holiday', 'Hol.') : s.label, { class: 'strong' }), svg('path', { class: 'wash', d: band }), s.reference && svg('path', { class: 'ref', d: steps(s.reference, x, y) }), svg('path', { class: 'line s-load', d: steps(s.mean, x, y) }),
      hours.map((v) => text(x(v), h - 8, v, { class: 'tick', 'text-anchor': v === 0 ? 'start' : v === 24 ? 'end' : 'middle' })), cross,
      svg('rect', { x: x0, y: 24, width: each, height: h - 48, fill: 'transparent', pointermove: show, pointerleave: () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); } }));
  }));
}

/** Forty ComStock buildings: net saving with each controller, as a share of the bill. */
export function buildingStrip({ groups, demandCharge }, w) {
  const left = 44, gap = w < 620 ? 6 : 18, count = groups.reduce((a, g) => a + g.list.length, 0), slot = (w - left - gap * (groups.length - 1)) / count, all = groups.flatMap((g) => g.list.flatMap((b) => [b.perfect, b.tracker, b.simple]));
  const tight = groups.some((g) => 7 * g.type.length > slot * g.list.length), foot = 250, h = foot + (tight ? 46 : 30); // names take turns on two lines if they would touch
  const lo = Math.min(-0.01, ...all) - 0.008, hi = Math.max(0.01, ...all) + 0.008, y = scale(lo, hi, foot, 8), r = Math.max(3.6, Math.min(5, slot / 3.2)), levels = ticks(lo, hi, 6);
  let x0 = left;
  return canvas(w, h, `Net saving of 40 buildings at a $${demandCharge} demand charge`, yAxis(y, levels, left, w, (v) => percent(v, levels.every((x) => Number.isInteger(Number((100 * x).toPrecision(6)))) ? 0 : 1)), svg('line', { class: 'baseline', x1: left, x2: w, y1: y(0), y2: y(0) }),
    groups.map((g, k) => {
      const start = x0;
      x0 += slot * g.list.length + gap;
      return svg('g', {}, text(start + (slot * g.list.length) / 2, foot + 22 + (tight && k % 2 ? 16 : 0), capital(g.type), { 'text-anchor': 'middle' }),
        g.list.map((b, i) => {
          const x = start + slot * (i + 0.5), lines = b.kw > 0 ? [['perfect', percent(b.perfect, 1), `of the bill with perfect foresight (${money(b.perfectMoney)})`], ['tracker', percent(b.tracker, 1), `with the bill tracker (${money(b.trackerMoney)})`], ['simple', percent(b.simple, 1), `with the simple controller (${money(b.simpleMoney)})`]] : [[null, 'No battery', 'pays here']];
          const title = `${capital(g.type)}, ${whole(b.ft2)} ft², peak ${whole(b.peakKw)} kW lasting ${b.peakLasts.toFixed(1)} h`, show = (e) => tip.at(e.currentTarget, title, lines);
          return svg('g', {}, b.kw > 0
            ? [svg('line', { class: 'stem', x1: x, x2: x, y1: y(b.perfect), y2: y(Math.min(b.tracker, b.simple)) }), svg('circle', { class: 'f-perfect ring', cx: x, cy: y(b.perfect), r }), svg('circle', { class: 'f-tracker ring', cx: x, cy: y(b.tracker), r }), svg('circle', { class: 'f-simple ring', cx: x, cy: y(b.simple), r })]
            : svg('circle', { class: 'f-load ring', cx: x, cy: y(0), r: r - 0.8 }),
          svg('rect', { class: 'pick', x: start + slot * i, y: 0, width: slot, height: foot, pointerenter: show, pointerleave: tip.hide }));
        }));
    }));
}
