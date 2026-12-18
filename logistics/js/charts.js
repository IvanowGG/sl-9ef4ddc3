// Small SVG charts (no library). Colours come from CSS variables so dark / light themes just work.
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};

/**
 * Round axis: steps of 0.5, 1, 2, 5 × 10^n (never below 0.5), at most `most` steps, top = steps × step.
 * Labels have one decimal only when the step is 0.5 → never two equal labels (the old 4 fixed steps with
 * whole-number labels gave "0, 1, 1, 2, 2" for a max of 2.66).
 */
export function niceScale(v, most = 5) {
  const max = Number.isFinite(v) && v > 0 ? v : 0;
  if (max === 0) return { max: 1, step: 1, ticks: [0, 1], decimals: 0 };
  const raw = max / most;
  let step = 0.5;
  for (let p = 1; step < raw; p *= 10) {
    step = [1, 2, 5, 10].map((m) => m * p).find((c) => c >= raw) ?? 10 * p;
  }
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  const ticks = Array.from({ length: n + 1 }, (_, k) => Math.round(k * step * 10) / 10);
  return { max: ticks[n], step, ticks, decimals: step < 1 ? 1 : 0 };
}

const axisLabel = (v, decimals) => new Intl.NumberFormat('bg-BG', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);

/**
 * Vertical bars. items: [{ label, value, title?, mark? }]. fmt formats axis/tooltip values.
 * mark = true draws the bar in the highlight colour (e.g. the best day).
 */
export function barChart(items, { height = 180, fmt = (v) => String(v), labelEvery = 1, onClick } = {}) {
  const W = Math.max(640, items.length * 22);
  const H = height;
  const pad = { l: 44, r: 8, t: 10, b: 24 };
  const scale = niceScale(Math.max(0, ...items.map((i) => i.value)));
  const max = scale.max;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  for (const v of scale.ticks) {
    const y = pad.t + ih - (ih * v) / max;
    svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'grid' }));
    svg.append(s('text', { x: pad.l - 6, y: y + 4, class: 'axis', 'text-anchor': 'end' }, axisLabel(v, scale.decimals)));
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
