#!/usr/bin/env node
// Holt Strompreis, Strommix, Flüsse, Ampel und CO2 und schreibt power.json.
// Hauptquelle Energy-Charts, Ersatz SMARD.de.
// Aufruf: node scripts/fetch-power.mjs [Ausgabeordner] [zuletzt veröffentlichte power.json]

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { getJson } from './lib/http.mjs';
import { addDays, berlinDate } from './lib/util.mjs';
import { EC_BASE, assemblePowerFile, buildMix, buildPrice } from './power.mjs';
import { smardPower, smardPrice } from './smard.mjs';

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

// Energy-Charts war schon tagelang nicht erreichbar: kurz probieren, dann SMARD, dann letzter Stand.
const quick = { timeoutMs: 25_000, attempts: 2 };
const now = new Date();
const previous = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8').catch(() => 'null')) : null;

// --- Preis (Pflicht), inkl. morgen, falls schon veröffentlicht
async function ecPrice() {
  const get = (end) => getJson(ec(`/v2/price?bzn=DE-LU&start=${yesterday}&end=${end}`), quick);
  return get(tomorrow).catch((err) => {
    if (err.status !== 404) throw err;
    return get(today);
  });
}
const startOf = (day) => Date.parse(`${day}T00:00:00Z`) - 2 * 3_600_000; // spätestens Mitternacht in Berlin

let priceSource = 'Bundesnetzagentur | SMARD.de (Day-Ahead-Preise via Energy-Charts)';
let price = await optional('Preis von Energy-Charts', async () => buildPrice(await ecPrice(), now));
if (!price) {
  priceSource = 'Bundesnetzagentur | SMARD.de (Day-Ahead-Preise)';
  price = await optional('Preis von SMARD', async () => {
    const raw = await smardPrice(startOf(yesterday));
    raw.data = raw.data.filter((r) => berlinDate(new Date(r.timestamp)) >= yesterday);
    return buildPrice(raw, now);
  });
}
if (!price && previous?.price?.days?.some((d) => d.date === today)) {
  console.warn('::warning::Preis aus dem letzten veröffentlichten Stand übernommen.');
  priceSource = previous.sources.find((s) => s.name.includes('Day-Ahead'))?.name ?? priceSource;
  price = previous.price;
}
if (!price) throw new Error(`Kein Strompreis für heute (${today}) aus allen Quellen.`);

// --- Strommix: der neueste vollständige Stand gewinnt
const EC_SOURCE = { name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://energy-charts.info' };
const SMARD_SOURCE = { name: 'Bundesnetzagentur | SMARD.de (Strommix)', url: 'https://www.smard.de' };
const candidates = [];
const add = (built, source) => built && candidates.push({ mix: built.mix, source: { ...source, license: built.license } });
add(
  await optional('Strommix von Energy-Charts', async () =>
    buildMix(await getJson(ec(`/v2/public_power?country=de&start=${yesterday}&end=${today}`), quick), now),
  ),
  EC_SOURCE,
);
if (!candidates.length || candidates[0].mix.ageMinutes > 6 * 60) {
  add(await optional('Strommix von SMARD', async () => buildMix(await smardPower(startOf(addDays(today, -7))), now)), SMARD_SOURCE);
  const old = previous?.mix;
  if (old && ['wind_onshore', 'wind_offshore', 'solar'].every((id) => old.latest.byGroupMW[id] != null)) {
    candidates.push({
      mix: { ...old, ageMinutes: Math.round((now.getTime() / 1000 - old.latest.t) / 60) },
      source: previous.sources.find((s) => !s.name.includes('Day-Ahead')) ?? EC_SOURCE,
    });
  }
}
if (!candidates.length) throw new Error('Kein vollständiger Strommix aus allen Quellen.');
const { mix, source: mixSource } = candidates.reduce((a, b) => (b.mix.latest.t > a.mix.latest.t ? b : a));
if (mix.ageMinutes > 6 * 60) console.warn(`::warning::Strommix ist ${Math.round(mix.ageMinutes / 60)} Stunden alt (keine Quelle liefert neuere vollständige Daten).`);

// --- Optional, nur bei Energy-Charts verfügbar
const [cbpf, signal, co2] = await Promise.all([
  optional('Grenzflüsse', () => getJson(ec(`/v2/cbpf?country=de&start=${yesterday}&end=${today}`), quick)),
  optional('Ampel', () => getJson(ec('/v2/signal?country=de'), quick)),
  optional('CO2', () => getJson(ec(`/co2eq?country=de&start=${yesterday}&end=${tomorrow}`), quick)),
]);

const file = assemblePowerFile({ price, mix, sources: [mixSource, { name: priceSource }], cbpf, signal, co2, now });
await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'power.json');
await writeFile(target, JSON.stringify(file) + '\n');
const td = file.price.days.find((d) => d.date === today);
console.log(
  `OK: ${target} · Preis heute Ø ${td.avg} €/MWh · morgen ${file.price.hasTomorrow ? 'ja' : 'noch nicht'} · ` +
    `Strommix: ${mixSource.name}, Stand ${new Date(mix.latest.t * 1000).toISOString()}, EE-Anteil ${mix.latest.renewableShareOfLoadPct} % · Flüsse ${file.flows ? 'ja' : 'nein'} · CO2 ${file.co2 ? 'ja' : 'nein'}`,
);
