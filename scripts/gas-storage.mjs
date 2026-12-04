// Umwandlung und Prüfung der GIE-AGSI+-Daten. Ohne Netzwerk, damit testbar.

export const AGSI_BASE = 'https://agsi.gie.eu/api';
export const HISTORY_DAYS = 750; // reicht für den Vorjahresvergleich im Diagramm

const num = (v) => {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Ein AGSI-Datensatz -> kompaktes Format der App. Gibt null zurück, wenn unbrauchbar. */
export function toGasDay(item) {
  const fullPct = num(item.full);
  const storageTWh = num(item.gasInStorage);
  const workingGasTWh = num(item.workingGasVolume);
  if (!item.gasDayStart || fullPct === null || storageTWh === null || workingGasTWh === null) return null;
  if (item.status === 'N') return null;
  return {
    date: String(item.gasDayStart).slice(0, 10),
    fullPct: round(fullPct, 2),
    storageTWh: round(storageTWh, 2),
    workingGasTWh: round(workingGasTWh, 2),
    injectionGWh: round(num(item.injection) ?? 0, 1),
    withdrawalGWh: round(num(item.withdrawal) ?? 0, 1),
    trendPct: num(item.trend) === null ? null : round(num(item.trend), 2),
    status: item.status ?? '',
  };
}

const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** Plausibilitätsprüfung eines Gastags. Wirft bei falschen Werten. */
export function assertPlausible(day, label) {
  const problems = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date)) problems.push(`Datum ${day.date}`);
  if (day.fullPct < 0 || day.fullPct > 105) problems.push(`Füllstand ${day.fullPct} %`);
  if (day.storageTWh < 0 || day.storageTWh > 1500) problems.push(`Speicher ${day.storageTWh} TWh`);
  if (day.workingGasTWh <= 0 || day.workingGasTWh > 1500) problems.push(`Kapazität ${day.workingGasTWh} TWh`);
  if (problems.length) throw new Error(`Unplausible Daten (${label}): ${problems.join(', ')}`);
}

/** Baut die Datei gas-storage.json aus den AGSI-Antworten für DE und EU. */
export function buildGasStorageFile({ germanyItems, euItems, now = new Date() }) {
  const history = germanyItems
    .map(toGasDay)
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Doppelte Tage entfernen (letzter gewinnt)
  const byDate = new Map(history.map((d) => [d.date, d]));
  const unique = [...byDate.values()].slice(-HISTORY_DAYS);
  if (unique.length === 0) throw new Error('Keine gültigen Gasspeicherdaten für Deutschland erhalten.');
  unique.forEach((d) => assertPlausible(d, `DE ${d.date}`));

  const latest = unique[unique.length - 1];
  const age = (now - new Date(latest.date)) / 86_400_000;
  if (age > 10) throw new Error(`Daten sind veraltet: letzter Gastag ${latest.date}.`);

  const euDays = (euItems ?? []).map(toGasDay).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  const euLatest = euDays.at(-1) ?? null;
  if (euLatest) assertPlausible(euLatest, `EU ${euLatest.date}`);

  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    source: { name: 'GIE AGSI+', url: 'https://agsi.gie.eu', attribution: 'GIE AGSI+' },
    gasDay: latest.date,
    germany: { latest, history: unique },
    eu: euLatest ? { latest: euLatest } : null,
  };
}

/** Datum minus n Tage als YYYY-MM-DD. */
export function daysAgo(n, now = new Date()) {
  return new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
}
