// Data access: Supabase (real) or the demo fixture (?demo=1). Both expose the same small API.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { phoneToEmail } from './phone.js';
import { fromRow } from './handover.js';
import { tr } from './i18n.js';
import { BUCKET, objectName, missing0007 } from './releases.js';

export const PROFILE_COLS_OLD = 'id,first_name,last_name,phone,egn_last4,role,team_id,approved,created_at,updated_at';
/** With migration 0003 (vehicle, language, declined). select=* is refused, so the columns are always named. */
export const PROFILE_COLS = `${PROFILE_COLS_OLD},vehicle,lang,declined_at`;
/** A profile row → always has vehicle / lang / declined_at (server without 0003: own car, bg, not declined). */
export const withProfileDefaults = (p) => (p ? { ...p, vehicle: p.vehicle || 'own_car', lang: p.lang === 'en' ? 'en' : 'bg', declined_at: p.declined_at ?? null } : p);
const PAGE = 1000;

export const configured = () => /^https:\/\/.+/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.startsWith('YOUR-');

/** Supabase error → a message for people. */
function bgError(e) {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return tr('Грешен телефон или парола.', 'Wrong phone or password.');
  if (/Email not confirmed/i.test(m)) return tr('Профилът не е потвърден (изключи „Confirm email“ в Supabase).', 'The profile is not confirmed (turn off “Confirm email” in Supabase).');
  if (/Failed to fetch|NetworkError/i.test(m)) return tr('Няма връзка със сървъра.', 'No connection to the server.');
  return m;
}
const check = ({ data, error }) => { if (error) throw new Error(bgError(error)); return data; };
/** Table / function of migration 0002 not on the server yet (PostgREST: PGRST202/205, Postgres: 42P01/42883). */
/** Column / function of migration 0003 not on the server yet (42703 = undefined column, PGRST202/204, 42883). */
export const missing0003 = (e) => /42703|PGRST20[24]|42883/.test(e?.code || '') || /vehicle|lang|declined_at|pending_profiles|admin_decide/.test(e?.message || '') && /not find|does not exist|schema cache/i.test(e?.message || '');
const missing0002 = (e) => /PGRST20[25]|42P01|42883/.test(e?.code || '') || /handovers|settle_pref/.test(e?.message || '') && /not find|does not exist|schema cache/i.test(e?.message || '');
/** The server has no event log yet (migration 0006 not run). */
export const missing0006 = (e) => /PGRST20[25]|42P01/.test(e?.code || '') || /event_log/.test(e?.message || '') && /not find|does not exist|schema cache/i.test(e?.message || '');
/** Most log lines loaded at once. */
export const EVENTS_MAX = 3000;

const HANDOVER_COLS = 'id,user_id,created_at,created_by,method,given,change,days,due,note,deleted,deleted_reason,deleted_at,deleted_by';

/** A handover record → the row inserted into public.handovers (created_by is filled by the server). */
export const handoverRow = (userId, h) => ({
  id: h.id, user_id: userId, created_at: new Date(h.at).toISOString(), method: h.method,
  given: h.given, change: h.change || 0, days: h.days, due: h.due, note: h.note || '',
});

export async function supabaseBackend() {
  const { createClient } = await import('../vendor/supabase-js-2.120.1.esm.js');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  let has0003 = null; // null = not known yet, false = the server has no migration 0003 (old profile columns)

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
      if (!email) throw new Error(tr('Невалиден телефонен номер.', 'Invalid phone number.'));
      check(await sb.auth.signInWithPassword({ email, password }));
    },
    async logout() { await sb.auth.signOut(); },
    async me() {
      const p = check(await sb.rpc('my_profile'));
      return p && p.id ? withProfileDefaults(p) : null;
    },
    /** Every visible profile; without migration 0003 the old column list (vehicle = own car) — silently. */
    async profiles() {
      if (has0003 !== false) {
        const { data, error } = await sb.from('profiles').select(PROFILE_COLS).order('last_name');
        if (!error) { has0003 = true; return data.map(withProfileDefaults); }
        if (!missing0003(error)) throw new Error(bgError(error));
        has0003 = false;
      }
      return check(await sb.from('profiles').select(PROFILE_COLS_OLD).order('last_name')).map(withProfileDefaults);
    },
    /** Admin: drivers waiting for approval (oldest first); null when migration 0003 is not on the server. */
    async pendingProfiles() {
      if (has0003 === false) return null;
      const { data, error } = await sb.rpc('pending_profiles');
      if (error) { if (missing0003(error)) return null; throw new Error(bgError(error)); }
      return (data || []).map(withProfileDefaults);
    },
    /** Admin: approve (true) or decline (false) a new driver. */
    async decide(userId, approve) { check(await sb.rpc('admin_decide', { p_user: userId, p_approve: !!approve })); },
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
    /** Handovers of a driver (deleted ones too), oldest first; null when migration 0002 is not run yet. */
    /** Server log lines (newest first). subject = one person or '' for everybody I may see; from / to = 'yyyy-mm-dd'. null = no 0006. */
    async events({ subject = '', from = '', to = '' } = {}) {
      const out = [];
      for (let off = 0; off < EVENTS_MAX; off += PAGE) {
        let q = sb.from('event_log').select('id,at,actor,subject,kind,data').order('at', { ascending: false }).range(off, Math.min(off + PAGE, EVENTS_MAX) - 1);
        if (subject) q = q.eq('subject', subject);
        // a day back / forward: the period is in Sofia time, the filter on the page cuts it exactly
        if (from) q = q.gte('at', new Date(Date.parse(`${from}T00:00:00Z`) - 86400000).toISOString());
        if (to) q = q.lt('at', new Date(Date.parse(`${to}T00:00:00Z`) + 2 * 86400000).toISOString());
        const { data, error } = await q;
        if (error) { if (missing0006(error)) return null; throw new Error(bgError(error)); }
        out.push(...data);
        if (data.length < PAGE) break;
      }
      return out;
    },
    async handovers(userId) {
      const { data, error } = await sb.from('handovers').select(HANDOVER_COLS).eq('user_id', userId).order('created_at');
      if (error) { if (missing0002(error)) return null; throw new Error(bgError(error)); }
      return data.map(fromRow).filter(Boolean);
    },
    async addHandover(userId, h) { check(await sb.from('handovers').insert(handoverRow(userId, h))); },
    async deleteHandover(id, reason) { check(await sb.rpc('delete_handover', { p_id: id, p_reason: reason })); },
    /** Settlement method / "settled through" of a driver; false = a newer choice is already there. */
    async setSettlePref(userId, mode, through, at) {
      return check(await sb.rpc('set_settle_pref', { p_user: userId, p_mode: mode, p_through: through || '', p_at: at }));
    },
    // ---- app releases (admin "Обновления", migration 0007). null = migration not run.
    async releases() {
      const { data, error } = await sb.rpc('release_admin_list');
      if (error) { if (missing0007(error)) return null; throw new Error(bgError(error)); }
      return data;
    },
    async installs() {
      const { data, error } = await sb.rpc('release_installs');
      if (error) { if (missing0007(error)) return null; throw new Error(bgError(error)); }
      return data;
    },
    /** null / undefined fields are kept as they are. */
    async editRelease(code, { title = null, notes = null, required = null, rollback = null, status = null, name = null } = {}) {
      check(await sb.rpc('release_edit', { p_code: code, p_title: title, p_notes: notes, p_required: required, p_rollback: rollback, p_status: status, p_name: name }));
    },
    async deleteRelease(code) {
      const path = check(await sb.rpc('release_delete', { p_code: code }));
      if (path) {
        const { error } = await sb.storage.from(BUCKET).remove([path]);
        if (error) throw new Error(tr(`Записът е изтрит, но файлът ${path} остана: ${error.message}`, `The entry is deleted but the file ${path} is left: ${error.message}`));
      }
    },
    async forceRelease(base) { check(await sb.rpc('release_force', { p_base: base ?? null })); },
    /** One person (migration 0008): kind = required | test | show. */
    async inviteRelease(userId, code, kind, note = '') { check(await sb.rpc('release_invite', { p_user: userId, p_code: code, p_kind: kind, p_note: note })); },
    async cancelInvite(userId) { check(await sb.rpc('release_invite_cancel', { p_user: userId })); },
    async uploadRelease(file, f) {
      const buf = await file.arrayBuffer();
      const sha = await sha256Hex(buf);
      const path = objectName(f.code, sha);
      const up = await sb.storage.from(BUCKET).upload(path, buf, { contentType: 'application/vnd.android.package-archive', upsert: false });
      if (up.error && !/already exists|Duplicate/i.test(up.error.message || '')) throw new Error(bgError(up.error));
      check(await sb.rpc('publish_release2', {
        p_code: f.code, p_name: f.name, p_path: path, p_sha256: sha, p_size: buf.byteLength, p_required: !!f.required, p_notes: f.notes || '',
        p_base: f.base ?? null, p_for: f.for ?? null, p_title: f.title || '', p_rollback: !!f.rollback, p_status: f.status || 'published',
      }));
      // A newer real release ends a force on an older version (else the old apps stay pinned to it).
      if ((f.status || 'published') === 'published' && f.for == null) {
        const l = await sb.rpc('release_admin_list');
        const fb = l.data?.force_base;
        if (!l.error && fb != null && fb < f.code) check(await sb.rpc('release_force', { p_base: null }));
      }
      return { path, sha };
    },
  };
}

/** sha-256 of a file's bytes as hex (Web Crypto). */
export async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
    async me() { return withProfileDefaults({ ...meP }); },
    async profiles() { return fx.profiles.filter(canSee).map((p) => withProfileDefaults({ ...p })); },
    async pendingProfiles() {
      if (meP.role !== 'admin') throw new Error(tr('Само администратор одобрява нови шофьори.', 'Only an administrator approves new drivers.'));
      return fx.profiles.filter((p) => !p.approved && !p.declined_at).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
        .map(({ id, first_name, last_name, phone, egn_last4, vehicle, lang, created_at }) => withProfileDefaults({ id, first_name, last_name, phone, egn_last4, vehicle, lang, created_at }));
    },
    async decide(userId, approve) {
      if (meP.role !== 'admin') throw new Error(tr('Само администратор одобрява нови шофьори.', 'Only an administrator approves new drivers.'));
      if (userId === meP.id) throw new Error(tr('Не можете да одобрите / откажете себе си.', 'You cannot approve / decline yourself.'));
      const p = fx.profiles.find((x) => x.id === userId);
      if (!p) throw new Error(tr('Няма такъв потребител.', 'No such user.'));
      Object.assign(p, { approved: !!approve, declined_at: approve ? null : new Date().toISOString() });
    },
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
      if (meP.role !== 'admin') throw new Error(tr('Само администратор може да променя хората.', 'Only an administrator can change people.'));
      const p = fx.profiles.find((x) => x.id === userId);
      const admins = fx.profiles.filter((x) => x.role === 'admin' && x.approved && x.id !== userId);
      if (p.role === 'admin' && (role !== 'admin' || !approved) && !admins.length) throw new Error(tr('Не може да премахнете последния администратор.', 'You cannot remove the last administrator.'));
      Object.assign(p, { role, team_id: teamId || null, approved });
    },
    async createTeam(name) { fx.teams.push({ id: crypto.randomUUID(), name }); },
    async renameTeam(id, name) { fx.teams.find((t) => t.id === id).name = name; },
    /** Demo only: a day deleted on the phone (the row disappears from work_days). */
    async deleteDay(userId, date) { fx.days[userId] = (fx.days[userId] || []).filter((d) => d.date !== date); },
    async revealEgn() { return tr('(демо – няма истинско ЕГН)', '(demo – no real EGN)'); },
    async events({ subject = '', from = '', to = '' } = {}) {
      const admin = meP.role === 'admin';
      return (fx.events || []).filter((e) => (admin || (e.subject && seen(e.subject) && !['admin.egn_reveal', 'release.publish'].includes(e.kind)))
        && (!subject || e.subject === subject)
        && (!from || e.at.slice(0, 10) >= from) && (!to || e.at.slice(0, 10) <= to)).map((e) => structuredClone(e));
    },
    async handovers(userId) { return seen(userId) ? structuredClone(fx.handovers?.[userId] || []) : []; },
    async addHandover(userId, h) {
      if (!(userId === meP.id || ['admin', 'office'].includes(meP.role))) throw new Error(tr('Само шофьорът, администратор или офис може да записва отчети.', 'Only the driver, an administrator or the office can record hand-ins.'));
      if ((fx.handovers[userId] ||= []).some((x) => x.id === h.id)) return;
      fx.handovers[userId].push({ ...structuredClone(h), by: meP.id, deleted: false, deletedReason: '' });
    },
    async deleteHandover(id, reason) {
      if (!reason || !reason.trim()) throw new Error(tr('Напишете причина за изтриването.', 'Write a reason for deleting.'));
      const x = Object.values(fx.handovers || {}).flat().find((r) => r.id === id);
      if (!x) throw new Error(tr('Няма такъв запис.', 'No such record.'));
      if (!(meP.role === 'admin' || x.by === meP.id)) throw new Error(tr('Само администратор (или който е направил записа) може да го изтрие.', 'Only an administrator (or whoever made the record) can delete it.'));
      Object.assign(x, { deleted: true, deletedReason: reason.trim() });
    },
    async setSettlePref(userId, mode, through, at) {
      if (!(userId === meP.id || ['admin', 'office'].includes(meP.role))) throw new Error(tr('Само шофьорът, администратор или офис може да сменя начина на отчитане.', 'Only the driver, an administrator or the office can change the settlement method.'));
      const st = (fx.settings[userId] ||= {});
      if ((st.settlePrefAt || 0) >= at) return false;
      Object.assign(st, { settleMode: mode, settledThrough: through || '', settlePrefAt: at });
      return true;
    },
    // ---- app releases (in memory)
    async releases() {
      if (meP.role !== 'admin') throw new Error('admin only');
      const rel = demoRel();
      return structuredClone({ ...rel, releases: rel.releases.map((r) => ({ ...r, users: rel.installs.filter((i) => i.version_code === r.version_code).length })) });
    },
    async installs() {
      if (meP.role !== 'admin') throw new Error('admin only');
      const rel = demoRel();
      return fx.profiles.map((p) => {
        const i = rel.installs.find((x) => x.user_id === p.id);
        return { id: p.id, first_name: p.first_name, last_name: p.last_name, role: p.role, approved: p.approved,
          version_code: i?.version_code ?? null, base_code: i?.base_code ?? null, version_name: i?.version_name ?? null, seen_at: i?.seen_at ?? null,
          day_version: i ? null : (p.approved ? '2.7.5' : null), day_at: i || !p.approved ? null : '2026-12-18T21:40:00Z', invite: rel.invites?.[p.id] ?? null };
      });
    },
    async editRelease(code, { title = null, notes = null, required = null, rollback = null, status = null, name = null } = {}) {
      const r = demoRel().releases.find((x) => x.version_code === code);
      if (!r) throw new Error(`no release ${code}`);
      if (title != null) r.title = title.slice(0, 80);
      if (notes != null) r.notes = notes.slice(0, 2000);
      if (required != null) r.required = !!required;
      if (rollback != null) r.rollback_allowed = !!rollback;
      if (status != null) r.status = status;
      if (name != null && name.trim()) r.version_name = name.trim().slice(0, 32);
      r.updated_at = new Date().toISOString();
    },
    async deleteRelease(code) {
      const rel = demoRel();
      const r = rel.releases.find((x) => x.version_code === code);
      if (!r) throw new Error(`no release ${code}`);
      rel.releases = rel.releases.filter((x) => x !== r);
      const base = r.base_code ?? r.version_code;
      if (rel.force_base === base && !rel.releases.some((x) => (x.base_code ?? x.version_code) === base)) rel.force_base = null;
    },
    async forceRelease(base) {
      const rel = demoRel();
      if (base != null && !rel.releases.some((x) => x.status === 'published' && (x.base_code ?? x.version_code) === base)) throw new Error(`version ${base} is not published`);
      rel.force_base = base ?? null;
      rel.force_set_at = new Date().toISOString();
    },
    async inviteRelease(userId, code, kind, note = '') {
      const rel = demoRel();
      const now = new Date().toISOString();
      const old = rel.invites?.[userId];
      rel.invites = { ...rel.invites, [userId]: kind === 'show' && old && !old.installed_at ? { ...old, sent_at: now, delivered_at: null }
        : { version_code: code, kind, note, sent_at: now, delivered_at: null, installed_at: null } };
    },
    async cancelInvite(userId) { const rel = demoRel(); rel.invites = { ...rel.invites }; delete rel.invites[userId]; },
    async uploadRelease(file, f) {
      const buf = await file.arrayBuffer();
      const sha = await sha256Hex(buf);
      const rel = demoRel();
      rel.releases = rel.releases.filter((x) => x.version_code !== f.code);
      rel.releases.unshift({ version_code: f.code, version_name: f.name, path: objectName(f.code, sha), sha256: sha, size_bytes: buf.byteLength,
        required: !!f.required, notes: f.notes || '', created_at: new Date().toISOString(), base_code: f.base ?? f.code, for_code: f.for ?? null,
        title: f.title || '', status: f.status || 'published', rollback_allowed: !!f.rollback, updated_at: null });
      rel.releases.sort((a, b) => b.version_code - a.version_code);
      return { path: objectName(f.code, sha), sha };
    },
  };

  function demoRel() {
    if (fx.releases) return fx.releases;
    const at = (d) => `${d}T10:00:00Z`;
    const r = (code, name, d, extra = {}) => ({ version_code: code, version_name: name, path: `ShiftLedger-${code}-demo0000.apk`, sha256: '0'.repeat(64),
      size_bytes: 3_500_000 + code * 100, required: false, notes: '', created_at: at(d), base_code: code, for_code: null, title: '',
      status: 'published', rollback_allowed: false, updated_at: null, ...extra });
    const drivers = fx.profiles.filter((p) => p.approved);
    fx.releases = {
      force_base: null, force_set_at: null,
      releases: [
        r(231, '2.7.6-r231', '2026-12-20', { base_code: 22, for_code: 230, title: tr('Връщане към 2.7.6', 'Back to 2.7.6') }),
        r(230, '2.7.7', '2026-12-20', { rollback_allowed: true, title: tr('Закръгляне в ресторантите', 'Restaurant rounding'), notes: tr('Отчетът в ресторантите се закръгля до 0.10.', 'Restaurant cash is rounded to 0.10.') }),
        r(22, '2.7.6', '2026-12-19', { notes: tr('Нов старт в Happy.', 'New Happy start flow.') }),
        r(21, '2.7.5', '2026-12-18', { required: true }),
        r(17, '2.7.1', '2026-12-10', { required: true }),
      ],
      installs: drivers.slice(0, 3).map((p, i) => ({ user_id: p.id, version_code: [230, 22, 231][i], base_code: [230, 22, 22][i],
        version_name: ['2.7.7', '2.7.6', '2.7.6-r231'][i], seen_at: at('2026-12-20') })),
    };
    return fx.releases;
  }
}
