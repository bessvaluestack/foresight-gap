// The inputs of one case. Building and tariff types load presets; every other control overrides one value.
import { FIELDS, readPath } from '../engine/case.js';
import { byId, html } from './draw.js';
import { inputValue } from './format.js';

const SLIDERS = { 'building.peakKw': [50, 2000, 25], 'building.spikeShare': [0, 80, 1], 'building.spikeDays': [0, 100, 5], 'building.openHours': [1, 24, 1], 'building.baseShare': [5, 95, 1], 'solar.shareOfUse': [0, 80, 5], 'tariff.demandCharge': [0, 60, 1] };
const MORE = {
  Building: ['building.openHour', 'building.weekendShare', 'building.coolingShare', 'building.noise'],
  Tariff: ['tariff.supplyPrice', 'tariff.supplySwing', 'tariff.deliveryPeakPrice', 'tariff.deliveryOffPeakPrice', 'tariff.peakFrom', 'tariff.peakTo', 'tariff.summerRatio', 'tariff.exportShare'],
  Battery: ['battery.costPerKw', 'battery.costPerKwh', 'battery.fixedCost', 'battery.lifeYears', 'battery.discountRate', 'battery.upkeepShare', 'battery.roundTripEfficiency'],
};
const field = new Map(FIELDS.map((f) => [f.path, f]));
const times = (path) => (field.get(path).unit === 'share' ? 100 : 1); // shares are shown as percentages
const shown = (path, v) => Number((v * times(path)).toPrecision(12));

/** Builds the form. `onChange(file)` gets the whole case file after every change. */
export function makeControls({ market, start, onChange }) {
  let file = start;
  const inputs = new Map(), set = (path, value) => {
    const [group, key] = path.split('.');
    file = { ...file, [group]: { ...file[group], [key]: value } };
    onChange(file);
  };
  const choose = (kind, label, table) => {
    const select = html('select', { change: () => { file = { ...file, [kind]: { type: select.value } }; onChange(file); } }, Object.entries(table).map(([id, x]) => html('option', { value: id }, x.label)));
    inputs.set(`${kind}.type`, { show: (v) => { select.value = v; } });
    return html('label', { class: 'field' }, html('span', {}, label), select);
  };
  const slider = (path) => {
    const f = field.get(path), [min, max, step] = SLIDERS[path], output = html('output'), input = html('input', { type: 'range', min, max, step, title: f.note, input: () => set(path, Number(input.value) / times(path)) });
    inputs.set(path, { show: (v) => { if (Number(input.value) !== shown(path, v)) input.value = shown(path, v); output.value = inputValue(f.unit, v); input.setAttribute('aria-valuetext', output.value); } });
    return html('label', { class: 'field' }, html('span', {}, f.label, output), input);
  };
  const number = (path) => {
    const f = field.get(path), k = times(path), input = html('input', { type: 'number', min: shown(path, f.min), max: shown(path, f.max), step: 'any', title: f.note, input: () => { if (Number.isFinite(input.valueAsNumber)) set(path, Number((input.valueAsNumber / k).toPrecision(12))); } });
    inputs.set(path, { show: (v) => { if (document.activeElement !== input && input.valueAsNumber !== shown(path, v)) input.value = shown(path, v); } });
    return html('label', { class: 'field' }, html('span', {}, f.label), html('small', {}, f.unit === 'share' ? '%' : f.unit === 'hour' ? `hour, ${f.min} to ${f.max}` : f.unit), input);
  };

  // Battery size: optimal for one of the three ways to run it, or given by the reader.
  const kw = html('input', { type: 'number', min: 1, max: 20000, step: 'any', 'aria-label': 'Battery power, kW' }), kwh = html('input', { type: 'number', min: 1, max: 200000, step: 'any', 'aria-label': 'Battery energy, kWh' });
  const pair = html('div', { class: 'size', hidden: true }, html('label', { class: 'field' }, 'kW', kw), html('label', { class: 'field' }, 'kWh', kwh));
  const fixed = html('select', { change: () => { pair.hidden = fixed.value !== 'own'; sized(); } }, html('option', { value: 'best' }, 'Optimal for perfect foresight'), html('option', { value: 'best-for-tracker' }, 'Optimal for the bill tracker'), html('option', { value: 'best-for-simple' }, 'Optimal for the simple controller'), html('option', { value: 'own' }, 'Custom'));
  const sized = () => { if (fixed.value !== 'own') set('battery.size', fixed.value); else if (kw.valueAsNumber >= 1 && kwh.valueAsNumber >= 1) set('battery.size', { kw: kw.valueAsNumber, kwh: kwh.valueAsNumber }); };
  kw.addEventListener('input', sized);
  kwh.addEventListener('input', sized);

  const random = () => 1 + Math.floor(Math.random() * 999999);
  byId('controls').replaceChildren(
    choose('building', 'Building', market.buildings), slider('building.peakKw'), slider('building.spikeShare'), slider('building.spikeDays'), slider('building.openHours'), slider('building.baseShare'), slider('solar.shareOfUse'),
    choose('tariff', 'Tariff', market.tariffs), slider('tariff.demandCharge'),
    html('div', { class: 'buttons' }, html('button', { type: 'button', title: 'New random spikes, weather, noise and prices for the same settings', click: () => { file = { ...file, building: { ...file.building, seed: random() }, solar: { ...file.solar, seed: random() }, tariff: { ...file.tariff, supplySeed: random() } }; onChange(file); } }, 'Another random year'),
      html('button', { type: 'button', click: () => { file = start; onChange(file); } }, 'Reset')));
  byId('more').append(html('div', { class: 'groups' }, Object.entries(MORE).map(([name, paths]) => html('fieldset', {}, html('legend', {}, name),
      html('div', { class: 'two' }, name === 'Battery' && html('label', { class: 'field' }, html('span', {}, 'Battery size'), html('small', {}, 'kW and kWh'), fixed), name === 'Battery' && pair, paths.map(number))))));
  byId('controls').addEventListener('submit', (e) => e.preventDefault());

  return {
    /** Show a resolved case. */
    show(next, resolved) {
      file = next;
      for (const [path, control] of inputs) control.show(readPath(resolved, path));
      const { size } = resolved.battery;
      if (size) { fixed.value = typeof size === 'string' ? size : 'own'; pair.hidden = fixed.value !== 'own'; }
    },
    suggestSize(size) { if (fixed.value !== 'own' && size.kw) { kw.value = Math.round(size.kw); kwh.value = Math.round(size.kwh); } },
  };
}
