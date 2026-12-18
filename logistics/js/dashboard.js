// One driver's dashboard: period picker, totals, charts, restaurants, settlements, timeline, map.
import * as A from './agg.js';
import { h, card, table, td, money, n1, n0, dateBg, weekday, hm, STATUS } from './dom.js';
import { barChart, compareBars } from './charts.js';
import { mapCard } from './map.js';
import { handoverState, handoverTop, handoverSection, topVisible } from './handoverUi.js';
import { restLabel } from './rest.js';
import * as C from './checks.js';
import { settleRows } from './settle.js';
import { officeHours, officeStatus, sofiaMs, sofiaParts } from './office.js';

export const PERIODS = [['day', 'Ден'], ['week', 'Седмица'], ['month', 'Месец'], ['all', 'От началото']];

/** Period picker. state = { p, d }; go(newState) navigates. */
export function periodBar(state, settings, days, go, today) {
  const r = A.periodRange(state.p, state.d, settings, days);
  return h('div', { class: 'periodbar' },
    h('div', { class: 'seg', role: 'tablist' }, PERIODS.map(([k, label]) =>
      h('button', { class: state.p === k ? 'on' : '', 'aria-pressed': String(state.p === k), onclick: () => go({ p: k }) }, label))),
    state.p !== 'all' ? h('div', { class: 'nav' },
      h('button', { title: 'Назад', onclick: () => go({ d: A.shiftAnchor(state.p, state.d, -1) }) }, '‹'),
      h('strong', null, r.label),
      h('button', { title: 'Напред', onclick: () => go({ d: A.shiftAnchor(state.p, state.d, 1) }) }, '›'),
      h('button', { class: 'ghost', onclick: () => go({ d: today }) }, 'Днес'),
      h('input', { type: 'date', value: state.d, onchange: (e) => e.target.value && go({ d: e.target.value }), 'aria-label': 'Дата' }),
    ) : h('div', { class: 'nav' }, h('strong', null, r.label)));
}

const tile = (label, value, sub, cls = '') => h('div', { class: `tile ${cls}` }, h('span', { class: 'tl' }, label), h('b', null, value), sub ? h('small', null, sub) : null);

const MIN = (v) => (v == null ? '—' : `${n1(v)} мин`);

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
  if (!settingsJson) out.push(h('p', { class: 'muted small' }, 'Няма качени настройки от приложението – използват се стандартните (1,33 / 1,99 €, 400 поръчки, 0,20 €/км).'));

  // ---- Totals
  out.push(h('div', { class: 'tiles' },
    tile('Поръчки', n0(t.orders), t.bonusOrders ? `+ ${t.bonusOrders} от шефа` : `${t.days} работни дни`),
    tile('За поръчките', m(t.orderPay), `${s.payLow.toFixed(2)} / ${s.payHigh.toFixed(2)} след ${s.tierLimit}-та`),
    tile('Гориво', m(t.fuel), `${n1(t.km)} км`),
    tile('Бакшиши (кеш)', m(t.tips), 'от броенето в края'),
    tile('Онлайн бакшиши', m(t.onlineTips), 'от Happy'),
    tile('Нето', m(t.net), t.perHour != null ? `${m(t.perHour)}/ч · ${hm(t.hours)}` : null, 'accent'),
    tile('В брой / онлайн', `${t.cashOrders} / ${t.paidOrders}`, `${m(t.cashCollected)} / ${m(t.paidOnline)}`),
    tile('Торби', n0(t.bags)),
    tile('Средно до доставка', dt.taken != null ? `${n1(dt.taken)} мин` : '—', dt.road != null ? `от ресторанта ${n1(dt.road)} мин` : null),
    tile('Дължи на ресторанти', m(t.owed), t.days - t.closed ? `${t.days - t.closed} незатворени дни` : 'всички дни затворени', t.owed > 0 ? 'warn' : ''),
    problemTile(probs, state, go),
  ));

  if (state.p === 'day') {
    const d = pDays[0];
    out.push(d ? dayDetail(d, ledger.summary(d), s, m, now) : card('Денят', h('p', { class: 'muted' }, 'Няма смяна в този ден.')));
  } else {
    // ---- Earnings per day
    if (pSums.length) {
      const best = A.bestDays(pSums, 1)[0];
      const series = pSums.length > 62 ? monthly(pSums) : pSums.map((x) => ({ label: x.date.slice(8), value: x.net, title: `${dateBg(x.date)} (${weekday(x.date)}): ${m(x.net)} · ${x.orders} поръчки`, date: x.date, mark: best && x.date === best.date }));
      out.push(card(pSums.length > 62 ? 'Нето по месеци' : 'Нето по дни',
        barChart(series, { fmt: (v) => n0(v), labelEvery: series.length > 31 ? 3 : 1, onClick: (it) => it.date && go({ p: 'day', d: it.date }) })));
    }
  }

  // ---- By hour
  const hours = A.byHour(pDays, s, ledger.sorted);
  if (hours.some((x) => x.orders)) {
    const first = hours.findIndex((x) => x.orders);
    const last = 23 - [...hours].reverse().findIndex((x) => x.orders);
    out.push(card('Заработено по час от деня',
      barChart(hours.slice(first, last + 1).map((x) => ({ label: String(x.hour), value: x.pay, title: `${x.hour}:00–${x.hour + 1}:00 · ${x.orders} поръчки · ${m(x.pay)}` })), { fmt: (v) => n0(v) }),
      h('p', { class: 'muted small' }, 'По часа на приемане на поръчката; всяка поръчка по тарифата на мястото ѝ в месеца.')));
  }

  // ---- Week vs previous week
  if (state.p !== 'all') {
    const w = A.weekCompare(all, state.d);
    out.push(card(`Седмица ${dateBg(w.cur.from)} срещу предишната`,
      h('div', { class: 'legend' }, h('span', { class: 'cur' }, 'тази'), h('span', { class: 'prev' }, 'предишна')),
      compareBars([
        { label: 'Поръчки', a: w.cur.orders, b: w.prev.orders },
        { label: 'Нето', a: w.cur.net, b: w.prev.net },
        { label: 'Км', a: w.cur.km, b: w.prev.km },
        { label: 'Часове', a: w.cur.hours, b: w.prev.hours },
      ], { fmt: (v) => n1(v) })));
  }

  // ---- Restaurants
  const rest = A.byRestaurant(pDays, s);
  const waits = new Map(A.restaurantTimes(pDays, s).map((r) => [r.id, r]));
  out.push(card('По ресторанти', table(
    ['Ресторант', { label: 'Поръчки', num: 1 }, { label: 'В брой', num: 1 }, { label: 'Онлайн', num: 1 }, { label: 'В ресторанта', num: 1 }, { label: 'Офис / банка', num: 1 }, { label: 'Дължи', num: 1 },
      { label: 'Посещения', num: 1 }, { label: 'Чакане ср.', num: 1 }, { label: 'Най-дълго', num: 1 }, { label: 'Приета → тръгнал', num: 1 }],
    rest.map((r) => {
      const w = waits.get(r.id) || {};
      return h('tr', null, td(restLabel(s.restaurants, r.id)), td(r.orders, 1), td(m(r.cash), 1), td(m(r.paidOnline), 1),
        td(m(r.handed), 1, { title: r.lateRest ? `от тях ${m(r.lateRest)} по-късно` : null }), td(m(r.late), 1), td(m(r.owed), 1, { class: r.owed > 0 ? 'num warn' : 'num' }),
        td(w.visits || '—', 1), td(MIN(w.avgWait), 1), td(w.maxWait == null ? '—' : `${w.maxWait} мин`, 1), td(MIN(w.avgToLeft), 1));
    }), { scroll: true }),
    h('p', { class: 'muted small' }, '„В ресторанта“ – предадено там (в смяната и по-късно). Чакането е от влизане до излизане от ресторанта (по GPS на приложението).'),
  ));

  // ---- Days list + best days
  if (state.p !== 'day') {
    const byDate = new Map(pDays.map((d) => [d.date, d]));
    out.push(card('Дни', table(
      ['Дата', 'Статус', { label: 'Поръчки', num: 1 }, { label: 'Поръчки €', num: 1 }, { label: 'Км', num: 1 }, { label: 'Гориво', num: 1 }, { label: 'Бакшиши', num: 1 }, { label: 'Нето', num: 1 }, { label: 'Часове', num: 1 },
        { label: '€/ч', num: 1 }, { label: 'Поръчки/ч', num: 1 }, { label: 'Км/поръчка', num: 1 }, { label: 'Без поръчка', num: 1 }, { label: 'Дължи', num: 1 }, 'Проверки'],
      pSums.filter(A.worked).slice().reverse().map((x) => {
        const ds = A.dayStats(byDate.get(x.date), x);
        const pd = probs.days.find((p) => p.date === x.date);
        return h('tr', { class: 'click', onclick: () => go({ p: 'day', d: x.date }) },
          td(`${dateBg(x.date)} ${weekday(x.date)}`), td(h('span', { class: `badge ${x.status}` }, STATUS[x.status] || x.status)),
          td(x.orders + (x.bonusOrders ? ` +${x.bonusOrders}` : ''), 1), td(m(x.orderPay), 1), td(n1(x.km), 1), td(m(x.fuel), 1),
          td(x.tips == null ? '—' : m(x.tips), 1), td(m(x.net), 1), td(x.hours == null ? '—' : n1(x.hours), 1),
          td(ds.perHour == null ? '—' : m(ds.perHour), 1), td(n1(ds.ordersPerHour), 1), td(n1(ds.kmPerOrder), 1), td(ds.idleMin == null ? '—' : hm(ds.idleMin / 60), 1),
          td(x.owed ? m(x.owed) : '', 1, { class: x.owed > 0 ? 'num warn' : 'num' }),
          td(pd ? h('span', { class: `chk chk-${pd.errors ? 'error' : 'warn'}`, title: `${pd.errors} с грешка, ${pd.warns} с предупреждение` }, `${pd.errors ? '✖' : '⚠'} ${pd.count}`) : ''));
      }),
      { empty: 'Няма смени в периода.', scroll: true })));
    const best = A.bestDays(pSums, 5);
    if (best.length) out.push(card('Най-добри дни', h('ol', { class: 'best' }, best.map((x) =>
      h('li', { class: 'click', onclick: () => go({ p: 'day', d: x.date }) }, h('b', null, m(x.net)), ` ${dateBg(x.date)} ${weekday(x.date)} · ${x.orders} поръчки · ${n1(x.km)} км`)))));
  }

  // ---- Settlements (отчет)
  const owedNow = A.owedToOffice(ledger.sorted);
  const owedRows = Object.entries(owedNow).map(([rid, v]) => h('tr', null, td(restLabel(s.restaurants, rid)), td(m(v), 1)));
  const hist = A.settlementHistory(pDays, s);
  out.push(card('Отчети',
    h('h3', null, 'Дължи в момента (всички дни)'),
    table(['Ресторант', { label: 'Сума', num: 1 }], owedRows, { empty: 'Нищо – всичко е предадено.' }),
    h('h3', null, 'История в периода'),
    table(['Кога', 'За ден', 'Къде', 'Ресторант', { label: 'Сума', num: 1 }, 'Бележка'],
      hist.slice(0, 300).map((x) => h('tr', null, td(`${dateBg(A.sofiaDate(x.t))} ${A.fmtTime(x.t)}`), td(dateBg(x.date)),
        td(x.place + (x.late ? ' (по-късно)' : '')), td(x.rid ? restLabel(s.restaurants, x.rid, 22) : x.restaurant), td(m(x.amount), 1), td(x.note))),
      { empty: 'Няма отчети в периода.', scroll: true })));

  if (ho) out.push(handoverSection(ho));

  // ---- Map
  out.push(card('Карта', mapCard(s, A.mapPoints(pDays))));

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
  const el = tile('Проблемни поръчки', n0(probs.count),
    probs.count ? `${probs.errors} с грешка · ${probs.warns} с предупреждение · ${probs.days.length} ${probs.days.length === 1 ? 'ден' : 'дни'}` : 'няма грешки и предупреждения',
    probs.count ? (probs.errors ? 'bad click' : 'warn click') : '');
  if (probs.count) {
    el.title = state.p === 'day' ? 'Към проверките на деня' : `Към ${dateBg(probs.days[0].date)} (най-новия ден с проблем); дните са отбелязани в таблицата „Дни“`;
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
  return h('div', { class: 'span2', id: 'checks' }, card(`Проверки (${audit.length})`,
    audit.length ? [
      h('p', { class: 'small' }, h('span', { class: 'chk chk-error' }, `✖ ${n('error')} грешки`), ' ', h('span', { class: 'chk chk-warn' }, `⚠ ${n('warn')} предупреждения`), ' ', h('span', { class: 'chk chk-info' }, `${n('info')} инфо`)),
      h('ul', { class: 'audit' }, items.map((a) => h('li', { class: `lv-${LV_CLASS[a.lv]}` },
        h('span', { class: 'lv' }, C.LEVEL[a.lv]),
        h('b', null, a.o == null ? 'Денят' : noOf(a.o)),
        h('span', null, a.m))))]
      : h('p', { class: 'muted' }, 'Няма резултати от проверките за този ден (по-старите дни ги нямат).')));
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
      dd('Поръчка', `№${o.no}${o.ext ? ` · Happy № ${o.ext}` : ''}${raw.src === 'AUTO' ? ' · автоматично' : ' · ръчно добавена'}`),
      dd('Ресторант', restLabel(s.restaurants, raw.r ?? '', 26)),
      dd('Ресторант – източник', raw.rFrom ? C.R_FROM[raw.rFrom] || raw.rFrom : '—'),
      dd('Клиент', o.cust || '—'),
      dd('Адрес', o.addr || '—'),
      dd('Сума', m(o.amount)),
      dd('Плащане', `${C.payText(raw.pay)}${raw.payFrom ? ` · ${C.PAY_FROM[raw.payFrom] || raw.payFrom}` : ''}`),
      dd('Бакшиш', o.tip == null ? '—' : m(o.tip)),
      dd('Торби', o.bags ?? '—'),
      dd('Приета', T(o.at)), dd('Тръгнал от ресторанта', T(o.left)), dd('При клиента', T(o.arr)), dd('Доставена', T(o.del)), dd('Тръгнал от клиента', T(raw.dep)),
      dd('Км до адреса', o.leg == null ? '—' : `${n1(o.leg)} км`),
      dd('Бележка', raw.note || null),
      dd('Проверка', h('span', null, h('span', { class: `chk chk-${badge.kind}` }, badge.text), ' ', chk ? `картата е прочетена и съвпада ${chk} ${chk === 1 ? 'път' : 'пъти'}` : 'не е потвърдена от картата на поръчката')),
      dd('Флагове', flags.length ? h('span', null, flags.map((f) => h('span', { class: 'flag' }, C.flagText(f)))) : 'няма'),
      audit && audit.items.length ? dd('Бележки от проверката', h('ul', { class: 'audit' }, audit.items.map((a) => h('li', { class: `lv-${LV_CLASS[a.lv]}` }, h('span', { class: 'lv' }, C.LEVEL[a.lv]), h('span', null, a.m))))) : null),
    h('div', null,
      h('h3', null, `История на промените (${hist.length})`),
      hist.length ? h('ol', { class: 'timeline hist' }, hist.map((e) => h('li', null, h('time', null, e.time), h('span', null, e.text))))
        : h('p', { class: 'muted small' }, 'Няма записана история (по-старите версии на приложението не я пазят).')));
}

const SETTLE_CLASS = { RESTAURANT: 'ok', OFFICE: 'ok', BANK: 'ok', CLOSED: 'warn', MISSED: 'bad', WAITING: 'muted' };

/** "Отчет по ресторанти" of one day (settle.js). */
function settleCard(d, s, m, now) {
  const rows = settleRows(d, s.restaurants, now);
  if (!rows.length) return null;
  const T = A.fmtTime;
  return h('div', { class: 'span2' }, card('Отчет по ресторанти (в брой)', table(
    ['Ресторант', { label: 'Събрано', num: 1 }, 'Предадено в ресторанта', 'Затворен → към офиса', 'Срок на ресторанта', { label: 'Офис / банка', num: 1 }, { label: 'Остава', num: 1 }, 'Статус'],
    rows.map((r) => h('tr', null,
      td(restLabel(s.restaurants, r.restaurant)), td(m(r.cash), 1),
      td(r.handed ? `${m(r.handed)}${r.handedAt ? ' в ' + T(r.handedAt) : ''}${r.lateRest ? ` (по-късно ${m(r.lateRest)})` : ''}` : '—'),
      td(r.closedAt ? `затворен в ${T(r.closedAt)} → към офиса` : '—'),
      td(r.untilText),
      td(r.office + r.bank ? m(A.r2(r.office + r.bank)) : '—', 1),
      td(r.owed ? m(r.owed) : '—', 1, { class: r.owed > 0 ? 'num warn' : 'num' }),
      td(h('span', { class: `st st-${SETTLE_CLASS[r.status]}` }, r.statusText)))),
    { scroll: true }),
    h('p', { class: 'muted small' }, 'Всеки ресторант приема парите на шофьора до своя час същия ден (напр. Ян Палах до 23:15, другите до 23:50). ',
      'Ако ресторантът е затворен или срокът е изпуснат, парите отиват в офиса.')));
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
    return o ? `№${o.no}${o.ext ? ` (${o.ext})` : ''}` : `поръчка ${id}`;
  };
  const park = A.parkingRows(d);
  const T = A.fmtTime;
  const KIND = { shift: 'Смяна', order: 'Поръчка', event: 'Събитие', parking: 'Паркинг', cash: 'Пари' };
  return h('div', { class: 'grid2' },
    card(`Ден ${dateBg(d.date)} (${weekday(d.date)})`,
      h('dl', { class: 'kv' },
        h('dt', null, 'Статус'), h('dd', null, h('span', { class: `badge ${x.status}` }, STATUS[x.status] || x.status), x.settled ? ' · отчетен' : ''),
        h('dt', null, 'Смяна'), h('dd', null, `${A.fmtTime(x.startedAt)} – ${A.fmtTime(x.endedAt)}`, d.breakMin ? ` (почивка ${d.breakMin} мин)` : ''),
        h('dt', null, 'Поръчки'), h('dd', null, `${x.orders}${x.bonusOrders ? ` + ${x.bonusOrders} от шефа` : ''} → ${m(x.orderPay)}`),
        h('dt', null, 'Км / гориво'), h('dd', null, `${n1(x.km)} км → ${m(x.fuel)}${d.kmManual != null ? ' (ръчно)' : ''}`),
        h('dt', null, 'Начало / край каса'), h('dd', null, `${m(x.startCash)} → ${x.cashCounted ? m(x.endCash) : 'не е броено'}`),
        h('dt', null, 'Събрано в брой'), h('dd', null, `${m(x.cashCollected)} (предадено ${m(x.handedOver)})`),
        h('dt', null, 'Разходи'), h('dd', null, m(x.spent), (d.expenses || []).length ? ` (${d.expenses.map((e) => e.label).join(', ')})` : ''),
        h('dt', null, 'Бакшиши'), h('dd', null, `${x.tips == null ? '—' : m(x.tips)} в брой · ${m(x.onlineTips)} онлайн`),
        h('dt', null, 'Нето'), h('dd', null, h('b', null, m(x.net))),
        h('dt', null, 'Активни часове'), h('dd', null, hm(ds.hours)),
        h('dt', null, 'На час'), h('dd', null, `${ds.perHour == null ? '—' : m(ds.perHour)} · ${n1(ds.ordersPerHour)} поръчки/ч`),
        h('dt', null, 'Км на поръчка'), h('dd', null, ds.kmPerOrder == null ? '—' : `${n1(ds.kmPerOrder)} км`),
        h('dt', null, 'С поръчка / без'), h('dd', null, `${ds.busyMin == null ? '—' : hm(ds.busyMin / 60)} / ${ds.idleMin == null ? '—' : hm(ds.idleMin / 60)}`, ds.avgGapMin != null ? ` (средно ${n1(ds.avgGapMin)} мин между доставка и следваща поръчка)` : ''),
        h('dt', null, 'Дължи'), h('dd', { class: x.owed > 0 ? 'warn' : '' }, m(x.owed)),
        d.note ? [h('dt', null, 'Бележка'), h('dd', null, d.note)] : null,
        d.closeReason ? [h('dt', null, 'Затворен без броене'), h('dd', null, d.closeReason)] : null,
      )),
    card('Хронология', tl.length ? h('ol', { class: 'timeline' }, tl.map((e) =>
      h('li', { class: `k-${e.kind}` }, h('time', null, A.fmtTime(e.t)), h('span', { class: 'kind' }, KIND[e.kind]), h('b', null, e.label), e.detail ? h('small', null, e.detail) : null)))
      : h('p', { class: 'muted' }, 'Няма записани събития.')),
    checksCard(audit, noOf),
    h('div', { class: 'span2' }, card(`Поръчки (${ors.length})`, table(
      ['№', 'Проверка', 'Happy №', 'Ресторант', 'Клиент', 'Адрес', 'Плащане', { label: 'Сума', num: 1 }, { label: 'Бакшиш', num: 1 }, { label: 'Торби', num: 1 },
        'Приета', 'Тръгнал', 'При клиента', 'Доставена', { label: 'Приета→тръгнал', num: 1 }, { label: 'Път', num: 1 }, { label: 'На адреса', num: 1 }, { label: 'Общо', num: 1 }, { label: 'Км', num: 1 }],
      ors.flatMap((o) => {
        const raw = rawById.get(String(o.id)) || {};
        const b = C.orderBadge(raw, byOrder.get(String(o.id)));
        const detail = h('tr', { class: 'odetail', hidden: true });
        const row = h('tr', { class: 'click', title: 'Натисни за всички данни на поръчката', 'aria-expanded': 'false', onclick: () => {
          const show = detail.hidden;
          if (show && !detail.firstChild) detail.append(h('td', { colspan: 19 }, orderDetail(raw, o, b, byOrder.get(String(o.id)), s, m)));
          detail.hidden = !show;
          row.setAttribute('aria-expanded', String(show));
        } },
        td(o.no), td(h('span', { class: `chk chk-${b.kind}`, title: b.title }, b.text)), td(o.ext || '—'), td(restLabel(s.restaurants, raw.r ?? o.restaurant, 22)), td(o.cust || '—'), td(o.addr || '—'),
        td(o.pay === 'CASH' ? 'в брой' : 'онлайн'), td(m(o.amount), 1), td(o.tip == null ? '—' : m(o.tip), 1), td(o.bags ?? '—', 1),
        td(T(o.at)), td(T(o.left)), td(T(o.arr)), td(T(o.del)), td(MIN(o.toLeft), 1), td(MIN(o.road), 1), td(MIN(o.door), 1), td(MIN(o.total), 1), td(n1(o.leg), 1));
        return [row, detail];
      }),
      { empty: 'Няма поръчки.', scroll: true }),
      h('p', { class: 'muted small' }, '„—“ = приложението не е записало този момент. Натисни поръчка за всички данни и историята на промените. ',
        'Проверка: ✓ ×N – картата на поръчката е прочетена и съвпада N пъти; ⚠ – предупреждение; ✖ – грешка; ? – не е потвърдена от картата.'))),
    settleCard(d, s, m, now),
    park.length ? card(`Паркинг (${park.length})`, table(['Влезе', 'Излезе', { label: 'Минути', num: 1 }, 'Аларма'],
      park.map((p) => h('tr', null, td(T(p.in)), td(p.out ? T(p.out) : 'още вътре'), td(p.min ?? '—', 1), td(p.alarm ? 'да' : '')))))
      : null,
    h('div', { class: 'span2' }, card('Карта на деня – маршрут и поръчки', mapCard(s, A.mapPoints([d]), { day: true }))),
  );
}
