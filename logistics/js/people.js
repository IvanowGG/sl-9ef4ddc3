// "Хора" (admin): pending approvals, roles / teams / approved, teams, ЕГН reveal.
import { h, card, table, td, fullName, ROLE, dateBg } from './dom.js';
import { prettyPhone } from './phone.js';
import { tr } from './i18n.js';

export function renderPeople(root, { backend, me, profiles, teams, reload, toast }) {
  const pending = profiles.filter((p) => !p.approved);

  const memberRow = (p) => {
    const role = h('select', { 'aria-label': tr('Роля', 'Role') }, Object.entries(ROLE).map(([k, v]) => h('option', { value: k, selected: p.role === k }, v)));
    const team = h('select', { 'aria-label': tr('Екип', 'Team') }, h('option', { value: '' }, '—'), teams.map((t) => h('option', { value: t.id, selected: p.team_id === t.id }, t.name)));
    const approved = h('input', { type: 'checkbox', checked: p.approved, 'aria-label': tr('Одобрен', 'Approved') });
    const egn = h('span', { class: 'mono' }, p.egn_last4 ? `******${p.egn_last4}` : '—');
    const save = h('button', {
      onclick: async () => {
        save.disabled = true;
        try {
          await backend.setMember(p.id, role.value, team.value || null, approved.checked);
          toast(`${tr('Запазено', 'Saved')}: ${fullName(p)}`);
          await reload();
        } catch (e) { toast(e.message, true); save.disabled = false; }
      },
    }, tr('Запази', 'Save'));
    const reveal = h('button', {
      class: 'ghost',
      disabled: !p.egn_last4,
      onclick: async () => {
        if (!confirm(tr(`Да се покаже ли ЕГН на ${fullName(p)}?\nПоказването се записва (кой и кога).`, `Show the EGN (personal number) of ${fullName(p)}?\nShowing it is logged (who and when).`))) return;
        try {
          const v = await backend.revealEgn(p.id);
          egn.textContent = v || '—';
          setTimeout(() => { egn.textContent = `******${p.egn_last4}`; }, 30000);
        } catch (e) { toast(e.message, true); }
      },
    }, tr('Покажи ЕГН', 'Show EGN'));
    return h('tr', null,
      td(h('span', null, fullName(p), p.id === me.id ? h('span', { class: 'badge' }, tr('ти', 'you')) : null)),
      td(prettyPhone(p.phone)), td(h('span', null, egn, ' ', reveal)),
      td(role), td(team), td(h('label', { class: 'inline' }, approved, tr(' одобрен', ' approved'))), td(dateBg(p.created_at?.slice(0, 10))), td(save));
  };

  const head = [tr('Име', 'Name'), tr('Телефон', 'Phone'), tr('ЕГН', 'EGN'), tr('Роля', 'Role'), tr('Екип', 'Team'), tr('Одобрен', 'Approved'), tr('Регистриран', 'Registered'), ''];
  const newTeam = h('input', { placeholder: tr('Име на нов екип', 'New team name'), maxlength: 60 });
  const addTeam = h('form', {
    class: 'row',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = newTeam.value.trim();
      if (!name) return;
      try { await backend.createTeam(name); toast(tr(`Екипът „${name}“ е създаден.`, `Team “${name}” created.`)); await reload(); } catch (err) { toast(err.message, true); }
    },
  }, newTeam, h('button', { type: 'submit' }, tr('Създай екип', 'Create team')));

  root.replaceChildren(
    card(`${tr('Чакащи одобрение', 'Waiting for approval')} (${pending.length})`,
      pending.length ? table(head, pending.map(memberRow)) : h('p', { class: 'muted' }, tr('Няма чакащи.', 'Nobody is waiting.')),
      h('p', { class: 'muted small' }, tr('Неодобрените виждат и качват само своите данни. Одобри ги и им дай роля и екип.', 'People not approved yet see and upload only their own data. Approve them and give them a role and a team.'))),
    card(tr('Екипи', 'Teams'), addTeam, table([tr('Екип', 'Team'), { label: tr('Хора', 'People'), num: 1 }, tr('Бригадир', 'Team lead')], teams.map((t) => h('tr', null,
      td(t.name), td(profiles.filter((p) => p.team_id === t.id).length, true),
      td(profiles.filter((p) => p.team_id === t.id && p.role === 'lead').map(fullName).join(', ') || '—'))), { empty: tr('Няма екипи.', 'No teams.') })),
    card(`${tr('Всички', 'Everyone')} (${profiles.length})`, table(head, profiles.map(memberRow)),
      h('p', { class: 'muted small' }, tr('Роли: Администратор – всичко; Офис – вижда всички, само четене; Бригадир – вижда своя екип; Шофьор – само себе си. ',
        'Roles: Administrator – everything; Office – sees everyone, read only; Team lead – sees their team; Driver – only themselves. '),
        tr('Нова парола: Supabase → Authentication → Users. Изтриване на човек (GDPR): Supabase → Authentication → Users → Delete user.',
          'New password: Supabase → Authentication → Users. Deleting a person (GDPR): Supabase → Authentication → Users → Delete user.'))),
  );
}
