// A 365-day year in hourly steps that starts on a Monday, as 2018 does (the weather year behind the ComStock data).

export const HOURS = 8760;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const MONTH = new Uint8Array(HOURS); // 0 to 11
export const DAY = new Uint16Array(HOURS); // 0 to 364
export const HOUR = new Uint8Array(HOURS); // 0 to 23, the hour that starts then
export const DAY_OFF = new Uint8Array(HOURS); // 1 on weekends and holidays

// Six US holidays on their 2018 dates: New Year's Day, Memorial Day, 4 July, Labor Day, Thanksgiving and Christmas Day.
export const HOLIDAYS = [0, 147, 184, 245, 325, 358];

for (let m = 0, d = 0; m < 12; m++) {
  for (let k = 0; k < DAYS_IN_MONTH[m]; k++, d++) {
    for (let h = 0; h < 24; h++) {
      const t = d * 24 + h;
      MONTH[t] = m;
      DAY[t] = d;
      HOUR[t] = h;
      DAY_OFF[t] = d % 7 >= 5 || HOLIDAYS.includes(d) ? 1 : 0;
    }
  }
}

// "Tue 17 Jul"
export function dayLabel(d) {
  const m = MONTH[d * 24];
  let first = 0;
  for (let k = 0; k < m; k++) first += DAYS_IN_MONTH[k];
  return `${WEEKDAYS[d % 7]} ${d - first + 1} ${MONTHS[m]}`;
}
