#!/usr/bin/env node
// Holt den Gasverbrauch von Trading Hub Europe (ohne Schlüssel) und berechnet die Reichweite.
// Aufruf: node scripts/fetch-gas-supply.mjs <gas-storage.json> [bisherige gas-supply.json] [Ausgabeordner]
// Ist eine bisherige Datei vorhanden, werden nur die letzten 45 Tage neu geholt (schont die THE-Schnittstelle).

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { getText } from './lib/http.mjs';
import { berlinDate, addDays } from './lib/util.mjs';
import { THE_BASE, buildGasSupplyFile, mergeConsumption, parseConsumptionXml } from './gas-supply.mjs';

const [storagePath, previousPath, outDir = 'public-data/v1'] = process.argv.slice(2);
if (!storagePath) {
  console.error('Pfad zu gas-storage.json fehlt.');
  process.exit(2);
}
const storage = JSON.parse(await readFile(storagePath, 'utf8'));
let previous = [];
if (previousPath) {
  try {
    previous = JSON.parse(await readFile(previousPath, 'utf8')).consumption ?? [];
  } catch {
    previous = [];
  }
}

const today = berlinDate();
const start = previous.length >= 700 ? addDays(today, -45) : addDays(today, -3 * 365 - 40);
const xml = await getText(`${THE_BASE}/AggregatedConsumptionData?startDate=${start}&endDate=${today}`, {
  headers: { Accept: 'application/xml' },
  timeoutMs: 90_000,
});
const fresh = parseConsumptionXml(xml);
if (!fresh.length) throw new Error('THE lieferte keine vollständigen Verbrauchstage.');
const consumption = mergeConsumption(previous, fresh);

const file = buildGasSupplyFile({ storage, consumption });
await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'gas-supply.json');
await writeFile(target, JSON.stringify(file) + '\n');
const r = file.range.scenarios.map((s) => `${s.id}=${s.days ?? '–'}`).join(' ');
console.log(`OK: ${target} · ${consumption.length} Tage · letzter ${consumption.at(-1).date} · Reichweite ${r}`);
