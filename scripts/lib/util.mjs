export const round = (n, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

export const sum = (arr) => arr.reduce((a, b) => a + (b ?? 0), 0);

export function mean(arr) {
  const v = arr.filter((x) => x !== null && x !== undefined && Number.isFinite(x));
  return v.length ? sum(v) / v.length : null;
}

/** Datum minus n Tage als YYYY-MM-DD (UTC). */
export function daysAgo(n, now = new Date()) {
  return new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
}

/** Kalendertag in deutscher Zeit (Europe/Berlin) als YYYY-MM-DD. */
export function berlinDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(date);
}

export function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
