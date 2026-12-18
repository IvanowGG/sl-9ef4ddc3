// Office handovers / bank deposits on a driver's dashboard: the top card with the two-step confirm and the
// "Отчети и внасяния" section (method, "отчетено до", totals, history with the running balance).
// The numbers come from handover.js – the same algorithm (and test cases) as the app.
import * as H from './handover.js';
import { h, card, table, td, money, dateBg, weekday, fullName } from './dom.js';
import { fmtTime, sofiaDate } from './agg.js';
import { officeDeadline } from './office.js';

const c = (v) => Math.round((Number(v) || 0) * 100);
const parse = (v) => {
  const x = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : null;
};
const fixed = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

/** Who may record for this driver: himself, admin, office (same as the insert policy). */
export const canRecord = (me, uid) => me.id === uid || ['admin', 'office'].includes(me.role);
const canDelete = (me, x) => me.role === 'admin' || x.by === me.id;

/** Ledger state of the driver. list = null → migration 0002 not on the server. */
export function handoverState(days, settingsJson, list) {
  const pref = H.settlePrefFrom(settingsJson);
  return { pref, st: H.compute(days, pref, list || []) };
}

/**
 * Office hours and the deadline of the oldest due day. ctx.office = officeHours + officeStatus (dashboard), ctx.now.
 * → null without office data.
 */
export function officeInfo(ctx) {
  const o = ctx.office;
  if (!o) return null;
  const oldest = ctx.st.dueDays[0];
  const dl = oldest ? officeDeadline(oldest.date, o.closeMin, ctx.now) : null;
  return {
    hours: o.hours,
    state: o.open ? `отворен сега, до ${o.closesText}` : `затворен – отваря ${o.nextOpenText}`,
    open: o.open,
    deadline: dl ? `срок за ${dateBg(oldest.date)}: ${dl.text}${dl.overdue ? ' – просрочено' : ''}` : '',
    overdue: !!dl?.overdue,
  };
}

const officeLine = (oi) => (oi ? h('p', { class: 'small office-line' },
  h('span', { class: `dot ${oi.open ? 'on' : 'off'}` }), `Офис: ${oi.hours} · ${oi.state}`,
  oi.deadline ? h('span', { class: oi.overdue ? 'warn' : '' }, ` · ${oi.deadline}`) : null) : null);

/** Card visible like in the app: something due, or (office) a balance left, or (bank) any history. */
export function topVisible(st) {
  if (st.mode === 'BANK') return st.dueDays.length > 0 || st.history.length > 0;
  return st.dueDays.length > 0 || c(st.balance) !== 0;
}

/**
 * The top card. ctx: { days, st, pref, me, uid, backend, cur, toast, reload, active }.
 * Tapping "Отчети се…" opens the panel in place: step 1 = days + amounts, step 2 = the separate confirm.
 */
export function handoverTop(ctx) {
  const { st, me, uid, cur, active } = ctx;
  const m = (v) => money(v, cur);
  const bank = st.mode === 'BANK';
  const wrap = h('section', { class: 'card ho-top', id: 'handover-top' });
  const balanceLine = c(st.balance) === 0 ? null
    : h('p', { class: 'small' }, c(st.balance) > 0 ? `Остатък в твоя полза от предишни: ${m(st.balance)}` : `Недостиг от предишни: ${m(-st.balance)}`);
  const head = h('div', { class: 'ho-head' },
    h('div', null,
      h('span', { class: 'tl' }, bank ? 'За внасяне' : 'За отчет в офиса'),
      h('b', { class: 'ho-sum' }, m(Math.max(0, st.toPay))),
      h('small', null, st.dueDays.length ? st.dueDays.map((d) => `${dateBg(d.date)} – ${m(d.amount)}`).join(' · ') : 'няма нови дни')),
    canRecord(me, uid)
      ? h('button', { class: 'primary', onclick: () => open() }, bank ? 'Внесох…' : 'Отчетох се…')
      : h('span', { class: 'muted small' }, 'Само шофьорът, офисът или администратор може да записва.'));
  const body = h('div', { class: 'ho-body' });
  const oi = bank ? null : officeInfo(ctx);
  wrap.append(...[head, balanceLine, officeLine(oi), active ? h('p', { class: 'muted small' }, 'Шофьорът е на смяна – отчетът се прави след края ѝ.') : null, body].filter(Boolean));

  function open() {
    const picked = new Set(st.dueDays.map((d) => d.date));
    const given = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', 'aria-label': bank ? 'Внесох' : 'Дадох', class: 'money' });
    const change = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', 'aria-label': 'Върнаха ми', class: 'money' });
    const note = h('input', { type: 'text', maxlength: 200, placeholder: bank ? 'напр. банкомат ДСК, Морска гара' : 'по желание', 'aria-label': 'Бележка' });
    const err = h('p', { class: 'error', role: 'alert' });
    const sumLine = h('p');
    const preview = h('p', { class: 'small' });
    const pickedSum = () => st.dueDays.filter((d) => picked.has(d.date)).reduce((s, d) => s + c(d.amount), 0) / 100;
    const refresh = () => {
      const due = pickedSum();
      sumLine.replaceChildren(h('b', null, `Избрани дни: ${m(due)}`), c(st.balance) ? ` · ${c(st.balance) > 0 ? 'остатък' : 'недостиг'} ${m(Math.abs(st.balance))}` : '',
        ` · за даване: ${m(H.exact(due, st.balance))}`);
      const g = parse(given.value);
      const ch = bank ? 0 : parse(change.value) ?? 0;
      preview.textContent = g == null ? '' : (() => {
        const after = H.balanceAfter(st.balance, g, ch, due);
        return c(after) === 0 ? 'След това: всичко е точно.' : c(after) > 0 ? `След това: остатък в твоя полза ${m(after)}` : `След това: недостиг ${m(-after)} (ще се добави към следващия отчет)`;
      })();
    };
    for (const el of [given, change]) el.addEventListener('input', refresh);
    const dayRows = st.dueDays.map((d) => h('label', { class: 'ho-day' },
      h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) picked.add(d.date); else picked.delete(d.date); refresh(); } }),
      ` ${dateBg(d.date)} (${weekday(d.date)}) `, h('b', null, m(d.amount)), h('small', { class: 'muted' }, ' махни отметката = не е за сега')));
    const step1 = h('div', { class: 'ho-step' },
      h('h3', null, bank ? 'Стъпка 1 от 2: какво внасяш' : 'Стъпка 1 от 2: какво отчиташ'),
      dayRows.length ? dayRows : h('p', { class: 'muted' }, 'Няма нови дни – можеш да запишеш само внасяне / доплащане.'),
      sumLine,
      h('div', { class: 'ho-inputs' },
        h('label', null, bank ? 'Внесох ' : 'Дадох ', given),
        h('button', { class: 'ghost', type: 'button', onclick: () => { given.value = fixed(H.exact(pickedSum(), st.balance)); if (!bank) change.value = ''; refresh(); } }, 'Точно'),
        bank ? null : h('label', null, 'Върнаха ми ', change),
        h('label', { class: 'grow' }, 'Бележка ', note)),
      preview, err,
      h('div', { class: 'row' },
        h('button', { class: 'ghost', type: 'button', onclick: () => body.replaceChildren() }, 'Отказ'),
        h('button', { class: 'primary', type: 'button', onclick: () => next() }, 'Напред – към потвърждение')));
    body.replaceChildren(step1);
    refresh();
    given.focus();

    function next() {
      const g = parse(given.value);
      const ch = bank ? 0 : parse(change.value) ?? 0;
      err.textContent = '';
      if (g == null) { err.textContent = 'Напиши сумата (може и 0).'; return; }
      if (ch > g) { err.textContent = 'Върнатото не може да е повече от даденото.'; return; }
      if (!picked.size && g === 0) { err.textContent = 'Няма нищо за записване.'; return; }
      const daysSel = st.dueDays.filter((d) => picked.has(d.date)).map((d) => d.date);
      const due = pickedSum();
      const rec = { id: crypto.randomUUID(), at: Date.now(), method: H.methodFor(st.mode), given: g, change: ch, days: daysSel, due, note: note.value.trim() };
      const after = H.balanceAfter(st.balance, g, ch, due);
      const confirmBtn = h('button', { class: 'confirm', type: 'button', onclick: async () => {
        confirmBtn.disabled = true;
        try {
          await ctx.backend.addHandover(uid, rec);
          ctx.toast(bank ? 'Внасянето е записано.' : 'Отчетът е записан.');
          await ctx.reload();
        } catch (e) { err2.textContent = e.message; confirmBtn.disabled = false; }
      } }, 'Потвърждавам, че се отчетох');
      const err2 = h('p', { class: 'error', role: 'alert' });
      body.replaceChildren(h('div', { class: 'ho-step confirm-step' },
        h('h3', null, 'Стъпка 2 от 2: провери и потвърди'),
        h('dl', { class: 'kv' },
          h('dt', null, 'Начин'), h('dd', null, bank ? 'внасяне в банка' : 'в офиса'),
          h('dt', null, 'Дни'), h('dd', null, daysSel.length ? daysSel.map(dateBg).join(', ') : '— (само пари)'),
          h('dt', null, 'Дължимо за тях'), h('dd', null, m(due)),
          h('dt', null, bank ? 'Внесох' : 'Дадох'), h('dd', null, h('b', null, m(g))),
          bank ? null : [h('dt', null, 'Върнаха ми'), h('dd', null, m(ch))],
          h('dt', null, 'Баланс след това'), h('dd', { class: c(after) < 0 ? 'warn' : '' }, m(after)),
          rec.note ? [h('dt', null, 'Бележка'), h('dd', null, rec.note)] : null),
        err2,
        h('div', { class: 'row' },
          h('button', { class: 'ghost', type: 'button', onclick: () => body.replaceChildren(step1) }, '‹ Назад'),
          confirmBtn)));
      confirmBtn.focus();
    }
  }
  return wrap;
}

/** "Отчети и внасяния": method + baseline, totals, history with the running balance. */
export function handoverSection(ctx) {
  const { st, pref, me, uid, cur, profiles, unsupported } = ctx;
  const m = (v) => money(v, cur);
  const editable = canRecord(me, uid);
  const mode = h('select', { disabled: !editable, 'aria-label': 'Начин на отчитане' },
    Object.entries(H.MODES).map(([k, label]) => h('option', { value: k, selected: k === pref.settleMode }, label)));
  const through = h('input', { type: 'date', value: pref.settledThrough, disabled: !editable, 'aria-label': 'Отчетено до' });
  const save = editable ? h('button', { class: 'ghost', onclick: async () => {
    save.disabled = true;
    try {
      const ok = await ctx.backend.setSettlePref(uid, mode.value, through.value, Date.now());
      ctx.toast(ok === false ? 'Има по-нова промяна – презареди.' : 'Записано. Телефонът ще го вземе при следващата синхронизация.', ok === false);
      await ctx.reload();
    } catch (e) { ctx.toast(e.message, true); save.disabled = false; }
  } }, 'Запиши') : null;
  const oi = st.mode === 'BANK' ? null : officeInfo(ctx);
  const name = (id) => (id ? fullName(profiles.find((p) => p.id === id)) : '—');
  const rows = [...st.history].reverse().map((r) => {
    const x = r.h;
    const del = !x.deleted && canDelete(me, x) ? h('button', { class: 'ghost small', onclick: async () => {
      const reason = prompt('Причина за изтриването (задължително):');
      if (reason == null) return;
      try { await ctx.backend.deleteHandover(x.id, reason); ctx.toast('Записът е маркиран като изтрит.'); await ctx.reload(); } catch (e) { ctx.toast(e.message, true); }
    } }, 'изтрий') : null;
    return h('tr', { class: x.deleted ? 'deleted' : '' },
      td(`${dateBg(sofiaDate(x.at))} ${fmtTime(x.at)}`), td(x.method === 'BANK' ? 'банка' : 'офис'),
      td(m(x.given), 1), td(x.change ? m(x.change) : '', 1), td(m(x.due), 1),
      td(x.deleted ? '—' : m(r.balanceAfter), 1, { class: !x.deleted && c(r.balanceAfter) < 0 ? 'num warn' : 'num' }),
      td(x.days.map(dateBg).join(', ') || '—'),
      td(x.deleted ? `изтрит: ${x.deletedReason || '—'}` : x.note || ''), td(name(x.by)), td(del));
  });
  return card('Отчети и внасяния',
    unsupported ? h('p', { class: 'notice' }, 'Сървърът още няма таблицата за отчети (изпълни supabase/migrations/0002_handovers.sql).') : null,
    h('div', { class: 'ho-pref' },
      h('label', null, 'Начин на отчитане ', mode),
      h('label', null, 'Отчетено до (вкл.) ', through),
      save,
      h('small', { class: 'muted' }, 'Дни до тази дата не се броят за отчет. Промяната стига до телефона при синхронизация.')),
    officeLine(oi),
    h('div', { class: 'tiles' },
      h('div', { class: `tile ${st.toPay > 0 ? 'warn' : ''}` }, h('span', { class: 'tl' }, st.mode === 'BANK' ? 'За внасяне' : 'За предаване'), h('b', null, m(Math.max(0, st.toPay))), h('small', null, `${st.dueDays.length} дни · ${m(st.totalDue)}`), oi?.deadline ? h('small', { class: oi.overdue ? 'warn' : '' }, oi.deadline) : null),
      h('div', { class: 'tile' }, h('span', { class: 'tl' }, 'Предадено / внесено'), h('b', null, m(st.totalGiven)), h('small', null, `покрити дни за ${m(st.totalCovered)}`)),
      h('div', { class: `tile ${c(st.balance) < 0 ? 'warn' : ''}` }, h('span', { class: 'tl' }, 'Баланс'), h('b', null, m(st.balance)), h('small', null, c(st.balance) > 0 ? 'в полза на шофьора' : c(st.balance) < 0 ? 'недостиг' : 'точно'))),
    table(['Кога', 'Начин', { label: 'Дадено', num: 1 }, { label: 'Върнато', num: 1 }, { label: 'За дни', num: 1 }, { label: 'Баланс', num: 1 }, 'Дни', 'Бележка', 'Записал', ''],
      rows, { empty: 'Няма записани отчети.', scroll: true }));
}
