import { parseKey, fmtDate } from './calc.js';
export function ring({ pct, size = 96, stroke = 9, color = 'var(--acc)', track = 'rgba(255,255,255,.08)', center = '', sub = '' }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/><circle class="ring-v" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${c * (1 - p)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg><div class="ring-c"><b>${center}</b>${sub ? `<small>${sub}</small>` : ''}</div></div>`;
}
// points: [{d:'YYYY-MM-DD', y, y2?}] ; y2 = trend line. goal optional horizontal line.
export function lineChart({ pts, goal, h = 180, fmt = v => v.toFixed(1), unit = '' }) {
  if (!pts.length) return '<div class="empty-chart">No data yet</div>';
  const W = 340, padL = 38, padR = 12, padT = 14, padB = 24;
  const xs = pts.map(p => parseKey(p.d).getTime());
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 === x0) { x0 -= 864e5 * 3; x1 += 864e5 * 3; }
  const ys = pts.flatMap(p => [p.y, p.y2].filter(v => v != null)).concat(goal != null ? [goal] : []);
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = Math.max((y1 - y0) * .15, .5); y0 -= pad; y1 += pad;
  const X = t => padL + (t - x0) / (x1 - x0) * (W - padL - padR), Y = v => padT + (1 - (v - y0) / (y1 - y0)) * (h - padT - padB);
  const path = key => pts.filter(p => p[key] != null).map((p, i) => `${i ? 'L' : 'M'}${X(parseKey(p.d).getTime()).toFixed(1)} ${Y(p[key]).toFixed(1)}`).join('');
  // round axis labels: snap the range to a 1/2/5 × 10^k step so ticks read 80, 85, 90… instead of 82, 88, 94…
  const raw = (y1 - y0) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step0 = [1, 2, 5, 10].map(m => m * mag).find(v => v >= raw) || raw, step = fmt(0) === fmt(step0) ? 1 : step0;
  y0 = Math.floor(y0 / step) * step; y1 = Math.ceil(y1 / step) * step;
  const ticks = Math.round((y1 - y0) / step); let grid = '';
  for (let i = 0; i <= ticks; i++) { const v = y0 + step * i, y = Y(v); grid += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" class="gl"/><text x="${padL - 6}" y="${y + 3.5}" text-anchor="end" class="gt">${fmt(v)}</text>`; }
  const dots = pts.map(p => `<circle cx="${X(parseKey(p.d).getTime()).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${pts.length > 40 ? 1.8 : 3}" class="dot"/>`).join('');
  const first = pts[0].d, last = pts[pts.length - 1].d;
  const area = pts.some(p => p.y2 != null) ? '' : `<path d="${path('y')}L${X(xs[xs.length - 1]).toFixed(1)} ${h - padB}L${X(xs[0]).toFixed(1)} ${h - padB}Z" class="area"/>`;
  const lastP = pts[pts.length - 1], ysOnly = pts.map(p => p.y), lbl = `Line chart, ${fmtDate(first)} to ${fmtDate(last)}: latest ${fmt(lastP.y)}${unit}${lastP.y2 != null ? ', trend ' + fmt(lastP.y2) + unit : ''}, lowest ${fmt(Math.min(...ysOnly))}${unit}, highest ${fmt(Math.max(...ysOnly))}${unit}${goal != null ? ', goal ' + fmt(goal) + unit : ''}`;
  return `<svg viewBox="0 0 ${W} ${h}" class="chart" role="img" aria-label="${lbl.replace(/"/g, '')}">${grid}${goal != null ? `<line x1="${padL}" x2="${W - padR}" y1="${Y(goal)}" y2="${Y(goal)}" class="goal"/><text x="${W - padR}" y="${Y(goal) - 5}" text-anchor="end" class="gt goalt">Goal ${fmt(goal)}${unit}</text>` : ''}${area}${pts.some(p => p.y2 != null) ? `<path d="${path('y')}" class="l-raw"/>${dots}<path d="${path('y2')}" class="l-trend draw"/>` : `<path d="${path('y')}" class="l-trend draw"/>${dots}`}<text x="${padL}" y="${h - 6}" class="gt">${fmtDate(first)}</text><text x="${W - padR}" y="${h - 6}" text-anchor="end" class="gt">${fmtDate(last)}</text></svg>`;
}
export function bars({ vals, labels, h = 110, max, fmt = v => v }) {
  const W = 340, m = max || Math.max(...vals, 1), bw = (W - 20) / vals.length;
  return `<svg viewBox="0 0 ${W} ${h}" class="chart" role="img" aria-label="${('Bar chart: ' + vals.map((v, i) => (labels?.[i] ?? i + 1) + ' ' + fmt(v)).join(', ')).replace(/"/g, '')}">${vals.map((v, i) => { const bh = (h - 30) * v / m; return `<rect class="bar" x="${10 + i * bw + bw * .18}" y="${h - 20 - bh}" width="${bw * .64}" height="${Math.max(bh, v ? 2 : 0)}" rx="5" style="animation-delay:${i * 40}ms"/><text x="${10 + i * bw + bw / 2}" y="${h - 6}" text-anchor="middle" class="gt">${labels[i]}</text>${v ? `<text x="${10 + i * bw + bw / 2}" y="${h - 24 - bh}" text-anchor="middle" class="gt v">${fmt(v)}</text>` : ''}`; }).join('')}</svg>`;
}
