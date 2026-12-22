// "Обновления" (admin): pure helpers for the release manager (migration 0007). Tested in releases.test.mjs.
import { tr } from './i18n.js';

export const BUCKET = 'app-releases';
export const MAX_SIZE = 50 * 1024 * 1024;
/** Storage name of an APK, same as tools/publish-apk.mjs objectName. */
export const objectName = (code, sha) => `ShiftLedger-${code}-${String(sha).slice(0, 8)}.apk`;

/** The function / table of migration 0007 is not on the server yet. */
export const missing0007 = (e) => /PGRST20[25]|42P01|42883/.test(e?.code || '')
  || /release_admin_list|release_installs|release_edit|release_delete|release_force|publish_release2|app_update_policy|app_installs/.test(e?.message || '')
    && /not find|does not exist|schema cache/i.test(e?.message || '');

export const baseOf = (r) => (r ? (r.base_code ?? r.version_code) : null);
/** A rollback build: the old source rebuilt with a higher code to go over a newer release. */
export const isRollbackBuild = (r) => !!r && (baseOf(r) !== r.version_code || r.for_code != null);

/** Name of a version code in the list ("2.7.6"), or the code itself. */
export function nameOf(releases, code) {
  if (code == null) return '—';
  const r = (releases || []).find((x) => x.version_code === code && !isRollbackBuild(x));
  return r ? r.version_name : String(code);
}

/** "Release" / "Back to 2.7.6 (over 2.7.7)". */
export function kindLabel(r, releases) {
  if (!isRollbackBuild(r)) return tr('Версия', 'Release');
  return tr(`Връщане към ${nameOf(releases, baseOf(r))} (върху ${nameOf(releases, r.for_code)})`,
    `Back to ${nameOf(releases, baseOf(r))} (over ${nameOf(releases, r.for_code)})`);
}

export const STATUS_LABEL = {
  draft: ['Чернова', 'Draft'],
  published: ['Публикувана', 'Published'],
  hidden: ['Скрита', 'Hidden'],
};
export const statusLabel = (s) => { const x = STATUS_LABEL[s] || STATUS_LABEL.published; return tr(x[0], x[1]); };

/** Newest normal published release. */
export function latestRelease(releases) {
  return (releases || []).filter((r) => r.status !== 'draft' && r.status !== 'hidden' && !isRollbackBuild(r))
    .sort((a, b) => b.version_code - a.version_code)[0] || null;
}

/** The base code everybody should be on: the forced one, else the newest release. */
export function targetBase(list) {
  if (list?.force_base != null) return list.force_base;
  return baseOf(latestRelease(list?.releases));
}

/** Parse "2.7.6" / "2.7.6-r231" → [2,7,6] for comparing old apps' day versions. */
const nums = (s) => String(s || '').match(/\d+/g)?.slice(0, 3).map(Number) || [];
function cmpNames(a, b) {
  const x = nums(a), y = nums(b);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

/**
 * One user against the target. Returns { key, code, base, name, source } where key is
 * on (✓) / behind / ahead / rollback (on a rollback build) / unknown.
 * Apps 2.7.7+ report version_code + base_code; older apps only leave the version of their last uploaded day.
 */
export function userStatus(u, releases, target) {
  const targetName = nameOf(releases, target);
  if (u.version_code != null) {
    const base = u.base_code ?? u.version_code;
    const rb = base !== u.version_code;
    let key;
    if (target == null) key = rb ? 'rollback' : 'unknown';
    else if (base === target) key = 'on';
    else if (rb) key = 'rollback';
    else key = base < target ? 'behind' : 'ahead';
    return { key, code: u.version_code, base, name: u.version_name || nameOf(releases, base), source: 'app' };
  }
  if (u.day_version) {
    if (target == null) return { key: 'unknown', code: null, base: null, name: u.day_version, source: 'day' };
    const c = cmpNames(u.day_version, targetName);
    return { key: c === 0 ? 'on' : c < 0 ? 'behind' : 'ahead', code: null, base: null, name: u.day_version, source: 'day' };
  }
  return { key: 'unknown', code: null, base: null, name: null, source: null };
}

export const USER_STATUS = {
  on: ['на целевата ✓', 'on target ✓'],
  behind: ['изостава', 'behind'],
  ahead: ['по-нова', 'newer'],
  rollback: ['върната версия', 'rolled back'],
  unknown: ['неизвестна', 'unknown'],
};
export const userStatusLabel = (k) => { const x = USER_STATUS[k] || USER_STATUS.unknown; return tr(x[0], x[1]); };

/** Counts for the summary ("3 of 5 on 2.7.7"). Only approved profiles count. */
export function summary(installs, releases, target) {
  const people = (installs || []).filter((u) => u.approved !== false);
  const c = { total: people.length, on: 0, behind: 0, ahead: 0, rollback: 0, unknown: 0 };
  for (const u of people) c[userStatus(u, releases, target).key]++;
  return c;
}

/** Users on exactly this build (by reported version code). */
export const usersOn = (installs, code) => (installs || []).filter((u) => u.version_code === code);

/** Upload form → null when fine, else the problem (text). */
export function validateUpload(f) {
  const code = Number(f.code);
  if (!f.file) return tr('Избери APK файл.', 'Choose an APK file.');
  if (!/\.apk$/i.test(f.file.name || '')) return tr('Файлът трябва да е .apk.', 'The file must be an .apk.');
  if (!(f.file.size > 0) || f.file.size > MAX_SIZE) return tr('APK трябва да е до 50 MB.', 'The APK must be at most 50 MB.');
  if (!Number.isInteger(code) || code <= 0) return tr('Кодът на версията трябва да е цяло число > 0.', 'The version code must be a whole number > 0.');
  const name = String(f.name || '').trim();
  if (!name || name.length > 32) return tr('Името на версията: 1–32 знака.', 'Version name: 1–32 characters.');
  if (String(f.notes || '').length > 2000) return tr('Бележките: до 2000 знака.', 'Notes: up to 2000 characters.');
  if (String(f.title || '').length > 80) return tr('Заглавието: до 80 знака.', 'Title: up to 80 characters.');
  const hasBase = f.base !== '' && f.base != null, hasFor = f.for !== '' && f.for != null;
  if (hasBase !== hasFor) return tr('За връщаща версия попълни и двата кода (съдържа / върху).', 'For a rollback build fill in both codes (contains / over).');
  if (hasBase) {
    const b = Number(f.base), o = Number(f.for);
    if (!Number.isInteger(b) || b <= 0 || !Number.isInteger(o) || o <= 0) return tr('Кодовете трябва да са цели числа > 0.', 'The codes must be whole numbers > 0.');
    if (code <= o) return tr('Връщащата версия трябва да има по-висок код от версията, върху която се слага.', 'A rollback build needs a higher code than the release it goes over.');
    if (b >= o) return tr('Връщащата версия съдържа по-стара версия от тази, върху която се слага.', 'A rollback build contains an older version than the one it goes over.');
  }
  return null;
}

/** Can this build be deleted without leaving the forced version with no build? Returns a warning or null. */
export function deleteWarning(r, list) {
  const base = baseOf(r);
  if (list?.force_base == null || base !== list.force_base) return null;
  const others = (list.releases || []).filter((x) => x.version_code !== r.version_code && baseOf(x) === base);
  return others.length ? null : tr('Това е единствената сборка на принудената версия – принуждаването ще спре.',
    'This is the only build of the forced version – forcing will stop.');
}

/** Users above the forced version who need a rollback build to reach it (normal builds only). */
export function needRollbackBuild(installs, list, base) {
  const builds = (list?.releases || []).filter((r) => baseOf(r) === base && r.status === 'published');
  return (installs || []).filter((u) => u.version_code != null && (u.base_code ?? u.version_code) !== base
    && !builds.some((r) => r.version_code > u.version_code));
}

// ---- one person (migration 0008)
/** Versions that can be sent to one person: normal builds, published or draft, newest first. */
export const sendable = (releases) => (releases || []).filter((r) => r.status !== 'hidden' && !isRollbackBuild(r))
  .sort((a, b) => b.version_code - a.version_code);

/** The server answers with the personal invitations (0008 is run). An empty list can't tell → true. */
export const hasInvites = (installs) => !(installs || []).length || installs.some((u) => 'invite' in u);

/** Which buttons make sense for this person and the chosen release. */
export function personActions(u, r) {
  const open = !!u.invite && !u.invite.installed_at;
  const newer = !!r && (u.version_code == null || u.version_code < r.version_code);
  return { require: newer, test: newer, show: open || (newer && (r.status || 'published') === 'published'), cancel: !!u.invite };
}

/** { text, cls } of the person's invitation, or null. */
export function inviteLabel(inv, releases) {
  if (!inv) return null;
  const v = nameOf(releases, inv.version_code);
  const kind = inv.kind === 'required' ? tr(`Задължителна ${v}`, `Required ${v}`)
    : inv.kind === 'test' ? tr(`Поканен за тест ${v}`, `Invited to test ${v}`) : tr(`Показан прозорец ${v}`, `Window shown ${v}`);
  const step = inv.installed_at ? tr('инсталирана ✓', 'installed ✓') : inv.delivered_at ? tr('стигна до телефона', 'reached the phone') : tr('чака телефона', 'waiting for the phone');
  return { text: `${kind} · ${step}`, cls: inv.installed_at ? 'DONE' : 'warn', at: inv.installed_at || inv.delivered_at || inv.sent_at };
}

export const sizeMb = (b) => (b ? `${(b / 1048576).toFixed(2)} MB` : '—');
