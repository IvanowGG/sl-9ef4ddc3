// One driver's dashboard: period picker, totals, charts, restaurants, settlements, timeline, map.
import * as A from './agg.js';
import { h, card, table, td, money, n1, n0, dateBg, weekday, hm, STATUS, vehicleBadge } from './dom.js';
import { VEHICLES, VEHICLE, vehicleText } from './pay.js';
import { barChart, compareBars } from './charts.js';
import { mapCard } from './map.js';
import { handoverState, handoverTop, handoverSection, topVisible } from './handoverUi.js';
import { restLabel } from './rest.js';
import * as C from './checks.js';
import { settleRows } from './settle.js';
import { officeHours, officeStatus, sofiaMs, sofiaParts } from './office.js';
import { tr, plural } from './i18n.js';

export const PERIODS = [['day', ['Ден', 'Day']], ['week', ['Седмица', 'Week']], ['month', ['Месец', 'Month']], ['all', ['От началото', 'All time']]];

/** Period picker. state = { p, d }; go(newState) navigates. */
export function periodBar(state, settings, days, go, today) {
  const r = A.periodRange(state.p, state.d, settings, days);
  return h('div', { class: 'periodbar' },
    h('div', { class: 'seg', role: 'tablist' }, PERIODS.map(([k, label]) =>
      h('button', { class: state.p === k ? 'on' : '', 'aria-pressed': String(state.p === k), onclick: () => go({ p: k }) }, tr(...label)))),
    state.p !== 'all' ? h('div', { class: 'nav' },
      h('button', { title: tr('Назад', 'Back'), onclick: () => go({ d: A.shiftAnchor(state.p, state.d, -1) }) }, '‹'),
      h('strong', null, r.label),
      h('button', { title: tr('Напред', 'Forward'), onclick: () => go({ d: A.shiftAnchor(state.p, state.d, 1) }) }, '›'),
      h('button', { class: 'ghost', onclick: () => go({ d: today }) }, tr('Днес', 'Today')),
      h('input', { type: 'date', value: state.d, onchange: (e) => e.target.value && go({ d: e.target.value }), 'aria-label': tr('Дата', 'Date') }),
    ) : h('div', { class: 'nav' }, h('strong', null, r.label)));
}

const tile = (label, value, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('span', { class: 'tl' }, label), h('b', null, value), sub ? h('small', null, sub) : null);

const MIN = (v) => (v == null ? '—' : `${n1(v)} ${tr('мин', 'min')}`);
const KM = (v) => `${n1(v)} ${tr('км', 'km')}`;
const PCT = (v) => `${String(v).replace('.', ',')} %`;
/** Why a day has no fuel money. */
const NO_FUEL = { company_car: ['служебна кола – карта за гориво, без пари за гориво', 'company car – fuel card, no fuel money'], bike: ['велосипед – без пари за гориво', 'bike – no fuel money'] };

/** "Превоз" tile: the vehicle of the day, or how many days of the period were on each vehicle. */
function vehicleTile(t) {
  const used = VEHICLES.filter((k) => t.vehicles[k]);
  const main = used.length ? used.reduce((a, b) => (t.vehicles[b] > t.vehicles[a] ? b : a)) : null;
  return tile(tr('Превоз', 'Vehicle'), main ? vehicleText(main) : '—',
    used.length > 1 ? used.map((k) => `${VEHICLE[k]}: ${t.vehicles[k]} ${plural(t.vehicles[k], 'ден', 'дни', 'day', 'days')}`).join(' · ')
      : main && main !== 'own_car' ? tr(...NO_FUEL[main]) : null);
}

export function renderDashboard(root, { days, settingsJson, state, go, today, me, uid, backend, handovers, profiles = [], toast = () => {}, reload = async () => {} }) {
  const s = A.settingsFrom(settingsJson);
  const cur = s.currency;
  const m = (v) => money(v, cur);
  const ledger = new A.Ledger(days, s);
  const all = ledger.sorted.map((d) => ledger.summary(d));
  const range = A.periodRange(state.p, state.d, s, days);
  const pDays = ledger.sorted.filter((d) => A.inRange(d.date, range));
  const pSums = all.filter((x) => A.inRange(x.date, range));
  const t = A.totals(pSums);
  const dt = A.deliveryTimes(pDays);
  const probs = C.problemOrders(pDays);
  // "Now" for deadlines and office hours; the demo lives on its fixed "today" at the current time of day.
  const now = backend?.demo && today ? sofiaMs(today, sofiaParts(Date.now()).min) : Date.now();
  const oh = officeHours(settingsJson);
  const out = [];

  // ---- Office handover / bank deposit: the same total as the app's top card (only with a backend + viewer).
  let ho = null;
  if (backend && me) {
    const { pref, st } = handoverState(ledger.sorted, settingsJson, handovers);
    const active = ledger.sorted.some((d) => d.status === 'ACTIVE');
    ho = { st, pref, me, uid, backend, cur, toast, reload, profiles, active, unsupported: handovers === null,
      now, office: { ...oh, ...officeStatus(now, oh.openMin, oh.closeMin) } };
    // The driver sees it only off shift (like the app); office / admin always.
    if (handovers !== null && topVisible(st) && (!active || me.id !== uid)) out.push(handoverTop(ho));
  }

  out.push(periodBar(state, s, days, go, today));
  if (!settingsJson) out.push(h('p', { class: 'muted small' }, tr('Няма качени настройки от приложението – използват се стандартните (1,33 / 1,99 €, 400 поръчки, 0,20 €/км, данъци 22 % / 9 %).', 'No settings uploaded from the app – using the defaults (1,33 / 1,99 €, 400 orders, 0,20 €/km, taxes 22 % / 9 %).')));

  // ---- Totals
  out.push(h('div', { class: 'tiles' },
    tile(tr('Поръчки', 'Orders'), n0(t.orders), t.bonusOrders ? tr(`+ ${t.bonusOrders} от шефа`, `+ ${t.bonusOrders} from the boss`) : `${t.days} ${tr('работни дни', t.days === 1 ? 'working day' : 'working days')}`),
    tile(tr('За поръчките (бруто)', 'Order pay (gross)'), m(t.orderPay),
      `${tr('след данък', 'after tax')} ${PCT(s.salaryTaxPct)}: ${m(t.orderPayNet)}` + (t.vehicles.bike ? ` · ${tr('велосипед', 'bike')} ${s.bikePayLow.toFixed(2)} / ${s.bikePayHigh.toFixed(2)}` : '')
        + ` · ${tr(`${s.payLow.toFixed(2)} / ${s.payHigh.toFixed(2)} след ${s.tierLimit}-та`, `${s.payLow.toFixed(2)} / ${s.payHigh.toFixed(2)} after the ${s.tierLimit}th`)}`),
    tile(tr('Гориво (бруто)', 'Fuel (gross)'), m(t.fuel),
      `${tr('след данък', 'after tax')} ${PCT(s.fuelTaxPct)}: ${m(t.fuelNet)} · ${KM(t.km)}`
        + (t.vehicles.company_car + t.vehicles.bike ? ` · ${tr('без пари за гориво', 'no fuel money')}: ${t.vehicles.company_car + t.vehicles.bike} ${plural(t.vehicles.company_car + t.vehicles.bike, 'ден', 'дни', 'day', 'days')}` : '')),
    vehicleTile(t),
    tile(tr('Бакшиши (кеш)', 'Tips (cash)'), m(t.tips), tr('от броенето в края', 'from the count at the end')),
    tile(tr('Онлайн бакшиши', 'Online tips'), m(t.onlineTips), tr('от Happy', 'from Happy')),
    tile(tr('Нето (след данъци)', 'Net (after tax)'), m(t.net), `${tr('бруто', 'gross')} ${m(t.grossNet)}` + (t.perHour != null ? ` · ${m(t.perHour)}/${tr('ч', 'h')} · ${hm(t.hours)}` : ''), 'accent'),
    tile(tr('В брой / онлайн', 'Cash / online'), `${t.cashOrders} / ${t.paidOrders}`, `${m(t.cashCollected)} / ${m(t.paidOnline)}`),
    tile(tr('Торби', 'Bags'), n0(t.bags)),
    tile(tr('Средно до доставка', 'Average to delivery'), dt.taken != null ? MIN(dt.taken) : '—', dt.road != null ? `${tr('от ресторанта', 'from the restaurant')} ${MIN(dt.road)}` : null),
    tile(tr('Дължи на ресторанти', 'Owed to restaurants'), m(t.owed), t.days - t.closed ? tr(`${t.days - t.closed} незатворени дни`, `${t.days - t.closed} ${t.days - t.closed === 1 ? 'day' : 'days'} not closed`) : tr('всички дни затворени', 'all days closed'), t.owed > 0 ? 'warn' : ''),
    problemTile(probs, state, go),
  ));

  if (state.p === 'day') {
    const d = pDays[0];
    out.push(d ? dayDetail(d, ledger.summary(d), s, m, now) : card(tr('Денят', 'The day'), state.deleted
      ? h('p', { class: 'notice deleted-day' }, tr('Денят е изтрит от телефона – вече го няма в данните.', 'This day was deleted on the phone – it is no longer in the data.'), ' ',
        h('a', { href: '#', onclick: (e) => { e.preventDefault(); go({ p: 'week' }); } }, tr('Към седмицата →', 'To the week →')))
      : h('p', { class: 'muted' }, tr('Няма смяна в този ден.', 'No shift on this day.'))));
  } else {
    // ---- Earnings per day
    if (pSums.length) {
      const best = A.bestDays(pSums, 1)[0];
      const series = pSums.length > 62 ? monthly(pSums) : pSums.map((x) => ({ label: x.date.slice(8), value: x.net, title: `${dateBg(x.date)} (${weekday(x.date)}): ${m(x.net)} · ${x.orders} ${tr('поръчки', 'orders')}`, date: x.date, mark: best && x.date === best.date }));
      out.push(card(pSums.length > 62 ? tr('Нето по месеци', 'Net by month') : tr('Нето по дни', 'Net by day'),
        barChart(series, { fmt: (v) => n0(v), labelEvery: series.length > 31 ? 3 : 1, onClick: (it) => it.date && go({ p: 'day', d: it.date }) })));
    }
  }

  // ---- By hour
  const hours = A.byHour(pDays, s, ledger.sorted);
  if (hours.some((x) => x.orders)) {
    const first = hours.findIndex((x) => x.orders);
    const last = 23 - [...hours].reverse().findIndex((x) => x.orders);
    out.push(card(tr('Заработено по час от деня', 'Earned by hour of the day'),
      barChart(hours.slice(first, last + 1).map((x) => ({ label: String(x.hour), value: x.pay, title: `${x.hour}:00–${x.hour + 1}:00 · ${x.orders} ${tr('поръчки', 'orders')} · ${m(x.pay)}` })), { fmt: (v) => n0(v) }),
      h('p', { class: 'muted small' }, tr('По часа на приемане на поръчката; всяка поръчка по тарифата на мястото ѝ в месеца.', 'By the hour the order was taken; each order at the rate of its place in the month.'))));
  }

  // ---- Week vs previous week
  if (state.p !== 'all') {
    const w = A.weekCompare(all, state.d);
    out.push(card(tr(`Седмица ${dateBg(w.cur.from)} срещу предишната`, `Week of ${dateBg(w.cur.from)} vs the previous one`),
      h('div', { class: 'legend' }, h('span', { class: 'cur' }, tr('тази', 'this')), h('span', { class: 'prev' }, tr('предишна', 'previous'))),
      compareBars([
        { label: tr('Поръчки', 'Orders'), a: w.cur.orders, b: w.prev.orders },
        { label: tr('Нето', 'Net'), a: w.cur.net, b: w.prev.net },
        { label: tr('Км', 'Km'), a: w.cur.km, b: w.prev.km },
        { label: tr('Часове', 'Hours'), a: w.cur.hours, b: w.prev.hours },
      ], { fmt: (v) => n1(v) })));
  }

  // ---- Restaurants
  const rest = A.byRestaurant(pDays, s);
  const waits = new Map(A.restaurantTimes(pDays, s).map((r) => [r.id, r]));
  out.push(card(tr('По ресторанти', 'By restaurant'), table(
    [tr('Ресторант', 'Restaurant'), { label: tr('Поръчки', 'Orders'), num: 1 }, { label: tr('В брой', 'Cash'), num: 1 }, { label: tr('Онлайн', 'Online'), num: 1 }, { label: tr('В ресторанта', 'At the restaurant'), num: 1 }, { label: tr('Офис / банка', 'Office / bank'), num: 1 }, { label: tr('Дължи', 'Owes'), num: 1 },
      { label: tr('Посещения', 'Visits'), num: 1 }, { label: tr('Чакане ср.', 'Avg. wait'), num: 1 }, { label: tr('Най-дълго', 'Longest'), num: 1 }, { label: tr('Приета → тръгнал', 'Taken → left'), num: 1 }],
    rest.map((r) => {
      const w = waits.get(r.id) || {};
      return h('tr', null, td(restLabel(s.restaurants, r.id)), td(r.orders, 1), td(m(r.cash), 1), td(m(r.paidOnline), 1),
        td(m(r.handed), 1, { title: r.lateRest ? tr(`от тях ${m(r.lateRest)} по-късно`, `of which ${m(r.lateRest)} later`) : null }), td(m(r.late), 1), td(m(r.owed), 1, { class: r.owed > 0 ? 'num warn' : 'num' }),
        td(w.visits || '—', 1), td(MIN(w.avgWait), 1), td(w.maxWait == null ? '—' : `${w.maxWait} ${tr('мин', 'min')}`, 1), td(MIN(w.avgToLeft), 1));
    }), { scroll: true }),
    h('p', { class: 'muted small' }, tr('„В ресторанта“ – предадено там (в смяната и по-късно). Чакането е от влизане до излизане от ресторанта (по GPS на приложението).', '“At the restaurant” – handed in there (during the shift and later). The wait is from entering to leaving the restaurant (by the app\'s GPS).')),
  ));

  // ---- Days list + best days
  if (state.p !== 'day') {
    const byDate = new Map(pDays.map((d) => [d.date, d]));
    out.push(card(tr('Дни', 'Days'), table(
      [tr('Дата', 'Date'), tr('Статус', 'Status'), tr('Превоз', 'Vehicle'), { label: tr('Поръчки', 'Orders'), num: 1 }, { label: tr('Поръчки €', 'Orders €'), num: 1 }, { label: tr('Км', 'Km'), num: 1 }, { label: tr('Гориво', 'Fuel'), num: 1 }, { label: tr('Бакшиши', 'Tips'), num: 1 }, { label: tr('Нето', 'Net'), num: 1 }, { label: tr('Часове', 'Hours'), num: 1 },
        { label: tr('€/ч', '€/h'), num: 1 }, { label: tr('Поръчки/ч', 'Orders/h'), num: 1 }, { label: tr('Км/поръчка', 'Km/order'), num: 1 }, { label: tr('Без поръчка', 'Idle'), num: 1 }, { label: tr('Дължи', 'Owes'), num: 1 }, tr('Проверки', 'Checks')],
      pSums.filter(A.worked).slice().reverse().map((x) => {
        const ds = A.dayStats(byDate.get(x.date), x);
        const pd = probs.days.find((p) => p.date === x.date);
        return h('tr', { class: 'click', onclick: () => go({ p: 'day', d: x.date }) },
          td(`${dateBg(x.date)} ${weekday(x.date)}`), td(h('span', { class: `badge ${x.status}` }, STATUS[x.status] || x.status)), td(vehicleBadge(x.vehicle, true)),
          td(x.orders + (x.bonusOrders ? ` +${x.bonusOrders}` : ''), 1), td(m(x.orderPay), 1), td(n1(x.km), 1), td(m(x.fuel), 1),
          td(x.tips == null ? '—' : m(x.tips), 1), td(m(x.net), 1), td(x.hours == null ? '—' : n1(x.hours), 1),
          td(ds.perHour == null ? '—' : m(ds.perHour), 1), td(n1(ds.ordersPerHour), 1), td(n1(ds.kmPerOrder), 1), td(ds.idleMin == null ? '—' : hm(ds.idleMin / 60), 1),
          td(x.owed ? m(x.owed) : '', 1, { class: x.owed > 0 ? 'num warn' : 'num' }),
          td(pd ? h('span', { class: `chk chk-${pd.errors ? 'error' : 'warn'}`, title: tr(`${pd.errors} с грешка, ${pd.warns} с предупреждение`, `${pd.errors} with an error, ${pd.warns} with a warning`) }, `${pd.errors ? '✖' : '⚠'} ${pd.count}`) : ''));
      }),
      { empty: tr('Няма смени в периода.', 'No shifts in the period.'), scroll: true })));
    const best = A.bestDays(pSums, 5);
    if (best.length) out.push(card(tr('Най-добри дни', 'Best days'), h('ol', { class: 'best' }, best.map((x) =>
      h('li', { class: 'click', onclick: () => go({ p: 'day', d: x.date }) }, h('b', null, m(x.net)), ` ${dateBg(x.date)} ${weekday(x.date)} · ${x.orders} ${tr('поръчки', 'orders')} · ${KM(x.km)}`)))));
  }

  // ---- Settlements (отчет)
  const owedNow = A.owedToOffice(ledger.sorted);
  const owedRows = Object.entries(owedNow).map(([rid, v]) => h('tr', null, td(restLabel(s.restaurants, rid)), td(m(v), 1)));
  const hist = A.settlementHistory(pDays, s);
  out.push(card(tr('Отчети', 'Settlements'),
    h('h3', null, tr('Дължи в момента (всички дни)', 'Owed right now (all days)')),
    table([tr('Ресторант', 'Restaurant'), { label: tr('Сума', 'Amount'), num: 1 }], owedRows, { empty: tr('Нищо – всичко е предадено.', 'Nothing – everything is handed in.') }),
    h('h3', null, tr('История в периода', 'History in the period')),
    table([tr('Кога', 'When'), tr('За ден', 'For day'), tr('Къде', 'Where'), tr('Ресторант', 'Restaurant'), { label: tr('Сума', 'Amount'), num: 1 }, tr('Бележка', 'Note')],
      hist.slice(0, 300).map((x) => h('tr', null, td(`${dateBg(A.sofiaDate(x.t))} ${A.fmtTime(x.t)}`), td(dateBg(x.date)),
        td(x.place + (x.late ? tr(' (по-късно)', ' (later)') : '')), td(x.rid ? restLabel(s.restaurants, x.rid, 22) : x.restaurant), td(m(x.amount), 1), td(x.note))),
      { empty: tr('Няма отчети в периода.', 'No settlements in the period.'), scroll: true })));

  if (ho) out.push(handoverSection(ho));

  // ---- Map
  out.push(card(tr('Карта', 'Map'), mapCard(s, A.mapPoints(pDays))));

  root.replaceChildren(...out);
}

function monthly(sums) {
  const m = new Map();
  for (const x of sums) {
    const k = x.date.slice(0, 7);
    m.set(k, (m.get(k) || 0) + x.net);
  }
  return [...m].map(([k, v]) => ({ label: k.slice(5) + '.' + k.slice(2, 4), value: A.r2(v) }));
}

/** "Проблемни поръчки" tile: click → the checks of the day (day view) or the newest day with problems. */
function problemTile(probs, state, go) {
  const el = tile(tr('Проблемни поръчки', 'Problem orders'), n0(probs.count),
    probs.count ? tr(`${probs.errors} с грешка · ${probs.warns} с предупреждение`, `${probs.errors} with an error · ${probs.warns} with a warning`) + ` · ${probs.days.length} ${plural(probs.days.length, 'ден', 'дни', 'day', 'days')}` : tr('няма грешки и предупреждения', 'no errors or warnings'),
    probs.count ? (probs.errors ? 'bad click' : 'warn click') : '');
  if (probs.count) {
    el.title = state.p === 'day' ? tr('Към проверките на деня', 'To the checks of the day') : tr(`Към ${dateBg(probs.days[0].date)} (най-новия ден с проблем); дните са отбелязани в таблицата „Дни“`, `To ${dateBg(probs.days[0].date)} (the newest day with a problem); the days are marked in the “Days” table`);
    el.addEventListener('click', () => {
      if (state.p === 'day') document.getElementById('checks')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else go({ p: 'day', d: probs.days[0].date });
    });
  }
  return el;
}

const LV_CLASS = { error: 'error', warn: 'warn', info: 'info' };

/** "Проверки": the app's own check results for the day (errors first). */
function checksCard(audit, noOf) {
  const order = { error: 0, warn: 1, info: 2 };
  const items = [...audit].sort((a, b) => order[a.lv] - order[b.lv]);
  const n = (lv) => audit.filter((a) => a.lv === lv).length;
  return h('div', { class: 'span2', id: 'checks' }, card(`${tr('Проверки', 'Checks')} (${audit.length})`,
    audit.length ? [
      h('p', { class: 'small' }, h('span', { class: 'chk chk-error' }, `✖ ${n('error')} ${tr('грешки', 'errors')}`), ' ', h('span', { class: 'chk chk-warn' }, `⚠ ${n('warn')} ${tr('предупреждения', 'warnings')}`), ' ', h('span', { class: 'chk chk-info' }, `${n('info')} ${C.LEVEL.info}`)),
      h('ul', { class: 'audit' }, items.map((a) => h('li', { class: `lv-${LV_CLASS[a.lv]}` },
        h('span', { class: 'lv' }, C.LEVEL[a.lv]),
        h('b', null, a.o == null ? tr('Денят', 'The day') : noOf(a.o)),
        h('span', null, a.m))))]
      : h('p', { class: 'muted' }, tr('Няма резултати от проверките за този ден (по-старите дни ги нямат).', 'No check results for this day (older days do not have them).'))));
}

/** Every field of one order + its change history. */
function orderDetail(raw, o, badge, audit, s, m) {
  const T = A.fmtTime;
  const chk = Number.isInteger(raw.chk) ? raw.chk : 0;
  const flags = Array.isArray(raw.flags) ? raw.flags : [];
  const hist = C.historyRows(raw, s);
  const dd = (label, v) => (v == null || v === '' ? null : [h('dt', null, label), h('dd', null, v)]);
  return h('div', { class: 'od' },
    h('dl', { class: 'kv' },
      dd(tr('Поръчка', 'Order'), `№${o.no}${o.ext ? ` · ${tr('Happy №', 'Happy #')} ${o.ext}` : ''}${raw.src === 'AUTO' ? tr(' · автоматично', ' · automatic') : tr(' · ръчно добавена', ' · added by hand')}`),
      dd(tr('Ресторант', 'Restaurant'), restLabel(s.restaurants, raw.r ?? '', 26)),
      dd(tr('Ресторант – източник', 'Restaurant – source'), raw.rFrom ? C.R_FROM[raw.rFrom] || raw.rFrom : '—'),
      dd(tr('Клиент', 'Customer'), o.cust || '—'),
      dd(tr('Адрес', 'Address'), o.addr || '—'),
      dd(tr('Сума', 'Amount'), m(o.amount)),
      dd(tr('Плащане', 'Payment'), `${C.payText(raw.pay)}${raw.payFrom ? ` · ${C.PAY_FROM[raw.payFrom] || raw.payFrom}` : ''}`),
      dd(tr('Бакшиш', 'Tip'), o.tip == null ? '—' : m(o.tip)),
      dd(tr('Торби', 'Bags'), o.bags ?? '—'),
      dd(tr('Приета', 'Taken'), T(o.at)), dd(tr('Тръгнал от ресторанта', 'Left the restaurant'), T(o.left)), dd(tr('При клиента', 'At the customer'), T(o.arr)), dd(tr('Доставена', 'Delivered'), T(o.del)), dd(tr('Тръгнал от клиента', 'Left the customer'), T(raw.dep)),
      dd(tr('Км до адреса', 'Km to the address'), o.leg == null ? '—' : KM(o.leg)),
      dd(tr('Бележка', 'Note'), raw.note || null),
      dd(tr('Проверка', 'Check'), h('span', null, h('span', { class: `chk chk-${badge.kind}` }, badge.text), ' ', chk ? C.checkedText(chk) : tr('не е потвърдена от картата на поръчката', 'not confirmed by the order card'))),
      dd(tr('Флагове', 'Flags'), flags.length ? h('span', null, flags.map((f) => h('span', { class: 'flag' }, C.flagText(f)))) : tr('няма', 'none')),
      audit && audit.items.length ? dd(tr('Бележки от проверката', 'Check notes'), h('ul', { class: 'audit' }, audit.items.map((a) => h('li', { class: `lv-${LV_CLASS[a.lv]}` }, h('span', { class: 'lv' }, C.LEVEL[a.lv]), h('span', null, a.m))))) : null),
    h('div', null,
      h('h3', null, `${tr('История на промените', 'Change history')} (${hist.length})`),
      hist.length ? h('ol', { class: 'timeline hist' }, hist.map((e) => h('li', null, h('time', null, e.time), h('span', null, e.text))))
        : h('p', { class: 'muted small' }, tr('Няма записана история (по-старите версии на приложението не я пазят).', 'No history recorded (older app versions do not keep it).'))));
}

const SETTLE_CLASS = { RESTAURANT: 'ok', OFFICE: 'ok', BANK: 'ok', CLOSED: 'warn', MISSED: 'bad', WAITING: 'muted' };

/** "Отчет по ресторанти" of one day (settle.js). */
function settleCard(d, s, m, now) {
  const rows = settleRows(d, s.restaurants, now);
  if (!rows.length) return null;
  const T = A.fmtTime;
  return h('div', { class: 'span2' }, card(tr('Отчет по ресторанти (в брой)', 'Settlement by restaurant (cash)'), table(
    [tr('Ресторант', 'Restaurant'), { label: tr('Събрано', 'Collected'), num: 1 }, tr('Предадено в ресторанта', 'Handed in at the restaurant'), tr('Затворен → към офиса', 'Closed → to the office'), tr('Срок на ресторанта', 'Restaurant deadline'), { label: tr('Офис / банка', 'Office / bank'), num: 1 }, { label: tr('Остава', 'Left'), num: 1 }, tr('Статус', 'Status')],
    rows.map((r) => h('tr', null,
      td(restLabel(s.restaurants, r.restaurant)), td(m(r.cash), 1),
      td(r.handed ? `${m(r.handed)}${r.handedAt ? tr(' в ', ' at ') + T(r.handedAt) : ''}${r.lateRest ? ` (${tr('по-късно', 'later')} ${m(r.lateRest)})` : ''}` : '—'),
      td(r.closedAt ? tr(`затворен в ${T(r.closedAt)} → към офиса`, `closed at ${T(r.closedAt)} → to the office`) : '—'),
      td(r.untilText),
      td(r.office + r.bank ? m(A.r2(r.office + r.bank)) : '—', 1),
      td(r.owed ? m(r.owed) : '—', 1, { class: r.owed > 0 ? 'num warn' : 'num' }),
      td(h('span', { class: `st st-${SETTLE_CLASS[r.status]}` }, r.statusText)))),
    { scroll: true }),
    h('p', { class: 'muted small' }, tr('Всеки ресторант приема парите на шофьора до своя час същия ден (напр. Ян Палах до 23:15, другите до 23:50). ',
      'Each restaurant takes the driver\'s cash until its own time the same day (e.g. Yan Palah until 23:15, the others until 23:50). '),
    tr('Ако ресторантът е затворен или срокът е изпуснат, парите отиват в офиса.', 'If the restaurant is closed or the deadline is missed, the cash goes to the office.'))));
}

function dayDetail(d, x, s, m, now = Date.now()) {
  const tl = A.timeline(d, s);
  const ds = A.dayStats(d, x);
  const ors = A.orderRows(d, s);
  const audit = C.auditOf(d);
  const byOrder = C.auditByOrder(d);
  const rawById = new Map((d.orders || []).map((o) => [String(o.id), o]));
  const noOf = (id) => {
    const o = ors.find((r) => String(r.id) === String(id));
    return o ? `№${o.no}${o.ext ? ` (${o.ext})` : ''}` : `${tr('поръчка', 'order')} ${id}`;
  };
  const park = A.parkingRows(d);
  const T = A.fmtTime;
  const KIND = { shift: tr('Смяна', 'Shift'), order: tr('Поръчка', 'Order'), event: tr('Събитие', 'Event'), parking: tr('Паркинг', 'Parking'), cash: tr('Пари', 'Cash') };
  return h('div', { class: 'grid2' },
    card(`${tr('Ден', 'Day')} ${dateBg(d.date)} (${weekday(d.date)})`,
      h('dl', { class: 'kv' },
        h('dt', null, tr('Статус', 'Status')), h('dd', null, h('span', { class: `badge ${x.status}` }, STATUS[x.status] || x.status), x.settled ? tr(' · отчетен', ' · settled') : ''),
        h('dt', null, tr('Смяна', 'Shift')), h('dd', null, `${A.fmtTime(x.startedAt)} – ${A.fmtTime(x.endedAt)}`, d.breakMin ? ` (${tr('почивка', 'break')} ${d.breakMin} ${tr('мин', 'min')})` : ''),
        h('dt', null, tr('Превоз', 'Vehicle')), h('dd', { class: 'day-vehicle' }, vehicleBadge(x.vehicle), d.vehicle ? null : h('small', { class: 'muted' }, tr(' (не е записан – приема се собствена кола)', ' (not recorded – taken as own car)'))),
        h('dt', null, tr('Поръчки', 'Orders')), h('dd', null, `${x.orders}${x.bonusOrders ? ` + ${x.bonusOrders} ${tr('от шефа', 'from the boss')}` : ''} → ${m(x.orderPay)}`
          + (x.vehicle === 'bike' ? tr(` (велосипед: ${s.bikePayLow.toFixed(2)} / ${s.bikePayHigh.toFixed(2)} на поръчка)`, ` (bike: ${s.bikePayLow.toFixed(2)} / ${s.bikePayHigh.toFixed(2)} per order)`) : '')
          + ` · ${tr('след данък', 'after tax')} ${PCT(s.salaryTaxPct)}: ${m(x.orderPayNet)}`),
        h('dt', null, tr('Км / гориво', 'Km / fuel')), h('dd', null, `${KM(x.km)}${d.kmManual != null ? tr(' (ръчно)', ' (manual)') : ''} → `
          + (x.vehicle === 'own_car' ? `${m(x.fuel)} · ${tr('след данък', 'after tax')} ${PCT(s.fuelTaxPct)}: ${m(x.fuelNet)}` : tr(...NO_FUEL[x.vehicle]))),
        h('dt', null, tr('Начало / край каса', 'Start / end cash')), h('dd', null, `${m(x.startCash)} → ${x.cashCounted ? m(x.endCash) : tr('не е броено', 'not counted')}`),
        h('dt', null, tr('Събрано в брой', 'Collected in cash')), h('dd', null, `${m(x.cashCollected)} (${tr('предадено', 'handed in')} ${m(x.handedOver)})`),
        h('dt', null, tr('Разходи', 'Expenses')), h('dd', null, m(x.spent), (d.expenses || []).length ? ` (${d.expenses.map((e) => e.label).join(', ')})` : ''),
        h('dt', null, tr('Бакшиши', 'Tips')), h('dd', null, `${x.tips == null ? '—' : m(x.tips)} ${tr('в брой', 'cash')} · ${m(x.onlineTips)} ${tr('онлайн', 'online')}`),
        h('dt', null, tr('Нето (след данъци)', 'Net (after tax)')), h('dd', null, h('b', null, m(x.net)), ` · ${tr('бруто', 'gross')} ${m(x.grossNet)}`),
        h('dt', null, tr('Активни часове', 'Active hours')), h('dd', null, hm(ds.hours)),
        h('dt', null, tr('На час', 'Per hour')), h('dd', null, `${ds.perHour == null ? '—' : m(ds.perHour)} · ${n1(ds.ordersPerHour)} ${tr('поръчки/ч', 'orders/h')}`),
        h('dt', null, tr('Км на поръчка', 'Km per order')), h('dd', null, ds.kmPerOrder == null ? '—' : KM(ds.kmPerOrder)),
        h('dt', null, tr('С поръчка / без', 'With an order / idle')), h('dd', null, `${ds.busyMin == null ? '—' : hm(ds.busyMin / 60)} / ${ds.idleMin == null ? '—' : hm(ds.idleMin / 60)}`, ds.avgGapMin != null ? tr(` (средно ${n1(ds.avgGapMin)} мин между доставка и следваща поръчка)`, ` (on average ${n1(ds.avgGapMin)} min between a delivery and the next order)`) : ''),
        h('dt', null, tr('Дължи', 'Owes')), h('dd', { class: x.owed > 0 ? 'warn' : '' }, m(x.owed)),
        d.note ? [h('dt', null, tr('Бележка', 'Note')), h('dd', null, d.note)] : null,
        d.closeReason ? [h('dt', null, tr('Затворен без броене', 'Closed without a count')), h('dd', null, d.closeReason)] : null,
      )),
    card(tr('Хронология', 'Timeline'), tl.length ? h('ol', { class: 'timeline' }, tl.map((e) =>
      h('li', { class: `k-${e.kind}` }, h('time', null, A.fmtTime(e.t)), h('span', { class: 'kind' }, KIND[e.kind]), h('b', null, e.label), e.detail ? h('small', null, e.detail) : null)))
      : h('p', { class: 'muted' }, tr('Няма записани събития.', 'No events recorded.'))),
    checksCard(audit, noOf),
    h('div', { class: 'span2' }, card(`${tr('Поръчки', 'Orders')} (${ors.length})`, table(
      ['№', tr('Проверка', 'Check'), tr('Happy №', 'Happy #'), tr('Ресторант', 'Restaurant'), tr('Клиент', 'Customer'), tr('Адрес', 'Address'), tr('Плащане', 'Payment'), { label: tr('Сума', 'Amount'), num: 1 }, { label: tr('Бакшиш', 'Tip'), num: 1 }, { label: tr('Торби', 'Bags'), num: 1 },
        tr('Приета', 'Taken'), tr('Тръгнал', 'Left'), tr('При клиента', 'At the customer'), tr('Доставена', 'Delivered'), { label: tr('Приета→тръгнал', 'Taken→left'), num: 1 }, { label: tr('Път', 'Road'), num: 1 }, { label: tr('На адреса', 'At the door'), num: 1 }, { label: tr('Общо', 'Total'), num: 1 }, { label: tr('Км', 'Km'), num: 1 }],
      ors.flatMap((o) => {
        const raw = rawById.get(String(o.id)) || {};
        const b = C.orderBadge(raw, byOrder.get(String(o.id)));
        const detail = h('tr', { class: 'odetail', hidden: true });
        const row = h('tr', { class: 'click', 'data-oid': String(o.id), title: tr('Натисни за всички данни на поръчката', 'Click for all the data of the order'), 'aria-expanded': 'false', onclick: () => {
          const show = detail.hidden;
          if (show && !detail.firstChild) detail.append(h('td', { colspan: 19 }, orderDetail(raw, o, b, byOrder.get(String(o.id)), s, m)));
          detail.hidden = !show;
          row.setAttribute('aria-expanded', String(show));
        } },
        td(o.no), td(h('span', { class: `chk chk-${b.kind}`, title: b.title }, b.text)), td(o.ext || '—'), td(restLabel(s.restaurants, raw.r ?? o.restaurant, 22)), td(o.cust || '—'), td(o.addr || '—'),
        td(C.payText(o.pay === 'CASH' ? 'CASH' : 'PAID')), td(m(o.amount), 1), td(o.tip == null ? '—' : m(o.tip), 1), td(o.bags ?? '—', 1),
        td(T(o.at)), td(T(o.left)), td(T(o.arr)), td(T(o.del)), td(MIN(o.toLeft), 1), td(MIN(o.road), 1), td(MIN(o.door), 1), td(MIN(o.total), 1), td(n1(o.leg), 1));
        return [row, detail];
      }),
      { empty: tr('Няма поръчки.', 'No orders.'), scroll: true }),
      h('p', { class: 'muted small' }, tr('„—“ = приложението не е записало този момент. Натисни поръчка за всички данни и историята на промените. ',
        '“—” = the app did not record this moment. Click an order for all its data and the change history. '),
      tr('Проверка: ✓ ×N – картата на поръчката е прочетена и съвпада N пъти; ⚠ – предупреждение; ✖ – грешка; ? – не е потвърдена от картата.',
        'Check: ✓ ×N – the order card was read and matched N times; ⚠ – warning; ✖ – error; ? – not confirmed by the card.')))),
    settleCard(d, s, m, now),
    park.length ? card(`${tr('Паркинг', 'Parking')} (${park.length})`, table([tr('Влезе', 'In'), tr('Излезе', 'Out'), { label: tr('Минути', 'Minutes'), num: 1 }, tr('Аларма', 'Alarm')],
      park.map((p) => h('tr', null, td(T(p.in)), td(p.out ? T(p.out) : tr('още вътре', 'still inside')), td(p.min ?? '—', 1), td(p.alarm ? tr('да', 'yes') : '')))))
      : null,
    h('div', { class: 'span2' }, card(tr('Карта на деня – маршрут и поръчки', 'Map of the day – route and orders'), mapCard(s, A.mapPoints([d]), { day: true }))),
  );
}
