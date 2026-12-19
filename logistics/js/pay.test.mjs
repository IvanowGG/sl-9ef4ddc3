// node --test logistics/js/pay.test.mjs — vehicle pay rules + taxes (pay.js) and how agg.js uses them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from './pay.js';
import * as A from './agg.js';

const day = (date, extra = {}) => ({ date, status: 'DONE', orders: [], events: [], handedOver: {}, startedAt: 1, ...extra });
const orders = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, r: 'a', at: 1, amt: 10, pay: 'PAID' }));

test('normVehicle / dayVehicle: missing or unknown = own car', () => {
  assert.equal(P.normVehicle(undefined), 'own_car');
  assert.equal(P.normVehicle('truck'), 'own_car');
  assert.equal(P.normVehicle('bike'), 'bike');
  assert.equal(P.dayVehicle({}), 'own_car');
  assert.equal(P.dayVehicle(null), 'own_car');
  assert.equal(P.dayVehicle({ vehicle: 'company_car' }), 'company_car');
});

test('taxes 22 / 9: 100 € salary → 78 €, 0,25 €/km × 100 km = 25 € → 22,75 €', () => {
  assert.equal(P.afterTax(100, 22), 78);
  assert.equal(P.afterTax(25, 9), 22.75);
  assert.equal(P.afterTax(0, 22), 0);
  assert.equal(P.afterTax(13.3, 22), 10.37); // 10.374 → cents
  assert.equal(P.afterTax(1.65, 9), 1.5); // 1.5015
  const p = P.dayPay({ vehicle: 'own_car', tierPay: 100, paidOrders: 60, fuelCalc: 25 }, P.PAY_DEFAULTS);
  assert.deepEqual(p, { vehicle: 'own_car', salary: 100, salaryNet: 78, salaryTax: 22, fuel: 25, fuelNet: 22.75, fuelTax: 2.25 });
});

test('fuel money only for an own car; company car and bike get 0', () => {
  assert.equal(P.fuelMoney('own_car', 25), 25);
  assert.equal(P.fuelMoney(undefined, 25), 25);
  assert.equal(P.fuelMoney('company_car', 25), 0);
  assert.equal(P.fuelMoney('bike', 25), 0);
  const c = P.dayPay({ vehicle: 'company_car', tierPay: 100, paidOrders: 60, fuelCalc: 25 }, P.PAY_DEFAULTS);
  assert.equal(c.fuel, 0);
  assert.equal(c.fuelNet, 0);
  assert.equal(c.salaryNet, 78);
});

test('bike has its own prices per order, taxed with the salary', () => {
  const s = { payLow: 1.33, payHigh: 1.99, ...P.PAY_DEFAULTS, bikePayLow: 2.15, bikePayHigh: 2.5 };
  assert.deepEqual(P.rates('bike', s), [2.15, 2.5]);
  assert.deepEqual(P.rates('own_car', s), [1.33, 1.99]);
  assert.deepEqual(P.rates('company_car', s), [1.33, 1.99]);
  assert.deepEqual(P.rates('bike', { payLow: 1.33, payHigh: 1.99 }), [2, 2]); // default 2.00
  const b = P.dayPay({ vehicle: 'bike', tierPay: 100, paidOrders: 10, fuelCalc: 3 }, s);
  assert.equal(b.salary, 100);
  assert.equal(b.salaryNet, 78);
  assert.equal(b.fuel, 0);
});

test('paySettingsFrom: defaults 22 / 9 / bike 2.00, own car; bad values fall back', () => {
  assert.deepEqual(P.paySettingsFrom(null), { vehicle: 'own_car', salaryTaxPct: 22, fuelTaxPct: 9, bikePayLow: 2, bikePayHigh: 2 });
  assert.deepEqual(P.paySettingsFrom({ vehicle: 'bike', salaryTaxPct: 10, fuelTaxPct: 0, bikePayLow: 2.1, bikePayHigh: 2.3 }), { vehicle: 'bike', salaryTaxPct: 10, fuelTaxPct: 0, bikePayLow: 2.1, bikePayHigh: 2.3 });
  assert.deepEqual(P.paySettingsFrom({ vehicle: 'x', salaryTaxPct: 140, fuelTaxPct: -1, bikePayLow: -2, bikePayHigh: 99 }), { vehicle: 'own_car', salaryTaxPct: 22, fuelTaxPct: 9, bikePayLow: 2, bikePayHigh: 2 });
  const s = A.settingsFrom({ salaryTaxPct: 20 });
  assert.equal(s.salaryTaxPct, 20);
  assert.equal(s.fuelTaxPct, 9);
  assert.equal(s.bikePayLow, 2);
});

test('vehicle labels in both languages + icons', async () => {
  const { setLang } = await import('./i18n.js');
  assert.equal(P.VEHICLE.own_car, 'Собствена кола');
  assert.equal(P.VEHICLE.company_car, 'Служебна кола');
  assert.equal(P.VEHICLE.bike, 'Велосипед');
  setLang('en');
  try {
    assert.equal(P.VEHICLE.company_car, 'Company car');
    assert.equal(P.vehicleText('bike'), '🚲 Bike');
    assert.equal(P.vehicleText(undefined), '🚗 Own car');
  } finally { setLang('bg'); }
});

test('Ledger: own car vs company car vs bike in the same month (tier, fuel, taxes, net)', () => {
  const s = A.settingsFrom({ tierLimit: 400, payLow: 1, payHigh: 2, bikePayLow: 1.5, bikePayHigh: 3 });
  const days = [
    day('2026-12-01', { orders: orders(100), kmTracked: 100, ratePerKm: 0.25 }), // no vehicle field = own car
    day('2026-12-02', { vehicle: 'company_car', orders: orders(100), kmTracked: 100, ratePerKm: 0.25 }),
    day('2026-12-03', { vehicle: 'bike', orders: orders(10), kmTracked: 30, ratePerKm: 0.25 }),
  ];
  const l = new A.Ledger(days, s);
  const [own, comp, bike] = days.map((d) => l.summary(d));
  assert.equal(own.vehicle, 'own_car');
  assert.equal(own.orderPay, 100);
  assert.equal(own.orderPayNet, 78);
  assert.equal(own.fuel, 25);
  assert.equal(own.fuelNet, 22.75);
  assert.equal(own.net, A.r2(78 + 22.75)); // no tips counted (not counted day → tips null)
  assert.equal(own.grossNet, 125);

  assert.equal(comp.vehicle, 'company_car');
  assert.equal(comp.km, 100); // km still there
  assert.equal(comp.fuelCalc, 25);
  assert.equal(comp.fuel, 0);
  assert.equal(comp.fuelNet, 0);
  assert.equal(comp.net, 78);

  assert.equal(bike.vehicle, 'bike');
  assert.equal(bike.tierPay, 15); // 10 × the bike's own 1.50 (still under the month limit)
  assert.equal(bike.orderPay, 15);
  assert.equal(bike.orderPayNet, 11.7);
  assert.equal(bike.fuel, 0);
  assert.equal(bike.km, 30);

  const t = A.totals([own, comp, bike]);
  assert.equal(t.orderPay, 215);
  assert.equal(t.orderPayNet, A.r2(78 + 78 + 11.7));
  assert.equal(t.fuel, 25);
  assert.equal(t.fuelNet, 22.75);
  assert.equal(t.km, 230);
  assert.deepEqual(t.vehicles, { own_car: 1, company_car: 1, bike: 1 });
  assert.equal(t.net, A.r2(78 + 22.75 + 78 + 11.7));
});

test('tips are not taxed; spent comes off after tax', () => {
  const s = A.settingsFrom({ startMoney: 0 });
  const d = day('2026-12-05', { orders: orders(10).map((o) => ({ ...o, pay: 'CASH' })), handedOver: { a: 100 }, paper: 7, coins: 0, kmTracked: 0, expenses: [{ id: 1, label: 'x', amount: 2 }], endedAt: 2 });
  const x = new A.Ledger([d], s).summary(d);
  assert.equal(x.tips, 9); // 0 + 100 − 100 − 2 → 7 counted → tips 9
  assert.equal(x.orderPay, 13.3);
  assert.equal(x.net, A.r2(10.37 + 0 + 9 - 2));
});

test('byHour uses the bike prices on bike days', () => {
  const s = A.settingsFrom({ payLow: 1, payHigh: 2, bikePayLow: 1.5, bikePayHigh: 3 });
  const t = Date.UTC(2026, 11, 3, 10); // 12:00 Sofia
  const d = day('2026-12-03', { vehicle: 'bike', orders: [{ id: 1, r: 'a', at: t, amt: 1 }, { id: 2, r: 'a', at: t, amt: 1 }] });
  const b = A.byHour([d], s);
  assert.equal(b[12].orders, 2);
  assert.equal(b[12].pay, 3);
});

test('splitPeople: pending from the RPC, declined from the profiles; without 0003 → filter, approve only', async () => {
  const { splitPeople } = await import('./people.js');
  const profiles = [
    { id: 'a', approved: true, declined_at: null },
    { id: 'b', approved: false, declined_at: null },
    { id: 'c', approved: false, declined_at: '2026-12-10T09:30:00Z' },
    { id: 'd', approved: true, declined_at: '2026-12-01T00:00:00Z' }, // approved later: not declined any more
  ];
  const withRpc = splitPeople(profiles, [{ id: 'b' }]);
  assert.deepEqual(withRpc.pending.map((p) => p.id), ['b']);
  assert.deepEqual(withRpc.declined.map((p) => p.id), ['c']);
  assert.equal(withRpc.canDecide, true);
  const old = splitPeople(profiles, null);
  assert.deepEqual(old.pending.map((p) => p.id), ['b']);
  assert.equal(old.canDecide, false);
});

test('demo fixture: company car / bike days get no fuel money, pending + declined drivers exist', async () => {
  const { readFileSync } = await import('node:fs');
  const fx = JSON.parse(readFileSync(new URL('../demo/fixture.json', import.meta.url), 'utf8'));
  const seen = { own_car: 0, company_car: 0, bike: 0 };
  for (const [uid, days] of Object.entries(fx.days)) {
    const s = A.settingsFrom(fx.settings[uid]);
    for (const x of A.summarize(days, s)) {
      seen[x.vehicle]++;
      if (x.vehicle !== 'own_car') assert.equal(x.fuel, 0, `${uid} ${x.date}`);
      else assert.equal(x.fuel, x.fuelCalc);
      if (x.vehicle === 'bike') assert.ok(x.orderPay >= A.r2((x.orders + x.bonusOrders) * 2.1) - 0.001, `${uid} ${x.date}`);
      assert.equal(x.orderPayNet, P.afterTax(x.orderPay, 22));
    }
  }
  assert.ok(seen.own_car > 0 && seen.company_car > 0 && seen.bike > 0, JSON.stringify(seen));
  assert.equal(fx.profiles.filter((p) => !p.approved && !p.declined_at).length, 1);
  assert.equal(fx.profiles.filter((p) => p.declined_at).length, 1);
});
