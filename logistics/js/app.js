// Boot, login, navigation (hash routes: #/dash?u=…&p=…&d=…, #/team?p=…&d=…&t=…, #/people, #/logs?u=…&p=…), language switch and
// auto-refresh (every 60 s while the tab is visible, when logged in to Supabase).
import { configured, supabaseBackend, demoBackend } from './data.js';
import { h, clear, fullName, ROLE, vehicleBadge } from './dom.js';
import { renderDashboard } from './dashboard.js';
import { renderTeam } from './team.js';
import { renderPeople, splitPeople } from './people.js';
import { renderLogs } from './logsUi.js';
import { renderReleases } from './releasesUi.js';
import { tr, lang, setLang, onLang, LANG_KEY } from './i18n.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
let backend;
let ctx = null; // { me, profiles, teams, pending } — pending: admin's pending_profiles() (null = not admin / no 0003)
const cache = new Map(); // userId → { days, settings, handovers }
let screen = null; // re-draws the current screen when there is no ctx (login, errors)

// ---------------------------------------------------------------------------------------------------------------
// Theme + language
// ---------------------------------------------------------------------------------------------------------------
const THEME_KEY = 'sl-theme';
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem(THEME_KEY, t);
}
applyTheme(localStorage.getItem(THEME_KEY) || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
const toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

const setTitle = () => { document.title = tr('Логистика · Shift Ledger', 'Logistics · Shift Ledger'); };
setTitle();

/** BG / EN switch (the language names stay in their own language). */
function langSwitch() {
  return h('div', { class: 'seg lang', role: 'group', 'aria-label': tr('Език', 'Language') },
    [['bg', 'Български'], ['en', 'English']].map(([l, name]) =>
      h('button', { type: 'button', class: lang() === l ? 'on' : '', 'aria-pressed': String(lang() === l), lang: l, title: name, onclick: () => setLang(l) }, l.toUpperCase())));
}
const themeBtn = () => h('button', { class: 'ghost icon', type: 'button', title: tr('Светла / тъмна тема', 'Light / dark theme'), onclick: toggleTheme }, '◐');
/** Language + theme in the corner of the screens without the header (login, errors). */
const corner = () => h('div', { class: 'corner' }, langSwitch(), themeBtn());

// Another tab switched the language → follow it.
window.addEventListener('storage', (e) => { if (e.key === LANG_KEY && e.newValue) setLang(e.newValue); });

onLang(() => {
  setTitle();
  if (ctx) render({ quiet: true });
  else screen?.();
});

function toast(msg, bad = false) {
  const t = h('div', { class: `toast ${bad ? 'bad' : ''}`, role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

const sofiaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(new Date());
const today = () => (backend?.demo ? backend.today : sofiaToday());

// ---------------------------------------------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------------------------------------------
function route() {
  const [path, q] = location.hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(q || '');
  return { view: path || 'dash', u: p.get('u') || '', p: p.get('p') || 'week', d: p.get('d') || today(), t: p.get('t') || '' };
}
function go(change) {
  const r = { ...route(), ...change };
  const q = new URLSearchParams();
  for (const k of ['u', 'p', 'd', 't']) if (r[k]) q.set(k, r[k]);
  location.hash = `#/${r.view}?${q}`;
}
window.addEventListener('hashchange', () => ctx && render());

// ---------------------------------------------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------------------------------------------
function notConfigured() {
  screen = notConfigured;
  clear(app, corner(), h('main', { class: 'center' }, h('section', { class: 'card narrow' },
    h('h1', null, tr('Логистика', 'Logistics')),
    h('p', null, tr('Сайтът още не е свързан със сървъра. Попълни SUPABASE_URL и SUPABASE_ANON_KEY в config.js (виж supabase/SETUP.md).',
      'The site is not connected to the server yet. Fill in SUPABASE_URL and SUPABASE_ANON_KEY in config.js (see supabase/SETUP.md).')),
    h('p', null, h('a', { href: '?demo=1' }, tr('Отвори демо с измислени данни →', 'Open the demo with made-up data →'))))));
}

function fatal(prefix, e) {
  screen = () => fatal(prefix, e);
  clear(app, corner(), h('main', { class: 'center' }, h('p', { class: 'error' }, `${prefix()}: ${e.message}`)));
}

function loginScreen(msg) {
  // Keep what was typed when the language changes.
  const prevPhone = document.getElementById('phone')?.value || '';
  const prevErr = document.querySelector('.login .error')?.textContent || '';
  screen = () => loginScreen(msg);
  const phone = h('input', { type: 'tel', autocomplete: 'username', placeholder: '0888 123 456', required: true, id: 'phone', value: prevPhone });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'pass' });
  const err = h('p', { class: 'error', role: 'alert' }, msg || prevErr || '');
  const btn = h('button', { type: 'submit' }, tr('Вход', 'Log in'));
  clear(app, corner(), h('main', { class: 'center' }, h('form', {
    class: 'card narrow login',
    onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      err.textContent = '';
      try {
        await backend.login(phone.value, pass.value);
        await start();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    },
  },
  h('h1', null, tr('Логистика', 'Logistics')),
  h('p', { class: 'muted' }, tr('Shift Ledger – смени, поръчки и отчети', 'Shift Ledger – shifts, orders and settlements')),
  h('label', { for: 'phone' }, tr('Телефон', 'Phone')), phone,
  h('label', { for: 'pass' }, tr('Парола', 'Password')), pass,
  err, btn,
  h('p', { class: 'muted small' }, tr('Забравена парола? Обърни се към администратора – той ще ти зададе нова.', 'Forgot your password? Ask the administrator – they will set a new one.')),
  h('p', { class: 'muted small' }, tr('Регистрация – само от приложението Shift Ledger на телефона.', 'Registration – only from the Shift Ledger app on the phone.')))));
  phone.focus();
}

// ---------------------------------------------------------------------------------------------------------------
// Auto-refresh: every 60 s while the tab is visible (Supabase only); paused while hidden, immediate when visible
// again; skipped while someone is typing / has the hand-in form open / is on "Хора".
// ---------------------------------------------------------------------------------------------------------------
const REFRESH_MS = 60000;
let lastUpdated = 0;
let refreshing = false;
let refreshError = '';
let timer = null;
let stampEl = null;
const deletedDays = new Set(); // `${uid}|${date}` — days that disappeared on a refresh (deleted on the phone)

const clock = (ms) => new Intl.DateTimeFormat(lang() === 'en' ? 'en-GB' : 'bg-BG', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
function updateStamp() {
  if (!stampEl) return;
  stampEl.textContent = refreshing ? tr('Обновяване…', 'Refreshing…') : lastUpdated ? `${tr('Обновено', 'Updated')} ${clock(lastUpdated)}` : '';
  stampEl.classList.toggle('bad', !!refreshError && !refreshing);
  stampEl.title = refreshError ? `${tr('Последното обновяване не успя', 'The last refresh failed')}: ${refreshError}`
    : backend?.demo ? tr('Демо: без автоматично обновяване', 'Demo: no auto-refresh') : tr('Обновява се автоматично на всяка минута, докато страницата е отворена', 'Refreshes automatically every minute while the page is visible');
}

const autoRefresh = () => !!backend && !backend.demo && !!ctx;
function schedule() {
  clearTimeout(timer);
  timer = null;
  if (autoRefresh() && !document.hidden) timer = setTimeout(async () => { await refresh(); schedule(); }, REFRESH_MS);
}
function stopRefresh() { clearTimeout(timer); timer = null; lastUpdated = 0; refreshError = ''; deletedDays.clear(); }
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { clearTimeout(timer); timer = null; return; }
  if (!autoRefresh()) return;
  if (Date.now() - lastUpdated > 5000) await refresh();
  schedule();
});

/** Somebody is in the middle of something a re-render would throw away. */
function busyEditing() {
  const a = document.activeElement;
  if (a && app.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return true;
  if (app.querySelector('.ho-body')?.childElementCount) return true; // the hand-in / deposit form is open
  return route().view === 'people'; // unsaved role / team changes
}

const sig = (v) => JSON.stringify(v ?? null);

/** Reload the data (profiles, teams, the shown driver) and re-draw quietly. manual = the ↻ button. */
async function refresh({ manual = false } = {}) {
  if (!ctx || refreshing) return;
  if (!manual && (document.hidden || busyEditing())) return;
  refreshing = true;
  updateStamp();
  try {
    const r = route();
    const before = new Map(cache);
    const ctxBefore = sig(ctx);
    if (!(await loadCtx())) { ctx = null; cache.clear(); stopRefresh(); return start(); }
    cache.clear();
    let changed = manual || sig(ctx) !== ctxBefore || r.view !== 'dash';
    let openGone = false; // the day open in the day view was just deleted on the phone
    if (r.view === 'dash') {
      const uid = dashUid(r);
      const old = before.get(uid);
      const fresh = await driverData(uid);
      if (old) {
        const now = new Set(fresh.days.map((d) => d.date));
        for (const d of old.days) {
          if (now.has(d.date)) continue;
          deletedDays.add(`${uid}|${d.date}`);
          if (r.p === 'day' && d.date === r.d) openGone = true;
        }
      }
      for (const d of fresh.days) deletedDays.delete(`${uid}|${d.date}`);
      if (sig(old) !== sig(fresh)) changed = true;
    }
    refreshError = '';
    lastUpdated = Date.now();
    if (changed) await render({ quiet: true });
    if (openGone) window.scrollTo(0, 0); // show the "deleted" notice
  } catch (e) {
    console.error(e);
    refreshError = e.message;
  } finally {
    refreshing = false;
    updateStamp();
  }
}

/** Scroll position, open order rows and the horizontal scroll of tables — kept across a quiet re-render. */
function viewState() {
  return {
    y: window.scrollY,
    open: [...app.querySelectorAll('tr[data-oid][aria-expanded="true"]')].map((r) => r.dataset.oid),
    left: [...app.querySelectorAll('.table-wrap')].map((w) => w.scrollLeft),
  };
}
function restoreView(v) {
  if (!v) return;
  for (const id of v.open) app.querySelector(`tr[data-oid="${CSS.escape(id)}"]`)?.click();
  const wraps = app.querySelectorAll('.table-wrap');
  if (wraps.length === v.left.length) wraps.forEach((w, i) => { w.scrollLeft = v.left[i]; });
  window.scrollTo(0, v.y);
}

// ---------------------------------------------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------------------------------------------
function shell(main) {
  const { me } = ctx;
  const r = route();
  const tabs = [['dash', tr('Табло', 'Dashboard')]];
  if (me.role !== 'driver') tabs.push(['team', me.role === 'lead' ? tr('Моят екип', 'My team') : tr('Екип', 'Team')]);
  if (me.role === 'admin') tabs.push(['people', tr('Хора', 'People')]);
  tabs.push(['logs', tr('Логове', 'Logs')]);
  if (me.role === 'admin') tabs.push(['updates', tr('Обновления', 'Updates')]);
  const waiting = me.role === 'admin' ? splitPeople(ctx.profiles, ctx.pending).pending.length : 0;
  stampEl = h('span', { class: 'stamp muted small', 'aria-live': 'polite' });
  updateStamp();
  return h('div', { class: 'shell' },
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, tr('Логистика', 'Logistics'), backend.demo ? h('span', { class: 'badge warn' }, tr('ДЕМО', 'DEMO')) : null),
      h('nav', null, tabs.map(([k, label]) => h('a', { href: `#/${k}`, class: r.view === k ? 'on' : '' }, label,
        k === 'people' && waiting ? h('span', { class: 'count', title: tr(`${waiting} чакат одобрение`, `${waiting} waiting for approval`), 'aria-label': tr(`${waiting} чакат одобрение`, `${waiting} waiting for approval`) }, String(waiting)) : null))),
      h('div', { class: 'refresh' }, stampEl,
        h('button', { class: 'ghost icon', type: 'button', title: tr('Обнови сега', 'Refresh now'), 'aria-label': tr('Обнови сега', 'Refresh now'),
          onclick: async () => { await refresh({ manual: true }); schedule(); } }, '↻')),
      h('div', { class: 'who' },
        h('span', null, fullName(me), h('small', null, ROLE[me.role] || me.role)),
        langSwitch(),
        themeBtn(),
        h('button', { class: 'ghost', onclick: async () => { await backend.logout(); ctx = null; cache.clear(); stopRefresh(); loginScreen(); } }, tr('Изход', 'Log out')))),
    backend.demo ? demoBar(me) : null,
    !me.approved ? h('p', { class: 'notice' }, me.declined_at
      ? tr('Регистрацията ти е отказана от администратора. Виждаш само своите данни; обърни се към администратора, ако е грешка.', 'Your registration was declined by the administrator. You see only your own data; ask the administrator if this is a mistake.')
      : tr('Профилът ти чака одобрение от администратора. Дотогава виждаш само своите данни.', 'Your profile is waiting for the administrator\'s approval. Until then you see only your own data.')) : null,
    h('main', null, main));
}

function demoBar(me) {
  return h('p', { class: 'notice' }, tr('Демо с измислени данни. Виж като: ', 'Demo with made-up data. View as: '),
    ['admin', 'office', 'lead', 'driver'].map((k) => h('a', { href: `?demo=1&as=${k}`, class: me.role === k ? 'on' : '' }, ROLE[k], ' ')));
}

async function driverData(uid) {
  if (!cache.has(uid)) {
    const [days, settings, handovers] = await Promise.all([backend.days(uid), backend.settings(uid), backend.handovers(uid)]);
    cache.set(uid, { days, settings, handovers });
  }
  return cache.get(uid);
}

/** The driver shown on the dashboard (falls back to me when the one in the address is not visible / gone). */
function dashUid(r) {
  const { me, profiles } = ctx;
  const visible = me.role === 'driver' ? [me] : profiles;
  return visible.some((p) => p.id === r.u) ? r.u : me.id;
}

let renderSeq = 0;
/** quiet = build off-screen and swap in when done, keeping scroll / open orders (refresh, language change). */
async function render({ quiet = false } = {}) {
  const seq = ++renderSeq;
  const keep = quiet ? viewState() : null;
  const r = route();
  const { me, profiles, teams } = ctx;
  const main = h('div', { class: 'view' }, h('p', { class: 'muted' }, tr('Зареждане…', 'Loading…')));
  const root = shell(main);
  if (!quiet) clear(app, root);
  try {
    if (r.view === 'people' && me.role === 'admin') {
      renderPeople(main, { backend, me, profiles, teams, pending: ctx.pending, toast, reload: async () => { await loadCtx(); render(); } });
    } else if (r.view === 'updates' && me.role === 'admin') {
      await renderReleases(main, { backend, me, toast, reload: () => render({ quiet: true }) });
    } else if (r.view === 'logs') {
      await renderLogs(main, { backend, me, profiles, teams, state: r, go, today: today() });
    } else if (r.view === 'team' && me.role !== 'driver') {
      await renderTeam(main, { backend, me, profiles: profiles.filter((p) => p.role !== 'office' && !(p.declined_at && !p.approved)), teams, state: r, go, today: today() });
    } else {
      const visible = me.role === 'driver' ? [me] : profiles;
      const uid = dashUid(r);
      const picker = visible.length > 1 ? h('label', { class: 'inline picker' }, tr('Шофьор ', 'Driver '),
        h('select', { onchange: (e) => go({ view: 'dash', u: e.target.value }) },
          visible.map((p) => h('option', { value: p.id, selected: p.id === uid }, fullName(p) + (p.id === me.id ? tr(' (аз)', ' (me)') : ''))))) : null;
      const shown = visible.find((p) => p.id === uid) || me;
      const veh = h('span', { class: 'who-veh', title: tr('Превоз по профила (всеки ден пази своя)', 'Vehicle in the profile (every day keeps its own)') }, vehicleBadge(shown.vehicle));
      const body = h('div');
      clear(main, h('div', { class: 'row driver-head' }, picker || h('strong', null, fullName(shown)), veh), body);
      const { days, settings, handovers } = await driverData(uid);
      if (seq !== renderSeq) return; // a newer render took over
      renderDashboard(body, {
        days, settingsJson: settings, handovers, state: { ...r, u: uid, deleted: deletedDays.has(`${uid}|${r.d}`) }, go: (c) => go({ view: 'dash', u: uid, ...c }), today: today(),
        me, uid, backend, profiles, toast, reload: async () => { cache.delete(uid); await render({ quiet: true }); },
      });
    }
  } catch (e) {
    console.error(e);
    clear(main, h('p', { class: 'error' }, `${tr('Грешка', 'Error')}: ${e.message}`));
  }
  if (seq !== renderSeq) return;
  if (quiet) { clear(app, root); restoreView(keep); }
}

async function loadCtx() {
  const me = await backend.me();
  if (!me) return null;
  const pendingP = me.role === 'admin' && backend.pendingProfiles
    ? backend.pendingProfiles().catch((e) => { console.warn('pending_profiles', e); return null; }) : null;
  const [profiles, teams, pending] = await Promise.all([backend.profiles(), backend.teams(), pendingP]);
  ctx = { me, profiles, teams, pending };
  return ctx;
}

function noProfile() {
  screen = noProfile;
  clear(app, corner(), h('main', { class: 'center' }, h('section', { class: 'card narrow' },
    h('h1', null, tr('Няма профил', 'No profile')),
    h('p', null, tr('Влезе успешно, но профилът ти още не е попълнен. Регистрирай се от приложението Shift Ledger (имена, телефон, ЕГН).',
      'You are logged in, but your profile is not filled in yet. Register from the Shift Ledger app (names, phone, EGN).')),
    h('button', { onclick: async () => { await backend.logout(); loginScreen(); } }, tr('Изход', 'Log out')))));
}

async function start() {
  if (!(await backend.session())) return loginScreen();
  if (!(await loadCtx())) return noProfile();
  screen = null;
  lastUpdated = Date.now();
  await render();
  schedule();
}

(async () => {
  try {
    if (DEMO) backend = await demoBackend(params.get('as') || 'admin');
    else if (!configured()) return notConfigured();
    else backend = await supabaseBackend();
    // Demo / test hook: simulate a day deleted on the phone, then refresh — slDemo.deleteDay(uid, '2026-12-17').
    if (DEMO) window.slDemo = { deleteDay: async (uid, date) => { await backend.deleteDay(uid, date); await refresh({ manual: true }); }, refresh: () => refresh({ manual: true }) };
    await start();
  } catch (e) {
    console.error(e);
    fatal(() => tr('Грешка при зареждане', 'Loading error'), e);
  }
})();
