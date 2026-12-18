// Restaurant icons and settle deadlines. The pure part (brandOf, iconSpec, untilOf, minText) is tested in
// rest.test.mjs; restIcon / restLabel / restIconHtml build the DOM (or safe HTML for Leaflet popups).
//
// Icon: settings.restaurants[].brand ("happy" | "burrata" | "captain_cook"), else guessed from the name,
// else a coloured circle with the first letter.
import { h } from './dom.js';

export const BRANDS = Object.freeze({
  happy: 'img/rest_happy.png',
  burrata: 'img/rest_burrata.png',
  captain_cook: 'img/rest_captain_cook.png',
});

/** Default settle deadline: 23:50 (minutes after midnight). */
export const DEFAULT_UNTIL = 1430;

const GUESS = [
  ['happy', /happy|хепи/i],
  ['burrata', /burrat|buratt|бурат/i],
  ['captain_cook', /captain|cook|кук/i],
];

/** The restaurant's brand: its own `brand`, else guessed from the name / id, else ''. */
export function brandOf(r) {
  if (!r) return '';
  if (typeof r.brand === 'string' && Object.hasOwn(BRANDS, r.brand)) return r.brand;
  const text = `${r.name || ''} ${r.id || ''}`;
  return GUESS.find(([, re]) => re.test(text))?.[0] || '';
}

/** id or object → the restaurant object (a stub { id, name: id } when the settings don't have it). */
export function findRestaurant(restaurants, idOrObj) {
  if (idOrObj && typeof idOrObj === 'object') return idOrObj;
  const id = idOrObj == null ? '' : String(idOrObj);
  return (Array.isArray(restaurants) ? restaurants : []).find((r) => r && r.id === id) || { id, name: id };
}

const PALETTE = ['#e0604c', '#e8a33d', '#3cb878', '#4b8ff7', '#9b6cf0', '#d45ba0', '#2fb3b3', '#7c8a99'];
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 7);

/** { kind: 'img', src, name } or { kind: 'letter', letter, color, name }. */
export function iconSpec(r) {
  const name = (r && (r.name || r.id)) || '—';
  const brand = brandOf(r);
  if (brand) return { kind: 'img', src: BRANDS[brand], name, brand };
  const letter = (String(name).trim().match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase();
  return { kind: 'letter', letter, color: PALETTE[hash((r && r.id) || name) % PALETTE.length], name };
}

/** Minutes until which the restaurant takes the driver's cash the same day (missing → 23:50). */
export const untilOf = (r) => (r && Number.isInteger(r.until) && r.until > 0 && r.until <= 1440 ? r.until : DEFAULT_UNTIL);

/** 1395 → "23:15". */
export const minText = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// ---- DOM ----

/** Round icon element (size in px). */
export function restIcon(r, size = 24) {
  const sp = iconSpec(r);
  const style = `width:${size}px;height:${size}px`;
  if (sp.kind === 'img') return h('img', { class: 'ri', src: sp.src, alt: '', width: size, height: size, style, loading: 'lazy' });
  return h('span', { class: 'ri ri-letter', style: `${style};background:${sp.color};font-size:${Math.round(size * 0.5)}px`, 'aria-hidden': 'true' }, sp.letter);
}

/** Icon + name, for table cells and lists. restaurants = settings.restaurants. */
export function restLabel(restaurants, idOrObj, size = 24) {
  const r = findRestaurant(restaurants, idOrObj);
  return h('span', { class: 'rl' }, restIcon(r, size), h('span', null, r.name || r.id || '—'));
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The same as HTML text (Leaflet popups / tooltips); every value is escaped. */
export function restIconHtml(restaurants, idOrObj, size = 22) {
  const r = findRestaurant(restaurants, idOrObj);
  const sp = iconSpec(r);
  const style = `width:${size}px;height:${size}px`;
  const icon = sp.kind === 'img'
    ? `<img class="ri" src="${esc(sp.src)}" alt="" width="${size}" height="${size}" style="${style}">`
    : `<span class="ri ri-letter" style="${style};background:${esc(sp.color)};font-size:${Math.round(size * 0.5)}px">${esc(sp.letter)}</span>`;
  return `<span class="rl">${icon}<span>${esc(r.name || r.id || '—')}</span></span>`;
}
