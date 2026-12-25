// What a kWh and a monthly peak cost, hour by hour: a supply price that moves like an hourly power market, and
// delivery rates that change with the season and the time of day. All of it is generated, none of it is quoted.

import { DAY, DAY_OFF, HOUR, HOURS, MONTH } from './calendar.js';
import { randomFrom } from './random.js';

const SUMMER = [5, 6, 7, 8]; // June to September, the usual summer months of a delivery tariff
export const isSummer = (month) => SUMMER.includes(month);
export const isPeakHour = (t, tariff) => !DAY_OFF[t] && HOUR[t] >= tariff.peakFrom && HOUR[t] < tariff.peakTo;

const bump = (x, middle, width) => Math.exp(-(((x - middle) / width) ** 2));

/**
 * A year of hourly supply prices with a mean of 1. `swing` stretches every movement: 0 is a fixed price.
 * The price is high in midwinter and midsummer, low at night and high in the early evening. Whole days drift up
 * and down together, and on about one day in thirty a few evening hours are several times dearer.
 */
export function supplyShape(swing, seed) {
  const rand = randomFrom(seed), raw = new Float64Array(HOURS);
  let drift = 0, spike = 0, from = 0, long = 0, sum = 0;
  for (let t = 0; t < HOURS; t++) {
    const h = HOUR[t], d = DAY[t];
    if (h === 0) {
      drift = 0.75 * drift + 0.35 * (rand() + rand() - 1);
      const roll = rand(), high = rand();
      from = 15 + Math.floor(4 * rand());
      long = 2 + Math.floor(3 * rand());
      spike = roll < 1 / 30 ? 0.8 + 0.8 * high : 0;
    }
    const season = 0.35 * bump(Math.min(d, 365 - d + 15), 15, 45) + 0.25 * bump(d, 205, 40);
    const clock = -0.28 * Math.cos((2 * Math.PI * (h - 4)) / 24) + 0.2 * bump(h, 18, 2.5) - (DAY_OFF[t] ? 0.1 : 0);
    raw[t] = Math.exp(swing * (season + clock + drift + 0.12 * (rand() - 0.5) + (h >= from && h < from + long ? spike : 0)));
    sum += raw[t];
  }
  return raw.map((x) => (x * HOURS) / sum);
}

let last = { key: null, rates: null };

/**
 * The tariff written out: `price` for each hour's import and `credit` for its solar export ($/kWh), split into
 * `supply` and `delivery`, and each month's `demand` charge ($/kW). Exports earn a share of that hour's supply
 * price, so they never earn more than an import costs. Summer raises the delivery rates and the demand charge
 * and the other months lower them, so that the average over twelve months is the rate in the tariff.
 */
export function ratesOf(tariff) {
  const key = JSON.stringify(tariff);
  if (last.key === key) return last.rates;
  const other = 12 / (12 - SUMMER.length + SUMMER.length * tariff.summerRatio), season = Float64Array.from({ length: 12 }, (_, m) => (isSummer(m) ? other * tariff.summerRatio : other));
  const supply = supplyShape(tariff.supplySwing, tariff.supplySeed).map((x) => x * tariff.supplyPrice);
  const delivery = Float64Array.from({ length: HOURS }, (_, t) => season[MONTH[t]] * (isPeakHour(t, tariff) ? tariff.deliveryPeakPrice : tariff.deliveryOffPeakPrice));
  const rates = { supply, delivery, price: supply.map((x, t) => x + delivery[t]), credit: supply.map((x) => x * tariff.exportShare), demand: season.map((x) => x * tariff.demandCharge) };
  last = { key, rates };
  return rates;
}
