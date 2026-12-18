// Small SVG charts (no library). Colours come from CSS variables so dark / light themes just work.
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};

function niceMax(v) {
  if (v <= 0) return 1;
  // 4 grid steps of a round size (1, 2, 5 × 10^n) → round axis labels.
  const raw = v / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return 4 * m * p;
  return 40 * p;
}

/**
 * Vertical bars. items: [{ label, value, title?, mark? }]. fmt formats axis/tooltip values.
 * mark = true draws the bar in the highlight colour (e.g. the best day).
 */
export function barChart(items, { height = 180, fmt = (v) => String(v), labelEvery = 1, onClick } = {}) {
  const W = Math.max(640, items.length * 22);
  const H = height;
  const pad = { l: 44, r: 8, t: 10, b: 24 };
  const max = niceMax(Math.max(0, ...items.map((i) => i.value)));
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  for (let k = 0; k <= 4; k++) {
    const y = pad.t + ih - (ih * k) / 4;
    svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'grid' }));
    svg.append(s('text', { x: pad.l - 6, y: y + 4, class: 'axis', 'text-anchor': 'end' }, fmt((max * k) / 4)));
  }
  const bw = iw / Math.max(1, items.length);
  items.forEach((it, i) => {
    const bh = (Math.max(0, it.value) / max) * ih;
    const x = pad.l + i * bw + bw * 0.15;
    const r = s('rect', { x, y: pad.t + ih - bh, width: Math.max(1, bw * 0.7), height: Math.max(0, bh), rx: 2, class: it.mark ? 'bar mark' : 'bar' });
    r.append(s('title', {}, it.title || `${it.label}: ${fmt(it.value)}`));
    if (onClick) { r.style.cursor = 'pointer'; r.addEventListener('click', () => onClick(it)); }
    svg.append(r);
    if (i % labelEvery === 0) svg.append(s('text', { x: x + (bw * 0.7) / 2, y: H - 8, class: 'axis', 'text-anchor': 'middle' }, it.label));
  });
  return svg;
}

/** Two values side by side as horizontal bars (this week vs last week). */
export function compareBars(rows, { fmt = (v) => String(v) } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'compare';
  for (const r of rows) {
    const max = Math.max(r.a, r.b, 1e-9);
    const line = document.createElement('div');
    line.className = 'compare-row';
    const lab = document.createElement('div');
    lab.className = 'compare-label';
    lab.textContent = r.label;
    line.append(lab);
    for (const [v, cls] of [[r.a, 'cur'], [r.b, 'prev']]) {
      const bar = document.createElement('div');
      bar.className = `compare-bar ${cls}`;
      const fill = document.createElement('span');
      fill.style.width = `${Math.max(0, (v / max) * 100)}%`;
      const val = document.createElement('em');
      val.textContent = fmt(v);
      bar.append(fill, val);
      line.append(bar);
    }
    const diff = document.createElement('div');
    diff.className = 'compare-diff ' + (r.a > r.b ? 'up' : r.a < r.b ? 'down' : '');
    diff.textContent = r.b ? `${r.a >= r.b ? '+' : ''}${Math.round(((r.a - r.b) / r.b) * 100)}%` : '';
    line.append(diff);
    wrap.append(line);
  }
  return wrap;
}
