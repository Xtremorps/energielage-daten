// Ersatzquelle SMARD.de (Bundesnetzagentur), falls Energy-Charts ausfällt.
// Liefert dieselbe Form wie Energy-Charts v2, damit die Auswertung identisch bleibt.
import { getJson } from './lib/http.mjs';

const BASE = 'https://www.smard.de/app/chart_data';
const LICENSE = 'CC BY 4.0 (creativecommons.org/licenses/by/4.0) from Bundesnetzagentur | SMARD.de';

/** SMARD-Filter -> Reihe wie bei Energy-Charts. 1227 enthält auch Abfall. */
export const MIX_FILTERS = {
  410: 'load',
  1223: 'fossil_brown_coal_lignite',
  1225: 'wind_offshore',
  1226: 'hydro_run_of_river',
  1227: 'others',
  1228: 'geothermal', // Sonstige Erneuerbare
  4066: 'biomass',
  4067: 'wind_onshore',
  4068: 'solar',
  4069: 'fossil_hard_coal',
  4070: 'hydro_pumped_storage',
  4071: 'fossil_gas',
  4387: 'hydro_pumped_storage_consumption',
};

/** { reihe: [[ms, wert], ...] } -> Form wie Energy-Charts v2 */
export function toV2(seriesById, endpoint) {
  const rows = new Map();
  for (const [id, series] of Object.entries(seriesById)) {
    for (const [ms, v] of series) {
      if (v === null) continue;
      if (!rows.has(ms)) rows.set(ms, {});
      rows.get(ms)[id] = v;
    }
  }
  return {
    endpoint,
    license: LICENSE,
    interval_minutes: 15,
    series: Object.keys(seriesById).map((id) => ({ id })),
    data: [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([ms, values]) => ({ timestamp: new Date(ms).toISOString(), values })),
  };
}

/** Viertelstundenwerte ab `fromMs` (SMARD liefert Wochendateien). */
async function loadSeries(filter, region, fromMs) {
  const opts = { timeoutMs: 20_000, attempts: 3 };
  const { timestamps } = await getJson(`${BASE}/${filter}/${region}/index_quarterhour.json`, opts);
  const weeks = timestamps.filter((t, i) => (timestamps[i + 1] ?? Infinity) > fromMs);
  const parts = await Promise.all(weeks.map((t) => getJson(`${BASE}/${filter}/${region}/${filter}_${region}_quarterhour_${t}.json`, opts)));
  return parts.flatMap((p) => p.series).filter(([ms]) => ms >= fromMs);
}

export async function smardPrice(fromMs) {
  return toV2({ day_ahead_price: await loadSeries(4169, 'DE-LU', fromMs) }, 'SMARD Preis');
}

/** SMARD nennt MWh je Viertelstunde; umgerechnet in MW. Pumpstromverbrauch negativ wie bei Energy-Charts. */
export const toMW = (id, mwh) => (mwh === null ? null : mwh * (id === 'hydro_pumped_storage_consumption' ? -4 : 4));

export async function smardPower(fromMs) {
  const entries = await Promise.all(
    Object.entries(MIX_FILTERS).map(async ([filter, id]) => [id, (await loadSeries(filter, 'DE', fromMs)).map(([ms, v]) => [ms, toMW(id, v)])]),
  );
  return toV2(Object.fromEntries(entries), 'SMARD Erzeugung');
}
