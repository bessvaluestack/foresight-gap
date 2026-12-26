// The page that explains the three controllers: what each one knows, and all of them on the same three days.
import { DAY, MONTH, MONTHS, dayLabel } from '../engine/calendar.js';
import { canvas, savingBars, steps, text, yAxis } from './charts.js';
import { byId, chart, html, legend, scale, svg, table, tip } from './draw.js';
import { batterySize, money, whole } from './format.js';

const data = await (await fetch(new URL('../data/explainer.json', import.meta.url))).json();
const NAMES = { perfect: 'perfect foresight', tracker: 'the bill tracker', simple: 'the simple controller' }, KINDS = Object.keys(NAMES);
const top = (list) => whole(Math.max(...list)), aims = (d, kind) => whole(d[kind].aim[0]);
const STORIES = {
  perfect: [
    () => 'It knows the spike comes at 15:00 and lasts two hours, so it spreads its energy to be empty just after.',
    (d) => `It knows ${top(d.load)} kW is the most October will bring, and has a full battery waiting for it.`,
    () => 'A long, flat peak. It knows how much energy the whole day needs, and cuts no deeper than that lasts.',
  ],
  simple: [
    (d) => `Its aim of ${aims(d, 'simple')} kW, set on 1 December from the days before, is about right. It holds.`,
    (d) => `Its aim of ${aims(d, 'simple')} kW was set on 1 October, from hot September days. The load never gets there, so it sees nothing to defend. It saves its energy for the expensive evening hours and the spike goes through.`,
    (d) => `It set ${aims(d, 'simple')} kW at the start of the month and keeps to it. The battery just lasts the day.`,
  ],
  tracker: [
    (d) => `It aims for ${aims(d, 'tracker')} kW, a little too low. In the last hour of the spike the battery runs short by 2 kW.`,
    (d) => `September has left its past week. Its aim is ${aims(d, 'tracker')} kW, already billed this month, and it cuts the spike down to that.`,
    (d) => `After an easy week it aims for ${aims(d, 'tracker')} kW, slightly below the simple controller. Holding that all day takes more energy than the battery has. It is empty by 16:00 and the full load goes through.`,
  ],
};

/** What each controller can see on one day of the year. The pale bar is the month so far, of which the bill tracker keeps the peak. */
function knowledge({ now }, w) {
  const x = scale(0, 365, 0, w), bar = 22, narrow = w < 560, h = 226, month = DAY[MONTH.indexOf(MONTH[now * 24])];
  const rows = [
    ['perfect', 'Perfect foresight: every hour of the year, past and future', 'Perfect foresight: the whole year', [[0, 365]]],
    ['tracker', "Bill tracker: the past week for its aim, and this month's billed peak", "Bill tracker: past week, month's bill", [[now - 7, now]]],
    ['simple', 'Simple controller: the 28 days before the month began, for its aim', 'Simple controller: 28 days before the month', [[month - 28, month]]],
  ];
  return canvas(w, h, `On ${dayLabel(now)}, perfect foresight sees the whole year. The bill tracker sets its aim from the past week and this month's billed peak, the simple controller from the 28 days before the month began.`,
    rows.map(([kind, label, short, spans], i) => {
      const y = 36 + 56 * i;
      return svg('g', {}, text(0, y - 8, narrow ? short : label, { class: 'strong' }), svg('rect', { class: 'track', x: 0, y, width: w, height: bar, rx: 4 }),
        kind === 'tracker' && svg('rect', { class: 'shade f-tracker', x: x(month), y, width: x(now) - x(month), height: bar, rx: 4 }),
        spans.map(([from, to]) => svg('rect', { class: `f-${kind}`, x: x(from), y, width: x(to) - x(from), height: bar, rx: 4 })));
    }),
    svg('line', { class: 'now', x1: x(now), x2: x(now), y1: 32, y2: 178 }), text(x(now) - 6, 184, `today: ${dayLabel(now).slice(4)}`, { class: 'strong', 'text-anchor': 'end' }),
    MONTHS.map((name, m) => text(x(MONTH.indexOf(m) / 24 + 15), h - 8, w < 420 ? name[0] : name, { 'text-anchor': 'middle' })));
}

/** One day under one controller: the load, what the grid supplied, the part the battery covered, and its energy. */
function sampleDay({ kind, d, kwh }, w) {
  const { grid, stored, aim } = d[kind], h = 270, left = 34, top = 8, mid = 178, foot = h - 24, x = scale(0, 24, left, w - 1), y = scale(40, 200, mid, top), e = scale(0, kwh, foot, mid + 34);
  const covered = d.load.map((v, i) => (v - grid[i] > 0.5 ? `M${x(i)},${y(v)}H${x(i + 1)}V${y(grid[i])}H${x(i)}z` : '')).join('');
  const high = d.load.indexOf(Math.max(...d.load)), cutBy = d.load[high] - Math.max(...grid);
  const cross = svg('line', { class: 'cross', y1: top, y2: foot, visibility: 'hidden' });
  const show = (event) => {
    const box = event.currentTarget.getBoundingClientRect(), i = Math.max(0, Math.min(23, Math.floor(((event.clientX - box.left) / box.width) * 24)));
    cross.setAttribute('x1', x(i + 0.5)); cross.setAttribute('x2', x(i + 0.5)); cross.setAttribute('visibility', 'visible');
    tip.show(event.clientX, event.clientY, `${dayLabel(d.day)}, ${i}:00`, [['load', `${whole(d.load[i])} kW`, 'without a battery'], [kind, `${whole(grid[i])} kW`, `with ${NAMES[kind]}`], aim && [null, `${whole(aim[i])} kW`, 'its aim'], [null, `${whole(stored[i])} kWh`, 'in the battery']].filter(Boolean));
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); };
  return canvas(w, h, `${dayLabel(d.day)} with ${NAMES[kind]}: the day's peak goes from ${whole(Math.max(...d.load))} to ${whole(Math.max(...grid))} kW.`,
    yAxis(y, [50, 100, 150, 200], left, w), svg('path', { class: `shade f-${kind}`, d: covered }),
    svg('path', { class: 'line s-load', d: steps(d.load, x, y) }), aim && svg('path', { class: 'ref', d: steps(aim, x, y) }), svg('path', { class: `line s-${kind}`, d: steps(grid, x, y) }),
    svg('rect', { class: 'gap', x: x(high + 0.5) - 25, y: y(d.load[high]) - 18, width: 50, height: 16 }), text(x(high + 0.5), y(d.load[high]) - 6, cutBy > 0.5 ? `−${whole(cutBy)} kW` : 'missed', { class: 'strong', 'text-anchor': 'middle' }),
    text(left, mid + 22, 'Energy in the battery, kWh'), yAxis(e, [0, kwh], left, w), svg('path', { class: `line s-${kind}`, d: steps(stored, x, e) }),
    [0, 6, 12, 18, 24].map((v) => text(x(v), h - 6, v, { class: 'tick', 'text-anchor': v === 0 ? 'start' : v === 24 ? 'end' : 'middle' })),
    cross, svg('rect', { x: left, y: 0, width: Math.max(0, w - left), height: foot, fill: 'transparent', pointermove: show, pointerleave: hide }));
}

const peakLine = (before, after) => (before - after > 0.5 ? `Peak ${whole(before)} → ${whole(after)} kW` : `Peak stays at ${whole(before)} kW`);
const { battery, perfectForesight, billTracker, simpleController, days, demandCharge } = data;
byId('case-note').textContent = `The examples below are the calculator's opening case: one ${whole(data.peakKw)} kW building with a ${batterySize(battery)} battery and a demand charge that averages $${demandCharge} for each kW of the month's highest hour.`;
chart(byId('knowledge'), knowledge)({ now: days[1].day });

for (const kind of KINDS) {
  legend(byId(`${kind}-legend`), [['load', 'line', 'Without a battery'], [kind, 'line', 'With the battery'], [`${kind} shade`, '', 'Covered by the battery'], ...(kind !== 'perfect' ? [['', 'dash', 'What it aims for']] : [])]);
  const drawings = days.map((d, i) => {
    const box = html('div', { class: 'plot' });
    byId(`${kind}-days`).append(html('figure', {}, html('figcaption', {}, html('h3', {}, dayLabel(d.day)), html('b', {}, peakLine(Math.max(...d.load), Math.max(...d[kind].grid))), html('p', {}, STORIES[kind][i](d))), box));
    return [box, d];
  });
  for (const [box, d] of drawings) chart(box, sampleDay)({ kind, d, kwh: battery.kwh });
}
table(byId('days-table'), ['Day and hour', 'No battery', 'Perfect', 'Tracker', 'Simple', 'Tracker aims for', 'Simple aims for', 'Stored, perfect', 'Stored, tracker', 'Stored, simple'], days.flatMap((d) => d.load.map((v, h) => [`${dayLabel(d.day)}, ${h}:00`, ...[v, ...KINDS.map((k) => d[k].grid[h]), d.tracker.aim[h], d.simple.aim[h], ...KINDS.map((k) => d[k].stored[h])].map(whole)])));

const share = (x) => `${whole(100 * x.keptShare)}%`, net = (x) => `${x.netSaving > 0 ? 'gains' : 'loses'} ${money(Math.abs(x.netSaving))}`;
byId('gap-result').textContent = `The bill tracker keeps ${share(billTracker)} of the bill saving and the simple controller ${share(simpleController)}. After paying for the battery, the project ${net(perfectForesight)} a year with perfect foresight, ${net(billTracker)} with the bill tracker and ${net(simpleController)} with the simple controller.`;
chart(byId('bars'), savingBars)({ battery, perfectForesight, billTracker, simpleController });
byId('best-example').textContent = `Sized for perfect foresight, the example above gets ${batterySize(battery)}, or ${money(battery.installedCost)} installed. With perfect foresight that saves ${money(perfectForesight.billSaving)} a year on the bill and costs ${money(battery.yearlyCost)} a year, which leaves ${money(perfectForesight.netSaving)}.`;
