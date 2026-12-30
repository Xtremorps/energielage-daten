// Umwandlung der Energy-Charts-Antworten (Fraunhofer ISE) in power.json.
// Ohne Netzwerk, damit testbar.

import { addDays, berlinDate, mean, round, sum } from './lib/util.mjs';

export const EC_BASE = 'https://api.energy-charts.info';

/** Gruppen für den Strommix (Energy-Charts-Reihen -> App-Gruppe). Reihenfolge = Stapelreihenfolge. */
export const MIX_GROUPS = [
  { id: 'nuclear', name: 'Kernenergie', renewable: false, parts: ['nuclear'] },
  { id: 'lignite', name: 'Braunkohle', renewable: false, parts: ['fossil_brown_coal_lignite'] },
  { id: 'hard_coal', name: 'Steinkohle', renewable: false, parts: ['fossil_hard_coal'] },
  { id: 'gas', name: 'Erdgas', renewable: false, parts: ['fossil_gas', 'fossil_coal_derived_gas'] },
  { id: 'oil', name: 'Öl', renewable: false, parts: ['fossil_oil'] },
  { id: 'other', name: 'Sonstige', renewable: false, parts: ['others', 'waste'] },
  { id: 'storage', name: 'Pumpspeicher', renewable: false, parts: ['hydro_pumped_storage'] },
  { id: 'biomass', name: 'Biomasse', renewable: true, parts: ['biomass'] },
  { id: 'hydro', name: 'Wasserkraft', renewable: true, parts: ['hydro_run_of_river', 'hydro_water_reservoir', 'geothermal'] },
  { id: 'wind_offshore', name: 'Wind auf See', renewable: true, parts: ['wind_offshore'] },
  { id: 'wind_onshore', name: 'Wind an Land', renewable: true, parts: ['wind_onshore'] },
  { id: 'solar', name: 'Photovoltaik', renewable: true, parts: ['solar'] },
];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Energy-Charts v2 (data: [{timestamp, values}]) -> { t: unix[], values: {id: []}, license } */
export function parseV2(json) {
  if (!json || !Array.isArray(json.data) || !Array.isArray(json.series)) throw new Error(`Unerwartetes Format von ${json?.endpoint ?? 'Energy-Charts'}`);
  const ids = json.series.map((s) => s.id);
  const t = [];
  const values = Object.fromEntries(ids.map((id) => [id, []]));
  for (const row of json.data) {
    const ts = Date.parse(row.timestamp);
    if (!Number.isFinite(ts)) continue;
    t.push(Math.round(ts / 1000));
    for (const id of ids) values[id].push(num(row.values?.[id]));
  }
  return { t, values, license: json.license ?? 'CC BY 4.0, energy-charts.info', intervalMin: json.interval_minutes ?? null };
}

/** Werte je Stunde mitteln (Zeitstempel = Stundenbeginn). Für MW ergibt das zugleich MWh je Stunde. */
export function toHourly(t, arrays) {
  const hours = [];
  const index = new Map();
  t.forEach((ts, i) => {
    const h = ts - (ts % 3600);
    if (!index.has(h)) {
      index.set(h, hours.length);
      hours.push({ h, rows: [] });
    }
    hours[index.get(h)].rows.push(i);
  });
  const out = { t: hours.map((x) => x.h) };
  for (const [key, arr] of Object.entries(arrays)) {
    out[key] = hours.map(({ rows }) => mean(rows.map((i) => arr[i])));
  }
  return out;
}

/** Kennzahlen eines Tages für den Strompreis. */
function priceDay(date, t, v) {
  const idx = t.map((ts, i) => i).filter((i) => berlinDate(new Date(t[i] * 1000)) === date && v[i] !== null);
  if (!idx.length) return null;
  let min = idx[0];
  let max = idx[0];
  for (const i of idx) {
    if (v[i] < v[min]) min = i;
    if (v[i] > v[max]) max = i;
  }
  return {
    date,
    avg: round(mean(idx.map((i) => v[i])), 2),
    min: v[min],
    minAt: t[min],
    max: v[max],
    maxAt: t[max],
    negativeSlots: idx.filter((i) => v[i] < 0).length,
    slots: idx.length,
  };
}

export function assertPrices(v) {
  const bad = v.filter((x) => x !== null && (x < -500 || x > 5000));
  if (bad.length) throw new Error(`Unplausible Strompreise: ${bad.slice(0, 3).join(', ')} €/MWh`);
}

const PRICE_VIA_EC = 'Bundesnetzagentur | SMARD.de (Day-Ahead-Preise via Energy-Charts)';

/** Wertet Preise aus. Wirft, wenn für heute keine vorliegen. */
export function buildPrice(price, now = new Date()) {
  const today = berlinDate(now);
  const p = parseV2(price);
  const pv = p.values.day_ahead_price ?? [];
  if (!p.t.length || !pv.some((x) => x !== null)) throw new Error('Keine Strompreise erhalten.');
  assertPrices(pv);
  const days = [...new Set(p.t.map((ts) => berlinDate(new Date(ts * 1000))))];
  const priceDays = days.map((d) => priceDay(d, p.t, pv)).filter(Boolean);
  if (!priceDays.some((d) => d.date === today)) throw new Error(`Kein Strompreis für heute (${today}).`);
  return {
    unit: '€/MWh',
    intervalMin: p.intervalMin ?? 15,
    t: p.t,
    v: pv.map((x) => round(x, 2)),
    days: priceDays,
    hasTomorrow: priceDays.some((d) => d.date > today && d.slots >= 90),
    license: p.license,
  };
}

/** Ohne diese Reihen wäre der Strommix verfälscht (fehlende Werte zählten als 0). */
const REQUIRED = ['load', 'wind_onshore', 'wind_offshore', 'solar'];

/** Schneidet auf den letzten vollständigen Zeitpunkt zu und behält diesen Tag und den Vortag. */
export function trimToComplete({ t, values, ...rest }) {
  const last = t.findLastIndex((_, i) => REQUIRED.every((id) => values[id]?.[i] != null));
  if (last < 0) throw new Error('Keine vollständigen Stromerzeugungsdaten erhalten.');
  const firstDay = addDays(berlinDate(new Date(t[last] * 1000)), -1);
  const first = t.findIndex((ts) => berlinDate(new Date(ts * 1000)) >= firstDay);
  const cut = (a) => a.slice(first, last + 1);
  return { ...rest, t: cut(t), values: Object.fromEntries(Object.entries(values).map(([id, a]) => [id, cut(a)])) };
}

/** Wertet den Strommix aus (15 Min. -> Gruppen). */
export function buildMix(publicPower, now = new Date()) {
  const nowS = Math.floor(now.getTime() / 1000);
  const pp = trimToComplete(parseV2(publicPower));
  const groupVals = {};
  for (const g of MIX_GROUPS) {
    const present = g.parts.filter((id) => pp.values[id]);
    if (!present.length) continue;
    groupVals[g.id] = pp.t.map((_, i) => {
      const parts = present.map((id) => pp.values[id][i]);
      return parts.every((x) => x === null) ? null : sum(parts);
    });
  }
  const load = pp.values.load;
  const lastIdx = load.length - 1;
  const badLoad = load.filter((x) => x !== null && (x < 15_000 || x > 120_000));
  if (badLoad.length) throw new Error(`Unplausible Last: ${badLoad[0]} MW`);

  // SMARD liefert Residuallast und EE-Anteil nicht mit: dann selbst berechnen
  const renIds = MIX_GROUPS.filter((g) => g.renewable).flatMap((g) => g.parts).filter((id) => pp.values[id]);
  const derive = (fn) => pp.t.map((_, i) => (REQUIRED.every((id) => pp.values[id][i] !== null) ? fn(i) : null));
  const extra = {
    load,
    residualLoad: pp.values.residual_load ?? derive((i) => load[i] - pp.values.wind_onshore[i] - pp.values.wind_offshore[i] - pp.values.solar[i]),
    netImport: pp.values.cross_border_electricity_trading ?? [],
    pumping: pp.values.hydro_pumped_storage_consumption ?? [],
    renShare: pp.values.renewable_share_of_load ?? derive((i) => (sum(renIds.map((id) => pp.values[id][i])) / load[i]) * 100),
  };
  const hourly = toHourly(pp.t, { ...groupVals, ...extra });
  const lastHour = hourly.load.findLastIndex((x) => x !== null);
  const cut = (arr) => arr.slice(0, lastHour + 1).map((x) => round(x, 0));

  const groups = MIX_GROUPS.filter((g) => groupVals[g.id]);
  // Energie je Tag (GWh) aus 15-Minuten-Werten
  const step = (pp.intervalMin ?? 15) / 60;
  const energyFor = (date) => {
    const idx = pp.t.map((_, i) => i).filter((i) => berlinDate(new Date(pp.t[i] * 1000)) === date && load[i] !== null);
    if (!idx.length) return null;
    const byGroup = Object.fromEntries(
      groups.map((g) => [g.id, round(sum(idx.map((i) => groupVals[g.id][i])) * step / 1000, 1)]),
    );
    const total = sum(Object.values(byGroup));
    const ren = sum(groups.filter((g) => g.renewable).map((g) => byGroup[g.id]));
    const loadGWh = sum(idx.map((i) => load[i])) * step / 1000;
    return {
      date,
      hours: round(idx.length * step, 2),
      byGroupGWh: byGroup,
      generationGWh: round(total, 1),
      loadGWh: round(loadGWh, 1),
      renewableGWh: round(ren, 1),
      renewableShareOfGenerationPct: round((ren / total) * 100, 1),
      renewableShareOfLoadPct: round((ren / loadGWh) * 100, 1),
      netImportGWh: idx.every((i) => extra.netImport[i] == null) ? null : round(sum(idx.map((i) => extra.netImport[i])) * step / 1000, 1),
    };
  };
  const mixDays = [...new Set(pp.t.map((ts) => berlinDate(new Date(ts * 1000))))].map(energyFor).filter(Boolean);

  const latest = {
    t: pp.t[lastIdx],
    byGroupMW: Object.fromEntries(groups.map((g) => [g.id, round(groupVals[g.id][lastIdx], 0)])),
    loadMW: round(load[lastIdx], 0),
    residualLoadMW: round(extra.residualLoad[lastIdx], 0),
    netImportMW: round(extra.netImport[lastIdx], 0),
    renewableShareOfLoadPct: round(extra.renShare[lastIdx], 1),
  };

  return {
    license: pp.license,
    mix: {
      groups: groups.map(({ id, name, renewable }) => ({ id, name, renewable })),
      hourly: {
        t: hourly.t.slice(0, lastHour + 1),
        ...Object.fromEntries(groups.map((g) => [g.id, cut(hourly[g.id])])),
        load: cut(hourly.load),
        residualLoad: cut(hourly.residualLoad),
        netImport: cut(hourly.netImport),
        pumping: cut(hourly.pumping),
        renShare: hourly.renShare.slice(0, lastHour + 1).map((x) => round(x, 1)),
      },
      latest,
      days: mixDays,
      ageMinutes: Math.round((nowS - pp.t[lastIdx]) / 60),
    },
  };
}

/** Baut power.json. price und publicPower sind Pflicht, der Rest ist optional (null bei Ausfall). */
export function buildPowerFile({ price, publicPower, now = new Date(), ...optional }) {
  const { mix, license } = buildMix(publicPower, now);
  return assemblePowerFile({
    price: buildPrice(price, now),
    mix,
    sources: [{ name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://energy-charts.info', license }, { name: PRICE_VIA_EC }],
    now,
    ...optional,
  });
}

/** Setzt fertig ausgewerteten Preis und Strommix mit den optionalen Teilen zusammen. */
export function assemblePowerFile({ price, mix, sources, cbpf = null, signal = null, co2 = null, now = new Date() }) {
  // --- Grenzüberschreitende Flüsse
  let flows = null;
  if (cbpf) {
    try {
      const f = parseV2(cbpf);
      const sumIdx = f.values.sum ?? [];
      const last = sumIdx.findLastIndex((x) => x !== null);
      if (last >= 0) {
        const from = Math.max(0, last - Math.round((24 * 60) / (f.intervalMin ?? 15)) + 1);
        const range = [...Array(last - from + 1)].map((_, k) => from + k);
        const h = toHourly(f.t.slice(0, last + 1), { net: sumIdx.slice(0, last + 1) });
        const stepH = (f.intervalMin ?? 15) / 60;
        flows = {
          unit: 'GW',
          sign: 'positiv = Import, negativ = Export',
          t: h.t,
          net: h.net.map((x) => round(x, 2)),
          last24h: {
            from: f.t[from],
            to: f.t[last],
            countries: Object.keys(f.values)
              .filter((id) => id !== 'sum')
              .map((id) => {
                const vals = range.map((i) => f.values[id][i]);
                return {
                  id,
                  avgGW: round(mean(vals), 2),
                  importGWh: round(sum(vals.filter((x) => x > 0)) * stepH, 1),
                  exportGWh: round(-sum(vals.filter((x) => x < 0)) * stepH, 1),
                };
              })
              .sort((a, b) => (b.avgGW ?? 0) - (a.avgGW ?? 0)),
          },
          license: f.license,
        };
      }
    } catch (err) {
      console.warn(`Flüsse übersprungen: ${err.message}`);
    }
  }

  // --- Ampel / EE-Anteil (heute inkl. Prognose)
  let sig = null;
  if (signal) {
    try {
      const s = parseV2(signal);
      sig = { t: s.t, share: (s.values.share ?? []).map((x) => round(x, 1)), signal: s.values.signal ?? [], license: s.license };
    } catch (err) {
      console.warn(`Ampel übersprungen: ${err.message}`);
    }
  }

  // --- CO2-Intensität (Energy-Charts v1: unix_seconds, co2eq, co2eq_forecast)
  let co2Out = null;
  if (co2 && Array.isArray(co2.unix_seconds) && Array.isArray(co2.co2eq)) {
    const h = toHourly(co2.unix_seconds, { actual: co2.co2eq.map(num), forecast: (co2.co2eq_forecast ?? []).map(num) });
    const bad = h.actual.filter((x) => x !== null && (x < 0 || x > 1500));
    if (!bad.length) {
      co2Out = { unit: 'g CO₂-Äq./kWh', t: h.t, actual: h.actual.map((x) => round(x, 0)), forecast: h.forecast.map((x) => round(x, 0)) };
    }
  }

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    sources: sources.map((q) => ({ url: 'https://www.smard.de', license: price.license, ...q })),
    price,
    mix,
    flows,
    signal: sig,
    co2: co2Out,
  };
}
