// Team summary: one row per visible driver for the chosen period.
import * as A from './agg.js';
import { h, card, table, td, money, n1, n0, fullName, ROLE, vehicleBadge } from './dom.js';
import { periodBar } from './dashboard.js';
import { problemOrders } from './checks.js';
import { tr, locale } from './i18n.js';

export async function renderTeam(root, { backend, me, profiles, teams, state, go, today }) {
  const teamFilter = state.t || '';
  const people = profiles.filter((p) => !teamFilter || p.team_id === teamFilter);
  const ids = people.map((p) => p.id);
  const settings = A.settingsFrom(null);
  const range = A.periodRange(state.p, state.d, settings, []);
  // The pay tier needs the whole month before the period start.
  const from = state.p === 'all' ? '0001-01-01' : range.from.slice(0, 7) + '-01';
  root.replaceChildren(h('p', { class: 'muted' }, tr('Зареждане…', 'Loading…')));
  const [byUser, sync, settingsList] = await Promise.all([
    backend.daysRange(ids, from, range.to),
    backend.lastSync(ids),
    Promise.all(ids.map((id) => backend.settings(id))),
  ]);

  const rows = [];
  const sum = { problems: 0, days: 0, orders: 0, orderPay: 0, orderPayNet: 0, km: 0, fuel: 0, fuelNet: 0, net: 0, onlineTips: 0, cashCollected: 0, owed: 0, hours: 0 };
  people.forEach((p, i) => {
    const s = A.settingsFrom(settingsList[i]);
    const days = byUser[p.id] || [];
    const l = new A.Ledger(days, s);
    const inPeriod = l.sorted.filter((d) => A.inRange(d.date, range));
    const t = A.totals(inPeriod.map((d) => l.summary(d)));
    const pr = problemOrders(inPeriod);
    sum.problems += pr.count;
    const owedNow = Object.values(A.owedToOffice(l.sorted)).reduce((a, b) => a + b, 0);
    for (const k of ['days', 'orders', 'orderPay', 'orderPayNet', 'km', 'fuel', 'fuelNet', 'net', 'onlineTips', 'cashCollected', 'hours']) sum[k] += t[k];
    // Vehicles of the days in the period (a driver can change); none → the profile's.
    const used = Object.entries(t.vehicles).filter(([, n]) => n).map(([k]) => k);
    sum.owed += owedNow;
    const team = teams.find((x) => x.id === p.team_id)?.name || '—';
    rows.push(h('tr', { class: 'click', onclick: () => go({ view: 'dash', u: p.id }) },
      td(h('span', null, fullName(p), !p.approved ? h('span', { class: 'badge warn' }, tr('чака', 'pending')) : null)),
      td(h('span', { class: 'actions' }, (used.length ? used : [p.vehicle]).map((v) => vehicleBadge(v, used.length > 1)))),
      td(team), td(ROLE[p.role] || p.role),
      td(t.days, 1), td(n0(t.orders), 1), td(money(t.orderPay), 1), td(money(t.orderPayNet), 1), td(n1(t.km), 1), td(money(t.fuel), 1), td(money(t.fuelNet), 1), td(money(t.net), 1),
      td(money(t.onlineTips), 1), td(money(t.cashCollected), 1), td(n1(t.hours), 1),
      td(pr.count || '', 1, { class: pr.errors ? 'num bad' : pr.count ? 'num warn' : 'num', title: pr.count ? tr(`${pr.errors} с грешка, ${pr.warns} с предупреждение`, `${pr.errors} with an error, ${pr.warns} with a warning`) : null }),
      td(owedNow ? money(A.r2(owedNow)) : '', 1, { class: owedNow > 0 ? 'num warn' : 'num' }),
      td(sync[p.id] ? new Date(sync[p.id]).toLocaleString(locale(), { timeZone: A.TZ, dateStyle: 'short', timeStyle: 'short' }) : tr('никога', 'never'))));
  });
  const totalRow = h('tr', { class: 'total' }, td(tr('Общо', 'Total')), td(''), td(''), td(''), td(sum.days, 1), td(n0(sum.orders), 1), td(money(A.r2(sum.orderPay)), 1), td(money(A.r2(sum.orderPayNet)), 1),
    td(n1(sum.km), 1), td(money(A.r2(sum.fuel)), 1), td(money(A.r2(sum.fuelNet)), 1), td(money(A.r2(sum.net)), 1), td(money(A.r2(sum.onlineTips)), 1), td(money(A.r2(sum.cashCollected)), 1), td(n1(sum.hours), 1), td(sum.problems || '', 1),
    td(money(A.r2(sum.owed)), 1), td(''));

  const teamSel = me.role === 'lead' ? null : h('label', { class: 'inline' }, tr('Екип ', 'Team '),
    h('select', { onchange: (e) => go({ t: e.target.value }) },
      h('option', { value: '' }, tr('Всички', 'All')),
      teams.map((x) => h('option', { value: x.id, selected: x.id === teamFilter }, x.name))));

  root.replaceChildren(
    periodBar(state, settings, [], go, today),
    card(me.role === 'lead' ? tr('Моят екип', 'My team') : tr('Екип', 'Team'), teamSel,
      table([tr('Шофьор', 'Driver'), tr('Превоз', 'Vehicle'), tr('Екип', 'Team'), tr('Роля', 'Role'), { label: tr('Дни', 'Days'), num: 1 }, { label: tr('Поръчки', 'Orders'), num: 1 },
        { label: tr('Заплата бруто', 'Pay gross'), num: 1 }, { label: tr('Заплата след данък', 'Pay after tax'), num: 1 }, { label: tr('Км', 'Km'), num: 1 },
        { label: tr('Гориво бруто', 'Fuel gross'), num: 1 }, { label: tr('Гориво след данък', 'Fuel after tax'), num: 1 }, { label: tr('Нето', 'Net'), num: 1 }, { label: tr('Онлайн бакшиши', 'Online tips'), num: 1 }, { label: tr('В брой', 'Cash'), num: 1 }, { label: tr('Часове', 'Hours'), num: 1 },
        { label: tr('Проблемни поръчки', 'Problem orders'), num: 1 }, { label: tr('Дължи сега', 'Owes now'), num: 1 }, tr('Последно качване', 'Last upload')], rows.length ? [...rows, totalRow] : [], { empty: tr('Няма шофьори.', 'No drivers.'), scroll: true }),
      h('p', { class: 'muted small' }, tr('Заплата = поръчките по тарифата (+ добавката за велосипед); след данък – по процента в настройките на шофьора (стандартно 22 %). Гориво – само в дни със собствена кола (служебна кола и велосипед – 0), след данък стандартно 9 %. „Нето“ = след данъците + бакшиши в брой − разходи. ',
        'Pay = the orders by the tier (+ the bike extra); after tax – by the driver\'s settings (22 % by default). Fuel – only on own-car days (company car and bike – 0), after tax 9 % by default. “Net” = after the taxes + cash tips − expenses. '),
        tr('„Дължи сега“ – пари от ресторанти, които още не са предадени (дни в периода и месеца преди него). „Проблемни поръчки“ – с грешка или предупреждение от проверките на приложението. Натисни ред за подробности.',
        '“Owes now” – restaurant cash not handed in yet (days in the period and the month before it). “Problem orders” – with an error or a warning from the app\'s checks. Click a row for details.'))),
  );
}
