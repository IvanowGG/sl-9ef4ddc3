// Leaflet map (vendor/leaflet, global L) with OpenStreetMap tiles: zones, restaurants, delivery spots, track.
import { h } from './dom.js';
import { fmtTime } from './agg.js';

const VARNA = [43.2141, 27.9147];

export function mapCard(settings, points) {
  const box = h('div', { class: 'map' });
  const note = h('p', { class: 'muted small' });
  const wrap = h('div', null, box, note);
  if (!window.L) {
    box.replaceWith(h('p', { class: 'muted' }, 'Картата не се зареди (няма връзка до Leaflet).'));
    return wrap;
  }
  // Build after the element is in the page (Leaflet needs a size).
  requestAnimationFrame(() => draw(box, note, settings, points));
  return wrap;
}

function draw(box, note, settings, { deliveries, events, tracks }) {
  const L = window.L;
  const map = L.map(box, { scrollWheelZoom: false }).setView(VARNA, 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue('--accent').trim() || '#2f7cf6';
  const warn = css.getPropertyValue('--warn').trim() || '#e8a33d';
  const ok = css.getPropertyValue('--ok').trim() || '#2fa36b';
  const bounds = [];

  for (const z of settings.zones) {
    let layer = null;
    if (z.shape === 'CIRCLE' && Array.isArray(z.c) && z.r > 0) layer = L.circle(z.c, { radius: z.r, color: accent, weight: 1, fillOpacity: 0.08 });
    else if (Array.isArray(z.poly) && z.poly.length >= 3) layer = L.polygon(z.poly, { color: accent, weight: 1, fillOpacity: 0.08 });
    if (layer) { layer.bindTooltip(z.name || z.id).addTo(map); bounds.push(...(z.poly || [z.c])); }
  }
  for (const r of settings.restaurants) {
    if (!Array.isArray(r.pos)) continue;
    L.circleMarker(r.pos, { radius: 7, color: warn, fillColor: warn, fillOpacity: 0.9, weight: 2 })
      .bindTooltip(r.name || r.id).addTo(map);
    bounds.push(r.pos);
  }
  const MAX = 1500; // keep the page light for "от началото"
  const shown = deliveries.slice(-MAX);
  for (const d of shown) {
    L.circleMarker([d.lat, d.lon], { radius: 4, color: ok, fillColor: ok, fillOpacity: 0.6, weight: 1 })
      .bindTooltip(`${d.label ? d.label + ' · ' : ''}${d.date} ${fmtTime(d.t)}`).addTo(map);
    bounds.push([d.lat, d.lon]);
  }
  for (const t of tracks) L.polyline(t.points, { color: accent, weight: 3, opacity: 0.7 }).addTo(map);
  if (bounds.length) map.fitBounds(bounds, { padding: [20, 20], maxZoom: 15 });
  note.textContent = `Зони: ${settings.zones.length} · ресторанти: ${settings.restaurants.length} · доставки на картата: ${shown.length}` +
    (deliveries.length > MAX ? ` (последните ${MAX} от ${deliveries.length})` : '') +
    (tracks.length ? ` · маршрути: ${tracks.length}` : '') + (events.length ? ` · точки от събития: ${events.length}` : '');
}
