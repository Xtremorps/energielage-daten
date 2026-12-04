// Langfristige Stromdaten (Tagesmittel Preis, EE-Anteil, installierte Leistung). Ohne Netzwerk, testbar.

import { mean, round } from './lib/util.mjs';
import { assertPrices, parseV2 } from './power.mjs';

const berlinDay = (ts) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(ts * 1000));

/** Tagesmittel aus einer Reihe mit Zeitstempeln. */
export function dailyAverages(t, v, digits = 2) {
  const byDay = new Map();
  t.forEach((ts, i) => {
    if (v[i] === null || v[i] === undefined) return;
    const d = berlinDay(ts);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(v[i]);
  });
  return [...byDay.entries()].map(([date, vals]) => ({ date, avg: round(mean(vals), digits), min: Math.min(...vals), max: Math.max(...vals), n: vals.length }));
}

const INSTALLED = [
  ['solar_ac', 'Photovoltaik'],
  ['wind_onshore', 'Wind an Land'],
  ['wind_offshore', 'Wind auf See'],
  ['biomass', 'Biomasse'],
  ['hydro', 'Wasserkraft'],
  ['battery_storage_power', 'Batteriespeicher'],
  ['fossil_gas', 'Erdgas'],
  ['fossil_hard_coal', 'Steinkohle'],
  ['fossil_brown_coal_lignite', 'Braunkohle'],
  ['nuclear', 'Kernenergie'],
];

export function buildPowerHistoryFile({ price, renShare, installed, now = new Date() }) {
  const p = parseV2(price);
  const pv = p.values.day_ahead_price ?? [];
  assertPrices(pv);
  const days = dailyAverages(p.t, pv).filter((d) => d.n >= 20); // nur (fast) vollständige Tage
  if (days.length < 30) throw new Error('Zu wenige Tagespreise für den Verlauf.');

  let ren = null;
  if (renShare) {
    const r = parseV2(renShare);
    const id = Object.keys(r.values)[0];
    ren = r.t
      .map((ts, i) => ({ date: berlinDay(ts), pct: round(r.values[id][i], 1) }))
      .filter((x) => x.pct !== null && x.pct >= 0 && x.pct <= 100);
  }

  let inst = null;
  if (installed) {
    const ip = parseV2(installed);
    // Zeitstempel benennt das Jahr, der Wert gilt zum Jahresende (laufendes Jahr = aktueller Stand)
    const years = ip.t.map((ts) => Number(berlinDay(ts).slice(0, 4)));
    const thisYear = now.getUTCFullYear();
    const keep = years
      .map((y, i) => i)
      .filter((i) => years[i] >= 2010 && years[i] <= thisYear && INSTALLED.some(([id]) => ip.values[id]?.[i] != null));
    inst = {
      unit: 'GW',
      years: keep.map((i) => years[i]),
      series: INSTALLED.filter(([id]) => ip.values[id]).map(([id, name]) => ({
        id,
        name,
        values: keep.map((i) => round(ip.values[id][i], 2)),
      })),
      license: ip.license,
    };
  }

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    sources: [{ name: 'Energy-Charts (Fraunhofer ISE); Preise: Bundesnetzagentur | SMARD.de', url: 'https://energy-charts.info', license: p.license }],
    priceDaily: { unit: '€/MWh', days: days.map(({ date, avg, min, max }) => ({ date, avg, min, max })) },
    renewableShareDaily: ren,
    installed: inst,
  };
}
