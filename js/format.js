// Numbers as the page shows them.
const minus = (text) => text.replace('-', '−');

export function money(x) {
  const r = Math.round(x);
  return `${r < 0 ? '−' : ''}$${Math.abs(r).toLocaleString('en-US')}`;
}
export const whole = (x) => minus((Math.round(x) || 0).toLocaleString('en-US'));
export function percent(x, digits = 0) {
  const text = (100 * x).toFixed(digits);
  return `${Number(text) === 0 ? (0).toFixed(digits) : minus(text)}%`;
}
/** A price of energy: the number alone for an axis, and with its unit. */
export const rate = (x) => minus(x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 }));
export const perKwh = (x, digits = 3) => `${minus(x.toFixed(digits))} $/kWh`;
export const batterySize = ({ kw, kwh }) => `${whole(kw)} kW / ${whole(kwh)} kWh`;
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** An input's value with its unit. */
export function inputValue(unit, v) {
  if (unit === 'share') return percent(v, Math.abs(100 * v - Math.round(100 * v)) > 1e-9 ? 1 : 0);
  if (unit === 'hour') return `${v}:00`;
  if (unit.startsWith('$')) return `$${v.toLocaleString('en-US', { maximumFractionDigits: 4 })}${unit.slice(1)}`;
  return `${v.toLocaleString('en-US')}${unit === 'number' || unit === '' ? '' : ` ${unit}`}`;
}
