// Small SVG chart kit. Thin marks, recessive axes, hover tooltips via data-tipt.
// Categorical palette validated for colour-blind separation on the dark surface.
(function () {
  const C = ['#00a3b8', '#c08a10', '#7b6bff', '#e8508a'];
  const ST = {allow: '#00f0ff', ask: '#f2f7ff', deny: '#ff003c', off: '#4a525c', ok: '#00f0ff', warn: '#f2f7ff', bad: '#ff003c'};  // v6 neon: cyan ok, white ask, red deny
  const INK = '#e9eef5', MUTED = '#8f9aa8', GRID = '#1b2129';
  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const nice = v => { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const fmtN = v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : (Math.round(v * 100) / 100).toString();
  function svg(el, w, h, mw) { el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="${mw ? `max-width:${mw}px;display:block;margin:0 auto` : ''}" preserveAspectRatio="xMidYMid meet" role="img"></svg>`; return el.firstChild; }
  function add(s, html) { s.insertAdjacentHTML('beforeend', html); }
  function legend(el, series) {
    if (series.length < 2) return;
    el.insertAdjacentHTML('afterbegin', `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`);
  }
  function roundTop(x, y, w, h, r) { // bar with 4px rounded data-end, square at baseline
    r = Math.min(r, w / 2, h); if (h <= 0) return '';
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  // Vertical bars. series:[{name,color,values}] stacked or grouped. One axis only.
  function bars(el, {labels, series, stacked = true, fmt = fmtN, unit = '', minMax = 0}) {
    const W = Math.max(300, el.clientWidth || 520), H = 210, L = 44, B = 26, T = 10, R = 8;
    const s = svg(el, W, H);
    const tot = labels.map((_, i) => stacked ? series.reduce((a, se) => a + (se.values[i] || 0), 0) : Math.max(...series.map(se => se.values[i] || 0)));
    const max = Math.max(minMax, nice(Math.max(1e-9, ...tot)));
    const pw = W - L - R, ph = H - T - B, bw = Math.max(4, Math.min(34, pw / labels.length * 0.6));
    for (let k = 0; k <= 4; k++) { const y = T + ph - ph * k / 4; add(s, `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${GRID}"/><text x="${L - 6}" y="${y + 3}" fill="${MUTED}" font-size="10" text-anchor="end">${fmt(max * k / 4)}</text>`); }
    labels.forEach((lab, i) => {
      const cx = L + pw * (i + 0.5) / labels.length; let acc = 0;
      const tip = `${lab}: ` + series.map(se => `${se.name} ${fmt(se.values[i] || 0)}${unit}`).join(' · ');
      series.forEach((se, j) => {
        const v = se.values[i] || 0, h = ph * v / max;
        const x = stacked ? cx - bw / 2 : cx - bw / 2 + j * bw / series.length;
        const w = stacked ? bw : bw / series.length - 2;
        const y = T + ph - h - (stacked ? ph * acc / max : 0);
        const top = !stacked || j === series.length - 1;
        if (h > 0) add(s, top ? `<path d="${roundTop(x, y, w, h - (stacked && j ? 2 : 0), 4)}" fill="${se.color}"/>` : `<rect x="${x}" y="${y + 2}" width="${w}" height="${Math.max(0, h - 2)}" fill="${se.color}"/>`);
        acc += v;
      });
      add(s, `<rect x="${cx - pw / labels.length / 2}" y="${T}" width="${pw / labels.length}" height="${ph}" fill="transparent" data-tipt="${esc(tip)}"/>`);
      if (labels.length <= 16 || i % Math.ceil(labels.length / 16) === 0) add(s, `<text x="${cx}" y="${H - 8}" fill="${MUTED}" font-size="10" text-anchor="middle">${esc(lab)}</text>`);
    });
    add(s, `<line x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}" stroke="${MUTED}"/>`);
    legend(el, series);
  }

  // Horizontal bars with direct labels.
  function hbars(el, items, {fmt = fmtN, unit = ''} = {}) {
    const W = Math.max(300, el.clientWidth || 520), row = 26, L = 130, R = 60, H = Math.max(40, items.length * row + 8);
    const s = svg(el, W, H);
    const max = Math.max(1e-9, ...items.map(i => i.value));
    items.forEach((it, k) => {
      const y = 4 + k * row, w = (W - L - R) * it.value / max;
      add(s, `<text x="${L - 8}" y="${y + 15}" fill="${INK}" font-size="11" text-anchor="end">${esc(it.label)}</text>
        <rect x="${L}" y="${y + 5}" width="${Math.max(2, w)}" height="14" rx="3" fill="${it.color || C[0]}"/>
        <text x="${L + Math.max(2, w) + 6}" y="${y + 16}" fill="${MUTED}" font-size="11">${fmt(it.value)}${unit}</text>
        <rect x="0" y="${y}" width="${W}" height="${row}" fill="transparent" data-tipt="${esc(it.tip || it.label + ': ' + fmt(it.value) + unit)}"/>`);
    });
  }

  // Donut with labels (status colours always paired with text).
  function donut(el, items, center = '') {
    const W = 270, H = 160, cx = 78, cy = 80, r = 58, sw = 16;
    const s = svg(el, W, H, 320); const tot = items.reduce((a, i) => a + i.value, 0) || 1; let a0 = -Math.PI / 2;
    add(s, `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${GRID}" stroke-width="${sw}"/>`);
    items.forEach(it => {
      if (!it.value) return; const a1 = a0 + 2 * Math.PI * it.value / tot - 0.04;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      add(s, `<path d="M${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${big} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)}" stroke="${it.color}" stroke-width="${sw}" fill="none" data-tipt="${esc(it.label + ': ' + it.value)}"/>`);
      a0 = a1 + 0.04;
    });
    add(s, `<text x="${cx}" y="${cy + 6}" fill="${INK}" font-size="14" font-weight="700" text-anchor="middle">${esc(center)}</text>`);
    items.forEach((it, k) => add(s, `<rect x="158" y="${30 + k * 22}" width="10" height="10" rx="2" fill="${it.color}"/><text x="174" y="${39 + k * 22}" fill="${INK}" font-size="11">${esc(it.label)} ${it.value}</text>`));
  }

  // Semi-circle gauge 0-100.
  function gauge(el, v, label = '') {
    const W = 220, H = 128, cx = 110, cy = 108, r = 84;
    const s = svg(el, W, H, 280); const col = v >= 80 ? ST.ok : v >= 55 ? ST.warn : ST.bad;
    const pt = f => [cx - r * Math.cos(Math.PI * f), cy - r * Math.sin(Math.PI * f)];
    const [x1, y1] = pt(0), [x2, y2] = pt(1), [xv, yv] = pt(Math.max(0.001, v / 100));
    add(s, `<path d="M${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2}" stroke="${GRID}" stroke-width="12" fill="none" stroke-linecap="round"/>
      <path d="M${x1},${y1} A${r},${r} 0 0 1 ${xv},${yv}" stroke="${col}" stroke-width="12" fill="none" stroke-linecap="round"/>
      <text x="${cx}" y="${cy - 14}" fill="${INK}" font-size="34" font-weight="700" text-anchor="middle">${Math.round(v)}</text>
      <text x="${cx}" y="${cy + 6}" fill="${MUTED}" font-size="11" text-anchor="middle">${esc(label)}</text>`);
  }

  // Scatter with labels; two series max here (agent vs workflow).
  function scatter(el, pts, {xl = '', yl = '', series = []} = {}) {
    const W = Math.max(320, el.clientWidth || 520), H = 250, L = 40, B = 34, T = 12, R = 14;
    const s = svg(el, W, H); const pw = W - L - R, ph = H - T - B;
    for (let k = 0; k <= 10; k += 2) { const x = L + pw * k / 10, y = T + ph - ph * k / 10;
      add(s, `<line x1="${x}" x2="${x}" y1="${T}" y2="${T + ph}" stroke="${GRID}"/><line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${GRID}"/>
      <text x="${x}" y="${T + ph + 14}" fill="${MUTED}" font-size="10" text-anchor="middle">${k}</text><text x="${L - 6}" y="${y + 3}" fill="${MUTED}" font-size="10" text-anchor="end">${k}</text>`); }
    add(s, `<text x="${L + pw / 2}" y="${H - 4}" fill="${MUTED}" font-size="11" text-anchor="middle">${esc(xl)}</text>
      <text x="12" y="${T + ph / 2}" fill="${MUTED}" font-size="11" text-anchor="middle" transform="rotate(-90 12 ${T + ph / 2})">${esc(yl)}</text>`);
    pts.forEach(p => { const x = L + pw * p.x / 10, y = T + ph - ph * p.y / 10;
      add(s, `<g class="pt" data-id="${esc(p.id || '')}" data-tipt="${esc(p.tip || p.label)}" style="cursor:pointer"><circle cx="${x}" cy="${y}" r="14" fill="transparent"/>
        <circle cx="${x}" cy="${y}" r="5.5" fill="${p.color}" stroke="#05080a" stroke-width="2"/>
        <text x="${p.x >= 8 ? x - 9 : x + 9}" y="${y + 4}" fill="${INK}" font-size="10" text-anchor="${p.x >= 8 ? 'end' : 'start'}">${esc(p.label)}</text></g>`); });
    legend(el, series);
  }

  // Waterfall timeline: rows [{label,start,dur,color,tip}] in seconds.
  function waterfall(el, rows, onClick) {
    const W = Math.max(320, el.clientWidth || 520), row = 18, L = 150, R = 46, T = 18, H = T + rows.length * row + 8;
    const s = svg(el, W, H); const end = Math.max(0.001, ...rows.map(r => r.start + r.dur));
    const pw = W - L - R;
    for (let k = 0; k <= 4; k++) { const x = L + pw * k / 4; add(s, `<line x1="${x}" x2="${x}" y1="${T - 4}" y2="${H}" stroke="${GRID}"/><text x="${x}" y="11" fill="${MUTED}" font-size="10" text-anchor="middle">${(end * k / 4).toFixed(1)}s</text>`); }
    rows.forEach((r, i) => { const y = T + i * row, x = L + pw * r.start / end, w = Math.max(3, pw * r.dur / end);
      add(s, `<g class="wf" data-i="${r.i ?? i}" style="cursor:pointer" data-tipt="${esc(r.tip || r.label)}"><rect x="0" y="${y}" width="${W}" height="${row}" fill="transparent"/>
        <text x="${L - 8}" y="${y + 12}" fill="${INK}" font-size="10" text-anchor="end">${esc(r.label.slice(0, 20))}</text>
        <rect x="${x}" y="${y + 4}" width="${w}" height="${row - 8}" rx="2" fill="${r.color}"/>
        <text x="${x + w + 4}" y="${y + 12}" fill="${MUTED}" font-size="9">${r.dur >= 0.01 ? (r.dur * 1000).toFixed(0) + 'ms' : ''}</text></g>`); });
    if (onClick) s.querySelectorAll('.wf').forEach(g => g.addEventListener('click', () => onClick(+g.dataset.i)));
  }

  // Single stacked bar against a capacity (context budget).
  function stackbar(el, segs, cap, capLabel) {
    const W = Math.max(260, el.clientWidth || 520), H = 64, L = 4, R = 4; const s = svg(el, W, H);
    const tot = segs.reduce((a, b) => a + b.value, 0); const max = Math.max(cap, tot); const pw = W - L - R; let x = L;
    add(s, `<rect x="${L}" y="14" width="${pw}" height="18" rx="4" fill="${GRID}"/>`);
    segs.forEach(sg => { const w = pw * sg.value / max; if (w <= 0) return;
      add(s, `<rect x="${x}" y="14" width="${Math.max(1, w - 2)}" height="18" fill="${sg.color}" data-tipt="${esc(sg.label + ': ~' + fmtN(sg.value) + ' tokens')}"/>`); x += w; });
    const cx = L + pw * cap / max;
    add(s, `<line x1="${cx}" x2="${cx}" y1="8" y2="38" stroke="${tot > cap ? ST.bad : INK}" stroke-dasharray="3 2"/>
      <text x="${Math.min(cx, W - 4)}" y="50" fill="${tot > cap ? ST.bad : MUTED}" font-size="10" text-anchor="end">${esc(capLabel)}</text>
      <text x="${L}" y="50" fill="${INK}" font-size="10">~${fmtN(tot)} tokens per call</text>`);
    el.insertAdjacentHTML('beforeend', `<div class="legend">${segs.map(sg => `<span><i style="background:${sg.color}"></i>${esc(sg.label)}</span>`).join('')}</div>`);
  }

  window.Charts = {bars, hbars, donut, gauge, scatter, waterfall, stackbar, C, ST, fmtN, esc};
})();
