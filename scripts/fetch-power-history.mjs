#!/usr/bin/env node
// Holt den langfristigen Verlauf (einmal täglich) und schreibt power-history.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { getJson } from './lib/http.mjs';
import { addDays, berlinDate } from './lib/util.mjs';
import { EC_BASE } from './power.mjs';
import { buildPowerHistoryFile } from './power-history.mjs';

const outDir = process.argv[2] ?? 'public-data/v1';
const today = berlinDate();
const optional = (p) => getJson(p).catch((err) => (console.warn(`::warning::${err.message}`), null));

let price;
try {
  price = await getJson(`${EC_BASE}/v2/price?bzn=DE-LU&start=${addDays(today, -400)}&end=${today}`, { timeoutMs: 90_000, attempts: 3 });
} catch (err) {
  // Der Verlauf ändert sich nur um einen Tag je Lauf: kurze Ausfälle sind unkritisch, lange sollen auffallen.
  const previous = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8').catch(() => 'null')) : null;
  const ageDays = previous ? (Date.now() - Date.parse(previous.generatedAt)) / 86_400_000 : Infinity;
  if (!(ageDays < 7)) throw err;
  console.warn(`::warning::Verlauf nicht aktualisiert, letzter Stand bleibt (${ageDays.toFixed(1)} Tage alt): ${err.message}`);
  process.exit(0);
}
const renShare = await optional(`${EC_BASE}/v2/ren_share_daily_avg?country=de&year=-1`);
const installed = await optional(`${EC_BASE}/v2/installed_power?country=de&time_step=yearly`);

const file = buildPowerHistoryFile({ price, renShare, installed });
await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'power-history.json');
await writeFile(target, JSON.stringify(file) + '\n');
console.log(`OK: ${target} · ${file.priceDaily.days.length} Tagespreise · EE ${file.renewableShareDaily?.length ?? 0} Tage`);
