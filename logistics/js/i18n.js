// Language of the site: Bulgarian (default) or English. Bulgarian text stays inline next to its English:
//   tr('Поръчки', 'Orders')
// Pure enough for node --test: localStorage / document are touched only when they exist (default 'bg').
// Data (restaurant, customer, zone names, addresses, notes) is never translated.
export const LANG_KEY = 'sl.lang';

const storage = () => {
  try { return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null; } catch { return null; }
};
const norm = (l) => (l === 'en' ? 'en' : 'bg');

let cur = (() => { try { return norm(storage()?.getItem(LANG_KEY)); } catch { return 'bg'; } })();
const listeners = new Set();

const applyDoc = () => { if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = cur; };
applyDoc();

/** 'bg' | 'en' */
export const lang = () => cur;
/** Locale for Intl dates / weekday / month names. Numbers and money keep the Bulgarian format in both languages. */
export const locale = () => (cur === 'en' ? 'en-GB' : 'bg-BG');
/** The string for the current language (English missing → Bulgarian). */
export const tr = (bg, en) => (cur === 'en' && en != null ? en : bg);

/** Sets the language (stored in localStorage 'sl.lang'), updates <html lang> and tells the listeners (re-render). */
export function setLang(l) {
  const v = norm(l);
  const changed = v !== cur;
  cur = v;
  try { storage()?.setItem(LANG_KEY, v); } catch { /* private mode */ }
  applyDoc();
  if (changed) for (const f of listeners) f(v);
}

/** Called after every language change; returns an unsubscribe function. */
export function onLang(f) { listeners.add(f); return () => listeners.delete(f); }

/**
 * { key: [bg, en] } → a frozen object whose values follow the current language (getters), so existing
 * code like LEVEL[a.lv] or Object.entries(MODES) keeps working.
 */
export function bi(map) {
  const o = {};
  for (const [k, [bg, en]] of Object.entries(map)) Object.defineProperty(o, k, { get: () => tr(bg, en), enumerable: true });
  return Object.freeze(o);
}

/** Bulgarian / English plural: plural(n, 'ден', 'дни', 'day', 'days'). */
export const plural = (n, bg1, bgN, en1, enN) => (n === 1 ? tr(bg1, en1) : tr(bgN, enN));
