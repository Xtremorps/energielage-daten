import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildGasSupplyFile, computeRange, mergeConsumption, parseConsumptionXml, seasonComparison } from './gas-supply.mjs';
import { addDays } from './lib/util.mjs';

// Aufbau laut THE-Handbuch (XML-Export, Werte in kWh)
const row = (date, slpKWh, rlmKWh, status = 'final') => `
  <AggregatedConsumptionData>
    <Gasday>${date}</Gasday>
    <HGasSLPsyn>${slpKWh * 0.7}</HGasSLPsyn><HGasSLPana>${slpKWh * 0.2}</HGasSLPana>
    <LGasSLPsyn>${slpKWh * 0.07}</LGasSLPsyn><LGasSLPana>${slpKWh * 0.03}</LGasSLPana>
    <HGasRLMmT>${rlmKWh * 0.9}</HGasRLMmT><LGasRLMmT>${rlmKWh * 0.05}</LGasRLMmT>
    <HGasRLMoT>${rlmKWh * 0.04}</HGasRLMoT><LGasRLMoT>${rlmKWh * 0.01}</LGasRLMoT>
    <Status>${status}</Status><Unit>kWh</Unit>
  </AggregatedConsumptionData>`;
const xml = (rows) => `<?xml version="1.0" encoding="utf-8"?><AggregatedConsumptionData xmlns:xsi="x">${rows.join('')}</AggregatedConsumptionData>`;

test('liest THE-XML und rechnet kWh in GWh um', () => {
  const rows = parseConsumptionXml(xml([row('2026-12-02', 1_800_000_000, 2_200_000_000)]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, '2026-12-02');
  assert.equal(rows[0].slpGWh, 1800);
  assert.equal(rows[0].rlmGWh, 2200);
  assert.equal(rows[0].totalGWh, 4000);
});

test('überspringt unvollständige Tage', () => {
  const s = xml([row('2026-12-03', 1e9, 2e9)]).replace(/<HGasRLMmT>[^<]*<\/HGasRLMmT>/, '<HGasRLMmT></HGasRLMmT>');
  assert.equal(parseConsumptionXml(s).length, 0);
  assert.equal(parseConsumptionXml(xml([row('2026-12-04', 1e9, 0, 'preliminary')])).length, 0);
});

test('führt Verlauf zusammen, neue Werte gewinnen', () => {
  const m = mergeConsumption(
    [{ date: '2026-12-01', slpGWh: 1, rlmGWh: 1, totalGWh: 1 }, { date: '2026-12-02', slpGWh: 1, rlmGWh: 1, totalGWh: 2 }],
    [{ date: '2026-12-02', totalGWh: 5 }, { date: '2026-12-03', totalGWh: 3 }],
  );
  assert.deepEqual(m.map((r) => r.totalGWh), [1, 5, 3]);
});

const storage = (storageTWh = 160, withdrawal = 1500, injection = 0) => ({
  gasDay: '2026-12-03',
  germany: {
    latest: { date: '2026-12-03', storageTWh, fullPct: 64, withdrawalGWh: withdrawal, injectionGWh: injection },
    history: Array.from({ length: 10 }, (_, k) => ({ date: addDays('2026-11-24', k), withdrawalGWh: withdrawal, injectionGWh: injection })),
  },
});
const days = (n, total, end = '2026-12-02') =>
  Array.from({ length: n }, (_, k) => ({ date: addDays(end, k - n + 1), slpGWh: total / 2, rlmGWh: total / 2, totalGWh: total }));

test('Reichweite: Szenarien rechnen nachvollziehbar', () => {
  const cons = [...days(60, 5000, '2026-02-15'), ...days(30, 4000)];
  const r = computeRange({ storage: storage(160, 1500), consumption: cons, productionGWhPerDay: 100 });
  const by = Object.fromEntries(r.scenarios.map((s) => [s.id, s]));
  assert.equal(by.current.days, Math.round(160_000 / 1500)); // 107
  assert.equal(by.noImports.dailyDrawGWh, 3900);
  assert.equal(by.noImports.days, Math.round(160_000 / 3900)); // 41
  assert.equal(r.basis.coldConsumptionGWh, 5000);
  assert.equal(by.coldNoImports.days, Math.round(160_000 / 4900));
  assert.equal(by.cold.dailyDrawGWh, 2500); // 1500 + (5000 - 4000)
  assert.equal(by.current.until, addDays('2026-12-03', 106));
  // Reihenfolge: schlimmster Fall reicht am kürzesten
  assert.ok(by.coldNoImports.days < by.noImports.days && by.noImports.days < by.current.days);
});

test('Reichweite: bei Einspeicherung keine Tageszahl', () => {
  const r = computeRange({ storage: storage(200, 100, 900), consumption: days(30, 2000), productionGWhPerDay: 100 });
  assert.equal(r.scenarios[0].days, null);
  assert.equal(r.scenarios[0].until, null);
});

test('Vergleich mit Vorjahr seit 1. Oktober', () => {
  const rows = [...days(80, 3000, '2025-12-10'), ...days(63, 2700, '2026-12-02')];
  const s = seasonComparison(rows);
  assert.equal(s.from, '2026-10-01');
  assert.equal(s.changePct, -10);
});

test('baut gas-supply.json und prüft Plausibilität', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const f = buildGasSupplyFile({ storage: storage(), consumption: days(30, 4000), now });
  assert.equal(f.schemaVersion, 1);
  assert.equal(f.range.scenarios.length, 4);
  assert.throws(() => buildGasSupplyFile({ storage: storage(), consumption: days(30, 99999), now }), /Unplausibler/);
  assert.throws(() => buildGasSupplyFile({ storage: storage(), consumption: days(30, 4000, '2026-10-01'), now }), /veraltet/);
});
