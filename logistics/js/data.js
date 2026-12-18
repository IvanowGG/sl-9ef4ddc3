// Data access: Supabase (real) or the demo fixture (?demo=1). Both expose the same small API.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { phoneToEmail } from './phone.js';

export const PROFILE_COLS = 'id,first_name,last_name,phone,egn_last4,role,team_id,approved,created_at,updated_at';
const PAGE = 1000;

export const configured = () => /^https:\/\/.+/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.startsWith('YOUR-');

/** Supabase error → a message for people. */
function bgError(e) {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Грешен телефон или парола.';
  if (/Email not confirmed/i.test(m)) return 'Профилът не е потвърден (изключи „Confirm email“ в Supabase).';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Няма връзка със сървъра.';
  return m;
}
const check = ({ data, error }) => { if (error) throw new Error(bgError(error)); return data; };

export async function supabaseBackend() {
  const { createClient } = await import('../vendor/supabase-js-2.120.1.esm.js');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

  async function pageAll(build) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = check(await build().range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  return {
    demo: false,
    async session() { return check(await sb.auth.getSession()).session; },
    async login(phone, password) {
      const email = phoneToEmail(phone);
      if (!email) throw new Error('Невалиден телефонен номер.');
      check(await sb.auth.signInWithPassword({ email, password }));
    },
    async logout() { await sb.auth.signOut(); },
    async me() {
      const p = check(await sb.rpc('my_profile'));
      return p && p.id ? p : null;
    },
    async profiles() { return check(await sb.from('profiles').select(PROFILE_COLS).order('last_name')); },
    async teams() { return check(await sb.from('teams').select('id,name,created_at').order('name')); },
    /** Every day of one driver (oldest first) as the app's day JSON. */
    async days(userId) {
      const rows = await pageAll(() => sb.from('work_days').select('day,data,updated_at,app_version').eq('user_id', userId).order('day'));
      return rows.map((r) => ({ ...r.data, date: r.data?.date || r.day }));
    },
    /** Days of many drivers between from and to (inclusive) → { userId: [day…] }. */
    async daysRange(userIds, from, to) {
      if (!userIds.length) return {};
      const rows = await pageAll(() => {
        let q = sb.from('work_days').select('user_id,day,data').in('user_id', userIds).gte('day', from).order('day');
        if (to && to < '9999-12-31') q = q.lte('day', to);
        return q;
      });
      const m = Object.fromEntries(userIds.map((id) => [id, []]));
      for (const r of rows) (m[r.user_id] ||= []).push({ ...r.data, date: r.data?.date || r.day });
      return m;
    },
    async lastSync(userIds) {
      if (!userIds.length) return {};
      const rows = check(await sb.from('work_days').select('user_id,updated_at').in('user_id', userIds).order('updated_at', { ascending: false }).limit(500));
      const m = {};
      for (const r of rows) if (!m[r.user_id]) m[r.user_id] = r.updated_at;
      return m;
    },
    async settings(userId) {
      const r = check(await sb.from('user_settings').select('data').eq('user_id', userId).maybeSingle());
      return r?.data ?? null;
    },
    async setMember(userId, role, teamId, approved) {
      check(await sb.rpc('admin_set_member', { p_user: userId, p_role: role, p_team: teamId || null, p_approved: approved }));
    },
    async createTeam(name) { check(await sb.from('teams').insert({ name })); },
    async renameTeam(id, name) { check(await sb.from('teams').update({ name }).eq('id', id)); },
    async revealEgn(userId) { return check(await sb.rpc('admin_reveal_egn', { p_user: userId })); },
  };
}

/** The fixture with RLS imitated: ?demo=1&as=admin|office|lead|driver */
export async function demoBackend(as = 'admin') {
  const fx = await (await fetch(new URL('../demo/fixture.json', import.meta.url))).json();
  const meP = fx.profiles.find((p) => p.role === as) || fx.profiles[0];
  const canSee = (p) => p.id === meP.id || ['admin', 'office'].includes(meP.role) || (meP.role === 'lead' && p.team_id && p.team_id === meP.team_id);
  const seen = (id) => { const p = fx.profiles.find((x) => x.id === id); return p && canSee(p); };
  let logged = true;
  return {
    demo: true,
    today: fx.today,
    async session() { return logged ? { user: { id: meP.id } } : null; },
    async login() { logged = true; },
    async logout() { logged = false; },
    async me() { return { ...meP }; },
    async profiles() { return fx.profiles.filter(canSee).map((p) => ({ ...p })); },
    async teams() { return fx.teams.map((t) => ({ ...t })); },
    async days(userId) { return seen(userId) ? structuredClone(fx.days[userId] || []) : []; },
    async daysRange(userIds, from, to) {
      return Object.fromEntries(userIds.filter(seen).map((id) => [id, (fx.days[id] || []).filter((d) => d.date >= from && d.date <= to)]));
    },
    async lastSync(userIds) {
      return Object.fromEntries(userIds.filter(seen).map((id) => {
        const last = (fx.days[id] || []).at(-1);
        return [id, last ? new Date(last.endedAt || Date.now()).toISOString() : null];
      }));
    },
    async settings(userId) { return seen(userId) ? fx.settings[userId] || null : null; },
    async setMember(userId, role, teamId, approved) {
      if (meP.role !== 'admin') throw new Error('Само администратор може да променя хората.');
      const p = fx.profiles.find((x) => x.id === userId);
      const admins = fx.profiles.filter((x) => x.role === 'admin' && x.approved && x.id !== userId);
      if (p.role === 'admin' && (role !== 'admin' || !approved) && !admins.length) throw new Error('Не може да премахнете последния администратор.');
      Object.assign(p, { role, team_id: teamId || null, approved });
    },
    async createTeam(name) { fx.teams.push({ id: crypto.randomUUID(), name }); },
    async renameTeam(id, name) { fx.teams.find((t) => t.id === id).name = name; },
    async revealEgn() { return '(демо – няма истинско ЕГН)'; },
  };
}
