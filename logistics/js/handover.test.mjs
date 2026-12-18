// node --test logistics/js/handover.test.mjs — the same cases as app/src/test/.../HandoverTest.kt
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from './handover.js';

const vectors = JSON.parse(readFileSync(new URL('../test-vectors/handover.json', import.meta.url), 'utf8'));
const c = (v) => Math.round(v * 100);

test('shared vectors (same file as the Kotlin test)', () => {
  assert.ok(vectors.cases.length >= 8);
  for (const k of vectors.cases) {
    const r = H.compute(k.days, k.settings, k.handovers.map(H.fromRow));
    const e = k.expect;
    assert.deepEqual(r.dueDays.map((x) => [x.date, c(x.amount)]), e.dueDays.map((x) => [x.date, c(x.amount)]), k.name);
    for (const f of ['totalDue', 'balance', 'toPay', 'totalGiven', 'totalCovered']) assert.equal(c(r[f]), c(e[f]), `${k.name} · ${f}`);
    assert.deepEqual(r.history.map((x) => [x.h.id, c(x.balanceAfter)]), e.history.map((x) => [x.id, c(x.balanceAfter)]), k.name);
  }
});

test('exact / balanceAfter', () => {
  assert.equal(H.exact(350, 9), 341);
  assert.equal(H.exact(100, -41), 141);
  assert.equal(H.exact(20, 30), 0);
  assert.equal(H.balanceAfter(0, 210, 0, 201), 9);
  assert.equal(H.balanceAfter(9, 300, 0, 350), -41);
  assert.equal(H.balanceAfter(0, 100, 4.5, 95.5), 0);
});

test('server rows and settings', () => {
  const r = H.fromRow({ id: 'x', created_at: '2026-12-18T09:00:00+00:00', method: 'BANK', given: '210.00', change: '0', days: ['2026-12-01'], due: '201', deleted_reason: null, created_by: 'a' });
  assert.equal(r.at, Date.UTC(2026, 11, 18, 9));
  assert.equal(r.given, 210);
  assert.equal(r.due, 201);
  assert.equal(r.by, 'a');
  assert.equal(H.fromRow({}), null);
  assert.deepEqual(H.settlePrefFrom(null), { settleMode: 'OFFICE', settledThrough: '', settlePrefAt: 0 });
  assert.deepEqual(H.settlePrefFrom({ settleMode: 'BANK', settledThrough: '2026-12-14', settlePrefAt: 5 }), { settleMode: 'BANK', settledThrough: '2026-12-14', settlePrefAt: 5 });
  assert.equal(H.settlePrefFrom({ settleMode: 'X', settledThrough: '14.12' }).settleMode, 'OFFICE');
});
