// Boot, login, navigation (hash routes: #/dash?u=…&p=…&d=…, #/team?p=…&d=…&t=…, #/people).
import { configured, supabaseBackend, demoBackend } from './data.js';
import { h, clear, fullName, ROLE } from './dom.js';
import { renderDashboard } from './dashboard.js';
import { renderTeam } from './team.js';
import { renderPeople } from './people.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';
let backend;
let ctx = null; // { me, profiles, teams }
const cache = new Map(); // userId → { days, settings }

// ---------------------------------------------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------------------------------------------
const THEME_KEY = 'sl-theme';
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem(THEME_KEY, t);
}
applyTheme(localStorage.getItem(THEME_KEY) || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
const toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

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
  clear(app, h('main', { class: 'center' }, h('section', { class: 'card narrow' },
    h('h1', null, 'Логистика'),
    h('p', null, 'Сайтът още не е свързан със сървъра. Попълни SUPABASE_URL и SUPABASE_ANON_KEY в config.js (виж supabase/SETUP.md).'),
    h('p', null, h('a', { href: '?demo=1' }, 'Отвори демо с измислени данни →')))));
}

function loginScreen(msg) {
  const phone = h('input', { type: 'tel', autocomplete: 'username', placeholder: '0888 123 456', required: true, id: 'phone' });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'pass' });
  const err = h('p', { class: 'error', role: 'alert' }, msg || '');
  const btn = h('button', { type: 'submit' }, 'Вход');
  clear(app, h('main', { class: 'center' }, h('form', {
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
  h('h1', null, 'Логистика'),
  h('p', { class: 'muted' }, 'Shift Ledger – смени, поръчки и отчети'),
  h('label', { for: 'phone' }, 'Телефон'), phone,
  h('label', { for: 'pass' }, 'Парола'), pass,
  err, btn,
  h('p', { class: 'muted small' }, 'Забравена парола? Обърни се към администратора – той ще ти зададе нова.'),
  h('p', { class: 'muted small' }, 'Регистрация – само от приложението Shift Ledger на телефона.'))));
  phone.focus();
}

function shell(main) {
  const { me } = ctx;
  const r = route();
  const tabs = [['dash', 'Табло']];
  if (me.role !== 'driver') tabs.push(['team', me.role === 'lead' ? 'Моят екип' : 'Екип']);
  if (me.role === 'admin') tabs.push(['people', 'Хора']);
  return h('div', { class: 'shell' },
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, 'Логистика', backend.demo ? h('span', { class: 'badge warn' }, 'ДЕМО') : null),
      h('nav', null, tabs.map(([k, label]) => h('a', { href: `#/${k}`, class: r.view === k ? 'on' : '' }, label))),
      h('div', { class: 'who' },
        h('span', null, fullName(me), h('small', null, ROLE[me.role] || me.role)),
        h('button', { class: 'ghost icon', title: 'Светла / тъмна тема', onclick: toggleTheme }, '◐'),
        h('button', { class: 'ghost', onclick: async () => { await backend.logout(); ctx = null; cache.clear(); loginScreen(); } }, 'Изход'))),
    backend.demo ? demoBar(me) : null,
    !me.approved ? h('p', { class: 'notice' }, 'Профилът ти чака одобрение от администратора. Дотогава виждаш само своите данни.') : null,
    h('main', null, main));
}

function demoBar(me) {
  return h('p', { class: 'notice' }, 'Демо с измислени данни. Виж като: ',
    ['admin', 'office', 'lead', 'driver'].map((k) => h('a', { href: `?demo=1&as=${k}`, class: me.role === k ? 'on' : '' }, ROLE[k], ' ')));
}

async function driverData(uid) {
  if (!cache.has(uid)) {
    const [days, settings, handovers] = await Promise.all([backend.days(uid), backend.settings(uid), backend.handovers(uid)]);
    cache.set(uid, { days, settings, handovers });
  }
  return cache.get(uid);
}

async function render() {
  const r = route();
  const { me, profiles, teams } = ctx;
  const main = h('div', { class: 'view' }, h('p', { class: 'muted' }, 'Зареждане…'));
  clear(app, shell(main));
  try {
    if (r.view === 'people' && me.role === 'admin') {
      renderPeople(main, { backend, me, profiles, teams, toast, reload: async () => { await loadCtx(); render(); } });
    } else if (r.view === 'team' && me.role !== 'driver') {
      await renderTeam(main, { backend, me, profiles: profiles.filter((p) => p.role !== 'office'), teams, state: r, go, today: today() });
    } else {
      const visible = me.role === 'driver' ? [me] : profiles;
      const uid = visible.some((p) => p.id === r.u) ? r.u : me.id;
      const picker = visible.length > 1 ? h('label', { class: 'inline picker' }, 'Шофьор ',
        h('select', { onchange: (e) => go({ view: 'dash', u: e.target.value }) },
          visible.map((p) => h('option', { value: p.id, selected: p.id === uid }, fullName(p) + (p.id === me.id ? ' (аз)' : ''))))) : null;
      const body = h('div');
      clear(main, picker, body);
      const { days, settings, handovers } = await driverData(uid);
      renderDashboard(body, {
        days, settingsJson: settings, handovers, state: { ...r, u: uid }, go: (c) => go({ view: 'dash', u: uid, ...c }), today: today(),
        me, uid, backend, profiles, toast, reload: async () => { cache.delete(uid); await render(); },
      });
    }
  } catch (e) {
    console.error(e);
    clear(main, h('p', { class: 'error' }, `Грешка: ${e.message}`));
  }
}

async function loadCtx() {
  const me = await backend.me();
  if (!me) return null;
  const [profiles, teams] = await Promise.all([backend.profiles(), backend.teams()]);
  ctx = { me, profiles, teams };
  return ctx;
}

async function start() {
  if (!(await backend.session())) return loginScreen();
  if (!(await loadCtx())) {
    clear(app, h('main', { class: 'center' }, h('section', { class: 'card narrow' },
      h('h1', null, 'Няма профил'),
      h('p', null, 'Влезе успешно, но профилът ти още не е попълнен. Регистрирай се от приложението Shift Ledger (имена, телефон, ЕГН).'),
      h('button', { onclick: async () => { await backend.logout(); loginScreen(); } }, 'Изход'))));
    return;
  }
  render();
}

(async () => {
  try {
    if (DEMO) backend = await demoBackend(params.get('as') || 'admin');
    else if (!configured()) return notConfigured();
    else backend = await supabaseBackend();
    await start();
  } catch (e) {
    console.error(e);
    clear(app, h('main', { class: 'center' }, h('p', { class: 'error' }, `Грешка при зареждане: ${e.message}`)));
  }
})();
