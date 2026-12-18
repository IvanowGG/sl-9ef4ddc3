// Generates demo/fixture.json — invented drivers and shifts in the exact JSON shape the app writes
// (Json.dayToJson / orderToJson / eventToJson / settingsToJson). No real personal data.
//   node logistics/demo/make-fixture.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let seed = 20261217;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const r2 = (v) => Math.round(v * 100) / 100;
const r5 = (v) => Math.round(v * 1e5) / 1e5;

// Varna defaults (Places.defaultZones / defaultRestaurants in Models.kt).
function box(id, name, lat, lon, halfM) {
  const dLat = halfM / 111320;
  const dLon = halfM / (111320 * Math.cos((lat * Math.PI) / 180));
  return { id, name, poly: [[lat + dLat, lon - dLon], [lat + dLat, lon + dLon], [lat - dLat, lon + dLon], [lat - dLat, lon - dLon]] };
}
const zones = [
  box('yan_palah', 'Ян Палах', 43.21995, 27.91396, 250),
  box('morska_gara', 'Морска гара', 43.1948, 27.9204, 330),
  box('sevastopol', 'Севастопол', 43.2056, 27.91996, 250),
];
const restaurants = [
  { id: 'happy_yan_palah', name: 'Happy Ян Палах', zone: 'yan_palah', pos: [43.21995, 27.91396], rad: 70, aliases: ['Ян Палах'] },
  { id: 'happy_morska', name: 'Happy Морска гара', zone: 'morska_gara', pos: [43.1961, 27.91957], rad: 70, aliases: ['Happy Морска'] },
  { id: 'buratta', name: 'Buratta Морска гара', zone: 'morska_gara', pos: [43.1952, 27.92], rad: 70, aliases: ['Buratta'] },
  { id: 'captain_cook', name: 'Captain Cook Морска гара', zone: 'morska_gara', pos: [43.19288, 27.92122], rad: 70, aliases: ['Captain Cook'] },
  { id: 'happy_sevastopol', name: 'Happy Севастопол', zone: 'sevastopol', pos: [43.2056, 27.91996], rad: 70, aliases: ['Севастопол'] },
];

function settings(startDate) {
  return {
    currency: '€', defaultRate: 0.2, carryOverCash: true, defaultStartCash: 0, startDate, startMoney: 30,
    dailyTarget: 60, autoStopEnabled: true, autoStopMin: 1400, trackingMode: 'BALANCED', theme: 'NIGHT',
    monthlyGoal: 1500, carConsumption: 7, fuelPricePerL: 1.35, payLow: 1.33, payHigh: 1.99, tierLimit: 400,
    fuelPayFrom: 1, fuelPayTo: 5, salaryPayFrom: 20, salaryPayTo: 25, minFloat: 25, minFloatPaper: 20, coinRound: 0.1,
    uiLanguage: 'bg', onboardingDone: true, zones, restaurants,
  };
}

const STREETS = ['ул. Примерна', 'бул. Демо', 'ул. Тестова', 'ул. Морска', 'бул. Изток', 'ул. Липа', 'ул. Кестен'];
// Sofia winter time (EET, UTC+2): every demo date is after the DST change on 2026-10-25.
const at = (date, h, m) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h - 2, m);
const MIN = 60000;

function makeDays(uid, from, to, busy) {
  const days = [];
  let wallet = 30;
  let orderId = 1;
  let ext = 50000 + int(0, 9000);
  for (let d = new Date(from + 'T00:00:00Z'); d <= new Date(to + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    if (rnd() < 0.27) continue; // day off
    const late = rnd() < 0.5;
    let t = late ? at(date, 17, 0) : at(date, 10, 30);
    const end = at(date, 23, int(0, 20));
    const startedAt = t + int(-5, 5) * MIN;
    const events = [{ t: startedAt, ty: 'SHIFT_START', odo: 0, lat: 43.21, lon: 27.91 }];
    const orders = [];
    let odo = 1500;
    const n = Math.round(int(late ? 7 : 12, late ? 13 : 22) * busy);
    let tt = startedAt + 10 * MIN;
    const z = pick(zones);
    events.push({ t: tt, ty: 'ENTER_ZONE', odo, z: z.id, lat: z.poly[0][0], lon: z.poly[0][1], src: 'AUTO' });
    for (let i = 0; i < n && tt < end - 40 * MIN; i++) {
      const r = pick(restaurants);
      tt += int(5, 25) * MIN;
      events.push({ t: tt, ty: 'REDIRECT', odo, r: r.id, src: 'AUTO' });
      odo += int(200, 900);
      tt += int(3, 8) * MIN;
      events.push({ t: tt, ty: 'ARRIVE_RESTAURANT', odo, r: r.id, lat: r.pos[0], lon: r.pos[1], src: 'AUTO' });
      const batch = rnd() < 0.25 ? 2 : 1;
      const taken = tt + int(1, 6) * MIN;
      events.push({ t: taken, ty: 'ORDERS_ASSIGNED', odo, r: r.id, src: 'AUTO' });
      const left = taken + int(3, 12) * MIN;
      events.push({ t: left, ty: 'LEAVE_RESTAURANT', odo, r: r.id, lat: r.pos[0], lon: r.pos[1], src: 'AUTO' });
      let cur = left;
      for (let b = 0; b < batch; b++) {
        const leg = r2(1 + rnd() * 4.5);
        odo += leg * 1000;
        const arr = cur + int(6, 18) * MIN;
        const del = arr + int(1, 4) * MIN;
        const cash = rnd() < 0.6;
        const o = {
          id: orderId++, r: r.id, at: taken, addr: `${pick(STREETS)} ${int(1, 90)}`, amt: r2(9 + rnd() * 45), pay: cash ? 'CASH' : 'PAID',
          del, dest: [r5(r.pos[0] + (rnd() - 0.5) * 0.04), r5(r.pos[1] + (rnd() - 0.3) * 0.05)], leg, src: 'AUTO', ext: String(ext++),
          cust: `Клиент ${int(1, 400)}`, left, arr, dep: del + MIN,
        };
        if (rnd() < 0.18) o.tip = pick([0.5, 1, 1.5, 2, 3]);
        if (rnd() < 0.7) o.bags = int(1, 3);
        orders.push(o);
        events.push({ t: del, ty: 'DELIVERED', odo, o: o.id, lat: o.dest[0], lon: o.dest[1], src: 'AUTO' });
        cur = del + MIN;
      }
      odo += int(1500, 4000);
      tt = cur + int(8, 15) * MIN;
      events.push({ t: tt, ty: 'ENTER_ZONE', odo, z: r.zone, src: 'AUTO' });
    }
    events.push({ t: end, ty: 'SHIFT_END', odo });

    // Cash: hand most of it over at the restaurants in the shift; sometimes keep one restaurant for the office.
    const byR = {};
    for (const o of orders) if (o.pay === 'CASH') byR[o.r] = r2((byR[o.r] || 0) + o.amt);
    const handedOver = {};
    const settlements = [];
    let keep = null;
    for (const [rid, v] of Object.entries(byR)) {
      if (!keep && rnd() < 0.3) { keep = rid; continue; }
      handedOver[rid] = v;
      settlements.push({ id: end * 100 + settlements.length, t: end - int(20, 120) * MIN, r: rid, a: v, p: 'RESTAURANT', late: false, n: '' });
    }
    const collected = Object.values(byR).reduce((s, x) => s + x, 0);
    const handed = Object.values(handedOver).reduce((s, x) => s + x, 0);
    const expenses = rnd() < 0.3 ? [{ id: end, label: pick(['Храна', 'Паркинг', 'Кафе']), amount: r2(2 + rnd() * 8) }] : [];
    const spent = expenses.reduce((s, e) => s + e.amount, 0);
    const tips = r2(rnd() * 14);
    const endCash = r2(wallet + collected - handed - spent + tips);
    const coins = r2(Math.min(endCash, int(3, 12) + int(0, 9) / 10));
    const day = {
      date, status: 'DONE', startedAt, endedAt: end, autoStopped: false, kmTracked: r2(odo / 1000), kmManual: null,
      ratePerKm: 0.2, fuelOverride: null, startCash: null, paper: r2(endCash - coins), coins, note: '', breakMin: 0,
      expenses, orders, events, handedOver, cashCounted: true, smallChange: 0, withdrawals: [],
      settled: true, settledAt: end, closedNoCount: false, closeReason: '',
    };
    if (keep) {
      const nextMorning = at(date, 34, int(0, 30)); // 10:00 next day (34 = 24 + 10)
      settlements.push({ id: nextMorning * 100, t: nextMorning, r: keep, a: byR[keep], p: 'OFFICE', late: true, n: '' });
      wallet = r2(endCash - byR[keep]);
    } else {
      wallet = endCash;
    }
    if (settlements.length) day.settlements = settlements;
    if (day.orders.some((o) => o.r === 'happy_morska' || o.r === 'buratta') && rnd() < 0.5) {
      day.parking = [{ in: startedAt + 40 * MIN, out: startedAt + int(50, 140) * MIN }];
      if (rnd() < 0.2) day.parking[0].al = true;
    }
    if (rnd() < 0.06) day.bonusOrders = 2;
    days.push(day);
  }
  // The newest day: shift over but not closed yet, one restaurant's cash still in the wallet.
  const last = days[days.length - 1];
  if (last) {
    last.status = 'AWAITING';
    last.cashCounted = false;
    last.settled = false;
    last.settledAt = null;
    last.settlements = (last.settlements || []).filter((s) => !s.late);
    if (!last.settlements.length) delete last.settlements;
    last.paper = 0; last.coins = 0;
  }
  return days;
}

const FROM = '2026-10-26';
const TO = '2026-12-17';
const teams = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Морска гара' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Център' },
];
const P = (n, first, last, role, team, approved = true) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, first_name: first, last_name: last, phone: `35900000000${n}`,
  egn_last4: '0000', role, team_id: team, approved, created_at: '2026-10-20T08:00:00Z', updated_at: '2026-10-20T08:00:00Z',
});
const profiles = [
  P(1, 'Демо', 'Админов', 'admin', teams[0].id),
  P(2, 'Иван', 'Примеров', 'driver', teams[0].id),
  P(3, 'Мария', 'Тестова', 'lead', teams[0].id),
  P(4, 'Георги', 'Демов', 'driver', teams[1].id),
  P(5, 'Елена', 'Офисова', 'office', null),
  P(6, 'Петър', 'Новаков', 'driver', null, false),
];
const days = {};
const settingsBy = {};
const busy = { 1: 1, 2: 1.1, 3: 0.8, 4: 0.95, 6: 0.5 };
for (const p of profiles) {
  const k = +p.id.slice(-1);
  if (!busy[k]) continue;
  days[p.id] = makeDays(p.id, k === 6 ? '2026-12-08' : FROM, TO, busy[k]);
  settingsBy[p.id] = settings(k === 6 ? '2026-12-08' : FROM);
}

const out = { note: 'Измислени данни за демо режима. Генерирани от make-fixture.mjs.', today: TO, teams, profiles, settings: settingsBy, days };
const file = join(dirname(fileURLToPath(import.meta.url)), 'fixture.json');
writeFileSync(file, JSON.stringify(out));
console.log('wrote', file, Object.values(days).reduce((s, a) => s + a.length, 0), 'days');
