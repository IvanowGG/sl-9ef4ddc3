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
// A second generator for the v2.3 fields (checks, history, closed restaurants), so the rest stays as before.
let seed2 = 20261219;
const rnd2 = () => ((seed2 = (seed2 * 1103515245 + 12345) % 2147483648) / 2147483648);
const int2 = (a, b) => a + Math.floor(rnd2() * (b - a + 1));
const pick2 = (a) => a[Math.floor(rnd2() * a.length)];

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
  { id: 'happy_yan_palah', name: 'Happy Ян Палах', zone: 'yan_palah', pos: [43.21995, 27.91396], rad: 70, aliases: ['Ян Палах'], until: 1395, brand: 'happy' },
  { id: 'happy_morska', name: 'Happy Морска гара', zone: 'morska_gara', pos: [43.1961, 27.91957], rad: 70, aliases: ['Happy Морска'], until: 1430, brand: 'happy' },
  { id: 'buratta', name: 'Buratta Морска гара', zone: 'morska_gara', pos: [43.1952, 27.92], rad: 70, aliases: ['Buratta'], until: 1430, brand: '' }, // icon guessed from the name
  { id: 'captain_cook', name: 'Captain Cook Морска гара', zone: 'morska_gara', pos: [43.19288, 27.92122], rad: 70, aliases: ['Captain Cook'], until: 1430, brand: 'captain_cook' },
  { id: 'happy_sevastopol', name: 'Happy Севастопол', zone: 'sevastopol', pos: [43.2056, 27.91996], rad: 70, aliases: ['Севастопол'] }, // old settings: no until / brand
];
// Only in the settings (no orders): shows the letter icon on the map.
const extraRestaurants = [{ id: 'pizza_demo', name: 'Пицария Демо', zone: 'sevastopol', pos: [43.2071, 27.9164], rad: 70, aliases: [], until: 1380, brand: '' }];

function settings(startDate) {
  return {
    currency: '€', defaultRate: 0.2, carryOverCash: true, defaultStartCash: 0, startDate, startMoney: 30,
    dailyTarget: 60, autoStopEnabled: true, autoStopMin: 1400, trackingMode: 'BALANCED', theme: 'NIGHT',
    monthlyGoal: 1500, carConsumption: 7, fuelPricePerL: 1.35, payLow: 1.33, payHigh: 1.99, tierLimit: 400,
    fuelPayFrom: 1, fuelPayTo: 5, salaryPayFrom: 20, salaryPayTo: 25, minFloat: 25, minFloatPaper: 20, coinRound: 0.1,
    uiLanguage: 'bg', onboardingDone: true, zones, restaurants: [...restaurants, ...extraRestaurants],
    officeOpenMin: 600, officeDeadlineMin: 1020,
    vehicle: 'own_car', salaryTaxPct: 22, fuelTaxPct: 9, bikePayLow: 2, bikePayHigh: 2, // v2.5 (migration 0003)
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
    if (date >= CHECKS_FROM) addChecks(day, keep, end);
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

// Days from this date carry the v2.3 fields (older days look like the older app: no checks, no history).
const CHECKS_FROM = '2026-12-01';
const SRC_FIELDS = { amt: 'screen', pay: 'manual', r: 'manual', addr: 'screen', tip: 'screen', bags: 'manual' };

/** v2.3: chk / payFrom / rFrom / flags / hist on the orders, the day's audit (m = Bulgarian, me = English), restClosed. */
function addChecks(day, keep, end) {
  const audit = [];
  let confirmed = 0;
  for (const o of day.orders) {
    const chk = rnd2() < 0.78 ? int2(1, 4) : 0;
    if (chk) { o.chk = chk; confirmed++; }
    o.payFrom = chk ? (rnd2() < 0.9 ? 'card' : 'screen') : pick2(['offer', 'assumed', 'screen', 'manual']);
    o.rFrom = chk ? 'card' : pick2(['current', 'redirect', 'screen', 'manual']);
    const flags = [];
    if (o.payFrom === 'assumed') { flags.push('pay_assumed'); audit.push({ o: o.id, c: 'pay_assumed', lv: 'warn', m: `плащането е предположено – не е потвърдено от картата на поръчката`, me: 'the payment method was assumed – not confirmed by the order card' }); }
    const x = rnd2();
    if (x < 0.04) { flags.push('pay_conflict'); audit.push({ o: o.id, c: 'pay_conflict', lv: 'error', m: `в картата пише ${o.pay === 'CASH' ? 'платена' : 'в брой'}, а е записана ${o.pay === 'CASH' ? 'в брой' : 'платена'}`, me: `the card says ${o.pay === 'CASH' ? 'paid' : 'cash'}, but it is recorded as ${o.pay === 'CASH' ? 'cash' : 'paid'}` }); }
    else if (x < 0.09) { flags.push('eur_bgn_mismatch'); audit.push({ o: o.id, c: 'eur_bgn_mismatch', lv: 'warn', m: `сумата в евро (${o.amt.toFixed(2)}) не отговаря на сумата в лева`, me: `the EUR amount (${o.amt.toFixed(2)}) does not match the BGN amount` }); }
    else if (x < 0.13) { flags.push('amount_unlabeled'); audit.push({ o: o.id, c: 'amount_unlabeled', lv: 'info', m: `сумата е прочетена без валута – приета за евро`, me: 'the amount was read without a currency – taken as EUR' }); }
    if (flags.length) o.flags = flags;
    const hist = [{ t: o.at, f: 'created', a: '', b: o.ext, s: 'auto' }];
    if (rnd2() < 0.3) {
      const f = pick2(Object.keys(SRC_FIELDS));
      const before = f === 'amt' ? r2(o.amt - pick2([0.5, 1, 2.3])).toFixed(2) : f === 'pay' ? (o.pay === 'CASH' ? 'PAID' : 'CASH')
        : f === 'r' ? pick2(restaurants.filter((r) => r.id !== o.r)).id : f === 'tip' ? '' : f === 'bags' ? '1' : 'ул. Неясна';
      const after = f === 'amt' ? o.amt.toFixed(2) : f === 'pay' ? o.pay : f === 'r' ? o.r : f === 'tip' ? String(o.tip ?? 1) : f === 'bags' ? String(o.bags ?? 2) : o.addr;
      hist.push({ t: o.at + int2(1, 6) * MIN, f, a: before, b: after, s: SRC_FIELDS[f] });
    }
    if (o.del) hist.push({ t: o.del, f: 'del', a: '', b: String(o.del), s: 'gps' });
    o.hist = hist;
  }
  // A few orders typed in by hand: no Happy number (the app gives them a "~" one, not shown).
  if (day.orders.length > 6 && rnd2() < 0.3) {
    const o = day.orders[int2(0, day.orders.length - 1)];
    o.ext = `~${o.id}`;
    delete o.src;
    o.payFrom = 'manual'; o.rFrom = 'manual'; delete o.chk;
    o.hist = [{ t: o.at, f: 'created', a: '', b: '', s: 'manual' }];
  }
  audit.push({ o: null, c: 'summary', lv: 'info', m: `Проверени ${day.orders.length} поръчки, ${confirmed} потвърдени от картата си.`, me: `Checked ${day.orders.length} orders, ${confirmed} confirmed by their card.` });
  day.audit = audit;
  // The restaurant whose cash was kept: half the time it was closed already (its cash goes to the office).
  if (keep && rnd2() < 0.5) day.restClosed = { [keep]: end - int2(20, 90) * MIN };
}

const FROM = '2026-10-26';
const TO = '2026-12-17';
const teams = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Морска гара' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Център' },
];
const P = (n, first, last, role, team, approved = true, x = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, first_name: first, last_name: last, phone: `35900000000${n}`,
  egn_last4: '0000', role, team_id: team, approved, created_at: x.created_at || '2026-10-20T08:00:00Z', updated_at: x.created_at || '2026-10-20T08:00:00Z',
  vehicle: x.vehicle || 'own_car', lang: x.lang || 'bg', declined_at: x.declined_at || null, // migration 0003
});
const profiles = [
  P(1, 'Демо', 'Админов', 'admin', teams[0].id),
  P(2, 'Иван', 'Примеров', 'driver', teams[0].id),
  P(3, 'Мария', 'Тестова', 'lead', teams[0].id, true, { vehicle: 'bike' }),
  P(4, 'Георги', 'Демов', 'driver', teams[1].id, true, { vehicle: 'company_car' }),
  P(5, 'Елена', 'Офисова', 'office', null),
  P(6, 'Петър', 'Новаков', 'driver', null, false, { vehicle: 'company_car', lang: 'en', created_at: '2026-12-08T07:40:00Z' }), // waiting for approval
  P(7, 'Стоян', 'Отказов', 'driver', null, false, { created_at: '2026-12-09T16:05:00Z', declined_at: '2026-12-10T09:30:00Z' }), // declined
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

// Office handovers / bank deposits (public.handovers). The days after "settledThrough" that kept one restaurant's
// cash for the office are left open (as the app would have them); the oldest of them are covered by handovers,
// the way the phone marks them (late OFFICE / BANK settlement + settled).
const handovers = {};
const owedOf = (d) => {
  const byR = {};
  for (const o of d.orders) if (o.pay === 'CASH') byR[o.r] = r2((byR[o.r] || 0) + o.amt);
  return r2(Object.entries(byR).reduce((s, [rid, v]) => s + v - (d.handedOver[rid] || 0), 0));
};
function ledgerFor(uid, mode, through, plan) {
  const st = settingsBy[uid];
  Object.assign(st, { settleMode: mode, settledThrough: through, settlePrefAt: at(through, 12, 0) });
  const list = (handovers[uid] = []);
  const open = days[uid].filter((d) => d.date > through && d.status === 'DONE' && (d.settlements || []).some((x) => x.late));
  for (const d of open) {
    d.settlements = d.settlements.filter((x) => !x.late);
    if (!d.settlements.length) delete d.settlements;
    d.settled = false;
    d.settledAt = null;
  }
  let i = 0;
  for (const [n, extra, change, note] of plan) {
    const cover = open.slice(i, i + n);
    i += n;
    if (!cover.length) break;
    const due = r2(cover.reduce((s, d) => s + owedOf(d), 0));
    const last = cover[cover.length - 1];
    const t = at(last.date, 34, 15); // the next morning
    const id = `aaaaaaaa-0000-4000-8000-${String(list.length + 1).padStart(4, '0')}${uid.slice(-8)}`;
    const method = mode === 'BANK' ? 'BANK' : 'OFFICE';
    list.push({ id, at: t, method, given: r2(due + extra + change), change, days: cover.map((d) => d.date), due, note, deleted: false, deletedReason: '', by: uid });
    for (const d of cover) {
      const left = owedOf(d);
      const rid = Object.keys(d.orders.reduce((m, o) => (o.pay === 'CASH' && !(o.r in d.handedOver) ? { ...m, [o.r]: 1 } : m), {}))[0];
      (d.settlements ||= []).push({ id: t * 100 + d.settlements.length, t, r: rid, a: left, p: method, late: true, n: `Отчет ${id.slice(0, 8)}` });
      d.settled = true;
      d.settledAt = t;
      d.coveredAt = t;
    }
  }
  // The kept cash stays in the wallet until it is handed over: every count before that holds it too
  // (otherwise the next days' tips would come out negative).
  const all = days[uid];
  for (const d of open) {
    const a = owedOf(d);
    const until = d.coveredAt ?? Infinity;
    delete d.coveredAt;
    for (const e of all) {
      if (e.date > d.date && e.cashCounted && e.endedAt < until) e.paper = r2(e.paper + a);
    }
  }
  return list;
}
const D = (n) => profiles[n - 1].id;

// v2.5: the vehicle of each day (work_days.data.vehicle). Older days have no field (= own car).
//   Иван – own car, written on the December days; Георги – own car until 15.11, then a company car (fuel card →
//   no fuel money); Мария – bike every day (+0,30 € per order); Петър (pending) – company car.
for (const d of days[D(2)]) if (d.date >= '2026-12-01') d.vehicle = 'own_car';
for (const d of days[D(4)]) if (d.date >= '2026-11-16') d.vehicle = 'company_car';
for (const d of days[D(3)]) d.vehicle = 'bike';
for (const d of days[D(6)]) d.vehicle = 'company_car';
Object.assign(settingsBy[D(3)], { vehicle: 'bike', bikePayLow: 2.1, bikePayHigh: 2.1 });
Object.assign(settingsBy[D(4)], { vehicle: 'company_car' });
Object.assign(settingsBy[D(6)], { vehicle: 'company_car', uiLanguage: 'en' });
ledgerFor(D(2), 'OFFICE', '2026-12-01', [[2, 0, 5, 'в офиса, Морска гара'], [1, 0, 0, '']]);
ledgerFor(D(4), 'BANK', '2026-11-20', [[2, 9, 0, 'банкомат ДСК'], [2, -15, 0, 'банкомат Пощенска банка'], [1, 0, 0, '']]);
// one deleted record (wrong amount, typed again) – shown struck through, moves nothing
if (handovers[D(4)].length) handovers[D(4)].push({ ...handovers[D(4)][0], id: 'aaaaaaaa-0000-4000-8000-9999' + D(4).slice(-8), given: 2100, deleted: true, deletedReason: 'грешна сума, записано отново', by: D(1), at: handovers[D(4)][0].at - 600000 });
settingsBy[D(3)].settleMode = 'RESTAURANT';

// v2.7 / migration 0006: the event log (server side) and the app's change log per day (day.chg).
let seed3 = 20261220;
const rnd3 = () => ((seed3 = (seed3 * 1103515245 + 12345) % 2147483648) / 2147483648);
const ADMIN = D(1);
const events = [];
const ev = (at, kind, subject, actor, data = {}) => events.push({ id: events.length + 1, at: new Date(at).toISOString(), kind, subject, actor, data });
const iso = (t) => Date.parse(t);
for (const p of profiles) {
  const t = iso(p.created_at);
  ev(t, 'profile.registered', p.id, p.id, { name: `${p.first_name} ${p.last_name}`, role: 'driver', approved: p.role === 'admin' });
  if (p.approved && p.role !== 'admin') ev(t + 2 * 3600e3, 'admin.approve', p.id, ADMIN, { name: `${p.first_name} ${p.last_name}` });
  if (p.role !== 'driver' && p.role !== 'admin') ev(t + 3 * 3600e3, 'admin.member', p.id, ADMIN, { role: ['driver', p.role], team: [null, p.team_id], approved: [true, true] });
  else if (p.team_id && p.role === 'driver' && p.approved) ev(t + 3 * 3600e3, 'admin.member', p.id, ADMIN, { role: ['driver', 'driver'], team: [null, p.team_id], approved: [true, true] });
  if (p.declined_at) ev(iso(p.declined_at), 'admin.decline', p.id, ADMIN, { name: `${p.first_name} ${p.last_name}` });
}
ev(iso('2026-11-03T10:12:00Z'), 'admin.egn_reveal', D(4), ADMIN, {});
ev(iso('2026-12-10T19:00:00Z'), 'profile.prefs', D(3), D(3), { vehicle: ['own_car', 'bike'], lang: ['bg', 'bg'] });
ev(iso('2026-12-10T19:01:00Z'), 'settings.change', D(3), D(3), { keys: { vehicle: ['own_car', 'bike'], bikePayLow: [2, 2.1], bikePayHigh: [2, 2.1] } });
ev(iso('2026-11-02T07:00:00Z'), 'settings.change', D(2), D(2), { keys: { salaryTaxPct: [0, 22], fuelTaxPct: [0, 9] } });
for (const [code, name, t] of [[13, '2.6', '2026-12-18T22:00:00Z'], [14, '2.6.1', '2026-12-19T00:40:00Z'], [15, '2.6.2', '2026-12-19T02:05:00Z']])
  ev(iso(t), 'release.publish', null, ADMIN, { version: name, code, required: true, notes: '' });
const AREAS = [['CASH', 'Cash', () => [`${(10 + rnd3() * 30).toFixed(2)}`, `${(10 + rnd3() * 30).toFixed(2)}`], ['клиентът даде повече', 'грешно прочетена сума', '']],
  ['DAY', 'Km', () => [`${Math.round(60 + rnd3() * 60)}`, `${Math.round(60 + rnd3() * 60)}`], ['GPS-ът изгуби сигнал', '']],
  ['TIPS', 'Tips', () => ['0.00', `${(rnd3() * 6).toFixed(2)}`], ['']],
  ['SCHEDULE', 'Shift', () => ['11:00–19:00', '11:00–21:00'], ['']]];
for (const [uid, list] of Object.entries(days)) {
  for (const d of list) {
    const end = Date.parse(`${d.date}T20:30:00Z`);
    // uploads during the day (merged per hour on the server) and the day's first upload
    ev(Date.parse(`${d.date}T09:05:00Z`), 'day.create', uid, uid, { day: d.date, status: 'ACTIVE', orders: 0, app_version: '2.6' });
    if (d.date >= '2026-12-01') ev(end, 'day.upload', uid, uid, { day: d.date, status: d.status, orders: (d.orders || []).length, app_version: d.date >= '2026-12-18' ? '2.7' : '2.6', count: 1 + Math.floor(rnd3() * 12) });
    if (d.date < '2026-12-01') continue;
    const chg = [];
    const n = Math.floor(rnd3() * 3);
    for (let i = 0; i < n; i++) {
      const [a, f, val, notes] = AREAS[Math.floor(rnd3() * AREAS.length)];
      const [o, nn] = val();
      chg.push({ t: end + (i + 1) * 60e3, a, f, o, n: nn, note: notes[Math.floor(rnd3() * notes.length)], s: a === 'SCHEDULE' ? 'MCP' : 'MANUAL' });
    }
    if (chg.length) d.chg = chg;
  }
}
ev(iso('2026-12-12T21:40:00Z'), 'day.delete', D(2), D(2), { day: '2026-12-12', status: 'DONE', orders: 1 });
for (const [uid, list] of Object.entries(handovers)) for (const x of list) {
  ev(x.at, 'handover.add', uid, x.by, { id: x.id, method: x.method, given: x.given, change: x.change, due: x.due, days: x.days, note: x.note });
  if (x.deleted) ev(x.at + 300e3, 'handover.delete', uid, x.by, { id: x.id, method: x.method, given: x.given, reason: x.deletedReason });
}
events.sort((a, b) => (a.at < b.at ? 1 : -1)).forEach((e, i) => { e.id = events.length - i; });

const out = { note: 'Измислени данни за демо режима. Генерирани от make-fixture.mjs.', today: TO, teams, profiles, settings: settingsBy, days, handovers, events };
const file = join(dirname(fileURLToPath(import.meta.url)), 'fixture.json');
writeFileSync(file, JSON.stringify(out));
console.log('wrote', file, Object.values(days).reduce((s, a) => s + a.length, 0), 'days');
