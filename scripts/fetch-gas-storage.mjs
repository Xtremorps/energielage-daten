#!/usr/bin/env node
// Holt die Gasspeicherdaten von GIE AGSI+ und schreibt public-data/v1/gas-storage.json.
// Der API-Schlüssel kommt nur aus der Umgebungsvariable AGSI_API_KEY (GitHub Secret).
//
// Aufruf: AGSI_API_KEY=... node scripts/fetch-gas-storage.mjs [Ausgabeordner]

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AGSI_BASE, HISTORY_DAYS, buildGasStorageFile, daysAgo } from './gas-storage.mjs';

const key = process.env.AGSI_API_KEY?.trim();
if (!key) {
  console.error('AGSI_API_KEY fehlt. Bitte als GitHub Secret eintragen (siehe docs/agsi-schluessel.md im Repo energielage-daten).');
  process.exit(2);
}

const outDir = process.argv[2] ?? 'public-data/v1';
const PAGE_SIZE = 300; // Maximum laut GIE-API-Dokumentation

async function getJson(params, attempt = 1) {
  const url = `${AGSI_BASE}?${new URLSearchParams(params)}`;
  const res = await fetch(url, {
    headers: { 'x-key': key, Accept: 'application/json', 'User-Agent': 'energielage-data-job' },
    signal: AbortSignal.timeout(30_000),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((r) => setTimeout(r, attempt * 5_000));
    return getJson(params, attempt + 1);
  }
  if (!res.ok) throw new Error(`AGSI antwortet mit HTTP ${res.status} für ${params.country ?? params.type}`);
  return res.json();
}

/** Alle Seiten eines Abrufs holen (AGSI liefert höchstens 300 Einträge je Seite). */
async function getAll(params) {
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const json = await getJson({ ...params, size: String(PAGE_SIZE), page: String(page) });
    items.push(...(json.data ?? []));
    if (!json.last_page || page >= Number(json.last_page)) break;
  }
  return items;
}

const from = daysAgo(HISTORY_DAYS + 5);
const to = daysAgo(0);

const germanyItems = await getAll({ country: 'DE', from, to });
const euItems = await getJson({ type: 'EU', from: daysAgo(10), to, size: '30' }).then((j) => j.data ?? []);

const file = buildGasStorageFile({ germanyItems, euItems });

await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'gas-storage.json');
await writeFile(target, JSON.stringify(file) + '\n');
console.log(
  `OK: ${target} · Gastag ${file.gasDay} · DE ${file.germany.latest.fullPct} % · ${file.germany.history.length} Tage`,
);
