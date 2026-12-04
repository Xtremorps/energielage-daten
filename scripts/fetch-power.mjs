#!/usr/bin/env node
// Holt Strompreis, Strommix, Flüsse, Ampel und CO2 von Energy-Charts und schreibt power.json.
// Aufruf: node scripts/fetch-power.mjs [Ausgabeordner]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { getJson } from './lib/http.mjs';
import { addDays, berlinDate } from './lib/util.mjs';
import { EC_BASE, buildPowerFile } from './power.mjs';

const outDir = process.argv[2] ?? 'public-data/v1';
const today = berlinDate();
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);
const ec = (p) => `${EC_BASE}${p}`;

async function optional(label, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`::warning::${label} nicht verfügbar: ${err.message}`);
    return null;
  }
}

// Preis inkl. morgen (falls schon veröffentlicht, sonst nur bis heute)
let price;
try {
  price = await getJson(ec(`/v2/price?bzn=DE-LU&start=${yesterday}&end=${tomorrow}`));
} catch (err) {
  if (err.status !== 404) throw err;
  price = await getJson(ec(`/v2/price?bzn=DE-LU&start=${yesterday}&end=${today}`));
}
const publicPower = await getJson(ec(`/v2/public_power?country=de&start=${yesterday}&end=${today}`));
const cbpf = await optional('Grenzflüsse', () => getJson(ec(`/v2/cbpf?country=de&start=${yesterday}&end=${today}`)));
const signal = await optional('Ampel', () => getJson(ec('/v2/signal?country=de')));
const co2 = await optional('CO2', () => getJson(ec(`/co2eq?country=de&start=${yesterday}&end=${tomorrow}`)));

const file = buildPowerFile({ price, publicPower, cbpf, signal, co2 });
await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'power.json');
await writeFile(target, JSON.stringify(file) + '\n');
const td = file.price.days.find((d) => d.date === today);
console.log(
  `OK: ${target} · Preis heute Ø ${td.avg} €/MWh · morgen ${file.price.hasTomorrow ? 'ja' : 'noch nicht'} · ` +
    `EE-Anteil jetzt ${file.mix.latest.renewableShareOfLoadPct} % · Flüsse ${file.flows ? 'ja' : 'nein'} · CO2 ${file.co2 ? 'ja' : 'nein'}`,
);
