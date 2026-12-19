// "Хора" (admin): new drivers waiting for approval (approve / decline, migration 0003), declined ones (undo),
// roles / teams / approved, teams, ЕГН reveal.
import { h, card, table, td, fullName, ROLE, dateBg, vehicleBadge } from './dom.js';
import { prettyPhone } from './phone.js';
import { tr, locale } from './i18n.js';
import { TZ } from './agg.js';

const LANG_NAME = { bg: 'Български', en: 'English' };
const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Pure: who is waiting and who was declined. pendingRpc = pending_profiles() rows, or null without migration 0003. */
export function splitPeople(profiles, pendingRpc) {
  const declined = profiles.filter((p) => p.declined_at && !p.approved);
  const pending = Array.isArray(pendingRpc) ? pendingRpc : profiles.filter((p) => !p.approved && !p.declined_at);
  return { pending, declined, canDecide: Array.isArray(pendingRpc) };
}

export function renderPeople(root, { backend, me, profiles, teams, pending: pendingRpc = null, reload, toast }) {
  const { pending, declined, canDecide } = splitPeople(profiles, pendingRpc);

  /** Approve / decline (decline asks first), then reload the list. */
  const decide = async (p, approve, btn) => {
    if (!approve && !confirm(tr(`Да се откаже ли регистрацията на ${fullName(p)}?\nДанните не се трият; може да го одобрите по-късно от „Отказани“.`,
      `Decline the registration of ${fullName(p)}?\nNothing is deleted; you can still approve them later from “Declined”.`))) return;
    btn.disabled = true;
    try {
      if (canDecide) await backend.decide(p.id, approve);
      else await backend.setMember(p.id, p.role || 'driver', p.team_id || null, true); // server without 0003: approve only
      toast(`${approve ? tr('Одобрен', 'Approved') : tr('Отказан', 'Declined')}: ${fullName(p)}`);
      await reload();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  const approveBtn = (p) => { const b = h('button', { type: 'button', class: 'small', onclick: () => decide(p, true, b) }, tr('Одобри', 'Approve')); return b; };
  const declineBtn = (p) => { const b = h('button', { type: 'button', class: 'small ghost bad', onclick: () => decide(p, false, b) }, tr('Откажи', 'Decline')); return b; };

  const pendingCard = card(h('span', null, tr('Чакат одобрение', 'Waiting for approval'), ' ', h('span', { class: pending.length ? 'badge warn' : 'badge' }, String(pending.length))),
    pending.length ? table([tr('Име', 'Name'), tr('Телефон', 'Phone'), tr('Превоз', 'Vehicle'), tr('Език', 'Language'), tr('Регистриран', 'Registered'), ''],
      pending.map((p) => h('tr', { 'data-pending': p.id },
        td(fullName(p)), td(prettyPhone(p.phone)), td(vehicleBadge(p.vehicle)), td(LANG_NAME[p.lang] || LANG_NAME.bg), td(when(p.created_at)),
        td(h('span', { class: 'actions' }, approveBtn(p), ' ', canDecide ? declineBtn(p) : null)))), { scroll: true })
      : h('p', { class: 'muted' }, tr('Няма чакащи.', 'Nobody is waiting.')),
    h('p', { class: 'muted small' }, canDecide
      ? tr('Новите шофьори се регистрират от приложението. Докато не са одобрени, виждат и качват само своите данни. След одобрение им дай екип по-долу.',
        'New drivers register from the app. Until they are approved they see and upload only their own data. After approving, give them a team below.')
      : tr('Сървърът още няма миграция 0003 – може само да одобрите (отказ и вид превоз идват с нея).',
        'The server does not have migration 0003 yet – you can only approve (declining and the vehicle type come with it).')));
  pendingCard.id = 'pending';

  const declinedCard = declined.length ? card(null, h('details', { class: 'declined' },
    h('summary', null, `${tr('Отказани', 'Declined')} (${declined.length})`),
    table([tr('Име', 'Name'), tr('Телефон', 'Phone'), tr('Превоз', 'Vehicle'), tr('Отказан', 'Declined'), ''],
      declined.map((p) => h('tr', { 'data-declined': p.id }, td(fullName(p)), td(prettyPhone(p.phone)), td(vehicleBadge(p.vehicle)), td(when(p.declined_at)), td(approveBtn(p)))), { scroll: true }),
    h('p', { class: 'muted small' }, tr('„Одобри“ връща отказания като одобрен шофьор.', '“Approve” turns a declined person into an approved driver.')))) : null;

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
      td(vehicleBadge(p.vehicle)), td(prettyPhone(p.phone)), td(h('span', null, egn, ' ', reveal)),
      td(role), td(team), td(h('label', { class: 'inline' }, approved, tr(' одобрен', ' approved'))), td(dateBg(p.created_at?.slice(0, 10))), td(save));
  };

  const head = [tr('Име', 'Name'), tr('Превоз', 'Vehicle'), tr('Телефон', 'Phone'), tr('ЕГН', 'EGN'), tr('Роля', 'Role'), tr('Екип', 'Team'), tr('Одобрен', 'Approved'), tr('Регистриран', 'Registered'), ''];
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

  const members = profiles.filter((p) => !(p.declined_at && !p.approved));
  root.replaceChildren(
    pendingCard,
    declinedCard,
    card(tr('Екипи', 'Teams'), addTeam, table([tr('Екип', 'Team'), { label: tr('Хора', 'People'), num: 1 }, tr('Бригадир', 'Team lead')], teams.map((t) => h('tr', null,
      td(t.name), td(profiles.filter((p) => p.team_id === t.id).length, true),
      td(profiles.filter((p) => p.team_id === t.id && p.role === 'lead').map(fullName).join(', ') || '—'))), { empty: tr('Няма екипи.', 'No teams.') })),
    card(`${tr('Всички', 'Everyone')} (${members.length})`, table(head, members.map(memberRow), { scroll: true }),
      h('p', { class: 'muted small' }, tr('Роли: Администратор – всичко; Офис – вижда всички, само четене; Бригадир – вижда своя екип; Шофьор – само себе си. ',
        'Roles: Administrator – everything; Office – sees everyone, read only; Team lead – sees their team; Driver – only themselves. '),
        tr('Нова парола: Supabase → Authentication → Users. Изтриване на човек (GDPR): Supabase → Authentication → Users → Delete user.',
          'New password: Supabase → Authentication → Users. Deleting a person (GDPR): Supabase → Authentication → Users → Delete user.'))),
  );
}
