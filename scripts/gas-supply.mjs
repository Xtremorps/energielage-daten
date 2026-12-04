// Gasverbrauch (Trading Hub Europe) und Reichweiten-Schätzung der Gasspeicher.
// Ohne Netzwerk, damit testbar.

import { addDays, mean, round, sum } from './lib/util.mjs';

export const THE_BASE = 'https://api.tradinghub.eu/api/dataexport/xmlexport';

/**
 * Inlandsförderung: 4,25 Mrd. m³ im Jahr 2025 (BVEG-Jahresbericht 2025, 12.05.2026),
 * umgerechnet mit rund 9,8 kWh/m³ (L-Gas) = ca. 41 TWh/Jahr = ca. 112 GWh/Tag.
 */
export const DOMESTIC_PRODUCTION_GWH_PER_DAY = 112;
export const DOMESTIC_PRODUCTION_SOURCE = 'BVEG-Jahresbericht 2025 (4,25 Mrd. m³ ≈ 41 TWh/Jahr)';

const FIELDS = {
  slp: ['HGasSLPsyn', 'HGasSLPana', 'LGasSLPsyn', 'LGasSLPana'],
  rlm: ['HGasRLMmT', 'LGasRLMmT', 'HGasRLMoT', 'LGasRLMoT'],
};

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return m ? m[1].trim() : null;
};

/** THE-XML "AggregatedConsumptionData" -> [{date, slpGWh, rlmGWh, totalGWh, status}] (nur vollständige Tage). */
export function parseConsumptionXml(xml) {
  const rows = [];
  for (const m of xml.matchAll(/<AggregatedConsumptionData>([\s\S]*?)<\/AggregatedConsumptionData>/g)) {
    const block = m[1];
    if (block.includes('<AggregatedConsumptionData>')) continue;
    const date = tag(block, 'Gasday')?.slice(0, 10);
    const unit = tag(block, 'Unit') ?? 'kWh';
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const factor = unit.toLowerCase() === 'kwh' ? 1e-6 : unit.toLowerCase() === 'mwh' ? 1e-3 : null;
    if (factor === null) throw new Error(`Unbekannte Einheit ${unit}`);
    const get = (names) => {
      const vals = names.map((n) => tag(block, n));
      if (vals.some((v) => v === null || v === '' || !Number.isFinite(Number(v)))) return null;
      return sum(vals.map(Number)) * factor;
    };
    const slp = get(FIELDS.slp);
    const rlm = get(FIELDS.rlm);
    // Laufender Gastag: RLM-Werte fehlen oder sind 0 -> Tag ist noch unvollständig
    if (slp === null || rlm === null || slp <= 0 || rlm <= 0) continue;
    rows.push({ date, slpGWh: round(slp, 1), rlmGWh: round(rlm, 1), totalGWh: round(slp + rlm, 1), status: tag(block, 'Status') ?? '' });
  }
  return rows;
}

/** Bisherige und neue Tage zusammenführen (neu gewinnt), sortiert, auf maxDays begrenzt. */
export function mergeConsumption(previous, fresh, maxDays = 1200) {
  const map = new Map((previous ?? []).filter((r) => r.rlmGWh > 0 && r.slpGWh > 0).map((r) => [r.date, r]));
  for (const r of fresh) map.set(r.date, r);
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-maxDays);
}

export function assertConsumption(rows) {
  for (const r of rows) {
    if (r.totalGWh < 300 || r.totalGWh > 8000) throw new Error(`Unplausibler Gasverbrauch ${r.totalGWh} GWh am ${r.date}`);
  }
}

/** Verbrauch seit 1. Oktober (Gaswirtschaftsjahr) im Vergleich zum Vorjahreszeitraum. */
export function seasonComparison(rows) {
  if (!rows.length) return null;
  const last = rows.at(-1).date;
  const y = Number(last.slice(0, 4));
  const start = last.slice(5) >= '10-01' ? `${y}-10-01` : `${y - 1}-10-01`;
  const prevStart = `${Number(start.slice(0, 4)) - 1}-10-01`;
  const prevEnd = `${Number(last.slice(0, 4)) - 1}${last.slice(4)}`;
  const cur = rows.filter((r) => r.date >= start && r.date <= last);
  const prev = rows.filter((r) => r.date >= prevStart && r.date <= prevEnd);
  if (cur.length < 7 || prev.length < cur.length - 3) return null;
  const a = sum(cur.map((r) => r.totalGWh));
  const b = sum(prev.map((r) => r.totalGWh));
  return { from: start, to: last, days: cur.length, thisTWh: round(a / 1000, 1), lastYearTWh: round(b / 1000, 1), changePct: round((a / b - 1) * 100, 1) };
}

/**
 * Reichweite der Gasspeicher in Tagen für mehrere Szenarien.
 * storage: Datei gas-storage.json, consumption: Tage aus parseConsumptionXml.
 */
export function computeRange({ storage, consumption, productionGWhPerDay = DOMESTIC_PRODUCTION_GWH_PER_DAY }) {
  const latest = storage.germany.latest;
  const stockGWh = latest.storageTWh * 1000;
  const hist = storage.germany.history.slice(-7);
  const netWithdrawal = mean(hist.map((d) => d.withdrawalGWh - d.injectionGWh));

  const recent = consumption.slice(-7);
  if (recent.length < 5) throw new Error('Zu wenige aktuelle Verbrauchsdaten.');
  const consumption7 = mean(recent.map((r) => r.totalGWh));
  const lastDate = consumption.at(-1).date;
  const window = consumption.filter((r) => r.date > addDays(lastDate, -3 * 365));
  const top = [...window].sort((a, b) => b.totalGWh - a.totalGWh).slice(0, 30);
  const coldConsumption = mean(top.map((r) => r.totalGWh));
  const netImports = consumption7 - productionGWhPerDay - netWithdrawal;

  const scenario = (id, title, draw, explanation) => {
    const valid = draw !== null && draw > 1;
    const days = valid ? stockGWh / draw : null;
    return {
      id,
      title,
      dailyDrawGWh: round(draw, 0),
      days: days === null ? null : round(days, 0),
      until: days === null ? null : addDays(storage.gasDay, Math.floor(days)),
      explanation,
    };
  };

  const fmt = (x) => Math.round(x).toLocaleString('de-DE');
  return {
    basis: {
      gasDay: storage.gasDay,
      stockTWh: round(latest.storageTWh, 1),
      fullPct: latest.fullPct,
      netWithdrawal7dGWh: round(netWithdrawal, 0),
      consumption7dGWh: round(consumption7, 0),
      consumptionFrom: recent[0].date,
      consumptionTo: recent.at(-1).date,
      coldConsumptionGWh: round(coldConsumption, 0),
      coldPeriodDays: top.map((r) => r.date).sort(),
      productionGWh: productionGWhPerDay,
      productionSource: DOMESTIC_PRODUCTION_SOURCE,
      netImports7dGWh: round(netImports, 0),
    },
    scenarios: [
      scenario(
        'current',
        'Weiter wie bisher',
        netWithdrawal,
        `Speicher werden so stark entleert wie im Schnitt der letzten 7 Tage (${fmt(netWithdrawal)} GWh/Tag netto). Importe und Förderung laufen weiter.`,
      ),
      scenario(
        'cold',
        'Kältewelle, Importe wie bisher',
        netWithdrawal + Math.max(0, coldConsumption - consumption7),
        `Verbrauch wie an den 30 kältesten bzw. verbrauchsstärksten Tagen der letzten 3 Jahre (${fmt(coldConsumption)} GWh/Tag). Der Mehrverbrauch kommt komplett aus den Speichern.`,
      ),
      scenario(
        'noImports',
        'Ohne Importe',
        consumption7 - productionGWhPerDay,
        `Kein Gas mehr aus dem Ausland, keine Exporte. Der aktuelle Verbrauch (${fmt(consumption7)} GWh/Tag) wird nur aus Speichern und deutscher Förderung (${fmt(productionGWhPerDay)} GWh/Tag) gedeckt.`,
      ),
      scenario(
        'coldNoImports',
        'Kältewelle ohne Importe',
        coldConsumption - productionGWhPerDay,
        `Schlimmster Fall: kein Import und Verbrauch wie an den 30 verbrauchsstärksten Tagen der letzten 3 Jahre (${fmt(coldConsumption)} GWh/Tag).`,
      ),
    ],
    caveats: [
      'Grobe Modellrechnung, keine Prognose. Rechnung: Gas im Speicher geteilt durch die tägliche Entnahme.',
      'Speicher lassen sich nicht bis 0 % leeren: Je leerer sie sind, desto weniger Gas können sie pro Tag abgeben.',
      'Nicht berücksichtigt: Gas in den Leitungen, Sparmaßnahmen, Abschaltungen nach Notfallplan, Wetter in der Zukunft.',
      'Verbrauch = Ausspeisung an Endkunden im Marktgebiet (Haushalte, Gewerbe, Industrie, Kraftwerke) laut Trading Hub Europe.',
    ],
  };
}

/** Baut gas-supply.json. */
export function buildGasSupplyFile({ storage, consumption, now = new Date() }) {
  if (!consumption.length) throw new Error('Keine Verbrauchsdaten.');
  assertConsumption(consumption);
  const age = (now - new Date(consumption.at(-1).date)) / 86_400_000;
  if (age > 10) throw new Error(`Verbrauchsdaten veraltet: ${consumption.at(-1).date}`);
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    sources: [
      { name: 'Trading Hub Europe (aggregierte Verbrauchsdaten)', url: 'https://www.tradinghub.eu' },
      { name: 'GIE AGSI+', url: 'https://agsi.gie.eu' },
      { name: 'BVEG (Inlandsförderung)', url: 'https://www.bveg.de' },
    ],
    consumption: consumption.map(({ date, slpGWh, rlmGWh, totalGWh }) => ({ date, slpGWh, rlmGWh, totalGWh })),
    season: seasonComparison(consumption),
    range: computeRange({ storage, consumption }),
  };
}
