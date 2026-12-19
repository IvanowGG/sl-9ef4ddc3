// The "Logs" tab: pick a person (or everybody), filter by kind, period, warnings and text; newest first, by day.
import { h, clear, fullName, dateBg, weekday } from './dom.js';
import { tr, plural } from './i18n.js';
import * as L from './logs.js';
import { settingsFrom } from './agg.js';

// Filters live for the whole visit (not in the address), so the 60 s refresh keeps them.
const state = { cats: null, q: '', warn: false, shown: 300 };
const PERIODS = [['7', ['7 дни', '7 days']], ['30', ['30 дни', '30 days']], ['90', ['3 месеца', '3 months']], ['all', ['всичко', 'everything']]];
const LV_ICON = { error: '⛔', warn: '⚠️', info: '' };

/**
 * ctx: { backend, me, profiles, teams, state: route, go, today }
 * route.u = person ('' = everybody, not for drivers), route.p = period ('7' | '30' | '90' | 'all').
 */
export async function renderLogs(main, { backend, me, profiles, teams, state: r, go, today }) {
  const all = me.role !== 'driver';
  const visible = all ? profiles : [me];
  const uid = all ? (visible.some((p) => p.id === r.u) ? r.u : '') : me.id;
  const period = PERIODS.some(([k]) => k === r.p) ? r.p : '30';
  const from = L.periodFrom(period, today);
  const byId = new Map(profiles.map((p) => [p.id, p]));
  byId.set(me.id, me);
  const name = (id) => (id ? (byId.has(id) ? fullName(byId.get(id)) : '') : '');
  const team = (id) => teams.find((t) => t.id === id)?.name || '';

  const head = h('div', { class: 'row logs-head' },
    all ? h('label', { class: 'inline picker' }, tr('Човек ', 'Person '),
      h('select', { onchange: (e) => { state.shown = 300; go({ view: 'logs', u: e.target.value, p: period }); } },
        h('option', { value: '', selected: !uid }, me.role === 'admin' ? tr('Всички + админ действия', 'Everybody + admin actions') : tr('Всички', 'Everybody')),
        visible.map((p) => h('option', { value: p.id, selected: p.id === uid }, fullName(p) + (p.id === me.id ? tr(' (аз)', ' (me)') : ''))))) : h('strong', null, fullName(me)),
    h('div', { class: 'seg', role: 'group', 'aria-label': tr('Период', 'Period') },
      PERIODS.map(([k, [bg, en]]) => h('button', { type: 'button', class: k === period ? 'on' : '', onclick: () => go({ view: 'logs', u: uid, p: k }) }, tr(bg, en)))));
  const body = h('div', null, h('p', { class: 'muted' }, tr('Зареждане…', 'Loading…')));
  clear(main, head, body);

  // Data: server events (+ the person's days for their change log, order history and checks).
  const [events, days, settings, handovers] = await Promise.all([
    backend.events ? backend.events({ subject: uid, from }).catch((e) => { console.warn('events', e); return null; }) : null,
    uid ? backend.days(uid) : [],
    uid ? backend.settings(uid).catch(() => null) : null,
    uid ? backend.handovers(uid).catch(() => null) : null,
  ]);
  const shownDays = (days || []).filter((d) => !from || d.date >= from);
  const list = L.buildLogs({ events, days: shownDays, settings: settings ? settingsFrom(settings) : null, handovers, subject: uid || null, name, team });

  const draw = () => {
    const base = L.filterLogs(list, { from, q: state.q, lv: state.warn ? 'warn' : '', name });
    const counts = L.countByCat(base);
    const shown = state.cats ? base.filter((e) => state.cats.has(e.cat)) : base;
    const toggle = (c) => {
      const s = new Set(state.cats || []);
      if (s.has(c)) s.delete(c); else s.add(c);
      state.cats = s.size ? s : null;
      state.shown = 300;
      draw();
    };
    const chips = h('div', { class: 'logs-chips', role: 'group', 'aria-label': tr('Вид', 'Kind') },
      h('button', { type: 'button', class: `chip ${state.cats ? '' : 'on'}`, onclick: () => { state.cats = null; draw(); } }, tr('Всичко', 'All'), h('span', { class: 'n' }, String(base.length))),
      L.CATS.filter((c) => counts[c] || state.cats?.has(c)).map((c) => h('button', { type: 'button', class: `chip ${state.cats?.has(c) ? 'on' : ''}`, 'aria-pressed': String(!!state.cats?.has(c)), onclick: () => toggle(c) },
        L.CAT[c], h('span', { class: 'n' }, String(counts[c] || 0)))));
    const search = h('input', { type: 'search', class: 'logs-search', placeholder: tr('Търси в логовете…', 'Search the logs…'), value: state.q,
      oninput: (e) => { state.q = e.target.value; state.shown = 300; clearTimeout(draw.t); draw.t = setTimeout(() => { const pos = e.target.selectionStart; draw(); const s = body.querySelector('.logs-search'); s?.focus(); s?.setSelectionRange(pos, pos); }, 250); } });
    const warn = h('label', { class: 'inline small' }, h('input', { type: 'checkbox', checked: state.warn, onchange: (e) => { state.warn = e.target.checked; draw(); } }), ' ', tr('само предупреждения', 'warnings only'));
    const csv = h('button', { type: 'button', class: 'ghost', onclick: () => {
      const blob = new Blob([L.toCsv(shown, name)], { type: 'text/csv;charset=utf-8' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `logs-${uid ? name(uid).replace(/\s+/g, '_') : 'all'}-${today}.csv` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } }, 'CSV');

    const notes = [];
    if (events == null) notes.push(h('p', { class: 'notice' }, tr('Сървърът още няма дневник на събитията (миграция 0006). Виждаш само това, което е в качените дни.',
      'The server has no event log yet (migration 0006). You see only what is inside the uploaded days.')));
    if (!uid && all) notes.push(h('p', { class: 'muted small' }, tr('Избери човек, за да видиш и промените му в приложението (с бележките), историята на всяка поръчка и проверките.',
      'Pick a person to also see their changes in the app (with their notes), the history of every order and the checks.')));

    const rows = shown.slice(0, state.shown);
    const groups = L.groupByDate(rows);
    const listEl = rows.length ? groups.map((g) => h('section', { class: 'logs-day' },
      h('h3', null, `${weekday(g.date)}, ${dateBg(g.date)}`, h('span', { class: 'muted small' }, ` · ${g.items.length}`)),
      h('ul', { class: 'logs-list' }, g.items.map((e) => {
        const subj = !uid && e.subject ? name(e.subject) || tr('непознат', 'unknown') : '';
        const by = e.actor && e.actor !== e.subject ? name(e.actor) || tr('акаунт за обновления', 'update account') : (!e.actor && e.kind !== 'app.change' && e.kind !== 'order.change' && e.kind !== 'order.check' ? tr('системата', 'the system') : '');
        return h('li', { class: `log ${e.lv}` },
          h('span', { class: 'log-time' }, L.timeOf(e)),
          h('span', { class: `log-cat c-${e.cat}` }, L.CAT[e.cat] || e.cat),
          h('span', { class: 'log-text' },
            LV_ICON[e.lv] ? h('span', { 'aria-hidden': 'true' }, LV_ICON[e.lv], ' ') : null,
            subj ? h('strong', null, subj, ': ') : null,
            e.text,
            e.day && e.kind.startsWith('order') || e.kind === 'app.change' ? h('span', { class: 'muted small' }, ` · ${tr('ден', 'day')} ${dateBg(e.day)}`) : null,
            e.note ? h('div', { class: 'log-note' }, '“', e.note, '”') : null,
            e.src || by ? h('div', { class: 'muted small' }, [e.src, by ? tr(`от ${by}`, `by ${by}`) : ''].filter(Boolean).join(' · ')) : null,
            e.backfill ? h('span', { class: 'badge', title: tr('Възстановено от старите данни при пускане на дневника', 'Rebuilt from the old data when the log was started') }, tr('възстановено', 'rebuilt')) : null));
      })))) : h('p', { class: 'muted' }, tr('Няма записи за този избор.', 'No entries for this choice.'));
    const more = shown.length > state.shown ? h('button', { type: 'button', class: 'ghost', onclick: () => { state.shown += 300; draw(); } },
      tr(`Покажи още (${shown.length - state.shown})`, `Show more (${shown.length - state.shown})`)) : null;

    clear(body, notes, h('div', { class: 'row logs-tools' }, search, warn, csv), chips,
      h('p', { class: 'muted small' }, plural(shown.length, `${shown.length} запис`, `${shown.length} записа`, `${shown.length} entry`, `${shown.length} entries`)),
      listEl, more);
  };
  draw();
}
