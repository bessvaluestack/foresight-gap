// Synthetic hourly profiles: a commercial building's load and one kW of rooftop solar.
// The same settings and seed always give the same year.

import { HOURS, MONTH, DAY, HOUR, DAY_OFF } from './calendar.js';
import { randomFrom } from './random.js';

// The share of full activity in each hour of a day: open hours with softened edges.
function openProfile(openHour, openHours) {
  const flat = Array.from({ length: 24 }, (_, h) => ((h - openHour + 24) % 24 < openHours ? 1 : 0));
  return flat.map((x, h) => 0.7 * x + 0.15 * flat[(h + 23) % 24] + 0.15 * flat[(h + 1) % 24]);
}

/**
 * A year of hourly load, in kW.
 *   peakKw        the year's highest hour
 *   baseShare     load when closed, as a share of the load when open (without cooling and spikes)
 *   openHour      hour of day the building opens; openHours: how long it stays open
 *   weekendShare  weekend and holiday activity against a weekday
 *   coolingShare  share of the open load that follows summer heat
 *   spikeShare    height of short equipment spikes, against the open load
 *   spikeDays     share of open days with such a spike (one or two hours, at a random time)
 *   noise         hour-to-hour randomness
 *   seed          picks the random year
 */
export function buildLoad(p) {
  const rand = randomFrom(p.seed);
  const open = openProfile(p.openHour, p.openHours);

  // Summer heat: a season from late April to mid October with slow day-to-day swings.
  const heat = new Float64Array(365);
  for (let d = 0, swing = 0; d < 365; d++) {
    swing = 0.7 * swing + 0.6 * (rand() - 0.5) * 2;
    heat[d] = d > 110 && d < 288 ? Math.max(0, Math.sin((Math.PI * (d - 110)) / 178) * (1 + 0.45 * swing)) : 0;
  }

  const spikes = new Float64Array(HOURS);
  for (let d = 0; d < 365; d++) {
    const roll = rand(), when = rand(), long = rand(), high = rand();
    if (roll >= p.spikeDays * (DAY_OFF[d * 24] ? p.weekendShare : 1)) continue;
    const start = Math.floor(p.openHour + when * Math.max(1, p.openHours - 1));
    for (let k = 0; k < (long < 0.5 ? 1 : 2); k++) spikes[(d * 24 + start + k) % HOURS] += p.spikeShare * (0.6 + 0.4 * high);
  }

  const kw = new Float64Array(HOURS);
  let wander = 0, top = 0;
  for (let t = 0; t < HOURS; t++) {
    wander = 0.8 * wander + 0.6 * (rand() - 0.5) * 2;
    const active = open[HOUR[t]] * (DAY_OFF[t] ? p.weekendShare : 1);
    const warm = heat[DAY[t]] * (0.3 + 0.7 * Math.max(0, Math.sin((Math.PI * (HOUR[t] - 8)) / 13)));
    const level = p.baseShare + (1 - p.baseShare) * active * (1 - p.coolingShare + 1.3 * p.coolingShare * warm) + spikes[t];
    kw[t] = Math.max(0.01, level * (1 + p.noise * wander));
    top = Math.max(top, kw[t]);
  }
  return kw.map((x) => (x / top) * p.peakKw);
}

/** A year of hourly output for 1 kW of solar: clear-sky geometry with random cloud, scaled to the yearly yield. */
export function buildSolar({ yieldKwhPerKw, latitude, tilt, seed }) {
  const rand = randomFrom(seed), rad = Math.PI / 180;
  const lat = latitude * rad, slope = tilt * rad;
  const sky = new Float64Array(365);
  for (let d = 0, k = 0.7; d < 365; d++) {
    k = Math.min(1, Math.max(0.12, 0.4 * k + 0.6 * (0.15 + 0.95 * rand())));
    sky[d] = k;
  }
  const raw = new Float64Array(HOURS);
  let sum = 0;
  for (let t = 0; t < HOURS; t++) {
    const decl = 23.45 * rad * Math.sin((2 * Math.PI * (DAY[t] - 80)) / 365);
    const angle = ((HOUR[t] + 0.5 - 12) * Math.PI) / 12;
    const up = Math.sin(decl) * Math.sin(lat) + Math.cos(decl) * Math.cos(lat) * Math.cos(angle);
    const onPanel = Math.sin(decl) * Math.sin(lat - slope) + Math.cos(decl) * Math.cos(lat - slope) * Math.cos(angle);
    raw[t] = up > 0.02 ? Math.max(0, onPanel) * sky[DAY[t]] : 0;
    sum += raw[t];
  }
  return raw.map((x) => Math.min(1, (x / sum) * yieldKwhPerKw));
}

/**
 * What matters about a load for a battery.
 *   peakLasts  kWh a battery must hold for each kW it cuts, to take 15% off a month's peak
 *              (the month's worst day, averaged over the twelve months). In hours.
 */
export function describeLoad(net) {
  let sum = 0, peak = 0;
  const monthPeak = new Float64Array(12);
  for (let t = 0; t < HOURS; t++) {
    sum += net[t];
    peak = Math.max(peak, net[t]);
    monthPeak[MONTH[t]] = Math.max(monthPeak[MONTH[t]], net[t]);
  }
  const worst = new Float64Array(12);
  for (let d = 0; d < 365; d++) {
    const m = MONTH[d * 24];
    let over = 0;
    for (let h = 0; h < 24; h++) over += Math.max(0, net[d * 24 + h] - 0.85 * monthPeak[m]);
    worst[m] = Math.max(worst[m], over);
  }
  let lasts = 0;
  for (let m = 0; m < 12; m++) lasts += worst[m] / (0.15 * monthPeak[m]) / 12;
  return { annualKwh: sum, peakKw: peak, loadFactor: sum / HOURS / peak, peakLasts: lasts };
}
