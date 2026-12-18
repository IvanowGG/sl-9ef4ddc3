// "Хора" (admin): pending approvals, roles / teams / approved, teams, ЕГН reveal.
import { h, card, table, td, fullName, ROLE, dateBg } from './dom.js';
import { prettyPhone } from './phone.js';

export function renderPeople(root, { backend, me, profiles, teams, reload, toast }) {
  const pending = profiles.filter((p) => !p.approved);

  const memberRow = (p) => {
    const role = h('select', { 'aria-label': 'Роля' }, Object.entries(ROLE).map(([k, v]) => h('option', { value: k, selected: p.role === k }, v)));
    const team = h('select', { 'aria-label': 'Екип' }, h('option', { value: '' }, '—'), teams.map((t) => h('option', { value: t.id, selected: p.team_id === t.id }, t.name)));
    const approved = h('input', { type: 'checkbox', checked: p.approved, 'aria-label': 'Одобрен' });
    const egn = h('span', { class: 'mono' }, p.egn_last4 ? `******${p.egn_last4}` : '—');
    const save = h('button', {
      onclick: async () => {
        save.disabled = true;
        try {
          await backend.setMember(p.id, role.value, team.value || null, approved.checked);
          toast(`Запазено: ${fullName(p)}`);
          await reload();
        } catch (e) { toast(e.message, true); save.disabled = false; }
      },
    }, 'Запази');
    const reveal = h('button', {
      class: 'ghost',
      disabled: !p.egn_last4,
      onclick: async () => {
        if (!confirm(`Да се покаже ли ЕГН на ${fullName(p)}?\nПоказването се записва (кой и кога).`)) return;
        try {
          const v = await backend.revealEgn(p.id);
          egn.textContent = v || '—';
          setTimeout(() => { egn.textContent = `******${p.egn_last4}`; }, 30000);
        } catch (e) { toast(e.message, true); }
      },
    }, 'Покажи ЕГН');
    return h('tr', null,
      td(h('span', null, fullName(p), p.id === me.id ? h('span', { class: 'badge' }, 'ти') : null)),
      td(prettyPhone(p.phone)), td(h('span', null, egn, ' ', reveal)),
      td(role), td(team), td(h('label', { class: 'inline' }, approved, ' одобрен')), td(dateBg(p.created_at?.slice(0, 10))), td(save));
  };

  const head = ['Име', 'Телефон', 'ЕГН', 'Роля', 'Екип', 'Одобрен', 'Регистриран', ''];
  const newTeam = h('input', { placeholder: 'Име на нов екип', maxlength: 60 });
  const addTeam = h('form', {
    class: 'row',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = newTeam.value.trim();
      if (!name) return;
      try { await backend.createTeam(name); toast(`Екипът „${name}“ е създаден.`); await reload(); } catch (err) { toast(err.message, true); }
    },
  }, newTeam, h('button', { type: 'submit' }, 'Създай екип'));

  root.replaceChildren(
    card(`Чакащи одобрение (${pending.length})`,
      pending.length ? table(head, pending.map(memberRow)) : h('p', { class: 'muted' }, 'Няма чакащи.'),
      h('p', { class: 'muted small' }, 'Неодобрените виждат и качват само своите данни. Одобри ги и им дай роля и екип.')),
    card('Екипи', addTeam, table(['Екип', { label: 'Хора', num: 1 }, 'Бригадир'], teams.map((t) => h('tr', null,
      td(t.name), td(profiles.filter((p) => p.team_id === t.id).length, true),
      td(profiles.filter((p) => p.team_id === t.id && p.role === 'lead').map(fullName).join(', ') || '—'))), { empty: 'Няма екипи.' })),
    card(`Всички (${profiles.length})`, table(head, profiles.map(memberRow)),
      h('p', { class: 'muted small' }, 'Роли: Администратор – всичко; Офис – вижда всички, само четене; Бригадир – вижда своя екип; Шофьор – само себе си. ',
        'Нова парола: Supabase → Authentication → Users. Изтриване на човек (GDPR): Supabase → Authentication → Users → Delete user.')),
  );
}
