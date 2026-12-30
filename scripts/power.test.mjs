import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildMix, buildPowerFile, parseV2, toHourly } from './power.mjs';
import { buildPowerHistoryFile, dailyAverages } from './power-history.mjs';
import { toMW, toV2 } from './smard.mjs';

// Echte Antworten von api.energy-charts.info (abgerufen am 04.12.2026)
const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const now = new Date('2026-12-04T11:40:00Z');

test('liest Energy-Charts v2', () => {
  const p = parseV2(fx('ec_price'));
  assert.equal(p.t.length, 192);
  assert.equal(p.values.day_ahead_price[0], 246.84);
  assert.match(p.license, /SMARD/);
});

test('mittelt je Stunde', () => {
  const h = toHourly([0, 900, 1800, 2700, 3600], { a: [1, 2, 3, null, 10] });
  assert.deepEqual(h.t, [0, 3600]);
  assert.deepEqual(h.a, [2, 10]);
});

test('baut power.json aus echten Antworten', () => {
  const f = buildPowerFile({
    price: fx('ec_price'),
    publicPower: fx('ec_public_power'),
    cbpf: fx('ec_cbpf'),
    signal: fx('ec_signal'),
    co2: fx('ec_v1_co2'),
    now,
  });
  assert.equal(f.schemaVersion, 1);
  assert.equal(f.price.days.length, 2);
  const today = f.price.days.find((d) => d.date === '2026-12-04');
  assert.equal(today.slots, 96);
  assert.ok(today.min <= today.avg && today.avg <= today.max);
  assert.equal(f.price.hasTomorrow, false);

  assert.equal(f.mix.hourly.t.length, 24);
  assert.equal(f.mix.hourly.load.length, 24);
  assert.ok(f.mix.groups.some((g) => g.id === 'wind_onshore'));
  assert.ok(!f.mix.groups.some((g) => g.id === 'nuclear'));
  const day = f.mix.days[0];
  assert.equal(day.date, '2026-12-03');
  assert.equal(day.hours, 24);
  assert.ok(day.renewableShareOfLoadPct > 5 && day.renewableShareOfLoadPct < 100);
  assert.ok(day.loadGWh > 800 && day.loadGWh < 2000, `Last ${day.loadGWh}`);

  assert.equal(f.flows.net.length, 24);
  assert.equal(f.flows.last24h.countries.length, 11);
  assert.ok(f.signal.share.length > 0);
  assert.ok(f.co2.actual.some((x) => x !== null));
});

test('ohne optionale Quellen trotzdem gültig', () => {
  const f = buildPowerFile({ price: fx('ec_price'), publicPower: fx('ec_public_power'), now });
  assert.equal(f.flows, null);
  assert.equal(f.co2, null);
});

test('lehnt unplausible Preise ab', () => {
  const price = fx('ec_price');
  price.data[5].values.day_ahead_price = 99999;
  assert.throws(() => buildPowerFile({ price, publicPower: fx('ec_public_power'), now }), /Unplausible Strompreise/);
});

test('verlangt Preise für heute', () => {
  assert.throws(
    () => buildPowerFile({ price: fx('ec_price'), publicPower: fx('ec_public_power'), now: new Date('2026-12-07T10:00:00Z') }),
    /Kein Strompreis für heute/,
  );
});

test('Tagesmittel nach deutscher Zeit', () => {
  // 23:00 UTC am 3.12. ist 00:00 am 4.12. in Berlin
  const d = dailyAverages([1796338800 - 3600, 1796338800], [10, 20]);
  assert.equal(d.length, 2);
});

test('baut power-history.json', () => {
  const price = fx('ec_price');
  // 40 Tage künstlich verlängern
  const base = price.data;
  price.data = [];
  for (let k = 0; k < 40; k++) {
    for (const row of base.slice(0, 96)) {
      const ts = new Date(Date.parse(row.timestamp) - k * 86_400_000).toISOString();
      price.data.push({ timestamp: ts, values: row.values });
    }
  }
  price.data.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const f = buildPowerHistoryFile({ price, renShare: null, installed: fx('ec_installed'), now });
  assert.ok(f.priceDaily.days.length >= 39);
  assert.equal(f.installed.years.at(-1), 2026);
  assert.ok(f.installed.series.find((s) => s.id === 'solar_ac').values.at(-1) > 50);
});

test('schneidet Strommix ohne Wind/Solar ab, statt Lücken als 0 zu zählen', () => {
  const pp = fx('ec_public_power');
  for (const row of pp.data.slice(48)) row.values.solar = null;
  const { mix } = buildMix(pp, now);
  assert.equal(mix.latest.t, Math.round(Date.parse(pp.data[47].timestamp) / 1000));
  assert.equal(mix.days.at(-1).hours, 12);
  for (const row of pp.data) row.values.wind_onshore = null;
  assert.throws(() => buildMix(pp, now), /vollständigen/);
});

test('SMARD-Daten ergeben denselben Strommix wie Energy-Charts', () => {
  const ec = fx('ec_public_power');
  const ids = ['load', 'wind_onshore', 'wind_offshore', 'solar', 'biomass', 'fossil_gas', 'hydro_pumped_storage_consumption'];
  const series = Object.fromEntries(
    ids.map((id) => [id, ec.data.map((r) => [Date.parse(r.timestamp), toMW(id, Math.abs(r.values[id]) / 4)])]),
  );
  const { mix } = buildMix(toV2(series, 'SMARD'), now);
  const ref = buildMix(ec, now).mix;
  assert.equal(mix.latest.byGroupMW.wind_onshore, ref.latest.byGroupMW.wind_onshore);
  assert.equal(mix.latest.residualLoadMW, ref.latest.residualLoadMW);
  assert.deepEqual(mix.hourly.pumping, ref.hourly.pumping);
  assert.equal(mix.days[0].loadGWh, ref.days[0].loadGWh);
  assert.equal(mix.days[0].netImportGWh, null);
  assert.ok(mix.latest.renewableShareOfLoadPct > 0);
});
