// Leaflet map (vendor/leaflet, global L): zones, restaurants, the GPS route, start/end and delivered orders –
// the same picture as the day map in the app.
import { h } from './dom.js';
import { fmtTime } from './agg.js';
import { restIconHtml } from './rest.js';
import { tr } from './i18n.js';

const VARNA = [43.2141, 27.9147];
/** Varna + Golden Sands, Aksakovo, Devnya side, Galata, Kamenar (same box as the app). */
const VARNA_AREA = [[42.98, 27.55], [43.42, 28.20]];

/**
 * @param settings normalised user settings
 * @param points   result of mapPoints(days)
 * @param opts     { day: true } for one day (labels on every order, start/end), otherwise a period overview
 */
export function mapCard(settings, points, opts = {}) {
  const box = h('div', { class: opts.day ? 'map map-day' : 'map' });
  const note = h('p', { class: 'muted small' });
  const wrap = h('div', null, box, note);
  if (!window.L) {
    box.replaceWith(h('p', { class: 'muted' }, tr('Картата не се зареди (няма връзка до Leaflet).', 'The map did not load (Leaflet is not reachable).')));
    return wrap;
  }
  // Build after the element is in the page (Leaflet needs a size).
  requestAnimationFrame(() => draw(box, note, settings, points, opts));
  return wrap;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function draw(box, note, settings, { deliveries, tracks }, opts) {
  const L = window.L;
  const map = L.map(box, { scrollWheelZoom: false, minZoom: 10 }).setView(VARNA, 13);
  const dark = document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  // OpenStreetMap needs the page address as referrer (the page sends strict-origin-when-cross-origin).
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin',
    className: dark ? 'tiles-dark' : '',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue('--accent').trim() || '#2f7cf6';
  const warn = css.getPropertyValue('--warn').trim() || '#e8a33d';
  const ok = css.getPropertyValue('--ok').trim() || '#2fa36b';
  const bounds = [];
  const inVarna = (p) => p[0] > 42.98 && p[0] < 43.42 && p[1] > 27.55 && p[1] < 28.2;

  for (const z of settings.zones) {
    let layer = null;
    if (z.shape === 'CIRCLE' && Array.isArray(z.c) && z.r > 0) layer = L.circle(z.c, { radius: z.r, color: accent, weight: 1, fillOpacity: 0.06 });
    else if (Array.isArray(z.poly) && z.poly.length >= 3) layer = L.polygon(z.poly, { color: accent, weight: 1, fillOpacity: 0.06 });
    if (layer) layer.bindTooltip(esc(z.name || z.id)).addTo(map);
  }
  for (const r of settings.restaurants) {
    if (!Array.isArray(r.pos)) continue;
    L.circleMarker(r.pos, { radius: 7, color: warn, fillColor: warn, fillOpacity: 0.9, weight: 2 })
      .bindTooltip(restIconHtml(settings.restaurants, r)).addTo(map);
  }

  // Route: thick like the app for one day; thinner, see-through lines for a period (last 31 days only).
  const shownTracks = opts.day ? tracks : tracks.filter((t) => t.date >= lastDates(tracks, 31));
  for (const t of shownTracks) {
    L.polyline(t.points, { color: accent, weight: opts.day ? 6 : 3, opacity: opts.day ? 0.85 : 0.45, lineCap: 'round', lineJoin: 'round' })
      .bindTooltip(`${t.date}${t.t0 ? ` · ${fmtTime(t.t0 * 1000)}–${fmtTime(t.t1 * 1000)}` : ''}`).addTo(map);
    bounds.push(...t.points.filter(inVarna));
  }
  if (opts.day && shownTracks.length) {
    const first = shownTracks[0].points[0];
    const lastT = shownTracks[shownTracks.length - 1];
    const last = lastT.points[lastT.points.length - 1];
    L.circleMarker(first, { radius: 8, color: '#fff', fillColor: '#3ddc97', fillOpacity: 1, weight: 2 })
      .bindTooltip(`${tr('Старт', 'Start')}${shownTracks[0].t0 ? ' ' + fmtTime(shownTracks[0].t0 * 1000) : ''}`).addTo(map);
    L.circleMarker(last, { radius: 8, color: '#fff', fillColor: accent, fillOpacity: 1, weight: 2 })
      .bindTooltip(`${tr('Край', 'End')}${lastT.t1 ? ' ' + fmtTime(lastT.t1 * 1000) : ''}`).addTo(map);
  }

  const MAX = 1500; // keep the page light for "от началото"
  const shown = deliveries.slice(-MAX);
  shown.forEach((d, i) => {
    const title = `${d.ext ? '#' + d.ext : tr('Поръчка ', 'Order ') + (i + 1)}${d.label ? ' · ' + d.label : ''}`;
    const detail = [
      d.r ? restIconHtml(settings.restaurants, d.r, 22) : '',
      ...[
        d.cust,
        `${d.pay === 'CASH' ? tr('в брой', 'cash') : tr('платена онлайн', 'paid online')}${d.amt ? ' ' + d.amt.toFixed(2) : ''}`,
        `${d.date}${d.at ? ` · ${tr('приета', 'taken')} ` + fmtTime(d.at) : ''}${d.t ? ` · ${tr('доставена', 'delivered')} ` + fmtTime(d.t) : ''}`,
      ].filter(Boolean).map(esc),
    ].filter(Boolean).join('<br>');
    const pin = opts.day
      ? L.marker([d.lat, d.lon], { icon: L.divIcon({ className: 'pin-num', html: `<span>${i + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) })
      : L.circleMarker([d.lat, d.lon], { radius: 4, color: ok, fillColor: ok, fillOpacity: 0.7, weight: 1 });
    pin.bindTooltip(esc(title)).bindPopup(`<b>${esc(title)}</b><br>${detail}`).addTo(map);
    bounds.push([d.lat, d.lon]);
  });

  const fit = bounds.filter(inVarna);
  if (fit.length) map.fitBounds(fit.length ? fit : bounds, { padding: [24, 24], maxZoom: 16 });
  else map.fitBounds(VARNA_AREA);
  note.textContent = (opts.day ? '' : `${tr('Зони', 'Zones')}: ${settings.zones.length} · ${tr('ресторанти', 'restaurants')}: ${settings.restaurants.length} · `) +
    `${tr('доставки на картата', 'deliveries on the map')}: ${shown.length}` + (deliveries.length > MAX ? tr(` (последните ${MAX} от ${deliveries.length})`, ` (the last ${MAX} of ${deliveries.length})`) : '') +
    (shownTracks.length ? ` · ${tr('маршрут', 'route')}: ${shownTracks.length} ${shownTracks.length === 1 ? tr('отсечка', 'segment') : tr('отсечки', 'segments')}` : tr(' · няма записан маршрут', ' · no recorded route'));
}

/** The earliest date among the last n distinct dates that have a route. */
function lastDates(tracks, n) {
  const ds = [...new Set(tracks.map((t) => t.date))].sort();
  return ds.length > n ? ds[ds.length - n] : '';
}
