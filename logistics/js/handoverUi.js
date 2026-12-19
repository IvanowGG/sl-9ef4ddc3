// Office handovers / bank deposits on a driver's dashboard: the top card with the two-step confirm and the
// "Отчети и внасяния" section (method, "отчетено до", totals, history with the running balance).
// The numbers come from handover.js – the same algorithm (and test cases) as the app.
import * as H from './handover.js';
import { h, card, table, td, money, dateBg, weekday, fullName } from './dom.js';
import { fmtTime, sofiaDate } from './agg.js';
import { officeDeadline } from './office.js';
import { tr } from './i18n.js';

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
    state: o.open ? tr(`отворен сега, до ${o.closesText}`, `open now, until ${o.closesText}`) : tr(`затворен – отваря ${o.nextOpenText}`, `closed – opens ${o.nextOpenText}`),
    open: o.open,
    deadline: dl ? `${tr('срок за', 'deadline for')} ${dateBg(oldest.date)}: ${dl.text}${dl.overdue ? tr(' – просрочено', ' – overdue') : ''}` : '',
    overdue: !!dl?.overdue,
  };
}

const officeLine = (oi) => (oi ? h('p', { class: 'small office-line' },
  h('span', { class: `dot ${oi.open ? 'on' : 'off'}` }), `${tr('Офис', 'Office')}: ${oi.hours} · ${oi.state}`,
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
    : h('p', { class: 'small' }, c(st.balance) > 0 ? `${tr('Остатък в твоя полза от предишни', 'Credit in your favour from before')}: ${m(st.balance)}` : `${tr('Недостиг от предишни', 'Shortfall from before')}: ${m(-st.balance)}`);
  const head = h('div', { class: 'ho-head' },
    h('div', null,
      h('span', { class: 'tl' }, bank ? tr('За внасяне', 'To deposit') : tr('За отчет в офиса', 'To hand in at the office')),
      h('b', { class: 'ho-sum' }, m(Math.max(0, st.toPay))),
      h('small', null, st.dueDays.length ? st.dueDays.map((d) => `${dateBg(d.date)} – ${m(d.amount)}`).join(' · ') : tr('няма нови дни', 'no new days'))),
    canRecord(me, uid)
      ? h('button', { class: 'primary', onclick: () => open() }, bank ? tr('Внесох…', 'I deposited…') : tr('Отчетох се…', 'I handed in…'))
      : h('span', { class: 'muted small' }, tr('Само шофьорът, офисът или администратор може да записва.', 'Only the driver, the office or an administrator can record this.')));
  const body = h('div', { class: 'ho-body' });
  const oi = bank ? null : officeInfo(ctx);
  wrap.append(...[head, balanceLine, officeLine(oi), active ? h('p', { class: 'muted small' }, tr('Шофьорът е на смяна – отчетът се прави след края ѝ.', 'The driver is on shift – hand in after the shift ends.')) : null, body].filter(Boolean));

  function open() {
    const picked = new Set(st.dueDays.map((d) => d.date));
    const given = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', 'aria-label': bank ? tr('Внесох', 'Deposited') : tr('Дадох', 'Given'), class: 'money' });
    const change = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', 'aria-label': tr('Върнаха ми', 'Change back'), class: 'money' });
    const note = h('input', { type: 'text', maxlength: 200, placeholder: bank ? tr('напр. банкомат ДСК, Морска гара', 'e.g. DSK ATM, Morska gara') : tr('по желание', 'optional'), 'aria-label': tr('Бележка', 'Note') });
    const err = h('p', { class: 'error', role: 'alert' });
    const sumLine = h('p');
    const preview = h('p', { class: 'small' });
    const pickedSum = () => st.dueDays.filter((d) => picked.has(d.date)).reduce((s, d) => s + c(d.amount), 0) / 100;
    const refresh = () => {
      const due = pickedSum();
      sumLine.replaceChildren(h('b', null, `${tr('Избрани дни', 'Selected days')}: ${m(due)}`), c(st.balance) ? ` · ${c(st.balance) > 0 ? tr('остатък', 'credit') : tr('недостиг', 'shortfall')} ${m(Math.abs(st.balance))}` : '',
        ` · ${tr('за даване', 'to give')}: ${m(H.exact(due, st.balance))}`);
      const g = parse(given.value);
      const ch = bank ? 0 : parse(change.value) ?? 0;
      preview.textContent = g == null ? '' : (() => {
        const after = H.balanceAfter(st.balance, g, ch, due);
        return c(after) === 0 ? tr('След това: всичко е точно.', 'After this: everything is exact.') : c(after) > 0 ? tr(`След това: остатък в твоя полза ${m(after)}`, `After this: credit in your favour ${m(after)}`) : tr(`След това: недостиг ${m(-after)} (ще се добави към следващия отчет)`, `After this: shortfall ${m(-after)} (added to the next hand-in)`);
      })();
    };
    for (const el of [given, change]) el.addEventListener('input', refresh);
    const dayRows = st.dueDays.map((d) => h('label', { class: 'ho-day' },
      h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) picked.add(d.date); else picked.delete(d.date); refresh(); } }),
      ` ${dateBg(d.date)} (${weekday(d.date)}) `, h('b', null, m(d.amount)), h('small', { class: 'muted' }, tr(' махни отметката = не е за сега', ' untick = not now'))));
    const step1 = h('div', { class: 'ho-step' },
      h('h3', null, bank ? tr('Стъпка 1 от 2: какво внасяш', 'Step 1 of 2: what you deposit') : tr('Стъпка 1 от 2: какво отчиташ', 'Step 1 of 2: what you hand in')),
      dayRows.length ? dayRows : h('p', { class: 'muted' }, tr('Няма нови дни – можеш да запишеш само внасяне / доплащане.', 'No new days – you can only record a deposit / top-up.')),
      sumLine,
      h('div', { class: 'ho-inputs' },
        h('label', null, bank ? tr('Внесох ', 'Deposited ') : tr('Дадох ', 'Given '), given),
        h('button', { class: 'ghost', type: 'button', onclick: () => { given.value = fixed(H.exact(pickedSum(), st.balance)); if (!bank) change.value = ''; refresh(); } }, tr('Точно', 'Exact')),
        bank ? null : h('label', null, tr('Върнаха ми ', 'Change back '), change),
        h('label', { class: 'grow' }, tr('Бележка ', 'Note '), note)),
      preview, err,
      h('div', { class: 'row' },
        h('button', { class: 'ghost', type: 'button', onclick: () => body.replaceChildren() }, tr('Отказ', 'Cancel')),
        h('button', { class: 'primary', type: 'button', onclick: () => next() }, tr('Напред – към потвърждение', 'Next – to the confirmation'))));
    body.replaceChildren(step1);
    refresh();
    given.focus();

    function next() {
      const g = parse(given.value);
      const ch = bank ? 0 : parse(change.value) ?? 0;
      err.textContent = '';
      if (g == null) { err.textContent = tr('Напиши сумата (може и 0).', 'Enter the amount (0 is fine).'); return; }
      if (ch > g) { err.textContent = tr('Върнатото не може да е повече от даденото.', 'The change cannot be more than the amount given.'); return; }
      if (!picked.size && g === 0) { err.textContent = tr('Няма нищо за записване.', 'Nothing to record.'); return; }
      const daysSel = st.dueDays.filter((d) => picked.has(d.date)).map((d) => d.date);
      const due = pickedSum();
      const rec = { id: crypto.randomUUID(), at: Date.now(), method: H.methodFor(st.mode), given: g, change: ch, days: daysSel, due, note: note.value.trim() };
      const after = H.balanceAfter(st.balance, g, ch, due);
      const confirmBtn = h('button', { class: 'confirm', type: 'button', onclick: async () => {
        confirmBtn.disabled = true;
        try {
          await ctx.backend.addHandover(uid, rec);
          ctx.toast(bank ? tr('Внасянето е записано.', 'The deposit is recorded.') : tr('Отчетът е записан.', 'The hand-in is recorded.'));
          await ctx.reload();
        } catch (e) { err2.textContent = e.message; confirmBtn.disabled = false; }
      } }, bank ? tr('Потвърждавам, че внесох', 'I confirm the deposit') : tr('Потвърждавам, че се отчетох', 'I confirm the hand-in'));
      const err2 = h('p', { class: 'error', role: 'alert' });
      body.replaceChildren(h('div', { class: 'ho-step confirm-step' },
        h('h3', null, tr('Стъпка 2 от 2: провери и потвърди', 'Step 2 of 2: check and confirm')),
        h('dl', { class: 'kv' },
          h('dt', null, tr('Начин', 'Method')), h('dd', null, bank ? tr('внасяне в банка', 'bank deposit') : tr('в офиса', 'at the office')),
          h('dt', null, tr('Дни', 'Days')), h('dd', null, daysSel.length ? daysSel.map(dateBg).join(', ') : tr('— (само пари)', '— (money only)')),
          h('dt', null, tr('Дължимо за тях', 'Due for them')), h('dd', null, m(due)),
          h('dt', null, bank ? tr('Внесох', 'Deposited') : tr('Дадох', 'Given')), h('dd', null, h('b', null, m(g))),
          bank ? null : [h('dt', null, tr('Върнаха ми', 'Change back')), h('dd', null, m(ch))],
          h('dt', null, tr('Баланс след това', 'Balance after')), h('dd', { class: c(after) < 0 ? 'warn' : '' }, m(after)),
          rec.note ? [h('dt', null, tr('Бележка', 'Note')), h('dd', null, rec.note)] : null),
        err2,
        h('div', { class: 'row' },
          h('button', { class: 'ghost', type: 'button', onclick: () => body.replaceChildren(step1) }, tr('‹ Назад', '‹ Back')),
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
  const mode = h('select', { disabled: !editable, 'aria-label': tr('Начин на отчитане', 'Settlement method') },
    Object.entries(H.MODES).map(([k, label]) => h('option', { value: k, selected: k === pref.settleMode }, label)));
  const through = h('input', { type: 'date', value: pref.settledThrough, disabled: !editable, 'aria-label': tr('Отчетено до', 'Settled through') });
  const save = editable ? h('button', { class: 'ghost', onclick: async () => {
    save.disabled = true;
    try {
      const ok = await ctx.backend.setSettlePref(uid, mode.value, through.value, Date.now());
      ctx.toast(ok === false ? tr('Има по-нова промяна – презареди.', 'There is a newer change – reload.') : tr('Записано. Телефонът ще го вземе при следващата синхронизация.', 'Saved. The phone picks it up at the next sync.'), ok === false);
      await ctx.reload();
    } catch (e) { ctx.toast(e.message, true); save.disabled = false; }
  } }, tr('Запиши', 'Save')) : null;
  const oi = st.mode === 'BANK' ? null : officeInfo(ctx);
  const name = (id) => (id ? fullName(profiles.find((p) => p.id === id)) : '—');
  const rows = [...st.history].reverse().map((r) => {
    const x = r.h;
    const del = !x.deleted && canDelete(me, x) ? h('button', { class: 'ghost small', onclick: async () => {
      const reason = prompt(tr('Причина за изтриването (задължително):', 'Reason for deleting (required):'));
      if (reason == null) return;
      try { await ctx.backend.deleteHandover(x.id, reason); ctx.toast(tr('Записът е маркиран като изтрит.', 'The record is marked as deleted.')); await ctx.reload(); } catch (e) { ctx.toast(e.message, true); }
    } }, tr('изтрий', 'delete')) : null;
    return h('tr', { class: x.deleted ? 'deleted' : '' },
      td(`${dateBg(sofiaDate(x.at))} ${fmtTime(x.at)}`), td(x.method === 'BANK' ? tr('банка', 'bank') : tr('офис', 'office')),
      td(m(x.given), 1), td(x.change ? m(x.change) : '', 1), td(m(x.due), 1),
      td(x.deleted ? '—' : m(r.balanceAfter), 1, { class: !x.deleted && c(r.balanceAfter) < 0 ? 'num warn' : 'num' }),
      td(x.days.map(dateBg).join(', ') || '—'),
      td(x.deleted ? `${tr('изтрит', 'deleted')}: ${x.deletedReason || '—'}` : x.note || ''), td(name(x.by)), td(del));
  });
  return card(tr('Отчети и внасяния', 'Hand-ins and deposits'),
    unsupported ? h('p', { class: 'notice' }, tr('Сървърът още няма таблицата за отчети (изпълни supabase/migrations/0002_handovers.sql).', 'The server does not have the hand-in table yet (run supabase/migrations/0002_handovers.sql).')) : null,
    h('div', { class: 'ho-pref' },
      h('label', null, tr('Начин на отчитане ', 'Settlement method '), mode),
      h('label', null, tr('Отчетено до (вкл.) ', 'Settled through (incl.) '), through),
      save,
      h('small', { class: 'muted' }, tr('Дни до тази дата не се броят за отчет. Промяната стига до телефона при синхронизация.', 'Days up to this date are not counted for hand-in. The change reaches the phone at the next sync.'))),
    officeLine(oi),
    h('div', { class: 'tiles' },
      h('div', { class: `tile ${st.toPay > 0 ? 'warn' : ''}` }, h('span', { class: 'tl' }, st.mode === 'BANK' ? tr('За внасяне', 'To deposit') : tr('За предаване', 'To hand in')), h('b', null, m(Math.max(0, st.toPay))), h('small', null, `${st.dueDays.length} ${tr('дни', 'days')} · ${m(st.totalDue)}`), oi?.deadline ? h('small', { class: oi.overdue ? 'warn' : '' }, oi.deadline) : null),
      h('div', { class: 'tile' }, h('span', { class: 'tl' }, tr('Предадено / внесено', 'Handed in / deposited')), h('b', null, m(st.totalGiven)), h('small', null, `${tr('покрити дни за', 'days covered for')} ${m(st.totalCovered)}`)),
      h('div', { class: `tile ${c(st.balance) < 0 ? 'warn' : ''}` }, h('span', { class: 'tl' }, tr('Баланс', 'Balance')), h('b', null, m(st.balance)), h('small', null, c(st.balance) > 0 ? tr('в полза на шофьора', 'in the driver\'s favour') : c(st.balance) < 0 ? tr('недостиг', 'shortfall') : tr('точно', 'exact')))),
    table([tr('Кога', 'When'), tr('Начин', 'Method'), { label: tr('Дадено', 'Given'), num: 1 }, { label: tr('Върнато', 'Change'), num: 1 }, { label: tr('За дни', 'For days'), num: 1 }, { label: tr('Баланс', 'Balance'), num: 1 }, tr('Дни', 'Days'), tr('Бележка', 'Note'), tr('Записал', 'Recorded by'), ''],
      rows, { empty: tr('Няма записани отчети.', 'No hand-ins recorded.'), scroll: true }));
}
