import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildGasStorageFile, toGasDay } from './gas-storage.mjs';

// Aufbau wie in der GIE-API-Dokumentation (Werte als Text).
const item = (date, full, extra = {}) => ({
  name: 'Germany',
  code: 'DE',
  gasDayStart: date,
  gasInStorage: String((full / 100) * 250),
  workingGasVolume: '250.0000',
  injection: '120.50',
  withdrawal: '900.25',
  trend: '-0.31',
  full: String(full),
  status: 'C',
  ...extra,
});

const now = new Date('2026-12-04T12:00:00Z');

test('wandelt AGSI-Einträge in Zahlen um', () => {
  const d = toGasDay(item('2026-12-02', 71.234));
  assert.equal(d.date, '2026-12-02');
  assert.equal(d.fullPct, 71.23);
  assert.equal(d.workingGasTWh, 250);
  assert.equal(d.trendPct, -0.31);
});

test('verwirft Tage ohne Daten', () => {
  assert.equal(toGasDay(item('2026-12-02', 70, { status: 'N' })), null);
  assert.equal(toGasDay(item('2026-12-02', 70, { full: '-' })), null);
});

test('baut Datei, sortiert und entfernt Duplikate', () => {
  const f = buildGasStorageFile({
    germanyItems: [item('2026-12-03', 70), item('2026-12-01', 72), item('2026-12-03', 69.9)],
    euItems: [item('2026-12-03', 75, { code: 'eu' })],
    now,
  });
  assert.equal(f.schemaVersion, 1);
  assert.equal(f.gasDay, '2026-12-03');
  assert.deepEqual(f.germany.history.map((d) => d.date), ['2026-12-01', '2026-12-03']);
  assert.equal(f.germany.latest.fullPct, 69.9);
  assert.equal(f.eu.latest.fullPct, 75);
});

test('lehnt unplausible Werte ab', () => {
  assert.throws(() => buildGasStorageFile({ germanyItems: [item('2026-12-03', 180)], euItems: [], now }), /Unplausible/);
});

test('lehnt veraltete Daten ab', () => {
  assert.throws(() => buildGasStorageFile({ germanyItems: [item('2026-10-01', 70)], euItems: [], now }), /veraltet/);
});

test('lehnt leere Antwort ab', () => {
  assert.throws(() => buildGasStorageFile({ germanyItems: [], euItems: [], now }), /Keine gültigen/);
});
