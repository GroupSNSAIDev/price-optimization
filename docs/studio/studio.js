/* Fresmart Pricing Studio: all active articles. Data from scripts/build_studio_data.py (data/*.json). */
(() => {
'use strict';

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
};
const FX = 1050;
const fmt = {
  usd(v, d = 2) { if (v == null || isNaN(v)) return '–'; const a = Math.abs(v); const s = v < 0 ? '−' : '';
    return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(d)}M` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K` : `${s}$${a.toFixed(0)}`; },
  usdSigned(v) { return v == null || isNaN(v) ? '–' : (v > 0 ? '+' : '') + fmt.usd(v); },
  n(v, d = 0) { return v == null || isNaN(v) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }); },
  pct(v, d = 1, sign = true) { return v == null || isNaN(v) ? '–' : (sign && v > 0 ? '+' : '') + Number(v).toFixed(d) + '%'; },
  kz(v) { return v == null || isNaN(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kz'; },
  date(s) { return d3.utcFormat('%d %b')(new Date(s)); },
};
const pill = (text, tone = '') => el('span', { class: 'pill ' + tone }, text);
const chgPill = (v) => v > 0 ? pill(fmt.pct(v), 'plum') : v < 0 ? pill(fmt.pct(v), 'warn') : pill('Hold');
const WAVE_COLOR = { 'Wave 1': 'var(--plum)', 'Review then Wave 1': 'var(--gold-400)', 'Test': 'var(--navy)', 'Hold': 'var(--plum-200)', 'Re-price': 'var(--bad)' };
const tip = $('#tip');
function showTip(ev, title, rows) {
  tip.replaceChildren(el('div', { class: 'th' }, title), ...rows.map(([k, v]) => el('div', { class: 'tr' }, el('span', {}, k), el('span', {}, v))));
  tip.hidden = false;
  const x = Math.min(ev.clientX + 14, innerWidth - tip.offsetWidth - 10), y = Math.min(ev.clientY + 14, innerHeight - tip.offsetHeight - 10);
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
const hideTip = () => { tip.hidden = true; };

const ICON = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5M2 17l10 5 10-5"/>',
  flag: '<path d="M4 22V4M4 4h13l-2.5 4.5L17 13H4"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7 15h10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  grid: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="7" r="3.5"/><circle cx="8" cy="17" r="4"/><circle cx="18" cy="18" r="2"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.6-.6-3-1.6M12 6v2M12 16v2"/>',
  curve: '<path d="M3 3v18h18"/><path d="M6 6c3 0 5 2 7 6s4 6 7 6"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  promo: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
};
const svgIcon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICON[name]; return s; };

// ---------------------------------------------------------------- state
let M, SKUS, BY_CODE, WEEKLY, FLAGS, WSKU = null, ALL_SKUS = null;
/* article set picked in the sidebar: the whole studio shows only these articles (BY_CODE keeps all, for look-ups) */
const SETS = [['all', 'All articles'], ['kvi', 'KVIs'], ['power', 'Power SKUs (Fast movers)'], ['soph', 'SOPH Import (per KG)'], ['import', 'Import (other)'], ['local', 'Local']];
let SETK = (() => { try { const v = JSON.parse(localStorage.getItem('fps-set')); return SETS.some(([k]) => k === v) ? v : 'all'; } catch (e) { return 'all'; } })();
const isImp = (s) => s.pt === 'Import' || (!!s.imp && s.imp !== 'Local');   // article master purchase type (or the selection's import check)
const isSoph = (s) => isImp(s) && s.suom === 'KG';                            // SOPH = imported and sold by weight (sales unit KG)
const inSet = (s, k = SETK) => k === 'all' || (k === 'kvi' && s.role === 'KVI') || (k === 'power' && s.role === 'Fast mover') || (k === 'soph' && isSoph(s))
  || (k === 'import' && isImp(s) && !isSoph(s) && s.role !== 'KVI' && s.role !== 'Fast mover') || (k === 'local' && !isImp(s));   // Import: the other imports (no KVI, Power SKU, SOPH)
const inSetCode = (code) => { if (SETK === 'all') return true; const s = BY_CODE.get(code); return !!s && inSet(s); };
const SET_INFO = { all: ['overview', 'Every active article'], kvi: ['tag', 'Watched against competitors'], power: ['activity', 'Fast movers that bring shoppers in'],
  soph: ['box', 'Imported, sold by weight (KG)'], import: ['layers', 'Priced by store class'], local: ['flag', 'Sourced in Angola'] };
function setPicker() {
  SKUS = ALL_SKUS.filter((s) => inSet(s));
  const sub = $('.brand-sub');
  const count = (k) => fmt.n(ALL_SKUS.filter((s) => inSet(s, k)).length);
  const label = (k) => (SETS.find(([x]) => x === k) || SETS[0])[1];
  const btn = el('button', { class: 'setp-btn', type: 'button', id: 'set-pick', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': 'Articles shown in the studio' },
    el('span', { class: 'setp-ic' }, svgIcon(SET_INFO[SETK][0])),
    el('span', { class: 'setp-txt' }, el('span', { class: 'setp-k' }, 'Article set'), el('span', { class: 'setp-v' }, label(SETK))),
    el('span', { class: 'setp-n' }, count(SETK)), el('span', { class: 'setp-chev', 'aria-hidden': 'true' }));
  let act = SETS.findIndex(([k]) => k === SETK);
  const opts = SETS.map(([k, lab], i) => el('button', { type: 'button', role: 'option', class: 'setp-opt' + (k === SETK ? ' cur' : ''), 'aria-selected': String(k === SETK),
    onmouseenter: () => mark(i), onclick: () => choose(k) },
    el('span', { class: 'setp-ic' }, svgIcon(SET_INFO[k][0])),
    el('span', { class: 'setp-txt' }, el('span', { class: 'setp-v' }, lab), el('span', { class: 'setp-d' }, SET_INFO[k][1])),
    el('span', { class: 'setp-n' }, count(k)), el('span', { class: 'setp-check', 'aria-hidden': 'true' })));
  const menu = el('div', { class: 'setp-menu', role: 'listbox', hidden: true }, el('div', { class: 'setp-head' }, 'Show the studio for'), ...opts);
  const wrap = el('div', { class: 'setp' }, btn, menu);
  function mark(i) { act = i; opts.forEach((o, j) => o.classList.toggle('act', j === i)); }
  function place() { const r = btn.getBoundingClientRect(); Object.assign(menu.style, { left: r.left + 'px', top: (r.bottom + 8) + 'px', width: Math.max(r.width, 340) + 'px' }); }
  function openM() { place(); window.addEventListener('resize', closeM, { once: true }); const sd = $('.side'); if (sd) sd.addEventListener('scroll', closeM, { once: true }); menu.hidden = false; wrap.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); mark(SETS.findIndex(([k]) => k === SETK)); document.addEventListener('mousedown', outside); }
  function closeM() { menu.hidden = true; wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', outside); }
  function outside(e) { if (!wrap.contains(e.target)) closeM(); }
  function choose(k) {
    closeM(); if (k === SETK) return;
    SETK = k; try { localStorage.setItem('fps-set', JSON.stringify(SETK)); } catch (x) { /* storage blocked */ }
    SKUS = ALL_SKUS.filter((s) => inSet(s));
    if (SEL.code && !SKUS.some((x) => x.code === SEL.code)) Object.assign(SEL, { group: '', sub: '', sd: '', code: null });
    setPicker(); buildNav(); render();
  }
  btn.addEventListener('click', () => (menu.hidden ? openM() : closeM()));
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeM(); btn.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (menu.hidden) openM(); else mark((act + (e.key === 'ArrowDown' ? 1 : SETS.length - 1)) % SETS.length); }
    else if (e.key === 'Enter' && !menu.hidden && e.target === btn) { e.preventDefault(); choose(SETS[act][0]); }
  });
  sub.replaceChildren(wrap);
}
const PAGES = [
  ['Pricing', [['today', 'Today’s price', 'coin'], ['competitors', 'Competitor prices', 'tag'], ['forecast', 'Forecast & target', 'upload'],
    ['prices', 'Recommended price', 'tag'], ['simulator', 'Simulator', 'sliders'], ['final', 'Final price', 'layers']]],
  ['KVI & stores', [['kvi', 'KVI competitors', 'grid'], ['classes', 'Store class prices', 'layers']]],
  ['Insights', [['elasticity', 'Price elasticity', 'curve'], ['cross', 'Cross elasticity', 'link']]],
  ['Control', [['monitoring', 'Monitoring', 'activity'], ['stockouts', 'Stock health', 'box']]],
];
const TITLES = Object.fromEntries(PAGES.flatMap(([, ps]) => ps.map(([id, t]) => [id, t])));

// ---------------------------------------------------------------- charts
function measure(box, h) { const w = Math.max(280, box.clientWidth || box.parentElement.clientWidth || 600); return { w, h }; }

/* time series: series [{name, values, color, width, dash}], band {lo, hi, color} */
function lineChart(box, { dates, series, band, yfmt = (v) => fmt.n(v), h = 280, zero = false, mark = null, markLabel = '' }) {
  box.replaceChildren();
  const { w } = measure(box, h);
  const m = { t: 12, r: 16, b: 28, l: 56 };
  const x = d3.scaleUtc().domain(d3.extent(dates)).range([m.l, w - m.r]);
  const all = series.flatMap((s) => s.values).concat(band ? [...band.lo, ...band.hi] : []).filter((v) => v != null);
  const ext = d3.extent(all); if (zero) { ext[0] = Math.min(0, ext[0]); ext[1] = Math.max(0, ext[1]); }
  const pad = (ext[1] - ext[0]) * .08 || 1;
  const y = d3.scaleLinear().domain([ext[0] - (zero && ext[0] === 0 ? 0 : pad), ext[1] + pad]).nice().range([h - m.b, m.t]);
  const svg = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', series.map((s) => s.name).join(', '));
  svg.append('g').attr('class', 'gridl').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(w - m.l - m.r)).tickFormat(''));
  svg.append('g').attr('class', 'ax').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(yfmt).tickSize(0)).call((g) => g.select('.domain').remove()).selectAll('text').attr('dx', -6);
  svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(Math.min(8, w / 110)).tickFormat(d3.utcFormat('%b %y')).tickSizeOuter(0));
  if (zero) svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--plum-200)');
  if (mark) { const xm = x(mark); svg.append('line').attr('x1', xm).attr('x2', xm).attr('y1', m.t).attr('y2', h - m.b).attr('stroke', 'var(--bad)').attr('stroke-dasharray', '4 3').attr('stroke-width', 1.5);
    if (markLabel) svg.append('text').attr('class', 'lbl-strong').attr('x', xm + 6).attr('y', m.t + 10).text(markLabel); }
  if (band) svg.append('path').datum(dates.map((d, i) => [d, band.lo[i], band.hi[i]])).attr('fill', band.color || 'var(--plum-100)').attr('opacity', .8)
    .attr('d', d3.area().x((d) => x(d[0])).y0((d) => y(d[1])).y1((d) => y(d[2])));
  series.forEach((s) => svg.append('path').datum(s.values).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', s.width || 2)
    .attr('stroke-dasharray', s.dash || null).attr('d', d3.line().defined((v) => v != null).x((v, i) => x(dates[i])).y((v) => y(v))));
  const cross = svg.append('line').attr('y1', m.t).attr('y2', h - m.b).attr('stroke', 'var(--plum-200)').attr('opacity', 0);
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (ev) => { const i = d3.minIndex(dates, (d) => Math.abs(x(d) - d3.pointer(ev)[0])); cross.attr('x1', x(dates[i])).attr('x2', x(dates[i])).attr('opacity', 1);
      showTip(ev, 'Week of ' + d3.utcFormat('%d %b %Y')(dates[i]), series.map((s) => [s.name, yfmt(s.values[i])]).concat(band ? [[band.name || 'Range', `${yfmt(band.lo[i])} – ${yfmt(band.hi[i])}`]] : [])); })
    .on('mouseleave', () => { cross.attr('opacity', 0); hideTip(); });
}

/* HTML bar list: rows [{label, value, text, cls, onclick, title}] */
function barList(rows, { max } = {}) {
  const mx = max || d3.max(rows, (r) => Math.abs(r.value)) || 1;
  return el('div', { class: 'bars' }, rows.map((r) => el('div', { class: 'bar-row', style: r.onclick ? 'cursor:pointer' : '', onclick: r.onclick, title: r.title || null },
    el('span', { class: 'bl' }, r.label), el('span', { class: 'bar-track' }, el('i', { class: r.cls || '', style: `width:${Math.max(1.5, Math.abs(r.value) / mx * 100)}%` })),
    el('span', { class: 'bv' }, r.text))));
}

/* vertical grouped bars with labels: data [{label, a, b}] */
function colChart(box, data, { h = 260, fmtv = fmt.usd, names = ['Likely', 'Cautious'] } = {}) {
  box.replaceChildren();
  const { w } = measure(box, h); const m = { t: 22, r: 8, b: 44, l: 8 };
  const x0 = d3.scaleBand().domain(data.map((d) => d.label)).range([m.l, w - m.r]).padding(.28);
  const x1 = d3.scaleBand().domain(['a', 'b']).range([0, x0.bandwidth()]).padding(.08);
  const y = d3.scaleLinear().domain([0, d3.max(data, (d) => Math.max(d.a, d.b || 0)) * 1.12]).range([h - m.b, m.t]);
  const svg = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'bar chart');
  const g = svg.selectAll('g.c').data(data).join('g').attr('transform', (d) => `translate(${x0(d.label)},0)`);
  g.append('rect').attr('x', x1('a')).attr('width', x1.bandwidth()).attr('y', (d) => y(d.a)).attr('height', (d) => y(0) - y(d.a)).attr('rx', 5).attr('fill', (d) => d.color || 'var(--plum)')
    .on('mousemove', (ev, d) => showTip(ev, d.label, [[names[0], fmtv(d.a)], ...(d.b != null ? [[names[1], fmtv(d.b)]] : [])])).on('mouseleave', hideTip);
  g.filter((d) => d.b != null).append('rect').attr('x', x1('b')).attr('width', x1.bandwidth()).attr('y', (d) => y(d.b)).attr('height', (d) => y(0) - y(d.b)).attr('rx', 5).attr('fill', 'var(--plum-200)')
    .on('mousemove', (ev, d) => showTip(ev, d.label, [[names[0], fmtv(d.a)], [names[1], fmtv(d.b)]])).on('mouseleave', hideTip);
  g.append('text').attr('class', 'lbl-strong').attr('x', x1('a') + x1.bandwidth() / 2).attr('y', (d) => y(d.a) - 6).attr('text-anchor', 'middle').text((d) => fmtv(d.a));
  g.append('text').attr('class', 'lbl').attr('x', x0.bandwidth() / 2).attr('y', h - m.b + 16).attr('text-anchor', 'middle').text((d) => d.label)
    .each(function (d) { const t = d3.select(this); const words = d.label.split(' '); if (this.getComputedTextLength() > x0.bandwidth() + 20 && words.length > 1) {
      t.text(null); const half = Math.ceil(words.length / 2); t.append('tspan').attr('x', x0.bandwidth() / 2).text(words.slice(0, half).join(' '));
      t.append('tspan').attr('x', x0.bandwidth() / 2).attr('dy', 14).text(words.slice(half).join(' ')); } });
}

// ---------------------------------------------------------------- tables
function dataTable({ cols, rows, sort, onRow, hi, pageSize = 0, rowKey, groups, unit = 'articles' }) {
  const state = { sort: sort || null, page: 0 };
  const wrap = el('div', { style: 'display:grid;gap:10px' });
  const box = el('div', { class: 'tablebox' }); const table = el('table', { class: 't' + (groups ? ' grouped' : '') }); box.append(table);
  const pager = el('div', { class: 'pager' });
  wrap.append(box); if (pageSize) wrap.append(pager);
  function draw() {
    let rs = rows.slice();
    if (state.sort) { const c = cols.find((x) => x.key === state.sort.k); const val = c.sortv || ((r) => r[c.key]);
      rs.sort((a, b) => { const va = val(a), vb = val(b); if (va == null) return 1; if (vb == null) return -1; return (va > vb ? 1 : va < vb ? -1 : 0) * state.sort.dir; }); }
    const n = rs.length; const pages = pageSize ? Math.max(1, Math.ceil(n / pageSize)) : 1; state.page = Math.min(state.page, pages - 1);
    const view = pageSize ? rs.slice(state.page * pageSize, (state.page + 1) * pageSize) : rs;
    const thead = el('thead', {}, groups ? el('tr', { class: 'xr-groups' }, groups.map(([g, n, k]) => el('th', { colspan: n, class: 'xr-g' + k }, g))) : null, el('tr', {}, cols.map((c) => { const sorted = state.sort && state.sort.k === c.key;
      return el('th', { class: (c.num ? 'num ' : '') + (c.key ? 'sortable' : ''), onclick: c.key ? () => { state.sort = { k: c.key, dir: sorted ? -state.sort.dir : (c.num ? -1 : 1) }; draw(); } : null },
        c.h, sorted ? el('span', { class: 'arr' }, state.sort.dir > 0 ? '↑' : '↓') : null); })));
    const tbody = el('tbody', {}, view.map((r) => el('tr', { class: (onRow ? 'click ' : '') + (hi && hi(r) ? 'hi' : ''), onclick: onRow ? () => onRow(r) : null, 'data-key': rowKey ? rowKey(r) : null },
      cols.map((c) => { const v = c.f ? c.f(r) : r[c.key]; return el('td', { class: (c.num ? 'num ' : '') + (c.cls || '') }, v instanceof Node ? v : v == null ? '–' : String(v)); }))));
    table.replaceChildren(thead, tbody); if (groups) xrTint(table);
    if (pageSize) pager.replaceChildren(el('span', {}, `${fmt.n(n)} ${unit} · page ${state.page + 1} of ${pages}`),
      el('div', { class: 'toolbar' }, el('button', { class: 'btn', disabled: state.page === 0 || null, onclick: () => { state.page--; draw(); box.scrollTop = 0; } }, '← Previous'),
        el('button', { class: 'btn', disabled: state.page >= pages - 1 || null, onclick: () => { state.page++; draw(); box.scrollTop = 0; } }, 'Next →')));
  }
  draw();
  wrap.update = (newRows) => { rows = newRows; state.page = 0; draw(); };
  return wrap;
}

function csvDownload(name, cols, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = [cols.map((c) => c[0]).join(',')].concat(rows.map((r) => cols.map((c) => esc(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(','))).join('\n');
  const a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })), download: name }); document.body.append(a); a.click(); a.remove();
}

// ---------------------------------------------------------------- model maths (own response, as the optimiser's per-SKU curve)
function simulate(s, d) {
  if (!(s.units > 0 && s.p_net > 0 && s.cost > 0 && s.e_rise != null)) return null;
  const e = d > 0 ? s.e_rise : s.e_cut;
  const k = Math.min(2, Math.max(1, (s.e_caut / s.e) || 1.5));
  const u = (ee) => s.units * Math.pow(1 + d, ee);
  const gp = (uu) => uu * (s.p_net * (1 + d) - s.cost) / FX;
  const gp0 = s.units * (s.p_net - s.cost) / FX;
  const uL = u(e), uS = u(Math.min(e * k, d > 0 ? -0.2 : -0.1)), uO = u(e * 0.67);
  return { d, units: uL, unitsPct: (uL / s.units - 1) * 100, gp0, gp: gp(uL), gain: gp(uL) - gp0, gainS: gp(uS) - gp0, gainO: gp(uO) - gp0,
    margin: (s.p_net * (1 + d) - s.cost) / (s.p_net * (1 + d)) * 100, shelf: s.price ? s.price * (1 + d) : null };
}

const sliderScale = () => el('div', { class: 'slider-scale' }, el('span', {}, '−15%'), el('span', {}, '−10%'), el('span', {}, '−5%'), el('b', {}, 'Current price'), el('span', {}, '+5%'), el('span', {}, '+10%'), el('span', {}, '+15%'));
function simScaled(s, d, f) {
  const p = simulate(s, d); if (!p || f == null || f === 1) return p;
  return Object.assign({}, p, { units: p.units * f, gp0: p.gp0 * f, gp: p.gp * f, gain: p.gain * f, gainS: p.gainS * f, gainO: p.gainO * f });
}

// ---------------------------------------------------------------- linked articles across families (scripts/allsku_cross_family.py)
/* CROSS.links[code] = { out: [[target, cross, se, q, stores]] (this article's price moves the target's units),
   in: [[driver, ...]] (the driver's price moves this article). cross < 0 complements (bread -> butter), > 0 substitutes. */
let CROSS;
function loadCross() { return CROSS !== undefined ? Promise.resolve(CROSS) : getJSON('data/cross_links.json').then((j) => { CROSS = j; return j; }).catch(() => { CROSS = null; return null; }); }
const crossOf = (code) => (CROSS && CROSS.links[code]) || { out: [], in: [] };
const scoreBand = (v) => v == null ? '' : v >= 70 ? 'High' : v >= 50 ? 'Medium' : 'Low';
const scorePill = (v) => v == null ? '–' : el('span', { class: 'pill ' + ({ High: 'ok', Medium: '', Low: 'warn' }[scoreBand(v)]), title: 'Reliability score 0-100' }, `${v} · ${scoreBand(v)}`);
const linkType = (c) => c < 0 ? el('span', { class: 'pill bad', title: 'Complement: when one gets dearer, both sell less' }, 'Bought together') : el('span', { class: 'pill ok', title: 'Substitute: when one gets dearer, shoppers switch to the other' }, 'Shoppers switch');
/* link strength 0-100, for everyone: from how much the other article's units move on a 10% price rise */
const LINKB = [[80, 'Very strong', 'l5'], [60, 'Strong', 'l4'], [40, 'Moderate', 'l3'], [20, 'Weak', 'l2'], [0, 'Very weak', 'l1']];
const linkScaleF = d3.scaleLinear().domain([0, 1, 2, 4, 6, 10]).range([0, 20, 40, 60, 80, 100]).clamp(true);
const linkStr = (c) => c == null ? null : Math.round(linkScaleF(Math.abs(c) * 10));
const linkBand = (v) => v == null ? null : LINKB.find(([lo]) => v >= lo);
const linkPill = (c) => { const v = linkStr(c), b = linkBand(v); return b ? el('span', { class: 'sens-pill ' + b[2], title: 'Link strength 0-100' }, el('b', {}, v), b[1]) : '–'; };
const linkMini = (c) => { const v = linkStr(c), b = linkBand(v); return b ? el('span', { class: 'sens-mini ' + b[2] }, el('i', { style: `width:${Math.max(4, v)}%` })) : null; };
const linkSure = (score) => score == null ? pill('Family estimate', '') : score >= 70 ? pill('Very sure', 'ok') : score >= 50 ? pill('Fairly sure', '') : pill('Not so sure', 'warn');
const linkSureK = (score) => score == null ? 'Family' : score >= 70 ? 'High' : score >= 50 ? 'Medium' : 'Low';
const linkSays = (c) => c < 0 ? `sells ${fmt.n(Math.abs(c) * 10, 1)}% less` : `sells ${fmt.n(c * 10, 1)}% more`;
/* knock-on of a price change d (fraction) on this article's linked articles: units and gross profit there, over the period share f(code) */
function knockOn(s, d, f = () => 1) {
  const rows = crossOf(s.code).out.map(([code, c, se, q, st]) => { const b = BY_CODE.get(code); if (!b || !(b.units > 0 && b.p_net > 0 && b.cost > 0)) return null;
    const u = b.units * f(code), m = (b.p_net - b.cost) / FX, du = (k) => u * (Math.pow(1 + d, k) - 1);
    return { b, c, se, q, st, du: du(c), gp: du(c) * m, lo: Math.min(du(c - se), du(c + se)) * m, hi: Math.max(du(c - se), du(c + se)) * m }; }).filter(Boolean);
  return { rows, gp: d3.sum(rows, (r) => r.gp), lo: d3.sum(rows, (r) => r.lo), hi: d3.sum(rows, (r) => r.hi) };
}
function linkedCard(s, { compact = false } = {}) {
  const box = el('div', { style: compact ? '' : 'display:contents' });
  loadCross().then((j) => {
    if (!j) return;
    const L = crossOf(s.code);
    const nm = (code) => (j.names && j.names[code]) || [code, '', ''];
    const row = (code, c, se, q, st, score, dir) => { const b = BY_CODE.get(code); return { code, b, name: b ? b.name : nm(code)[0], grp: b ? '' : `${nm(code)[1]} › ${nm(code)[2]} · ${code} · not in this studio's article list`, c, se, q, st, score, dir }; };
    const out = L.out.map((x) => row(...x, 'out')), inn = L.in.map((x) => row(...x, 'in'));
    const eff = (c) => `${fmt.pct(c * 10, 1)} units`;
    const tbl = (rows, head) => dataTable({ rows, sort: { k: 'abs', dir: -1 }, unit: 'links', onRow: (r) => r.b && openSku(r.code), cols: [
      { h: head, key: 'name', f: (r) => r.b ? artCell(r.b) : el('div', { class: 'art' }, el('div', { class: 'name' }, r.name), el('div', { class: 'path' }, r.grp)) },
      { h: 'What happens', key: 'c', f: (r) => linkType(r.c) },
      { h: 'Link strength', key: 'abs', sortv: (r) => Math.abs(r.c), f: (r) => el('div', { class: 'sens-cell' }, linkPill(r.c), linkMini(r.c)) },
      { h: '+10% price →', key: 'eff', num: 1, sortv: (r) => r.c, f: (r) => el('b', { class: r.c < 0 ? 'down' : 'up' }, eff(r.c)) },
      { h: 'How sure', key: 'score', sortv: (r) => r.score, f: (r) => linkSure(r.score) },
      { h: 'Cross elasticity', key: 'c2', num: 1, sortv: (r) => r.c, f: (r) => `${r.c.toFixed(3)} ± ${r.se.toFixed(3)}` },
      { h: 'Reliability', key: 'score2', num: 1, sortv: (r) => r.score, f: (r) => scorePill(r.score) }] });
    const note = `Measured between different families (e.g. bread and butter) from weekly store sales, ${fmt.n(j.summary['Directed pairs screened (A price -> B units)'])} pairs of the top ${fmt.n(j.summary['Candidate articles (top revenue, ACTIVE)'])} articles tested. Store and week effects are taken out, so only differences between stores in the same week count. A link is kept only if it passes a 5% false-discovery check, a placebo check (a future price must not explain today's sales), has the same sign in both halves of the period, is smaller than the article's own price effect, and (substitutes) is in the same main group. Complement = both move together (this dearer → the other sells less); substitute = the other picks up the sales. From weekly sales, not till receipts.`;
    const kids = [];
    if (!out.length && !inn.length) kids.push(el('p', { class: 'note' }, `No proven link with an article from another family. Only the top ${fmt.n(j.summary['Candidate articles (top revenue, ACTIVE)'])} articles by revenue are tested.`));
    if (out.length) kids.push(el('div', { class: 'section-t', style: 'margin-top:4px' }, `When ${s.name} changes price (${out.length})`), tbl(out, 'Article affected'));
    if (inn.length) kids.push(el('div', { class: 'section-t', style: 'margin-top:10px' }, `Prices that move ${s.name} (${inn.length})`), tbl(inn, 'Article whose price moves'));
    kids.push(el('p', { class: 'note' }, note));
    box.append(compact ? el('div', {}, el('div', { class: 'section-t' }, 'Linked articles, other families'), ...kids) : card('Linked articles, other families', 'Cross-price elasticity with articles from different families: how a price change here moves their sales, and the other way round', ...kids));
  });
  return box;
}

// ---------------------------------------------------------------- drawer
/* like articles: same sub group and short description; priced together (same % change), they react to each other's price */
function likeArticles(s) {
  const sib = SKUS.filter((x) => x.fam === s.fam).sort((a, b) => b.rev - a.rev);
  const box = el('div', {}, el('div', { class: 'section-t' }, `Like articles (${sib.length}): priced together`));
  box.append(el('p', { class: 'note' }, `Same sub group and short description. They share their price sensitivity and move by the same %; when the others get dearer this article sells more (cross-price elasticity ${(s.cross || 0).toFixed(2)}: +1% on the others ≈ ${fmt.pct(s.cross || 0, 2)} units here). An article held by a rule, or lifted to the Sakidila +5% floor, can differ.`));
  box.append(el('dl', { class: 'kv' }, sib.flatMap((x) => [el('dt', {}, x.code === s.code ? el('b', {}, x.name) : x.name),
    el('dd', {}, `${fmt.kz(x.price)} → `, x.chg ? el('b', {}, fmt.kz(x.new_price)) : 'hold', ' ', x.chg ? chgPill(x.chg) : null)])));
  return box;
}
/* why this price: our price against Sakidila (wholesale) and the competitors, in our selling unit */
function whyPrice(s) {
  const box = el('div', {}, el('div', { class: 'section-t' }, 'Why this price: Sakidila and competitors'));
  const rec = s.chg ? s.new_price : s.price, rows = el('dl', { class: 'kv' }), notes = el('div', { style: 'display:grid;gap:8px;margin-top:8px' });
  box.append(rows, notes);
  const line = (k, v, cls) => rows.append(el('dt', {}, k), el('dd', { class: cls || '' }, v));
  line('Fresmart today → recommended', `${fmt.kz(s.price)} → ${fmt.kz(rec)}`);
  const kvBox = el('div', {}); box.append(kvBox);
  kviLoad().then((J) => {   // KVIs priced against competitors (weekly KVI shopping reports), in our selling pack
    const k = J && J.items.find((x) => x.Code === s.code);
    if (!k || !k.Index_now || !s.price) return;
    const med = s.price * 100 / k.Index_now, low = k.Comp_Min_Kz && k.Shelf_Price_Kz ? s.price * k.Comp_Min_Kz / k.Shelf_Price_Kz : null, idx = rec / med * 100;
    kvBox.append(el('div', { class: 'section-t', style: 'margin-top:12px' }, `KVI competitor survey (${J.latest_survey})`),
      el('dl', { class: 'kv' }, el('dt', {}, 'Competitor median'), el('dd', {}, fmt.kz(med)), low ? el('dt', {}, 'Cheapest competitor') : null, low ? el('dd', {}, fmt.kz(low)) : null,
        el('dt', {}, 'Price index today → recommended'), el('dd', {}, `${fmt.n(k.Index_now, 1)} → `, el('b', { class: kviTone(idx) }, fmt.n(idx, 1)))),
      el('p', { class: 'note' }, `Index = our price / competitor median × 100 (same article, no promotions). KVIs stay at or under the median, rise at most +${fmt.n(J.limits.max_rise_pct)}%. `,
        el('button', { class: 'linkbtn', onclick: () => { KV.code = s.code; kviSave(); closeDrawer(); go('kvi'); } }, 'See its competitor history →')));
  });
  loadCR().then((cr) => {
    const r = cr && cr.by.get(s.code);
    const vs = r && r['VNCS\nS.P'], zs = r && r['ZCDC\nS.P'];
    if (vs && zs && s.price) {
      const sak = s.price * vs / zs, floor = sak * 1.05, imp = s.role === 'KVI' && s.imp && s.imp !== 'Local';
      line('Sakidila (wholesale) price', fmt.kz(sak));
      line('Recommended vs Sakidila', fmt.pct((rec / sak - 1) * 100, 1), rec >= floor - 0.5 ? 'up' : 'down');
      notes.append(el('p', { class: 'note' }, imp ? (rec >= floor - 0.5 ? `Imported KVI: the price must be at least Sakidila + 5%; the recommendation respects it.` : `Imported KVI below Sakidila + 5%: check this price.`)
        : `Sakidila + 5% is applied to imported KVIs; for this article it is shown for information.` + ` From ${cr.source} (${cr.file_date}), in our selling unit.`));
    } else line('Sakidila (wholesale) price', 'not in the import cost report');
    if (COMP) {
      const cs = compNames().map((n) => [n, compLatest(s.code, n)]).filter(([, c]) => c).sort((a, b) => a[1].price - b[1].price);
      if (cs.length) {
        const low = cs[0][1].price;
        line('Lowest competitor', `${fmt.kz(low)} (${cs[0][0]})`);
        line('Recommended vs lowest competitor', fmt.pct((rec / low - 1) * 100, 1), rec > low ? 'down' : 'up');
        notes.append(el('div', { class: 'kpis' }, cs.map(([n, c]) => kpi(n, fmt.kz(c.price), `${fmt.pct((rec / c.price - 1) * 100, 1)} our recommended vs them${c.note ? ' · ' + c.note : ''}`, c.price < rec ? 'down' : ''))),
          el('p', { class: 'note' }, `Competitor prices: ${COMP.file}, benchmark of ${COMP.at}. Red = the competitor is cheaper than our recommended price.`));
      }
    }
  });
  return box;
}
function openSku(code) {
  const s = BY_CODE.get(code); if (!s) return;
  $('#dr-code').replaceChildren(pathEl(s, s.code));
  $('#dr-name').textContent = s.name;
  $('#dr-tags').replaceChildren(...[chgPill(s.chg), pill(s.wave, s.wave === 'Hold' ? '' : 'gold'), pill(s.conf + ' confidence', s.conf === 'High' ? 'ok' : s.conf === 'Low' ? 'warn' : ''),
    s.kvi ? pill('Everyday KVI', 'plum') : null, s.shelf ? null : pill('Not on shelf', 'bad'), s.supply_risk ? pill('Supply risk', 'bad') : null].filter(Boolean));
  const body = $('#dr-body'); body.replaceChildren();
  body.append(el('div', {}, el('div', { class: 'section-t' }, 'Shelf price'),
    el('div', { class: 'price-move' }, s.chg ? el('span', { class: 'from' }, fmt.kz(s.price)) : null, el('span', { class: 'to' }, fmt.kz(s.chg ? s.new_price : s.price)), s.chg ? chgPill(s.chg) : null)));
  body.append(el('div', { class: 'reason' }, s.reason || 'No change recommended.'));
  body.append(whyPrice(s));
  if (s.fam) body.append(likeArticles(s));
  body.append(linkedCard(s, { compact: true }));
  body.append(el('dl', { class: 'kv' },
    el('dt', {}, 'Gross-profit gain, 52 weeks'), el('dd', { class: s.gain > 0 ? 'up' : '' }, fmt.usdSigned(s.gain)),
    el('dt', {}, 'Cautious case'), el('dd', {}, fmt.usdSigned(s.gain_c)),
    el('dt', {}, 'Units change'), el('dd', {}, fmt.pct(s.units_chg)),
    el('dt', {}, 'Margin after IVA, now → new'), el('dd', {}, `${fmt.pct(s.m_now, 1, false)} → ${fmt.pct(s.m_new, 1, false)}`),
    el('dt', {}, 'Gross profit now, 52 weeks'), el('dd', {}, fmt.usd(s.gp_now)),
    el('dt', {}, 'Revenue, last 52 weeks'), el('dd', {}, fmt.usd(s.rev)),
    el('dt', {}, 'Price sensitivity (rise / cut)'), el('dd', {}, s.e_rise != null ? `${s.e_rise.toFixed(2)} / ${s.e_cut.toFixed(2)}` : 'not measured'),
    el('dt', {}, 'Tested price range'), el('dd', {}, s.down != null ? `−${(s.down * 100).toFixed(0)}% to +${(s.up * 100).toFixed(0)}%` : '–'),
    el('dt', {}, 'Stock-out weeks, last 13'), el('dd', {}, s.stockout != null ? fmt.pct(s.stockout, 1, false) : '–'),
    el('dt', {}, 'Stores priced'), el('dd', {}, fmt.n(s.stores))));
  const f = FLAGS[s.code];
  if (f) body.append(el('div', {}, el('div', { class: 'section-t' }, 'Rule checks to look at'), el('div', { class: 'chips' }, f.map(([r, v]) => pill(r, v === 'FAIL' ? 'bad' : 'warn')))));
  if (simulate(s, 0)) {
    const box = el('div', { class: 'chart' }); body.append(el('div', {}, el('div', { class: 'section-t' }, 'Gross-profit gain by price change'), box,
      el('button', { class: 'btn', style: 'margin-top:10px', onclick: () => { closeDrawer(); SIM.code = s.code; SIM.d = Math.round(s.chg); go('simulator'); } }, 'Open in simulator →')));
    requestAnimationFrame(() => curveChart(box, s, Math.round(s.chg), 200));
  }
  if (s.chg) {
    const box = el('div', { class: 'chart' }); body.append(el('div', {}, el('div', { class: 'section-t' }, 'Weekly units, now vs new price'), box));
    loadWeeklySku().then(() => { const w = WSKU.skus[s.code]; if (!w) { box.append(el('p', { class: 'note' }, 'No weekly forecast for this article.')); return; }
      const dates = WSKU.weeks.slice(0, w.now.length).map((d) => new Date(d));
      lineChart(box, { dates, h: 200, series: [{ name: 'Today’s price', values: w.now, color: 'var(--plum-200)', width: 2 }, { name: 'New price', values: w.new, color: 'var(--plum)', width: 2.2 }],
        band: { lo: w.low, hi: w.high, color: 'var(--plum-50)', name: 'Cautious – optimistic' } }); });
  }
  $('#drawer').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false'); $('#scrim').hidden = false;
}
function closeDrawer() { $('#drawer').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); $('#scrim').hidden = true; }
$('#dr-close').addEventListener('click', closeDrawer); $('#scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); $('#gresults').hidden = true; }
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#gsearch').focus(); } });

function loadWeeklySku() { return WSKU ? Promise.resolve() : getJSON('data/weekly_sku.json').then((j) => { WSKU = j; }); }

/* gain curve for one SKU, −15%..+15% */
function curveChart(box, s, mark, h = 260, f = 1) {
  box.replaceChildren();
  const pts = d3.range(-15, 16).map((d) => simScaled(s, d / 100, f)).filter(Boolean);
  const { w } = measure(box, h); const m = { t: 14, r: 14, b: 30, l: 58 };
  const x = d3.scaleLinear().domain([-15, 15]).range([m.l, w - m.r]);
  const ext = d3.extent(pts.flatMap((p) => [p.gainS, p.gainO, p.gain]).concat([0]));
  const y = d3.scaleLinear().domain(ext).nice().range([h - m.b, m.t]);
  const svg = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'Gross-profit gain by price change');
  const lo = Math.max(-15, -(s.down || .05) * 100), hi = Math.min(15, (s.up || .05) * 100);
  svg.append('rect').attr('x', x(lo)).attr('width', x(hi) - x(lo)).attr('y', m.t).attr('height', h - m.t - m.b).attr('fill', 'var(--plum-50)');
  svg.append('g').attr('class', 'gridl').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(w - m.l - m.r)).tickFormat(''));
  svg.append('g').attr('class', 'ax').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((v) => fmt.usd(v, 1)).tickSize(0)).call((g) => g.select('.domain').remove()).selectAll('text').attr('dx', -6);
  svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(7).tickFormat((v) => v === 0 ? 'Current price' : (v > 0 ? '+' : '') + v + '%').tickSizeOuter(0));
  svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--plum-200)');
  svg.append('path').datum(pts).attr('fill', 'var(--gold-100)').attr('opacity', .9).attr('d', d3.area().x((p) => x(p.d * 100)).y0((p) => y(p.gainS)).y1((p) => y(p.gainO)));
  svg.append('path').datum(pts).attr('fill', 'none').attr('stroke', 'var(--plum)').attr('stroke-width', 2.4).attr('d', d3.line().x((p) => x(p.d * 100)).y((p) => y(p.gain)));
  const rec = simScaled(s, Math.round(s.chg) / 100, f);
  if (rec && s.chg) svg.append('circle').attr('cx', x(Math.round(s.chg))).attr('cy', y(rec.gain)).attr('r', 6).attr('fill', 'var(--gold-400)').attr('stroke', '#fff').attr('stroke-width', 2);
  if (mark != null) { const p = simScaled(s, mark / 100, f); svg.append('line').attr('x1', x(mark)).attr('x2', x(mark)).attr('y1', m.t).attr('y2', h - m.b).attr('stroke', 'var(--plum)').attr('stroke-dasharray', '3 3');
    if (p) svg.append('circle').attr('cx', x(mark)).attr('cy', y(p.gain)).attr('r', 5).attr('fill', 'var(--plum)').attr('stroke', '#fff').attr('stroke-width', 2); }
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).attr('fill', 'transparent')
    .on('mousemove', (ev) => { const d = Math.round(x.invert(d3.pointer(ev)[0])); const p = simScaled(s, d / 100, f); if (p) showTip(ev, d ? `Price ${fmt.pct(d, 0)}` : 'Current price', [['Gain, likely', fmt.usdSigned(p.gain)], ['Cautious – optimistic', `${fmt.usdSigned(p.gainS)} – ${fmt.usdSigned(p.gainO)}`], ['Units', fmt.pct(p.unitsPct)]]); })
    .on('mouseleave', hideTip);
}

// ---------------------------------------------------------------- pages
const V = {};
const head = (eyebrow, title, sub, ...actions) => el('div', { class: 'page-head' }, el('div', {}, el('div', { class: 'eyebrow' }, eyebrow), el('h1', { class: 'page-title' }, title), el('p', { class: 'page-sub' }, sub)), actions.length ? el('div', { class: 'head-actions' }, actions) : null);
const card = (title, sub, ...kids) => el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, title), sub ? el('p', { class: 'sub' }, sub) : null)), kids);
const kpi = (k, v, s, tone) => el('div', { class: 'kpi' }, el('div', { class: 'k' }, k), el('div', { class: 'v' + (tone ? ' ' + tone : '') }, v), el('div', { class: 's' }, s));
const later = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

V.overview = () => {
  const p = M.plan; const rng = [p.cautious, p.gain, p.optimistic]; const lo = p.cautious * .9, hi = p.optimistic * 1.04, pos = (v) => (v - lo) / (hi - lo) * 100;
  const hero = el('section', { class: 'hero' },
    el('div', {}, el('div', { class: 'eyebrow' }, 'Planned gross-profit gain · next 52 weeks'),
      el('div', { class: 'hero-value' }, fmt.usd(p.gain), el('small', {}, `+${(p.gain / p.gp_now * 100).toFixed(1)}% on today`)),
      el('p', { class: 'hero-text' }, el('b', {}, fmt.n(p.rises)), ' price rises across ', el('b', {}, fmt.n(p.on_shelf)), ' articles on the shelf, a basket rise of ', el('b', {}, fmt.pct(p.basket, 2)),
        ` (${p.basket_months.toFixed(1)} months of inflation), and units down `, el('b', {}, fmt.pct(p.units_pct)), '. All business rules pass.'),
      el('div', { class: 'range' }, el('div', { class: 'range-bar' }, el('i', { style: `left:${pos(rng[0])}%;right:${100 - pos(rng[2])}%` }), el('em', { style: `left:${pos(rng[1])}%` })),
        el('div', { class: 'range-labels' }, el('span', {}, 'Cautious ', el('b', {}, fmt.usd(rng[0]))), el('span', {}, 'Likely ', el('b', {}, fmt.usd(rng[1]))), el('span', {}, 'Optimistic ', el('b', {}, fmt.usd(rng[2])))))),
    el('div', { class: 'hero-stats' },
      el('div', { class: 'hstat' }, el('div', { class: 'k' }, 'Gross profit today'), el('div', { class: 'v' }, fmt.usd(p.gp_now)), el('div', { class: 's' }, 'priced articles, after IVA')),
      el('div', { class: 'hstat' }, el('div', { class: 'k' }, 'Revenue'), el('div', { class: 'v' }, fmt.pct(p.rev_pct)), el('div', { class: 's' }, 'units ' + fmt.pct(p.units_pct))),
      el('div', { class: 'hstat' }, el('div', { class: 'k' }, 'Typical rise'), el('div', { class: 'v' }, fmt.pct(p.median_rise)), el('div', { class: 's' }, 'largest ' + fmt.pct(p.max_rise))),
      el('div', { class: 'hstat' }, el('div', { class: 'k' }, 'Model checks'), el('div', { class: 'v' }, `${M.checks.filter((c) => c.Result === 'PASS').length}/${M.checks.length}`), el('div', { class: 's' }, 'automated checks pass'))));
  const wv = ['Wave 1', 'Review then Wave 1', 'Test'].map((w) => M.waves.find((x) => x.Wave === w)).filter(Boolean);
  const held = M.waves.filter((x) => x.Wave === 'Hold');
  const waves = el('div', { class: 'waves' }, wv.map((w) => el('div', { class: 'wave', style: `--wave:${WAVE_COLOR[w.Wave]}` }, el('div', { class: 'wn' }, w.Wave), el('div', { class: 'wv' }, fmt.usd(w.GP_gain_52w)),
    el('div', { class: 'ws' }, `${fmt.n(w.SKUs)} articles · average ${fmt.pct(w.Avg_change)}`))),
    el('div', { class: 'wave', style: '--wave:var(--plum-200)' }, el('div', { class: 'wn' }, 'Hold'), el('div', { class: 'wv' }, fmt.n(d3.sum(held, (h) => h.SKUs))), el('div', { class: 'ws' }, 'articles unchanged')));
  const weeklyBox = el('div', { class: 'chart' });
  const groups = M.by_group.filter((g) => g.GP_gain_52w > 0).slice(0, 10);
  const top = SKUS.filter((s) => s.gain > 0 && s.chg).sort((a, b) => b.gain - a.gain).slice(0, 10);
  later(() => { const ds = WEEKLY.weeks.map((d) => new Date(d)); const c = WEEKLY.chain;
    lineChart(weeklyBox, { dates: ds, zero: true, yfmt: (v) => fmt.usd(v, 0), series: [{ name: 'Weekly gain, likely', values: c.map((r) => r.GP_new_L_KZ - r.GP_now_KZ), color: 'var(--plum)', width: 2.4 }],
      band: { lo: c.map((r) => r.GP_new_S_KZ - r.GP_now_KZ), hi: c.map((r) => r.GP_new_O_KZ - r.GP_now_KZ), color: 'var(--gold-100)', name: 'Cautious – optimistic' } }); });
  return [head('Fresmart price plan', 'Overview', 'New shelf prices for every active article, after IVA, with the gain, the risk range and the rollout.'), hero,
    el('div', { class: 'split' }, card('Weekly gross-profit gain', 'The likely gain each week, with the cautious to optimistic range', weeklyBox),
      card('Where the gain comes from', 'Top product groups, 52-week gain', barList(groups.map((g) => ({ label: g.MainGroup, value: g.GP_gain_52w, text: fmt.usd(g.GP_gain_52w), title: `${g.Raise} rises, average ${fmt.pct(g.Avg_change)}` }))))),
    card('Rollout waves', 'Wave 1 goes first; review-then-Wave-1 articles need a pricing check; Test articles run in the store test first', waves),
    card('Biggest single gains', 'Click an article for its detail', dataTable({ rows: top, onRow: (r) => openSku(r.code), cols: [
      { h: 'Article', f: artCell },
      { h: 'Now', num: 1, f: (r) => fmt.kz(r.price) }, { h: 'New', num: 1, f: (r) => fmt.kz(r.new_price) }, { h: 'Change', num: 1, f: (r) => chgPill(r.chg) },
      { h: 'Units', num: 1, f: (r) => fmt.pct(r.units_chg) }, { h: 'Gain', num: 1, f: (r) => el('b', {}, fmt.usdSigned(r.gain)) }, { h: 'Wave', f: (r) => r.wave }] }))];
};

// ---------------------------------------------------------------- article hierarchy: Main group › Sub group › Short description › article
const pathEl = (s, extra) => el('div', { class: 'path' }, el('span', {}, s.group), el('span', {}, s.sub), el('span', {}, s.sd), extra ? el('span', {}, extra) : null);
const ROLE_TONE = { KVI: 'plum', 'Fast mover': 'gold', 'Medium mover': '' };
const artCell = (s) => el('div', { class: 'art' }, el('div', { class: 'name' }, s.name, s.role ? el('span', { class: 'pill ' + ROLE_TONE[s.role], style: 'margin-left:8px' }, s.role) : null), pathEl(s, s.code));
const artCellRaw = (code, name) => { const s = BY_CODE.get(String(code)); return s ? artCell(s) : el('div', { class: 'art' }, el('div', { class: 'name' }, name), el('div', { class: 'path' }, String(code))); };
const bandOf = (e) => e == null ? 'Not measured' : e <= -2 ? 'Highly elastic' : e <= -1 ? 'Elastic' : e <= -0.5 ? 'Moderate' : 'Inelastic';
const BAND_TONE = { 'Highly elastic': 'bad', Elastic: 'warn', Moderate: 'plum', Inelastic: 'ok', 'Not measured': '' };
/* price sensitivity score 0-100, for everyone: from the units lost on a 10% price rise (rise elasticity) */
const SENS = [[80, 'Very sensitive', 's5', 'shoppers drop it fast: a price rise costs a lot of sales'], [60, 'Sensitive', 's4', 'a price rise costs clearly fewer sales'],
  [40, 'Moderate', 's3', 'a price rise costs some sales'], [20, 'Low sensitivity', 's2', 'a price rise costs few sales'], [0, 'Not sensitive', 's1', 'shoppers keep buying: sales barely move']];
const sensLoss = (s) => { const e = s.e_rise ?? s.e; return e == null ? null : (1 - Math.pow(1.1, e)) * 100; };   // % units lost on +10% price
const sensScaleF = d3.scaleLinear().domain([0, 2, 5, 10, 15, 30]).range([0, 20, 40, 60, 80, 100]).clamp(true);
const sensScore = (s) => { const l = sensLoss(s); return l == null ? null : Math.round(sensScaleF(Math.max(0, l))); };
const sensBand = (v) => v == null ? null : SENS.find(([lo]) => v >= lo);
const sensPill = (s) => { const v = sensScore(s), b = sensBand(v); return b ? el('span', { class: 'sens-pill ' + b[2], title: 'Price sensitivity score 0-100' }, el('b', {}, v), b[1]) : el('span', { class: 'muted' }, 'Not measured'); };
const sensBar = (s) => { const v = sensScore(s), b = sensBand(v); return b ? el('span', { class: 'sens-mini ' + b[2] }, el('i', { style: `width:${Math.max(4, v)}%` })) : null; };
const sensMeaning = (s) => { const l = sensLoss(s); return l == null ? 'not measured' : `+10% price → about ${fmt.n(Math.max(0, l), l < 10 ? 1 : 0)}% fewer units`; };
const sureLabel = (c) => c === 'High' ? pill('Very sure', 'ok') : c === 'Low' ? pill('Not so sure', 'warn') : c ? pill('Fairly sure', '') : '–';
function sensMeter(s) {   // big score with a 5-zone meter and plain-language meaning
  const v = sensScore(s), b = sensBand(v);
  if (!b) return el('div', { class: 'sens-card' }, el('p', { class: 'note' }, 'No price sensitivity score: too little sales history or price change to measure it.'));
  return el('div', { class: 'sens-card' },
    el('div', { class: 'sens-top' }, el('div', { class: 'sens-big ' + b[2] }, el('span', {}, v), el('small', {}, '/100')),
      el('div', { class: 'sens-txt' }, el('div', { class: 'sens-k' }, 'Price sensitivity score'), el('div', { class: 'sens-l ' + b[2] }, b[1]), el('div', { class: 'sens-m' }, `${sensMeaning(s)}: ${b[3]}.`))),
    el('div', { class: 'sens-meter' }, ...SENS.slice().reverse().map(([lo, lab, k]) => el('div', { class: 'sens-z ' + k + (b[2] === k ? ' on' : '') }, el('span', {}, lab))), el('em', { style: `left:${v}%` })),
    el('div', { class: 'sens-scale' }, el('span', {}, '0 · sales barely move'), el('span', {}, '100 · sales drop fast')));
}
const uniq = (a) => [...new Set(a)].filter((x) => x != null).sort();
const store = { get(k, d) { try { const v = localStorage.getItem('fps-' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('fps-' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } } };

/* selection shared by Today's price and Price elasticity, so the article carries over */
const SEL = store.get('sel', { group: '', sub: '', sd: '', code: '' });
const inSel = (s, st = SEL) => (!st.group || s.group === st.group) && (!st.sub || s.sub === st.sub) && (!st.sd || s.sd === st.sd);
/* searchable dropdown: click to see the whole list, or type to narrow it (any part of the name or code); Enter or click picks */
function combo({ opts, value, all, onPick, label, empty }) {
  const items = [['', all], ...opts.map((o) => (Array.isArray(o) ? [String(o[0]), String(o[1])] : [String(o), String(o)]))];
  const cur = () => (items.find(([v]) => v === String(value ?? '')) || items[0])[1];
  const inp = el('input', { class: 'sel combo-in', type: 'text', value: cur(), autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-label': label || all });
  const list = el('div', { class: 'combo-list', role: 'listbox', hidden: true });
  const wrap = el('div', { class: 'combo' + (value ? ' on' : '') }, inp, list);
  let shown = [], act = 0, open = false;
  const MAX = 400;
  function draw(q) {
    const words = (q || '').toLowerCase().split(/\s+/).filter(Boolean);
    shown = words.length ? items.filter(([v, txt]) => { const h = (txt + ' ' + v).toLowerCase(); return words.every((w) => h.includes(w)); }) : items;
    act = Math.max(0, Math.min(act, shown.length - 1));
    list.replaceChildren(el('div', { class: 'combo-head' }, items.length < 2 && empty ? empty : words.length ? `${fmt.n(shown.length)} match${shown.length === 1 ? '' : 'es'}` : `${fmt.n(items.length - 1)} to choose from · type to search`),
      ...(shown.length ? shown.slice(0, MAX).map(([v, txt], i) => el('div', { class: 'combo-opt' + (i === act ? ' act' : '') + (v === String(value ?? '') ? ' cur' : '') + (v === '' ? ' all' : ''), role: 'option', 'aria-selected': String(v === String(value ?? '')),
      onmousedown: (e) => { e.preventDefault(); pick(v); } }, el('span', { class: 'combo-t' }, txt), el('span', { class: 'combo-check', 'aria-hidden': 'true' }))) : [el('div', { class: 'combo-none' }, 'No match')]),
      ...(shown.length > MAX ? [el('div', { class: 'combo-none' }, `${fmt.n(shown.length - MAX)} more: type to narrow`)] : []));
  }
  function show() { if (open) return; open = true; list.hidden = false; inp.setAttribute('aria-expanded', 'true'); act = Math.max(0, items.findIndex(([v]) => v === String(value ?? ''))); draw(''); inp.select();
    const a = list.querySelector('.act'); if (a) a.scrollIntoView({ block: 'nearest' }); }
  function hide() { open = false; list.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.value = cur(); }
  function pick(v) { hide(); if (v !== String(value ?? '')) { value = v; inp.value = cur(); onPick(v); } }
  inp.addEventListener('focus', show); inp.addEventListener('click', show); inp.addEventListener('blur', hide);
  inp.addEventListener('input', () => { if (!open) show(); act = 0; draw(inp.value); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) show(); act = Math.max(0, Math.min(Math.min(shown.length, MAX) - 1, act + (e.key === 'ArrowDown' ? 1 : -1)));
      list.querySelectorAll('.combo-opt').forEach((o, i) => o.classList.toggle('act', i === act)); const a = list.querySelector('.act'); if (a) a.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && shown[act]) pick(shown[act][0]); }
    else if (e.key === 'Escape') { hide(); inp.blur(); }
  });
  return wrap;
}
function hierFilter(st, onChange, { article = false, pool = SKUS } = {}) {
  const sel = (label, key, opts, all) => el('label', {}, label, combo({ opts, value: st[key], all, label, onPick: (v) => { st[key] = v;
      const order = ['group', 'sub', 'sd', 'code']; order.slice(order.indexOf(key) + 1).forEach((k) => { st[k] = ''; }); store.set('sel', SEL); onChange(); } }));
  const g = pool, gs = uniq(g.map((s) => s.group));
  const subs = uniq(g.filter((s) => !st.group || s.group === st.group).map((s) => s.sub));
  const sds = uniq(g.filter((s) => (!st.group || s.group === st.group) && (!st.sub || s.sub === st.sub)).map((s) => s.sd));
  const kids = [sel('Main group', 'group', gs, 'All main groups'), sel('Sub group', 'sub', subs, 'All sub groups'), sel('Short description', 'sd', sds, 'All short descriptions')];
  if (article) {
    const arts = g.filter((s) => inSel(s, st)).sort((a, b) => b.rev - a.rev).slice(0, 600);
    kids.push(sel('Article', 'code', arts.map((s) => [s.code, `${s.name} (${s.code})`]), `All articles (${fmt.n(g.filter((s) => inSel(s, st)).length)})`));
  }
  return el('div', { class: 'hier' }, kids);
}

const HIST = {};
function loadHist(group) {
  const f = M.history_files[group]; if (!f) return Promise.resolve(null);
  return HIST[f] ? Promise.resolve(HIST[f]) : getJSON('data/history/' + f).then((j) => { HIST[f] = j; return j; });
}

/* store-wise selling prices (scripts/build_store_prices.py): STO.stores = [code, name, class, channel]; per MainGroup file:
   code -> [[store index, price with IVA, since, units 52 wk, sales 52 wk US$]] */
let STO = null; const STO_G = {};
function loadStores() { return STO ? Promise.resolve(STO) : getJSON('data/stores.json').then((j) => { STO = j; return j; }).catch(() => { STO = { stores: [], files: {} }; return STO; }); }
function loadStoreGroups(groups) {
  return loadStores().then((j) => Promise.all(uniq(groups).map((g) => { const f = j.files[g]; if (!f) return null;
    return STO_G[f] ? STO_G[f] : getJSON('data/stores/' + f).then((d) => { STO_G[f] = d; return d; }).catch(() => { STO_G[f] = {}; return {}; }); })).then(() => j));
}
const storeRows = (s) => { const f = STO && STO.files[s.group]; return (f && STO_G[f] && STO_G[f][s.code]) || []; };
const storeRow = (s, code) => { const i = STO ? STO.stores.findIndex((x) => x[0] === code) : -1; return i < 0 ? null : storeRows(s).find((r) => r[0] === i) || null; };
const storeLabel = (x) => `${x[0]} – ${x[1]}${x[2] ? ' · class ' + x[2] : ''}`;
function storePick(onChange) {
  const box = el('label', {}, 'Store');
  loadStores().then((j) => {
    if (SEL.store && !j.stores.some((x) => x[0] === SEL.store)) SEL.store = '';
    box.append(combo({ opts: j.stores.slice().sort((a, b) => a[1].localeCompare(b[1])).map((x) => [x[0], storeLabel(x)]), value: SEL.store, all: `All stores (chain price) · ${fmt.n(j.stores.length)}`, label: 'Store',
      onPick: (v) => { SEL.store = v; store.set('sel', SEL); onChange(); } }));
  });
  return box;
}
const gapPill = (store, chain) => { if (store == null || !chain) return '–'; const g = (store / chain - 1) * 100;
  return Math.abs(g) < 0.05 ? el('span', { class: 'pill' }, 'same') : el('span', { class: 'pill ' + (g > 0 ? 'warn' : 'ok') }, (g > 0 ? '+' : '') + fmt.n(g, 1) + '%'); };

const articleHead = (s, ...tags) => el('div', { class: 'art-head' }, pathEl(s, s.code), el('h2', {}, s.name), el('div', { class: 'chips' }, tags.filter(Boolean)));

// ---------------------------------------------------------------- 2. Today's price
V.today = () => {
  const box = el('div', { style: 'display:grid;gap:18px' });
  const filter = el('section', { class: 'card' });
  function draw() {
    const hf = hierFilter(SEL, draw, { article: true }); hf.append(storePick(draw));
    filter.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Choose articles'), el('p', { class: 'sub' }, 'Main group, then sub group, then short description, then the article; pick a store to see its own selling price'))),
      hf);
    /* an article left over from another set or selection is cleared, so the page never shows an article outside the list */
    if (SEL.code && !SKUS.some((x) => x.code === SEL.code && inSel(x))) { SEL.code = ''; store.set('sel', SEL); }
    box.replaceChildren(SEL.code ? todayArticle(BY_CODE.get(SEL.code)) : todaySelection());
  }
  draw();
  return [head('Step 1', 'Today’s price', 'Where each article stands today: shelf price, cost, margin after IVA, sales and its price history.'), filter, box];
};
/* import cost report (scripts/import_cost_report.py): ZCDC = Fresmart, VNCS = Sakidila wholesale; columns keep the report's own names */
let CR;
function loadCR() { return CR !== undefined ? Promise.resolve(CR) : getJSON('data/cost_report.json').then((j) => { j.by = new Map(j.rows.map((r) => [String(r[0]), Object.fromEntries(j.columns.map((c, i) => [c, r[i]]))])); CR = j; return j; }).catch(() => { CR = null; return null; }); }
const crName = (c) => c.replace(/\s*\n\s*/g, '\n').trim();
/* grouped tables: give every cell its block's colour (xc-<k>) and a divider before each block (xc-start) */
function xrTint(table) {
  const g = table.querySelector('tr.xr-groups'); if (!g) return table;
  const map = []; [...g.children].forEach((th) => { const k = (th.className.match(/xr-g(\d)/) || [])[1] || '0'; const n = +th.colSpan || 1;
    for (let i = 0; i < n; i++) map.push([k, i === 0 && map.length > 0]); });
  table.querySelectorAll('tr:not(.xr-groups)').forEach((tr) => [...tr.children].forEach((c, i) => { const m = map[i]; if (!m) return; c.classList.add('xc-' + m[0]); if (m[1]) c.classList.add('xc-start'); }));
  g.querySelectorAll('th').forEach((th, i) => { if (i > 0) th.classList.add('xc-start'); });
  return table;
}
/* text values in the cost report shown as small status labels */
function crCell(c, v) {
  const t = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (t && /REMARK/.test(c)) return pill(v.trim(), /NO STOCK/.test(t) ? 'bad' : /STOCK IN/.test(t) ? 'ok' : '');
  if (t && /ACTION/.test(c)) return pill(v.trim(), /NO ACTION/.test(t) ? '' : /NEED/.test(t) ? 'warn' : 'plum');
  const out = crVal(c, v);
  return typeof v === 'number' && v < 0 ? el('span', { class: 'down' }, out) : out;
}
function crVal(c, v) {
  if (v == null || v === '') return '–';
  if (CR.pct.includes(c)) return typeof v === 'number' ? fmt.pct(v * 100, 1, false) : v;
  if (typeof v !== 'number') return String(v).trim();
  return /STK|ON_WAY/.test(c) ? fmt.n(v, Math.abs(v) < 100 && v % 1 ? 1 : 0) : fmt.n(v, 0);
}
/* which blocks the cost report shows: Fresmart always; Sakidila (with the comparison) and competitors on request */
const CRV = store.get('crview', { sak: false, comp: false, pick: [] });
/* competitor prices uploaded by the user (CSV or Excel), kept in this browser: { file, at, rows: [{ code, comp, price, date }] } */
let COMP = store.get('comp', null);   // competitor prices come only from an upload on the Competitor prices page (kept in this browser)
const compNames = () => !COMP ? [] : COMP.stores && COMP.stores.length ? COMP.stores.filter((n) => COMP.rows.some((r) => r.comp === n)) : [...new Set(COMP.rows.map((r) => r.comp))].sort();
function compLatest(code, name) {   // the newest price of one competitor for one article
  const rs = COMP ? COMP.rows.filter((r) => r.code === code && r.comp === name) : [];
  return rs.sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')))[0];
}
function crTable(rows) {
  const art = CR.table.slice(0, 5), shown = (CRV.pick.length ? CRV.pick : compNames()).filter((n) => compNames().includes(n));
  const blocks = [['Article', art, 0], ['Fresmart (ZCDC)', CR.fresmart, 1]];
  if (CRV.sak) blocks.push(['Sakidila (VNCS)', CR.sakidila, 2], ['Comparison and action', CR.compare, 3]);
  const comp = [];   // competitor prices have their own page (Competitor prices)
  const cols = blocks.flatMap(([, cs]) => cs.map((h) => ({ h, name: crName(h), get: (r) => r[h], fmt: (r) => crCell(h, r[h]) })));
  const zsp = (r) => r['ZCDC\nS.P'];
  comp.forEach((n) => cols.push(
    { h: n + ' price', name: `${n}\nprice`, comp: 1, get: (r) => compLatest(String(r['Article Code']), n)?.price,
      fmt: (r) => { const c = compLatest(String(r['Article Code']), n); return c ? fmt.n(c.price, 0) : '–'; } },
    { h: n + ' vs', name: `${n}\nvs ZCDC S.P`, comp: 1, get: (r) => { const c = compLatest(String(r['Article Code']), n); return c && zsp(r) ? (c.price / zsp(r) - 1) * 100 : null; },
      fmt: (r) => { const c = compLatest(String(r['Article Code']), n); const z = zsp(r); return c && z ? el('span', { class: c.price < z ? 'down' : 'up' }, fmt.pct((c.price / z - 1) * 100, 1)) : '–'; } }));
  if (comp.length) blocks.push([`Competitors (${comp.length})`, comp.flatMap((n) => [n, n]), 4]);
  const num = (c) => CR.pct.includes(c.h) || c.comp || rows.some((r) => typeof c.get(r) === 'number');
  const thead = el('thead', {}, el('tr', { class: 'xr-groups' }, blocks.map(([g, cs, k]) => el('th', { colspan: cs.length, class: 'xr-g' + k }, g))),
    el('tr', {}, cols.map((c, i) => el('th', { class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (num(c) ? 'num' : '') }, c.name))));
  const tbody = el('tbody', {}, rows.map((r) => el('tr', { onclick: () => { SEL.code = String(r['Article Code']); store.set('sel', SEL); render(); } },
    cols.map((c, i) => { const v = c.get(r); return el('td', { title: typeof v === 'string' ? v.trim() : null, class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (num(c) ? 'num' : '') }, c.fmt(r)); }))));
  return el('div', { class: 'xr-wrap' }, xrTint(el('table', { class: 'xr' }, thead, tbody)));
}
/* competitor file: long (Article Code, Competitor, Price[, Date]) or wide (Article Code + one price column per competitor) */
function parseComp(table) {
  const head = table[0].map((h) => String(h ?? '').trim()), low = head.map((h) => h.toLowerCase());
  const ci = low.findIndex((h) => /article|code|sku/.test(h) && !/desc/.test(h));
  if (ci < 0) throw new Error('no Article Code column');
  const ni = low.findIndex((h) => /compet|retailer|chain|store name|shop/.test(h)), pi = low.findIndex((h) => /price|preço|preco/.test(h)), di = low.findIndex((h) => /date|data/.test(h));
  const code = (v) => String(v ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, '');
  const price = (v) => {   // 38.500,00 / 38,500.00 / 38500 / 39.990 (Kz, thousands with a dot)
    if (typeof v === 'number') return v;
    let t = String(v ?? '').replace(/[^\d.,-]/g, '');
    if (t.includes('.') && t.includes(',')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (t.includes(',')) t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return parseFloat(t);
  };
  const out = [];
  if (ni >= 0 && pi >= 0) table.slice(1).forEach((r) => { const c = code(r[ci]), p = price(r[pi]), n = String(r[ni] ?? '').trim(); if (c && n && p > 0) out.push({ code: c, comp: n, price: p, date: di >= 0 ? String(r[di] ?? '').trim() : '' }); });
  else head.forEach((h, j) => { if (j === ci || j === di || /desc|name|group|short|iva|uom|unit/.test(low[j])) return;
    table.slice(1).forEach((r) => { const c = code(r[ci]), p = price(r[j]); if (c && p > 0) out.push({ code: c, comp: h, price: p, date: di >= 0 ? String(r[di] ?? '').trim() : '' }); }); });
  if (!out.length) throw new Error('no prices found');
  return out;
}
function splitCsv(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out;
}
function readTable(file) {   // CSV in the browser; Excel through SheetJS (loaded on first use)
  if (/\.(csv|txt)$/i.test(file.name)) return file.text().then((t) => { const lines = t.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = (lines[0].split(';').length > lines[0].split(',').length) ? ';' : ','; return lines.map((l) => splitCsv(l, sep)); });
  const lib = window.XLSX ? Promise.resolve() : new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    sc.onload = ok; sc.onerror = () => bad(new Error('could not load the Excel reader; save the file as CSV')); document.head.append(sc); });
  return lib.then(() => file.arrayBuffer()).then((b) => { const wb = XLSX.read(b); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }); });
}
/* table tools shared by the cost report and the competitor table: full screen, all rows, a scrollbar above the table */
function xrView(sec) {
  const full = (on) => { sec.classList.toggle('xr-full', on); document.body.classList.toggle('xr-lock', on); btn.textContent = on ? '✕ Exit full screen' : '⛶ Full screen'; };
  const btn = el('button', { class: 'btn primary', onclick: () => full(!sec.classList.contains('xr-full')) }, '⛶ Full screen');
  const allRows = (on) => { sec.classList.toggle('xr-all', on); allBtn.textContent = on ? '↥ Compact table' : '↧ Show all rows'; };
  const allBtn = el('button', { class: 'btn', onclick: () => { CRV.all = !CRV.all; store.set('crview', CRV); allRows(CRV.all); } }, '↧ Show all rows');
  const esc = (e) => { if (e.key === 'Escape' && sec.classList.contains('xr-full')) full(false); if (!sec.isConnected) removeEventListener('keydown', esc); };
  addEventListener('keydown', esc);
  return { btns: el('div', { class: 'xr-view' }, btn, allBtn), apply: () => allRows(!!CRV.all) };
}
function xrTopScroll(tbl) {
  const wrap = tbl.querySelector('.xr-wrap'); if (!wrap) return;
  const inner = el('div', { class: 'xr-top-scroll-in' }), top = el('div', { class: 'xr-top-scroll' }, inner);
  let lock = false;
  const sync = (from, to) => () => { if (lock) { lock = false; return; } lock = true; to.scrollLeft = from.scrollLeft; };
  top.addEventListener('scroll', sync(top, wrap)); wrap.addEventListener('scroll', sync(wrap, top));
  const size = () => { inner.style.width = wrap.scrollWidth + 'px'; top.style.display = wrap.scrollWidth > wrap.clientWidth + 1 ? '' : 'none'; };
  tbl.prepend(top); requestAnimationFrame(size);
  if (window.ResizeObserver) new ResizeObserver(size).observe(wrap);
}
function crCard(s) {
  const box = el('div', {});
  loadCR().then((cr) => {
    if (!cr) { box.append(el('p', { class: 'note' }, 'No import cost report loaded (run scripts/import_cost_report.py).')); return; }
    const r = cr.by.get(s.code);
    if (!r) { box.append(card('Import cost report', `${cr.source}, ${cr.file_date}`, el('p', { class: 'note' }, 'This article is not in the import cost report.'))); return; }
    const block = (title, sub, keys, tone) => card(title, sub, el('div', { class: 'kpis' }, keys.map(([k, label, note]) => kpi(label, crVal(k, r[k]), note || crName(k).replace('\n', ' '), tone && tone(k, r[k])))));
    const stockTone = (k, v) => /REMARK/.test(k) && /NO STOCK/.test(v || '') ? 'down' : '';
    box.append(el('div', { style: 'display:grid;gap:18px' },
      block('Fresmart pricing (ZCDC)', `From ${cr.source}, saved ${cr.file_date}`, [['ZCDC\nC.P', 'Cost price (C.P)'], ['ZCDC\nS.P', 'Selling price (S.P)', `shelf price in Azure ${fmt.kz(s.price)}${s.price_date ? ' on ' + s.price_date : ''}`], ['ZCDC\nGP%', 'GP%'],
        ['ZCDC\nSTK', 'Latest stock'], ['ZNCS\nSTK REMARK', 'Stock remark'], ['FM\nON_WAY', 'Upcoming stock (on the way)']], stockTone),
      !CRV.sak ? null : block('Sakidila pricing (VNCS)', 'Wholesale', [['VNCS\nC.P', 'Cost price (C.P)'], ['VNCS\nS.P', 'Selling price (S.P)'], ['VNCS\nGP%', 'GP%'],
        ['VNCS \nSTK', 'Latest stock'], ['VNCS\nSTK REMARK', 'Stock remark'], ['TT\nON_WAY', 'Upcoming stock (on the way)']], stockTone),
      !CRV.sak ? null : block('Comparison and action', 'As given in the report', cr.compare.map((k) => [k, crName(k).replace('\n', ' ')])),
      card('Article in the report', `${r.Sheet || ''}`, el('div', { class: 'kpis' }, ['CTN Pack', 'Article Type', 'Import/Local', 'HS CODE', 'ACTIVE(Y/N)', 'BRAND', 'IVA', 'Purchase Group', 'Merch-Category'].map((k) => kpi(k, crVal(k, r[k]), ''))))));
  });
  return box;
}
function todaySelection() {
  const rows = SKUS.filter((s) => inSel(s));
  const rev = d3.sum(rows, (s) => s.rev), gp = d3.sum(rows, (s) => s.rev * (s.m_now || 0) / 100);
  const below = rows.filter((s) => s.m_now != null && s.m_now < 0).length;
  const crBox = el('div', { style: 'min-width:0' }), kp = el('div', { class: 'kpis' }), crCount = el('span', { class: 'ptab-n' }, '…');
  let crK = null, tab = store.get('todaytab', 'list');
  loadCR().then((cr) => { if (!cr) { crBox.append(el('section', { class: 'card' }, el('p', { class: 'note' }, 'No import cost report loaded (run scripts/import_cost_report.py).'))); crCount.textContent = '0'; return; }
    const rs = rows.filter((s) => cr.by.has(s.code)).sort((a, b) => b.rev - a.rev).map((s) => cr.by.get(s.code));
    const out = rows.length - rs.length;
    const sec = el('section', { class: 'card xr-card' }), view = xrView(sec);
    const tbl = el('div', {}), bar = el('div', { class: 'xr-bar' });
    const toggle = (key, label) => el('button', { class: 'chip', 'aria-pressed': String(!!CRV[key]), onclick: () => { CRV[key] = !CRV[key]; store.set('crview', CRV); draw(); } }, label);
    function draw() {
      const sakStore = el('label', { class: 'sak-store' }, 'Sakidila store', combo({ opts: [], value: '', all: 'All Sakidila stores · wholesale price', label: 'Sakidila store', empty: 'Store list not connected yet', onPick: () => {} }));
      bar.replaceChildren(el('div', { class: 'xr-top' }, el('div', { class: 'xr-left' }, el('div', { class: 'chips' }, el('button', { class: 'chip', 'aria-pressed': 'true', disabled: true }, 'Fresmart (ZCDC)'), toggle('sak', '+ Sakidila (VNCS)')), sakStore), rs.length ? view.btns : null),
        el('p', { class: 'note', style: 'margin:0' }, `Sakidila prices are the wholesale (VNCS) prices from ${cr.source}, ${cr.file_date}: one price per article. Store-by-store Sakidila prices will show here once the Sakidila store data is connected.`));
      tbl.replaceChildren(rs.length ? crTable(rs) : el('p', { class: 'note' }, 'None of these articles is in the report.'));
      xrTopScroll(tbl);
    }
    draw();
    sec.append(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Import cost report'), el('p', { class: 'sub' }, `Fresmart (ZCDC) against Sakidila wholesale (VNCS), as in the report. Click a row for the article.`))),
      bar, tbl);
    view.apply();
    crBox.append(sec);
    const num = (r, k) => typeof r[k] === 'number' ? r[k] : null, avg = (k) => { const v = rs.map((r) => num(r, k)).filter((x) => x != null); return v.length ? d3.mean(v) * 100 : null; };
    const act = rs.filter((r) => { const a = String(r['ACTION \n'] || '').trim().toUpperCase(); return a && a !== '-' && !/NO ACTION/.test(a); }).length;
    const nost = rs.filter((r) => /NO STOCK/i.test(String(r['ZNCS\nSTK REMARK'] || ''))).length;
    const zg = avg('ZCDC\nGP%'), vg = avg('VNCS\nGP%');
    crK = [kpi('Articles in the report', fmt.n(rs.length), `of ${fmt.n(rows.length)} selected${out ? ` · ${fmt.n(out)} not in it` : ''}`),
      kpi('Need action', fmt.n(act), 'as flagged in the report', act ? 'down' : ''),
      kpi('Fresmart GP%', zg == null ? '–' : fmt.pct(zg, 1, false), 'average, ZCDC'),
      kpi('Sakidila GP%', vg == null ? '–' : fmt.pct(vg, 1, false), 'average, VNCS wholesale'),
      kpi('No stock at Fresmart', fmt.n(nost), 'stock remark NO STOCK', nost ? 'down' : '')];
    crCount.textContent = fmt.n(rs.length);
    if (tab === 'cr') kp.replaceChildren(...crK); });
  const where = [SEL.group, SEL.sub, SEL.sd].filter(Boolean).join(' › ') || 'all groups';
  const setName = (SETS.find(([k]) => k === SETK) || [, 'All articles'])[1];
  const st = SEL.store, stRow = (r) => storeRow(r, st);
  const stCols = st ? [
    { h: `Price in ${st}`, key: 'st_price', num: 1, sortv: (r) => (stRow(r) || [])[1], f: (r) => { const x = stRow(r); return x && x[1] != null ? el('b', {}, fmt.kz(x[1])) : '–'; } },
    { h: 'vs chain', key: 'st_gap', num: 1, sortv: (r) => { const x = stRow(r); return x && x[1] && r.price ? x[1] / r.price - 1 : null; }, f: (r) => gapPill((stRow(r) || [])[1], r.price) },
    { h: 'Store units, 52 wk', key: 'st_units', num: 1, sortv: (r) => (stRow(r) || [])[3], f: (r) => { const x = stRow(r); return x && x[3] != null ? fmt.n(x[3]) : '–'; } },
    { h: 'Store sales, 52 wk', key: 'st_sales', num: 1, sortv: (r) => (stRow(r) || [])[4], f: (r) => { const x = stRow(r); return x && x[4] != null ? fmt.usd(x[4]) : '–'; } }] : [];
  const listBody = el('div', {}, st ? el('div', { class: 'loading' }, 'Loading the store prices…') : null);
  const makeTable = () => dataTable({ rows, pageSize: 50, sort: { k: 'rev', dir: -1 }, onRow: (r) => { SEL.code = r.code; store.set('sel', SEL); render(); window.scrollTo({ top: 0 }); }, cols: [
      { h: 'Article', key: 'name', f: artCell },
      { h: st ? 'Chain price' : 'Shelf price', key: 'price', num: 1, f: (r) => fmt.kz(r.price) }, ...stCols,
      { h: 'Margin after IVA', key: 'm_now', num: 1, f: (r) => r.m_now == null ? '–' : el('span', { class: r.m_now < 0 ? 'down' : '' }, fmt.pct(r.m_now, 1, false)) },
      { h: 'Revenue, 52 wk', key: 'rev', num: 1, f: (r) => fmt.usd(r.rev) },
      { h: 'Units, 52 wk', key: 'units', num: 1, f: (r) => fmt.n(r.units) },
      { h: 'Stores', key: 'stores', num: 1, f: (r) => fmt.n(r.stores) },
      { h: 'Stock-out', key: 'stockout', num: 1, f: (r) => r.stockout == null ? '–' : fmt.pct(r.stockout, 1, false) },
      { h: 'Shelf', key: 'shelf', f: (r) => r.shelf ? pill('On shelf', 'ok') : pill('Not on shelf', 'bad') }] });
  if (rows.length) { if (st) loadStoreGroups(rows.map((r) => r.group)).then(() => { const x = STO.stores.find((y) => y[0] === st) || [st, st];
    listBody.replaceChildren(el('p', { class: 'note', style: 'margin:0 0 10px' }, `Store ${storeLabel(x)}: its own selling price with IVA, the gap to the chain price (the most common store price; amber = dearer, green = cheaper) and its own units and sales. Prices to ${STO.price_to}, sales to ${STO.sales_to}.`), makeTable()); }); else listBody.append(makeTable()); }
  const list = rows.length ? card('All articles', `${fmt.n(rows.length)} articles in ${setName} · ${where} · revenue ${fmt.usd(rev)}, gross profit ${fmt.usd(gp)}${below ? ` · ${fmt.n(below)} below cost` : ''}. Click an article for its detail.`,
    listBody)
    : el('section', { class: 'card' }, el('p', { class: 'empty' }, `No articles in ${setName} for ${where}. Pick another group, or change the set at the top left.`));
  if (!rows.length) return list;
  const listK = [kpi('Articles', fmt.n(rows.length), `${setName} · ${where}`),
    kpi('Revenue, 52 wk', fmt.usd(rev), 'sales with IVA'),
    kpi('Gross profit after IVA', fmt.usd(gp), rev ? `margin ${fmt.pct(gp / rev * 100, 1, false)}` : ''),
    kpi('Below cost', fmt.n(below), 'margin after IVA under 0', below ? 'down' : ''),
    kpi('Not on shelf', fmt.n(rows.filter((r) => !r.shelf).length), 'no stock or not sold lately', rows.some((r) => !r.shelf) ? 'down' : '')];
  const tabBtn = (k, ic, label, n) => el('button', { class: 'ptab', role: 'tab', 'aria-selected': String(tab === k), onclick: () => show(k) }, el('span', { class: 'ptab-ic' }, svgIcon(ic)), el('span', {}, label), n);
  const tabs = el('div', { class: 'ptabs', role: 'tablist', 'aria-label': 'Today’s price view' });
  const pane = el('div', { style: 'min-width:0' });
  function show(k) {
    tab = k; store.set('todaytab', k);
    tabs.replaceChildren(tabBtn('list', 'grid', 'Articles', el('span', { class: 'ptab-n' }, fmt.n(rows.length))), tabBtn('cr', 'book', 'Import cost report', crCount));
    pane.replaceChildren(k === 'cr' ? crBox : list);
    kp.replaceChildren(...(k === 'cr' ? (crK || [kpi('Import cost report', '…', 'loading')]) : listK));
  }
  show(tab);
  return el('div', { style: 'display:grid;gap:18px' }, tabs, kp, pane);
}

// ---------------------------------------------------------------- 3. Competitor prices
/* the weekly benchmark Excel (NEWACO-SOP-3.1.1-A, sheet "Price Benchmark"): competitor stores are the price columns after
   "Competitor article compared"; prices marked "Exclude store 1/2 (on promotion)" are left out. A CSV/Excel in the simple
   template (Article Code, Competitor, Price, Date) is still read. */
function loadXLSX() {
  return window.XLSX ? Promise.resolve() : new Promise((ok, bad) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    sc.onload = ok; sc.onerror = () => bad(new Error('could not load the Excel reader (needs internet)')); document.head.append(sc); });
}
const benchDay = d3.utcFormat('%d %b %Y');
function parseBench(aoa, fileName) {
  const norm = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const hi = aoa.findIndex((r) => r && r.some((v) => /^article ?code$/i.test(norm(v))));
  if (hi < 0) return null;
  const head = aoa[hi].map(norm), low = head.map((h) => h.toLowerCase());
  const ci = low.findIndex((h) => /^article ?code$/.test(h));
  let start = low.findIndex((h) => /competitor article/.test(h)); if (start < 0) start = low.findIndex((h) => /compared with/.test(h));
  if (start < 0) throw new Error('no competitor price columns (expected after “Competitor article compared”)');
  const stores = []; for (let j = start + 1; j < head.length && head[j]; j++) stores.push([j, head[j]]);
  if (!stores.length) throw new Error('no competitor store names in the header');
  const ex = low.map((h, j) => /exclude store/.test(h) ? j : -1).filter((j) => j >= 0), notes = low.map((h, j) => /compared with|competitor article/.test(h) ? j : -1).filter((j) => j >= 0);
  let day = null;
  aoa.slice(0, hi).forEach((r) => (r || []).forEach((v, j) => { if (!day && /benchmark date/i.test(norm(v))) { const d = (r.slice(j + 1).find((x) => x != null && norm(x) !== '')); if (d != null) day = d; } }));
  let when = null;
  if (typeof day === 'number') when = new Date(Math.round((day - 25569) * 864e5));
  else if (day) { const m = norm(day).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); when = m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null; }
  const iso = when ? when.toISOString().slice(0, 10) : '';
  const price = (v) => typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  const rows = [];
  aoa.slice(hi + 1).forEach((r) => {
    if (!r) return; const code = String(r[ci] ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, ''); if (!/^\d+$/.test(code)) return;
    const skip = new Set(ex.map((j) => norm(r[j])).filter(Boolean)), note = notes.map((j) => norm(r[j])).filter(Boolean).join('; ');
    stores.forEach(([j, n]) => { const p = price(r[j]); if (p > 0 && !skip.has(n)) rows.push({ code, comp: n, price: p, date: iso, ...(note ? { note } : {}) }); });
  });
  if (!rows.length) throw new Error('no competitor prices found');
  return { file: fileName, at: when ? benchDay(when) : 'date not given', stores: stores.map(([, n]) => n), rows };
}
function readBench(file) {
  if (/\.(csv|txt)$/i.test(file.name)) return readTable(file).then((t) => { const rs = parseComp(t); return { file: file.name, at: new Date().toISOString().slice(0, 10), rows: rs }; });
  return loadXLSX().then(() => file.arrayBuffer()).then((b) => {
    const wb = XLSX.read(b), name = wb.SheetNames.find((n) => /price ?benchmark/i.test(n)) || wb.SheetNames[0];
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    return parseBench(aoa, file.name) || { file: file.name, at: new Date().toISOString().slice(0, 10), rows: parseComp(aoa) };
  });
}
function compTable(rows, shown) {
  const P = (s, n) => compLatest(s.code, n)?.price;
  const lowest = new Map(rows.map((s) => { let b = null; shown.forEach((n) => { const p = P(s, n); if (p && (!b || p < b.p)) b = { p, n }; }); return [s.code, b]; }));
  const note = (s) => (COMP.rows.find((r) => r.code === s.code && r.note) || {}).note || '';
  const L = (s) => lowest.get(s.code);
  const cols = [
    ['Article\nCode', (s) => s.code], ['Description', (s) => s.name], ['Role', (s) => s.role || '–'], ['Compared with', (s) => note(s) || '–'],
    ['Fresmart\nshelf price', (s) => s.price, (s) => fmt.n(s.price, 0)],
    ['Lowest\ncomp price', (s) => L(s)?.p, (s) => L(s) ? fmt.n(L(s).p, 0) : '–'], ['Lowest price\nstore', (s) => L(s)?.n || '–'],
    ['Diff\nvalue', (s) => L(s) ? s.price - L(s).p : null, (s) => L(s) ? el('span', { class: s.price > L(s).p ? 'down' : s.price < L(s).p ? 'up' : '' }, fmt.n(s.price - L(s).p, 0)) : '–'],
    ['Diff %', (s) => L(s) ? (s.price / L(s).p - 1) * 100 : null, (s) => L(s) ? el('span', { class: s.price > L(s).p ? 'down' : s.price < L(s).p ? 'up' : '' }, fmt.pct((s.price / L(s).p - 1) * 100, 1)) : '–'],
    ...shown.map((n) => [n, (s) => P(s, n), (s) => { const p = P(s, n); return p ? el('span', { class: p < s.price ? 'down' : '' }, fmt.n(p, 0)) : '–'; }]),
  ];
  const groups = [['Article', 4, 0], ['Fresmart (ZCDC)', 1, 1], ['Against the lowest competitor', 4, 3], [`Competitors (${shown.length})`, shown.length, 4]];
  const num = (i) => i >= 4;
  const thead = el('thead', {}, el('tr', { class: 'xr-groups' }, groups.map(([g, n, k]) => el('th', { colspan: n, class: 'xr-g' + k }, g))),
    el('tr', {}, cols.map(([h], i) => el('th', { class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (num(i) ? 'num' : '') }, h))));
  const tbody = el('tbody', {}, rows.map((s) => el('tr', { onclick: () => { SEL.code = s.code; store.set('sel', SEL); go('today'); } },
    cols.map(([, get, f], i) => { const v = get(s); return el('td', { title: typeof v === 'string' ? v : null, class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (num(i) ? 'num' : '') }, f ? f(s) : v); }))));
  return el('div', { class: 'xr-wrap' }, xrTint(el('table', { class: 'xr' }, thead, tbody)));
}
/* Step 2 Competitor prices: the weekly benchmark upload (Competitor Benchmarking 3.1.1-A, or the older Controlo Shopping
   report) goes to the local server, which adds the week to the KVI history and retrains; this page shows the latest week,
   the full history and the graphs of Fresmart against the competitors. Data: data/kvi.json (scripts/kvi_competitor_model.py). */
const CV = Object.assign({ view: 'latest', heat: 'index' }, store.get('compview', {}));
const cvSave = () => store.set('compview', { view: CV.view, heat: CV.heat });
function compRows(J) {   // KVIs in the chosen main group / sub group / short description / article
  const free = !SEL.group && !SEL.sub && !SEL.sd && !SEL.code;
  return J.items.filter((r) => { const s = BY_CODE.get(r.Code); if (!inSetCode(r.Code)) return false; return s ? inSel(s) && (!SEL.code || s.code === SEL.code) : free; });
}
function compLatestTable(rs, J, onPick) {   // latest survey per KVI, in the report's own unit
  const li = J.dates.length - 1;
  const rows = rs.map((r) => {
    const h = J.hist[r.Code]; if (!h) return null;
    let i = li; while (i >= 0 && h.fm[i] == null && Object.values(h.chains).every((a) => a[i] == null)) i--;
    if (i < 0) return null;
    const f = h.f || 1, u = (v) => v == null ? null : v / f;
    const ch = Object.fromEntries(Object.entries(h.chains).map(([c, a]) => [c, u(a[i])]));
    const st = Object.fromEntries(Object.entries(h.stores || {}).map(([c, a]) => [c, u(a[i])]).filter(([, v]) => v != null));
    const low = Object.entries(st).sort((a, b) => a[1] - b[1])[0] || null;
    const fm = u(h.fm[i]);
    return { r, i, fm, ch, low, med: u(h.med[i]), diff: fm != null && low ? fm - low[1] : null, pct: fm != null && low ? (fm / low[1] - 1) * 100 : null };
  }).filter(Boolean);
  if (!rows.length) return el('p', { class: 'note' }, 'No competitor prices for these articles.');
  const chains = [...new Set(rows.flatMap((x) => Object.keys(x.ch)))].sort();
  const tone = (x) => x == null ? '' : x > 0.05 ? 'down' : x < -0.05 ? 'up' : '';
  const t = dataTable({ rowKey: (x) => x.r.Code, onRow: (x) => onPick(x.r), sort: { k: 'pct', dir: -1 }, rows,
    groups: [['Article', 3, 0], ['Fresmart', 1, 1], ['Against the lowest competitor', 4, 3], [`Competitors by chain (${chains.length})`, chains.length, 4]],
    cols: [
      { key: 'code', h: 'Code', sortv: (x) => x.r.Code, f: (x) => x.r.Code }, { key: 'art', h: 'Article', cls: 'kvi-name', sortv: (x) => x.r.Article, f: (x) => x.r.Article },
      { key: 'date', h: 'Survey', sortv: (x) => x.i, f: (x) => d3.utcFormat('%d %b')(J.dates[x.i]) },
      { key: 'fm', h: 'Fresmart', num: true, f: (x) => fmt.n(x.fm, 0) },
      { key: 'lowp', h: 'Lowest', num: true, sortv: (x) => x.low && x.low[1], f: (x) => x.low ? fmt.n(x.low[1], 0) : '–' },
      { key: 'lows', h: 'Lowest store', sortv: (x) => x.low && x.low[0], f: (x) => x.low ? x.low[0] : '–' },
      { key: 'diff', h: 'Diff', num: true, f: (x) => x.diff == null ? '–' : el('span', { class: tone(x.diff) }, fmt.n(x.diff, 0)) },
      { key: 'pct', h: 'Diff %', num: true, f: (x) => x.pct == null ? '–' : el('span', { class: tone(x.pct) }, fmt.pct(x.pct, 1)) },
      ...chains.map((c) => ({ key: 'c_' + c, h: c, num: true, sortv: (x) => x.ch[c], f: (x) => x.ch[c] == null ? '–' : el('span', { class: x.fm != null && x.ch[c] < x.fm ? 'down' : '' }, fmt.n(x.ch[c], 0)) }))] });
  t.classList.add('kvi-tbl');
  return t;
}
function compHistTable(rs, J, mode, onPick) {   // every survey: price index, or Fresmart / median / lowest price in the report's unit
  if (mode === 'index') return kviHeat(rs, J, onPick);
  const key = { fm: 'fm', med: 'med', min: 'min' }[mode], ds = J.dates.map((d) => d3.utcFormat('%d %b')(d));
  const rows = rs.filter((r) => J.hist[r.Code] && J.hist[r.Code][key].some((v) => v != null));
  if (!rows.length) return el('p', { class: 'note' }, 'No history for these articles.');
  const t = el('table', { class: 't kvi-heat' }, el('thead', {}, el('tr', {}, el('th', { class: 'kh-name' }, 'KVI'), ds.map((d) => el('th', { class: 'num' }, d)))),
    el('tbody', {}, rows.map((r) => { const h = J.hist[r.Code], f = h.f || 1; let prev = null;
      return el('tr', { class: 'click', onclick: () => onPick(r) }, el('td', { class: 'kh-name', title: r.Article }, r.Article),
        h[key].map((v, i) => { const x = v == null ? null : v / f; const up = prev != null && x != null && x > prev * 1.005, dn = prev != null && x != null && x < prev * 0.995; if (x != null) prev = x;
          const fmi = h.fm[i] != null ? h.fm[i] / f : null, comp = mode !== 'fm' && fmi != null && x != null ? (fmi > x * 1.005 ? 'background:color-mix(in srgb, var(--bad) 14%, transparent)' : '') : '';
          return el('td', { class: 'num', style: comp, title: up ? 'price up' : dn ? 'price down' : null }, x == null ? '' : fmt.n(x, 0), up ? el('span', { class: 'down' }, ' ▲') : dn ? el('span', { class: 'up' }, ' ▼') : null); })); })));
  const tb = el('div', { class: 'tablebox' }, t); requestAnimationFrame(() => { tb.scrollLeft = tb.scrollWidth; });
  return el('div', { style: 'display:grid;gap:8px' }, tb, el('p', { class: 'note' }, `${{ fm: 'Fresmart’s surveyed price', med: 'Competitor median price', min: 'Lowest competitor price' }[mode]} per weekly survey, in the report’s unit, with IVA. ▲ ▼ = up or down from the survey before${mode !== 'fm' ? '; red cell = Fresmart is dearer than this price that week' : ''}. Promotions and other brands are left out.`));
}
function compSelection() {
  const out = el('div', { style: 'display:grid;gap:18px;min-width:0' }, el('div', { class: 'loading' }, 'Loading the competitor history…'));
  const detail = el('div', {});
  const pick = (r, scroll) => { KV.code = r.Code; kviSave(); detail.replaceChildren(card(r.Article, `${r.Code} · ${r.MainGroup} › ${r.SubGroup} · Fresmart against the competitors, every survey`,
    kviHistory(r, KVI), el('div', { class: 'toolbar' }, el('button', { class: 'btn', onclick: () => go('kvi') }, 'Best price for this KVI →'), BY_CODE.has(r.Code) ? el('button', { class: 'btn', onclick: () => openSku(r.Code) }, 'Article detail') : null))); if (scroll !== false) detail.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  function draw() {
    const J = KVI;
    const up = card('Upload this week’s competitor file', 'The weekly benchmark Excel: Competitor Benchmarking 3.1.1-A (sheet “Price Benchmark”) or the Controlo Shopping report (sheet “Rosto”). It is cleaned, added to the history and the KVI model is retrained.', kviUpload(() => draw()));
    if (!J) { out.replaceChildren(up); return; }
    const rs = compRows(J), li = J.dates.length - 1;
    const latest = rs.map((r) => J.hist[r.Code]).filter(Boolean).map((h) => [h.fm[li], h.min[li]]).filter(([a, b]) => a != null && b != null);
    const above = latest.filter(([a, b]) => a > b * 1.005).length, below = latest.filter(([a, b]) => a < b * 0.995).length;
    const kp = el('div', { class: 'kpis' },
      kpi('Latest survey', J.latest_survey, `${J.files} weekly files · ${J.stores} competitor stores`),
      kpi('KVIs compared', fmt.n(latest.length), `in the latest survey · ${fmt.n(rs.length)} in the history`),
      kpi('Price index vs market', fmt.n([...J.market_index].reverse().find((v) => v != null), 1), 'Fresmart / competitor median × 100, latest survey'),
      kpi('We are higher', fmt.n(above), 'than the lowest competitor', above ? 'down' : ''), kpi('We are lower', fmt.n(below), 'than the lowest competitor', below ? 'up' : ''));
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, [['latest', 'Latest week'], ['history', 'History table'], ['graphs', 'Graphs']].map(([k, label]) =>
      el('button', { 'aria-pressed': String(CV.view === k), onclick: () => { CV.view = k; cvSave(); draw(); } }, label)));
    let body, sub;
    if (CV.view === 'history') {
      const hseg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Show' }, [['index', 'Price index'], ['fm', 'Fresmart price'], ['med', 'Competitor median'], ['min', 'Lowest competitor']].map(([k, label]) =>
        el('button', { 'aria-pressed': String(CV.heat === k), onclick: () => { CV.heat = k; cvSave(); draw(); } }, label)));
      body = el('div', { style: 'display:grid;gap:12px;min-width:0' }, hseg, compHistTable(rs, J, CV.heat, pick));
      sub = `Every survey from ${fmt.date(J.dates[0])} to ${J.latest_survey}. Click a KVI for its graph.`;
    } else if (CV.view === 'graphs') {
      const fig = el('div', { class: 'chart' });
      const top = rs.filter((r) => r.Index_now != null).sort((a, b) => Math.abs(b.GP_gain_USD || 0) - Math.abs(a.GP_gain_USD || 0)).slice(0, 40).sort((a, b) => a.Index_now - b.Index_now);
      requestAnimationFrame(() => kviDumbbell(fig, top, pick));
      body = el('div', { style: 'display:grid;gap:18px;min-width:0' }, el('div', { class: 'grid-2' }, kviIdxCard(J), kviMoveCard(J)),
        card('Price index today → recommended', `The ${top.length} KVIs with the biggest GP effect: hollow = today, filled = the recommended price (KVI model), against the market median = 100. Click a KVI for its graph.`, fig));
      sub = 'Fresmart against the competitors over time, and where the recommended prices put each KVI.';
    } else {
      body = compLatestTable(rs, J, pick);
      sub = `Latest survey per KVI (${J.latest_survey} or its last survey), prices with IVA in the report’s own unit, so Fresmart and the competitors compare like for like. Diff = Fresmart minus the lowest store: red + we are higher, green − we are lower. Chain = median of its stores. Click a KVI for its graph.`;
    }
    out.replaceChildren(up, kp, el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Fresmart and the competitors'), el('p', { class: 'sub' }, sub)), seg), body), detail);
    const cur = KV.code && J.items.find((r) => r.Code === KV.code && rs.includes(r)); if (cur && !detail.childNodes.length) pick(cur, false);
  }
  kviLoad().then(draw);
  return out;
}
V.competitors = () => {
  const box = el('div', { style: 'display:grid;gap:18px' });
  const filter = el('section', { class: 'card' });
  function draw() {
    filter.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Choose articles'), el('p', { class: 'sub' }, 'Main group, then sub group, then short description, then the article'))),
      hierFilter(SEL, draw, { article: true }));
    box.replaceChildren(compSelection());
  }
  draw();
  return [head('Step 2', 'Competitor prices', 'Upload the weekly competitor benchmark, then see the latest week, the full history and the graphs of Fresmart against the competitors.'), filter, box];
};
function todayArticle(s) {
  const wrap = el('div', { style: 'display:grid;gap:18px' });
  const priceBox = el('div', { class: 'chart' }), unitBox = el('div', { class: 'chart' });
  /* the store picked in the dropdown: its own selling price in the first box; every store's price in "Price by store" */
  const shelfKpi = el('div', { style: 'display:contents' }, kpi('Shelf price today', fmt.kz(s.price), `${fmt.n(s.stores)} stores priced`));
  const byStore = el('div', { style: 'display:contents' });
  loadStoreGroups([s.group]).then((j) => {
    const rs = storeRows(s).map((r) => { const x = j.stores[r[0]] || []; return { st: x[0], name: x[1], cls: x[2], ch: x[3], price: r[1], since: r[2], units: r[3], sales: r[4] }; });
    const me = SEL.store && rs.find((r) => r.st === SEL.store);
    if (SEL.store) shelfKpi.replaceChildren(me && me.price != null
      ? kpi(`Price in ${SEL.store}`, fmt.kz(me.price), el('span', {}, `${me.name} · chain ${fmt.kz(s.price)} `, gapPill(me.price, s.price)))
      : kpi(`Price in ${SEL.store}`, '–', 'no price record for this store'));
    if (!rs.length) { byStore.append(card('Price by store', 'Fresmart selling price in each store', el('p', { class: 'empty' }, 'No store price records for this article.'))); return; }
    const pr = rs.filter((r) => r.price != null), off = pr.filter((r) => s.price && Math.abs(r.price / s.price - 1) >= 0.0005);
    byStore.append(card('Price by store', `Fresmart selling price with IVA in each store, per sales pack: ${fmt.n(pr.length)} stores priced, ${fmt.n(off.length)} off the chain price (${fmt.kz(s.price)}, the most common store price). Prices to ${j.price_to}, units and sales over the 52 weeks to ${j.sales_to}.`,
      dataTable({ rows: rs, pageSize: 25, unit: 'stores', sort: { k: 'gap', dir: -1 }, hi: (r) => r.st === SEL.store, onRow: (r) => { SEL.store = r.st; store.set('sel', SEL); render(); }, cols: [
        { h: 'Store', key: 'st', f: (r) => el('b', {}, r.st) }, { h: 'Name', key: 'name' }, { h: 'Class', key: 'cls', f: (r) => r.cls || '–' },
        { h: 'Selling price', key: 'price', num: 1, f: (r) => r.price == null ? '–' : fmt.kz(r.price) },
        { h: 'vs chain', key: 'gap', num: 1, sortv: (r) => r.price && s.price ? Math.abs(r.price / s.price - 1) : null, f: (r) => gapPill(r.price, s.price) },
        { h: 'Price since', key: 'since', f: (r) => r.since ? benchDay(new Date(r.since)) : '–' },
        { h: 'Units, 52 wk', key: 'units', num: 1, f: (r) => r.units == null ? '–' : fmt.n(r.units) },
        { h: 'Sales, 52 wk', key: 'sales', num: 1, f: (r) => r.sales == null ? '–' : fmt.usd(r.sales) }] })));
  });
  const sib = SKUS.filter((x) => x.sd === s.sd && x.sub === s.sub && x.code !== s.code).sort((a, b) => b.rev - a.rev).slice(0, 15);
  wrap.append(el('section', { class: 'card' }, el('div', { class: 'card-head' }, articleHead(s, s.shelf ? pill('On shelf', 'ok') : pill('Not on shelf', 'bad'), s.kvi ? pill('Everyday KVI', 'plum') : null, pill(s.segment)),
      el('div', { class: 'toolbar' }, el('button', { class: 'btn', onclick: () => { SEL.code = ''; store.set('sel', SEL); render(); } }, '← All articles'), el('button', { class: 'btn', onclick: () => go('elasticity') }, 'Price elasticity →'), el('button', { class: 'btn primary', onclick: () => openSku(s.code) }, 'Recommendation')))),
    el('div', { class: 'kpis' }, shelfKpi, kpi('Margin after IVA', fmt.pct(s.m_now, 1, false), 'sales minus IVA minus cost', s.m_now < 0 ? 'down' : ''),
      kpi('Revenue, 52 weeks', fmt.usd(s.rev), `gross profit ${fmt.usd(s.gp_now)}`), kpi('Units, next 52 weeks', fmt.n(s.units), 'forecast at today’s price'),
      kpi('Price moved, 26 weeks', s.repriced == null ? '–' : fmt.pct(s.repriced), 'regular price, last 4 weeks vs 14-26 weeks ago'), kpi('Stock-out weeks', s.stockout == null ? '–' : fmt.pct(s.stockout, 1, false), 'of store-weeks, last 13'),
      kpi('Price sensitivity', sensScore(s) == null ? '–' : el('span', {}, `${sensScore(s)}`, el('small', { class: 'muted' }, ' /100')), sensBand(sensScore(s)) ? el('span', {}, el('b', {}, sensBand(sensScore(s))[1]), ` · ${sensMeaning(s)}`) : 'not measured')),
    crCard(s),
    byStore,
    linkedCard(s),
    card('Price history', 'Regular shelf price, the average price customers paid, and the cost (with IVA), per sales pack; Jan 2024 to today', priceBox,
      el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Regular shelf price'), el('span', {}, el('i', { style: 'background:var(--navy)' }), 'Price paid (after markdowns)'), el('span', {}, el('i', { style: 'background:var(--gold-400)' }), 'Cost with IVA'))),
    card('Units sold per week', 'Chain total, all stores', unitBox),
    sib.length ? card('Same short description', `Other ${s.sd} articles in ${s.sub}`, dataTable({ rows: sib, onRow: (r) => { SEL.code = r.code; store.set('sel', SEL); render(); }, cols: [
      { h: 'Article', f: artCell }, { h: 'Shelf price', num: 1, f: (r) => fmt.kz(r.price) }, { h: 'Margin', num: 1, f: (r) => fmt.pct(r.m_now, 1, false) }, { h: 'Revenue', num: 1, f: (r) => fmt.usd(r.rev) },
      { h: 'Recommended', num: 1, f: (r) => chgPill(r.chg) }] })) : null);
  loadHist(s.group).then((h) => {
    const d = h && h.skus[s.code];
    if (!d) { priceBox.append(el('p', { class: 'empty' }, 'No price history for this article.')); return; }
    const dates = h.weeks.map((w) => new Date(w));
    // one-week data glitches (a cost or price far off its usual level) would flatten the chart: blank them
    const med = (a) => d3.median(a.filter((v) => v != null && v > 0));
    const clean = (a) => { const m = med(a); return a.map((v) => (v != null && m && (v > 3 * m || v < m / 3)) ? null : v); };
    d.reg = clean(d.reg); d.sell = clean(d.sell); d.cost = clean(d.cost);
    lineChart(priceBox, { dates, h: 300, yfmt: (v) => fmt.n(v), series: [{ name: 'Regular shelf price', values: d.reg, color: 'var(--plum)', width: 2.4 },
      { name: 'Price paid', values: d.sell, color: 'var(--navy)', width: 1.4 }, { name: 'Cost with IVA', values: d.cost, color: 'var(--gold-400)', width: 1.6, dash: '4 3' }] });
    lineChart(unitBox, { dates, h: 200, yfmt: (v) => fmt.n(v), series: [{ name: 'Units', values: d.units, color: 'var(--plum-400)', width: 1.6 }] });
  });
  return wrap;
}

// ---------------------------------------------------------------- 3. Price elasticity
V.elasticity = () => {
  const box = el('div', { style: 'display:grid;gap:18px' }); const filter = el('section', { class: 'card' });
  function draw() {
    filter.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Choose articles'), el('p', { class: 'sub' }, 'Main group, then sub group, then short description, then the article'))),
      hierFilter(SEL, draw, { article: true }));
    box.replaceChildren(SEL.code && BY_CODE.get(SEL.code) ? elasArticle(BY_CODE.get(SEL.code)) : elasSelection());
  }
  draw();
  return [head('Insights', 'Price elasticity', 'How strongly shoppers react to a price change, as a simple score from 0 to 100: what it means, how sure we are, and where the evidence ends.'),
    el('div', { class: 'explain sens-explain' }, el('b', {}, 'How to read the score. '), 'The price sensitivity score tells how much sales fall when the price goes up. ',
      el('b', {}, '0-19 Not sensitive'), ' (sales barely move: a rise is safe), ', el('b', {}, '20-39 Low'), ', ', el('b', {}, '40-59 Moderate'), ', ', el('b', {}, '60-79 Sensitive'), ', ',
      el('b', {}, '80-100 Very sensitive'), ' (sales drop fast: keep the price sharp). Each article also says what a 10% rise does to its units and how sure we are. The technical value (elasticity) stays in the table for analysts.'), filter, box];
};
function elasSelection() {
  const rows = SKUS.filter((s) => inSel(s) && s.e != null);
  const bands = d3.rollups(rows, (v) => ({ n: v.length, rev: d3.sum(v, (s) => s.rev) }), (s) => (sensBand(sensScore(s)) || [, 'Not measured'])[1]); const tot = d3.sum(rows, (s) => s.rev) || 1;
  const order = SENS.map(([, lab]) => lab), tone = { 'Very sensitive': 'down', Sensitive: 'down', 'Not sensitive': 'up', 'Low sensitivity': 'up' };
  const dist = el('div', { class: 'chart' });
  later(() => { // strip chart: every article's rise elasticity, sized by revenue
    dist.replaceChildren(); const h = 150; const { w } = measure(dist, h); const m = { t: 10, r: 14, b: 30, l: 14 };
    const x = d3.scaleLinear().domain([-5, 0]).range([m.l, w - m.r]); const r = d3.scaleSqrt().domain([0, d3.max(rows, (s) => s.rev) || 1]).range([2, 14]);
    const svg = d3.select(dist).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'Price elasticity of each article');
    [-2, -1, -0.5].forEach((v) => svg.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', m.t).attr('y2', h - m.b).attr('stroke', 'var(--line)').attr('stroke-dasharray', '3 3'));
    svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(10).tickSizeOuter(0));
    const rnd = d3.randomLcg(7);
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', (s) => x(Math.max(-5, s.e_rise))).attr('cy', () => m.t + 12 + rnd() * (h - m.t - m.b - 24)).attr('r', (s) => r(s.rev))
      .attr('fill', 'var(--plum-400)').attr('fill-opacity', .45).attr('stroke', 'var(--plum)').attr('stroke-opacity', .5).style('cursor', 'pointer')
      .on('mousemove', (ev, s) => showTip(ev, s.name, [['Path', `${s.sub} › ${s.sd}`], ['Rise elasticity', s.e_rise.toFixed(2)], ['Cut elasticity', s.e_cut.toFixed(2)], ['Revenue', fmt.usd(s.rev)]]))
      .on('mouseleave', hideTip).on('click', (ev, s) => { SEL.code = s.code; store.set('sel', SEL); render(); });
  });
  return el('div', { style: 'display:grid;gap:18px' },
    el('div', { class: 'kpis' }, order.map((b) => { const x = bands.find((y) => y[0] === b), lo = SENS.find(([, l]) => l === b)[0]; return kpi(`${b} · ${lo}-${lo === 80 ? 100 : lo + 19}`, x ? fmt.n(x[1].n) : '0', x ? `articles · ${(x[1].rev / tot * 100).toFixed(0)}% of revenue` : 'no articles', tone[b]); })),
    card('Every article in this selection', 'Each dot is an article (technical value: rise elasticity); bigger dot = more revenue. Left = shoppers react strongly (high score), right = they barely react (low score). Click a dot for the article.', dist),
    elasCard(dataTable({ rows, sort: { k: 'rev', dir: -1 }, pageSize: 100,
      groups: [['Article', 1, 0], ['Price sensitivity, for everyone', 3, 1], ['For analysts (elasticity)', 2, 2], ['Sales', 1, 0]], onRow: (r) => { SEL.code = r.code; store.set('sel', SEL); render(); }, cols: [
      { h: 'Article', key: 'name', f: artCell },
      { h: 'Score', key: 'sens', sortv: (r) => sensScore(r), f: (r) => el('div', { class: 'sens-cell' }, sensPill(r), sensBar(r)) },
      { h: 'If the price goes up 10%', key: 'loss', num: 1, sortv: (r) => sensLoss(r), f: (r) => { const l = sensLoss(r); return l == null ? '–' : el('b', { class: 'down' }, `−${fmt.n(Math.max(0, l), l < 10 ? 1 : 0)}% units`); } },
      { h: 'How sure', key: 'conf', sortv: (r) => ({ High: 3, Medium: 2, Low: 1 }[r.conf] || 0), f: (r) => sureLabel(r.conf) },
      { h: 'Rise', key: 'e_rise', num: 1, f: (r) => r.e_rise.toFixed(2) }, { h: 'Cut', key: 'e_cut', num: 1, f: (r) => r.e_cut.toFixed(2) },
      { h: 'Revenue', key: 'rev', num: 1, f: (r) => fmt.usd(r.rev) }] })));
}
function elasCard(table) {   // the Articles table on Price elasticity, with Full screen / Show all rows
  const sec = el('section', { class: 'card xr-card pl-card' }), view = xrView(sec);
  sec.append(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Articles'), el('p', { class: 'sub' }, 'Click a row for the full explanation')), view.btns), table);
  view.apply(); return sec;
}
function elasArticle(s) {
  const wrap = el('div', { style: 'display:grid;gap:18px' });
  const back = el('div', { class: 'toolbar' }, el('button', { class: 'btn', onclick: () => { SEL.code = ''; store.set('sel', SEL); render(); } }, '← All articles'), el('button', { class: 'btn', onclick: () => go('today') }, '← Today’s price'),
    el('button', { class: 'btn primary', onclick: () => { SIM.code = s.code; SIM.d = Math.round(s.chg); go('simulator'); } }, 'Try a price →'));
  wrap.append(el('section', { class: 'card' }, el('div', { class: 'card-head' }, articleHead(s, sensPill(s), sureLabel(s.conf)), back)), sensMeter(s));
  if (s.e == null || !simulate(s, 0.05)) { wrap.append(el('div', { class: 'banner warn' }, 'This article has no measured price elasticity (too little sales history or price variation), so the plan holds its price.')); return wrap; }
  if (s.e_plan != null && M.selection && Math.abs(s.e_plan - s.e) > 0.005) wrap.append(el('div', { class: 'banner info' }, `Price elasticity ${s.e.toFixed(2)}, re-estimated with ${M.selection.elasticity_date}. The current price plan was built with ${s.e_plan.toFixed(2)}.`));
  const up = simulate(s, 0.05), dn = simulate(s, -0.05);
  const caut = (d) => (Math.pow(1 + d, Math.min((d > 0 ? s.e_rise : s.e_cut) * Math.min(2, Math.max(1, (s.e_caut / s.e) || 1.5)), -0.1)) - 1) * 100;
  const opt = (d) => (Math.pow(1 + d, (d > 0 ? s.e_rise : s.e_cut) * 0.67) - 1) * 100;
  const curve = el('div', { class: 'chart' });
  wrap.append(el('section', { class: 'card' }, el('p', { class: 'big-sentence' }, 'If the price goes ', el('b', {}, 'up 5%'), ', units fall about ', el('b', {}, fmt.pct(-up.unitsPct, 1, false)),
      ` (between ${fmt.pct(-opt(0.05), 1, false)} and ${fmt.pct(-caut(0.05), 1, false)}). If it goes `, el('b', {}, 'down 5%'), ', units rise about ', el('b', {}, fmt.pct(dn.unitsPct, 1, false)), '.'),
    el('p', { class: 'note' }, s.e_rise > -0.5 ? 'Customers barely react: a modest rise keeps almost all units and lifts profit.' : s.e_rise > -1 ? 'Customers react moderately: small rises usually pay; large ones cost volume.'
      : s.e_rise > -2 ? 'Customers react about one-for-one: a rise pays only when the margin is thin.' : 'Customers react strongly: rises cost profit; this article competes on price.')),
    el('div', { class: 'kpis' }, kpi('Rise elasticity', s.e_rise.toFixed(2), 'used for price rises'), kpi('Cut elasticity', s.e_cut.toFixed(2), 'used for price cuts'),
      kpi('Cautious case', s.e_caut.toFixed(2), 'customers react more than expected'), kpi('Switching', fmt.pct((s.div || 0) * 100, 0, false), 'of lost sales stay with sub-group rivals'),
      kpi('Tested price range', s.down != null ? `−${(s.down * 100).toFixed(0)}% / +${(s.up * 100).toFixed(0)}%` : '–', 'past price moves seen in the data')),
    card('Units at every price', 'Likely change in units (line), cautious to optimistic range (shaded), tested range (light band). Outside the tested range the model extrapolates.', curve));
  later(() => {
    curve.replaceChildren(); const h = 300; const { w } = measure(curve, h); const m = { t: 14, r: 14, b: 30, l: 52 };
    const ds = d3.range(-15, 16); const x = d3.scaleLinear().domain([-15, 15]).range([m.l, w - m.r]);
    const pts = ds.map((d) => ({ d, l: (Math.pow(1 + d / 100, d > 0 ? s.e_rise : s.e_cut) - 1) * 100, c: caut(d / 100), o: opt(d / 100) }));
    const y = d3.scaleLinear().domain(d3.extent(pts.flatMap((p) => [p.l, p.c, p.o]))).nice().range([h - m.b, m.t]);
    const svg = d3.select(curve).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'Units change by price change');
    const lo = -(s.down || .05) * 100, hi = (s.up || .05) * 100;
    svg.append('rect').attr('x', x(Math.max(-15, lo))).attr('width', x(Math.min(15, hi)) - x(Math.max(-15, lo))).attr('y', m.t).attr('height', h - m.t - m.b).attr('fill', 'var(--plum-50)');
    svg.append('g').attr('class', 'gridl').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickSize(-(w - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'ax').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickFormat((v) => (v > 0 ? '+' : '') + v + '%').tickSize(0)).call((g) => g.select('.domain').remove()).selectAll('text').attr('dx', -6);
    svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(7).tickFormat((v) => (v > 0 ? '+' : '') + v + '% price').tickSizeOuter(0));
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--plum-200)');
    svg.append('path').datum(pts).attr('fill', 'var(--gold-100)').attr('opacity', .9).attr('d', d3.area().x((p) => x(p.d)).y0((p) => y(Math.min(p.c, p.o))).y1((p) => y(Math.max(p.c, p.o))));
    svg.append('path').datum(pts).attr('fill', 'none').attr('stroke', 'var(--plum)').attr('stroke-width', 2.6).attr('d', d3.line().x((p) => x(p.d)).y((p) => y(p.l)));
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (ev) => { const d = Math.round(x.invert(d3.pointer(ev)[0])); const p = pts.find((q) => q.d === d); if (p) showTip(ev, d ? `Price ${fmt.pct(d, 0)}` : 'Current price', [['Units, likely', fmt.pct(p.l)], ['Range', `${fmt.pct(Math.min(p.c, p.o))} to ${fmt.pct(Math.max(p.c, p.o))}`]]); })
      .on('mouseleave', hideTip);
  });
  return wrap;
}

// ---------------------------------------------------------------- 4. Forecast and target
const FC = { source: 'current', upload: null, info: null, result: null,
  t: store.get('target', { target: '', maxRise: 8, lowRise: 5, unitCap: 15, basket: 1.8, holdKvi: true, cuts: true }) };
function planWith(t, units) {
  const pool = SKUS.filter((s) => s.shelf && simulate(s, 0) && !(t.holdKvi && s.kvi));
  const revAll = d3.sum(SKUS, (s) => s.rev) || 1;
  const cand = pool.map((s) => {
    const base = units && units.has(s.code) ? units.get(s.code) : s.units; const ss = { ...s, units: base };
    const up = Math.min(s.conf === 'Low' ? t.lowRise : t.maxRise, Math.max(3, (s.up || .05) * 100));
    const dn = t.cuts && !s.supply_risk ? Math.min(10, Math.max(3, (s.down || .05) * 100)) : 0;
    const opts = [];
    for (let d = -Math.floor(dn); d <= Math.floor(up); d++) {
      if (d > 0 && s.repriced >= 15) continue;
      if (d < 0 && s.p_net * (1 + d / 100) < s.cost) continue;
      const p = simulate(ss, d / 100); if (!p) continue;
      if (d > 0 && (p.unitsPct < -t.unitCap || (s.conf === 'Low' && (Math.pow(1 + d / 100, Math.min(s.e_rise * Math.min(2, Math.max(1, (s.e_caut / s.e) || 1.5)), -0.2)) - 1) * 100 < -t.unitCap))) continue;
      opts.push({ d, gain: p.gain, gainS: p.gainS, unitsPct: p.unitsPct, w: s.rev * d / 100 });
    }
    return { s, base, opts };
  });
  const run = (lam) => { let gain = 0, gainS = 0, bw = 0; const pick = new Map();
    cand.forEach(({ s, opts }) => { let best = null; opts.forEach((o) => { if (o.d === 0) return; const v = o.gain - lam * o.w * 1; if (o.gain > 200 && (!best || v > best.v)) best = { ...o, v }; });
      if (best && best.v > 0) { pick.set(s.code, best); gain += best.gain; gainS += best.gainS; bw += best.w; } });
    return { pick, gain, gainS, basket: bw / revAll * 100, lam }; };
  let r = run(0);
  if (r.basket > t.basket) { let lo = 0, hi = 5; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; const x = run(mid); if (x.basket > t.basket) lo = mid; else { hi = mid; r = x; } } }
  const target = parseFloat(t.target);
  let met = null;
  if (target > 0) { met = r.gain >= target; if (met) { let lo = r.lam, hi = r.lam + 5, best = r; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; const x = run(mid); if (x.gain >= target) { lo = mid; best = x; } else hi = mid; } r = best; } }
  const units0 = d3.sum(cand, (c) => c.base); const units1 = d3.sum(cand, (c) => c.base * (1 + ((r.pick.get(c.s.code) || {}).unitsPct || 0) / 100));
  return { ...r, met, target, rises: [...r.pick.values()].filter((o) => o.d > 0).length, cuts: [...r.pick.values()].filter((o) => o.d < 0).length, unitsPct: (units1 / units0 - 1) * 100, t: { ...t }, source: units ? 'upload' : 'current' };
}
function parseForecast(text) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim()); if (lines.length < 2) throw new Error('the file is empty');
  const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const hdr = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const ci = hdr.findIndex((h) => ['sku_code', 'code', 'article', 'article_code', 'articlecode'].includes(h));
  const wi = hdr.findIndex((h) => ['week_start', 'week'].includes(h));
  const ui = hdr.findIndex((h) => ['units_52w', 'units', 'forecast', 'qty'].includes(h));
  if (ci < 0 || ui < 0) throw new Error('need a code column (SKU_Code) and a units column (Units_52w, or Week_Start + Units)');
  const out = new Map(); let bad = 0;
  lines.slice(1).forEach((l) => { const c = l.split(sep).map((x) => x.trim().replace(/^"|"$/g, '')); const code = String(c[ci] || '').replace(/^0+/, ''); const u = parseFloat(c[ui]);
    if (!code || isNaN(u)) { bad++; return; } out.set(code, (out.get(code) || 0) + u); });
  return { map: out, weekly: wi >= 0, rows: lines.length - 1, bad };
}
// monthly forecast to March, every article shown (data/forecast_month.json)
let FCM;
const FCV = store.get('fcview', { what: 'units', basis: 'now' });
const FSEL = Object.assign({ group: '', sub: '', sd: '', code: '', role: '' }, store.get('fcsel', {}));
function loadFCM() { return FCM !== undefined ? Promise.resolve(FCM) : getJSON('data/forecast_month.json').then((j) => { FCM = j; return j; }).catch(() => { FCM = null; return null; }); }
function monthCard() {
  const sec = el('section', { class: 'card xr-card' }), box = el('div', {});
  loadFCM().then((f) => {
    if (!f) { sec.append(el('p', { class: 'note' }, 'No monthly forecast in the data (run scripts/build_studio_data.py).')); return; }
    const view = xrView(sec), bar = el('div', { class: 'xr-bar' }), tbl = el('div', {}), kp = el('div', { class: 'kpis' }), flt = el('div', { class: 'fc-filter' }), sub = el('p', { class: 'sub' });
    const pick = (x) => inSel(x, FSEL) && (!FSEL.code || x.code === FSEL.code) && (!FSEL.role || x.role === FSEL.role);
    let rows = [], missing = 0;
    const seg = (key, opts) => el('div', { class: 'seg' }, opts.map(([k, label]) => el('button', { 'aria-pressed': String(FCV[key] === k), onclick: () => { FCV[key] = k; store.set('fcview', FCV); draw(); } }, label)));
    const val = (x, basis) => { const d = f.skus[x.code]; return FCV.what === 'units' ? d[basis] : d[basis === 'now' ? 'rev_now' : 'rev_new']; };
    const show = (v) => FCV.what === 'units' ? fmt.n(v, 0) : fmt.usd(v);
    function draw() {
      rows = SKUS.filter((x) => pick(x) && f.skus[x.code]).sort((a, b) => b.rev - a.rev);
      missing = SKUS.filter((x) => pick(x) && !f.skus[x.code]).length;
      const roles = uniq(SKUS.map((x) => x.role).filter(Boolean));
      flt.replaceChildren(hierFilter(FSEL, () => { store.set('fcsel', FSEL); draw(); }, { article: true }),
        roles.length ? el('div', { class: 'chips' }, [['', 'All roles'], ...roles.map((r) => [r, r])].map(([v, t]) => el('button', { class: 'chip', 'aria-pressed': String(FSEL.role === v),
          onclick: () => { FSEL.role = v; store.set('fcsel', FSEL); draw(); } }, t))) : null,
        (FSEL.group || FSEL.sub || FSEL.sd || FSEL.code || FSEL.role) ? el('button', { class: 'linkbtn', onclick: () => { Object.assign(FSEL, { group: '', sub: '', sd: '', code: '', role: '' }); store.set('fcsel', FSEL); draw(); } }, 'Clear filters') : null);
      sub.textContent = `${fmt.n(rows.length)} articles${missing ? ` (${fmt.n(missing)} without a forecast)` : ''}. Our forecast from ${f.start}; each week is split across months by day. Units in each article’s base unit (KG, PC…).`;
      const basis = FCV.basis, M_ = f.months;
      const tot = M_.map((_, i) => d3.sum(rows, (x) => val(x, basis)[i]));
      kp.replaceChildren(...M_.map((m, i) => kpi(m, FCV.what === 'units' ? fmt.n(tot[i], 0) : fmt.usd(tot[i]), FCV.what === 'units' ? 'units, all articles shown' : 'sales with IVA')),
        kpi('Dec – Mar', FCV.what === 'units' ? fmt.n(d3.sum(tot), 0) : fmt.usd(d3.sum(tot)), basis === 'now' ? 'at today’s price' : 'at the recommended price'));
      bar.replaceChildren(el('div', { class: 'xr-top' }, el('div', { class: 'chips' }, seg('what', [['units', 'Units'], ['sales', 'Sales US$']]), seg('basis', [['now', 'At today’s price'], ['new', 'At the recommended price']])),
        el('div', { class: 'xr-view' }, el('button', { class: 'btn', onclick: () => csvDownload('forecast_by_month.csv', [['Article Code', 'code'], ['Article', 'name'], ['Role', (x) => x.role || ''], ['Unit', (x) => f.skus[x.code].uom],
          ...M_.map((m, i) => [`${m} units (today's price)`, (x) => f.skus[x.code].now[i]]), ...M_.map((m, i) => [`${m} units (recommended price)`, (x) => f.skus[x.code].new[i]]),
          ...M_.map((m, i) => [`${m} sales US$ (today's price)`, (x) => f.skus[x.code].rev_now[i]]), ...M_.map((m, i) => [`${m} sales US$ (recommended price)`, (x) => f.skus[x.code].rev_new[i]])], rows) }, '↓ CSV'), view.btns)));
      const cols = [['Article\nCode', (x) => x.code], ['Description', (x) => x.name], ['Role', (x) => x.role || '–'], ['Unit', (x) => f.skus[x.code].uom || '–'],
        ...M_.map((m, i) => [m, (x) => show(val(x, basis)[i]), 1]), ['Dec – Mar', (x) => show(d3.sum(val(x, basis))), 1]];
      if (basis === 'new') cols.push(['vs today’s\nprice', (x) => { const a = d3.sum(val(x, 'new')), b = d3.sum(val(x, 'now')); return b ? el('span', { class: a < b ? 'down' : a > b ? 'up' : '' }, fmt.pct((a / b - 1) * 100, 1)) : '–'; }, 1]);
      const groups = [['Article', 4, 0], [`Forecast by month, ${FCV.what === 'units' ? 'units' : 'sales US$'} ${basis === 'now' ? 'at today’s price' : 'at the recommended price'}`, cols.length - 4, 1]];
      tbl.replaceChildren(el('div', { class: 'xr-wrap' }, xrTint(el('table', { class: 'xr' },
        el('thead', {}, el('tr', { class: 'xr-groups' }, groups.map(([g, n, k]) => el('th', { colspan: n, class: 'xr-g' + k }, g))),
          el('tr', {}, cols.map(([h, , n], i) => el('th', { class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (n ? 'num' : '') }, h)))),
        el('tbody', {}, rows.map((x) => el('tr', { onclick: () => openSku(x.code) }, cols.map(([, g, n], i) => el('td', { class: (i < 2 ? 'xr-stick' + i + ' ' : '') + (n ? 'num' : '') }, g(x))))))))));
      xrTopScroll(tbl);
    }
    draw();
    sec.append(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Forecast by month, to March'), sub)), flt, kp, bar, tbl);
    view.apply();
  });
  return sec;
}
V.forecast = () => {
  const t = FC.t; const out = el('div', { style: 'display:grid;gap:18px' });
  const chart = el('div', { class: 'chart' });
  const seg = el('div', { class: 'seg' }, ['current', 'upload'].map((k) => el('button', { 'aria-pressed': String(FC.source === k), onclick: () => { FC.source = k; flowChanged('forecast'); render(); } }, k === 'current' ? 'Use the current forecast' : 'Upload my forecast')));
  const fcCard = el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Forecast'), el('p', { class: 'sub' }, 'Units each article will sell in the next 52 weeks at today’s price')), seg));
  if (FC.source === 'current') {
    fcCard.append(el('div', { class: 'banner info' }, `Our forecast: ${fmt.n(SKUS.filter((s) => s.units > 0).length)} articles, a blend of machine learning and the seasonal path (weekly error about ${fmt.pct(M.forecast[0].Mean_WAPE_week, 0, false)}, 13-week error ${fmt.pct(M.forecast[0].Mean_WAPE_13w, 0, false)}). Month by month below.`));
  } else {
    const file = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: (e) => readFile(e.target.files[0]) });
    const drop = el('div', { class: 'drop', onclick: () => file.click(), ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); readFile(e.dataTransfer.files[0]); } },
      el('b', {}, 'Drop a CSV here or click to choose'), el('div', { class: 'note', style: 'margin-top:6px' }, 'Columns: SKU_Code and Units_52w (one row per article), or SKU_Code, Week_Start and Units (weekly rows, added up). Same units as the template.'));
    const tmpl = el('button', { class: 'btn', onclick: () => csvDownload('fresmart_forecast_template.csv', [['SKU_Code', 'code'], ['Article', 'name'], ['MainGroup', 'group'], ['SubGroup', 'sub'], ['ShortDesc', 'sd'], ['Units_52w', (r) => Math.round(r.units)]], SKUS.filter((s) => s.shelf && s.units > 0)) }, '↓ Template with our forecast');
    fcCard.append(drop, file, el('div', { class: 'toolbar' }, tmpl, FC.upload ? el('button', { class: 'btn', onclick: () => { FC.upload = null; FC.info = null; flowChanged('forecast'); render(); } }, 'Clear upload') : null));
    if (FC.info) { const i = FC.info;
      fcCard.append(el('div', { class: 'banner ' + (i.matched ? 'ok' : 'warn') }, `${i.name}: ${fmt.n(i.rows)} rows, ${fmt.n(i.matched)} articles matched, ${fmt.n(i.unmatched)} codes not found${i.bad ? `, ${fmt.n(i.bad)} rows unreadable` : ''}. Matched articles: ${fmt.n(i.theirs)} units vs ${fmt.n(i.ours)} in our forecast (${fmt.pct((i.theirs / i.ours - 1) * 100)}).`));
      if (i.diff.length) fcCard.append(dataTable({ rows: i.diff, cols: [{ h: 'Article', f: (r) => artCell(r.s) }, { h: 'Our forecast', num: 1, f: (r) => fmt.n(r.ours) }, { h: 'Yours', num: 1, f: (r) => fmt.n(r.theirs) }, { h: 'Difference', num: 1, f: (r) => fmt.pct((r.theirs / r.ours - 1) * 100) }] })); }
    if (FC.error) fcCard.append(el('div', { class: 'banner warn' }, FC.error));
  }
  function readFile(f) { if (!f) return; const rd = new FileReader(); rd.onload = () => { try { const p = parseForecast(String(rd.result)); const m = new Map(); let unmatched = 0;
      p.map.forEach((u, c) => { if (BY_CODE.has(c)) m.set(c, u); else unmatched++; });
      const diff = [...m.entries()].map(([c, u]) => ({ s: BY_CODE.get(c), ours: BY_CODE.get(c).units, theirs: u })).filter((r) => r.ours > 0).sort((a, b) => Math.abs(b.theirs - b.ours) - Math.abs(a.theirs - a.ours)).slice(0, 10);
      FC.upload = m; FC.error = null; FC.info = { name: f.name, rows: p.rows, bad: p.bad, matched: m.size, unmatched, theirs: d3.sum([...m.entries()].filter(([c]) => BY_CODE.get(c).units > 0), ([, u]) => u), ours: d3.sum([...m.keys()], (c) => BY_CODE.get(c).units || 0) || 1, diff };
    } catch (e) { FC.error = `Could not read ${f.name}: ${e.message}.`; } flowChanged('forecast'); render(); }; rd.readAsText(f); }
  const num = (key, label, hint, step = 1) => el('label', { class: 'field' }, label, el('input', { class: 'inp', type: 'number', step, min: 0, value: t[key], disabled: TARGET_LOCKED || null, oninput: (e) => { t[key] = e.target.value === '' ? '' : +e.target.value; store.set('target', t); flowChanged('forecast'); } }), el('span', { class: 'hint' }, hint));
  const chk = (key, label) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t[key] || null, disabled: TARGET_LOCKED || null, onchange: (e) => { t[key] = e.target.checked; store.set('target', t); flowChanged('forecast'); } }), label);
  const tgCard = el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Target and limits'), el('p', { class: 'sub' }, 'Set the profit you want and the limits; leave the target empty to get the most profit within the limits')), TARGET_LOCKED ? el('span', { class: 'pill' }, '🔒 Locked') : null),
    TARGET_LOCKED ? el('div', { class: 'banner info' }, `Locked for now. The plan is the official optimiser run (rises up to 8%, low-confidence up to 5%, basket up to 1.8%, Sakidila +5% floor on imported KVIs): gain ${fmt.usd(M.plan.gain)} a year. Confirm this step to continue.`) : null,
    el('div', { class: 'form-grid' }, el('label', { class: 'field' }, 'Profit gain target, US$ per year', el('input', { class: 'inp', type: 'number', step: 50000, min: 0, placeholder: 'e.g. 1500000', value: t.target, disabled: TARGET_LOCKED || null, oninput: (e) => { t.target = e.target.value; store.set('target', t); flowChanged('forecast'); } }), el('span', { class: 'hint' }, `the official plan gains ${fmt.usd(M.plan.gain)}`)),
      num('maxRise', 'Biggest price rise, %', 'any article'), num('lowRise', 'Biggest rise, low-confidence articles, %', 'less evidence, smaller steps'), num('unitCap', 'Most units an article may lose, %', 'per article, likely case'),
      num('basket', 'Basket rise cap, %', 'sales-weighted, all articles', 0.1)),
    el('div', { class: 'toolbar' }, chk('holdKvi', 'Hold everyday KVIs (112 articles)'), chk('cuts', 'Allow price cuts'),
      el('button', { class: 'btn primary', style: 'margin-left:auto', disabled: TARGET_LOCKED || null, title: TARGET_LOCKED ? 'Locked for now' : null, onclick: () => { FC.result = planWith(t, FC.source === 'upload' ? FC.upload : null); flowChanged('forecast'); FC.stale = false; render(); } }, 'Build my plan')));
  out.append(fcCard, monthCard(), tgCard);
  if (FC.result && !TARGET_LOCKED) { const r = FC.result;
    out.append(el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Your plan'), el('p', { class: 'sub' }, `${r.source === 'upload' ? 'Your uploaded forecast' : 'Current forecast'} · rises ≤ ${r.t.maxRise}% (low confidence ≤ ${r.t.lowRise}%) · units ≤ −${r.t.unitCap}% · basket ≤ ${r.t.basket}%`)),
        el('button', { class: 'btn primary', onclick: () => { PL.plan = 'custom'; go('prices'); } }, 'See it in Recommended price →')),
      r.met === false ? el('div', { class: 'banner warn' }, `The target of ${fmt.usd(r.target)} cannot be reached within these limits; the best is ${fmt.usd(r.gain)}. Loosen a limit or lower the target.`)
        : r.met ? el('div', { class: 'banner ok' }, `Target of ${fmt.usd(r.target)} reached with the gentlest prices that still get there.`) : null,
      el('div', { class: 'kpis' }, kpi('Gain, likely', fmt.usd(r.gain), `official plan ${fmt.usd(M.plan.gain)}`), kpi('Gain, cautious', fmt.usd(r.gainS), 'customers react 1.5x'), kpi('Price rises', fmt.n(r.rises), `${fmt.n(r.cuts)} cuts`),
        kpi('Basket rise', fmt.pct(r.basket, 2), `cap ${r.t.basket}%`), kpi('Units', fmt.pct(r.unitsPct), 'articles priced')),
      el('p', { class: 'note' }, 'Your plan is built here in the browser from each article’s own sales: it leaves out shoppers switching between brands, the sub-group profit check and shelf-price endings, so it differs a little from the official plan. To make it official, the optimiser is re-run in Python with your forecast and limits.'))); }
  return [head('Step 4', 'Forecast & target', 'Use our forecast or upload your own, set the profit you want and the limits, and build a plan.'), out];
};

// ---------------------------------------------------------------- 5. Promotions
const PROMO = store.get('promo', { items: [], disc: 10, weeks: 2, start: '' });
const PSEL = { group: '', sub: '', sd: '', code: '', q: '' };
function promoCalc(s, disc, weeks) {
  if (!simulate(s, 0)) return null;
  const wk = s.units / 52, d = -disc / 100;
  const u = (e) => wk * Math.pow(1 + d, e);
  const uL = u(s.e_cut), uLo = u(s.e_cut * 0.67), uHi = u(s.e_cut * 1.5);
  const m0 = s.p_net - s.cost, m1 = s.p_net * (1 + d) - s.cost;
  const own = (uu) => (uu * m1 - wk * m0) * weeks / FX;
  const cannib = (uu) => (s.div || 0) * Math.max(0, uu - wk) * m0 * weeks / FX;
  return { wk, units: uL * weeks, extra: (uL - wk) * weeks, extraPct: (uL / wk - 1) * 100, promoPrice: s.price * (1 + d), own: own(uL), net: own(uL) - cannib(uL),
    netLo: own(uLo) - cannib(uLo), netHi: own(uHi) - cannib(uHi), revExtra: (uL * s.p_net * (1 + d) - wk * s.p_net) * weeks / FX, giveaway: wk * s.p_net * disc / 100 * weeks / FX, belowCost: m1 < 0 };
}
const promosPage = () => {
  const out = el('div', { style: 'display:grid;gap:18px' });
  const save = () => { store.set('promo', PROMO); flowChanged('promos'); };
  const add = (codes) => { codes.forEach((c) => { if (!PROMO.items.some((i) => i.code === c)) PROMO.items.push({ code: c, disc: PROMO.disc, weeks: PROMO.weeks }); }); save(); render(); };
  const pick = el('section', { class: 'card' }); out.append(pick);
  function drawPick() {
    const pool = SKUS.filter((s) => s.shelf && simulate(s, 0) && inSel(s, PSEL) && (!PSEL.q || s.name.toLowerCase().includes(PSEL.q) || s.code.includes(PSEL.q))).sort((a, b) => b.rev - a.rev);
    pick.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Choose articles'), el('p', { class: 'sub' }, 'Filter, then add articles to the promotion'))),
      hierFilter(PSEL, drawPick), el('input', { class: 'inp', type: 'search', placeholder: 'Search name or code', value: PSEL.q, oninput: (e) => { PSEL.q = e.target.value.trim().toLowerCase(); drawPick(); } }),
      el('div', { class: 'tablebox short' }, el('table', { class: 't' }, el('tbody', {}, pool.slice(0, 40).map((s) => el('tr', {}, el('td', {}, artCell(s)), el('td', { class: 'num' }, fmt.kz(s.price)),
        el('td', { class: 'num' }, pill(bandOf(s.e_cut), BAND_TONE[bandOf(s.e_cut)])), el('td', { class: 'num' }, PROMO.items.some((i) => i.code === s.code) ? pill('Added', 'ok') : el('button', { class: 'btn', onclick: () => add([s.code]) }, '+ Add'))))))),
      el('div', { class: 'toolbar' }, el('span', { class: 'note' }, `${fmt.n(pool.length)} articles on the shelf match${pool.length > 40 ? '; showing the 40 biggest' : ''}`),
        pool.length ? el('button', { class: 'btn', style: 'margin-left:auto', onclick: () => add(pool.slice(0, 25).map((s) => s.code)) }, `+ Add top ${Math.min(25, pool.length)}`) : null));
  }
  drawPick();
  const rows = PROMO.items.map((i) => ({ ...i, s: BY_CODE.get(i.code) })).filter((r) => r.s).map((r) => ({ ...r, c: promoCalc(r.s, r.disc, r.weeks) })).filter((r) => r.c);
  const T = { own: d3.sum(rows, (r) => r.c.own), net: d3.sum(rows, (r) => r.c.net), lo: d3.sum(rows, (r) => r.c.netLo), hi: d3.sum(rows, (r) => r.c.netHi), extra: d3.sum(rows, (r) => r.c.extra), rev: d3.sum(rows, (r) => r.c.revExtra), give: d3.sum(rows, (r) => r.c.giveaway) };
  const warn = (r) => [r.c.belowCost ? pill('Below cost', 'bad') : null, r.s.kvi ? pill('Everyday KVI', 'plum') : null, (r.s.supply_risk || r.s.stockout >= 20) ? pill('Short supply', 'bad') : null,
    r.s.chg > 0 ? pill('Rise planned', 'warn') : null, r.s.conf === 'Low' ? pill('Low confidence', 'warn') : null].filter(Boolean);
  const setAll = el('div', { class: 'toolbar' }, el('label', { class: 'field' }, 'Discount, %', el('input', { class: 'inp', type: 'number', min: 1, max: 60, value: PROMO.disc, oninput: (e) => { PROMO.disc = +e.target.value; save(); } })),
    el('label', { class: 'field' }, 'Weeks', el('input', { class: 'inp', type: 'number', min: 1, max: 12, value: PROMO.weeks, oninput: (e) => { PROMO.weeks = +e.target.value; save(); } })),
    el('label', { class: 'field' }, 'Start', el('input', { class: 'inp', type: 'date', value: PROMO.start, onchange: (e) => { PROMO.start = e.target.value; save(); } })),
    el('button', { class: 'btn', style: 'align-self:end', onclick: () => { PROMO.items.forEach((i) => { i.disc = PROMO.disc; i.weeks = PROMO.weeks; }); save(); render(); } }, 'Apply to all'),
    rows.length ? el('button', { class: 'btn', style: 'align-self:end', onclick: () => csvDownload('fresmart_promotion.csv', [['Code', (r) => r.code], ['Article', (r) => r.s.name], ['MainGroup', (r) => r.s.group], ['SubGroup', (r) => r.s.sub], ['ShortDesc', (r) => r.s.sd],
      ['Shelf price Kz', (r) => r.s.price], ['Promo price Kz', (r) => r.c.promoPrice.toFixed(2)], ['Discount %', 'disc'], ['Weeks', 'weeks'], ['Start', () => PROMO.start], ['Extra units', (r) => Math.round(r.c.extra)], ['GP change own USD', (r) => Math.round(r.c.own)], ['GP change net USD', (r) => Math.round(r.c.net)]], rows) }, '↓ Export CSV') : null,
    rows.length ? el('button', { class: 'btn', style: 'align-self:end', onclick: () => { PROMO.items = []; save(); render(); } }, 'Clear list') : null);
  out.append(el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Promotion'), el('p', { class: 'sub' }, `${fmt.n(rows.length)} articles${PROMO.start ? ' · from ' + PROMO.start : ''}`))), setAll,
    rows.length ? el('div', { class: 'kpis' }, kpi('Extra units', fmt.n(T.extra), 'over the promotion'), kpi('Extra revenue', fmt.usdSigned(T.rev), 'after IVA'), kpi('Discount given away', fmt.usd(T.give), 'on the units you would sell anyway'),
      kpi('Gross profit, own', fmt.usdSigned(T.own), 'these articles only', T.own < 0 ? 'down' : 'up'), kpi('Gross profit, net', fmt.usdSigned(T.net), `after switching from rivals; range ${fmt.usdSigned(Math.min(T.lo, T.hi))} to ${fmt.usdSigned(Math.max(T.lo, T.hi))}`, T.net < 0 ? 'down' : 'up')) : el('p', { class: 'empty' }, 'Add articles above to plan a promotion.'),
    rows.length ? dataTable({ rows, cols: [{ h: 'Article', f: (r) => artCell(r.s) }, { h: 'Price → promo', num: 1, f: (r) => el('div', {}, el('div', { class: 'muted', style: 'text-decoration:line-through' }, fmt.kz(r.s.price)), el('b', {}, fmt.kz(r.c.promoPrice))) },
      { h: 'Discount %', num: 1, f: (r) => el('input', { class: 'inline-inp', type: 'number', min: 1, max: 60, value: r.disc, onchange: (e) => { PROMO.items.find((i) => i.code === r.code).disc = +e.target.value; save(); render(); } }) },
      { h: 'Weeks', num: 1, f: (r) => el('input', { class: 'inline-inp', type: 'number', min: 1, max: 12, value: r.weeks, onchange: (e) => { PROMO.items.find((i) => i.code === r.code).weeks = +e.target.value; save(); render(); } }) },
      { h: 'Units lift', num: 1, f: (r) => fmt.pct(r.c.extraPct, 0) }, { h: 'GP, own', num: 1, f: (r) => el('span', { class: r.c.own < 0 ? 'down' : 'up' }, fmt.usdSigned(r.c.own)) },
      { h: 'GP, net', num: 1, f: (r) => el('b', { class: r.c.net < 0 ? 'down' : 'up' }, fmt.usdSigned(r.c.net)) }, { h: 'Watch', f: (r) => el('div', { class: 'chips' }, warn(r)) },
      { h: '', f: (r) => el('button', { class: 'btn', onclick: () => { PROMO.items = PROMO.items.filter((i) => i.code !== r.code); save(); render(); } }, 'Remove') }] }) : null,
    el('p', { class: 'note' }, 'Estimated from each article’s price-cut elasticity; the range uses customers reacting a third less to 1.5x more. Fresmart’s promotion history is not in the data yet, so short promotions may lift more (stock-up buying) or less than shown. "Net" takes off the profit of sales that switch over from sub-group rivals.')));
  return [head('Step 6', 'Promotions', 'Try a promotion: pick articles, a discount and the weeks, and see units and profit before it runs.'), out];
};

const PL = { q: '', wave: '', role: '', group: '', sub: '', sd: '', code: '', conf: '', dir: 'changed', plan: 'official' };
/* the plan shown: official (pipeline) or the user's own (Forecast & target page), as per-article rows */
function planRows() {
  if (PL.plan !== 'custom' || !FC.result) return SKUS;
  return SKUS.map((s) => { const o = FC.result.pick.get(s.code); const d = o ? o.d : 0;
    return { ...s, chg: d, new_price: s.price ? s.price * (1 + d / 100) : s.price, gain: o ? o.gain : 0, gain_c: o ? o.gainS : 0, units_chg: o ? o.unitsPct : 0,
      m_new: s.p_net ? (s.p_net * (1 + d / 100) - s.cost) / (s.p_net * (1 + d / 100)) * 100 : s.m_now, wave: o ? 'Your plan' : 'Hold', reason: o ? `Your plan: ${fmt.pct(d, 0)} (built on the Forecast & target page)` : 'Your plan: no change' }; });
}
// the period on the Recommended price page: the new prices run from the start date to the end date (data/plan_weekly.json)
let PW;
const PER = store.get('period', { from: '', to: '' });
function loadPW() { return PW !== undefined ? Promise.resolve(PW) : getJSON('data/plan_weekly.json').then((j) => { PW = j; return j; }).catch(() => { PW = null; return null; }); }
const dayMs = 864e5, iso = (d) => d.toISOString().slice(0, 10), utc = (t) => new Date(t + 'T00:00:00Z');
function perBounds() { const a = utc(PW.weeks[0]), b = new Date(utc(PW.weeks[PW.weeks.length - 1]).getTime() + 6 * dayMs); return [a, b]; }
function perFix() {   // the planning week: today (the planning date) and the 6 days after it, kept inside the forecast; always set
  const [lo, hi] = perBounds(), today = utc(iso(new Date()));
  let a = today < lo ? lo : today > hi ? new Date(hi.getTime() - 6 * dayMs) : today;
  const b = new Date(Math.min(a.getTime() + 6 * dayMs, hi.getTime()));
  PER.from = iso(a); PER.to = iso(b); PER.locked = true; store.set('period', PER);
}
function perVals(code) {   // sums over the days of each forecast week that fall inside the period
  const w = PW && PW.skus[code]; if (!w) return { pg: 0, pgc: 0, pun: 0, pu1: 0 };
  const a = utc(PER.from).getTime(), b = utc(PER.to).getTime() + dayMs; let pg = 0, pgc = 0, pun = 0, pu1 = 0;
  PW.weeks.forEach((d, i) => { const s0 = utc(d).getTime(), e0 = s0 + 7 * dayMs, ov = Math.max(0, Math.min(e0, b) - Math.max(s0, a)) / (7 * dayMs);
    if (ov > 0) { pg += w.g[i] * ov; pgc += w.gc[i] * ov; pun += w.un[i] * ov; pu1 += w.u1[i] * ov; } });
  return { pg, pgc, pun, pu1 };
}
V.prices = () => {
  if (PW === undefined) { loadPW().then(() => render()); return [head('Step 5', 'Recommended price', 'Loading…')]; }
  const clsOn = SETK === 'import';                                    // store-class price sets: only the other imports (not KVI, Power SKU, SOPH)
  if (clsOn && CP === undefined) { loadCP().then(() => render()); return [head('Step 5', 'Recommended price', 'Loading…')]; }
  const qc = new URLSearchParams(location.search).get('cls'); if (qc && clsOn && !PL.qcDone) { PL.cls = qc; PL.qcDone = true; }   // ?cls=A deep link
  if (!clsOn || !['A', 'B', 'C', 'P'].includes(PL.cls)) PL.cls = '';
  if (PW) perFix();
  if (PL.plan === 'custom' && !FC.result) PL.plan = 'official';
  PL.wave = ''; PL.conf = '';   // no wave / confidence filter on this page
  const plSec = el('section', { class: 'card xr-card pl-card' }), plView = xrView(plSec);
  const cpBy = clsOn && CP ? new Map(CP.items.map((x) => [x.Code, x])) : new Map();
  const all = planRows().map((r) => { const o = Object.assign({}, r, PW ? perVals(r.code) : { pg: r.gain, pgc: r.gain_c, pun: 0, pu1: 0 });
    const k0 = PL.cls && PL.plan !== 'custom' ? cpBy.get(r.code) : null, k = k0 && k0.Class_Pricing ? k0 : null;   // one store class: its own price set (other imports)
    if (k) { const c = PL.cls, f = PW ? perShare(r.code) : 1, sh = (k[`Share_${c}_%`] || 0) / 100, d = k[`Change_${c}_%`] || 0;
      Object.assign(o, { chg: +d.toFixed(2), new_price: k[`Price_${c}_KZ`], pg: (k[`GP_gain_${c}_$`] || 0) * f, pgc: (k[`GP_gain_${c}_$`] || 0) * f * 0.9, pun: o.pun * sh, pu1: o.pun * sh * (1 + (k[`Units_${c}_chg_%`] || 0) / 100),
        m_new: o.p_net ? (o.p_net * (1 + d / 100) - o.cost) / (o.p_net * (1 + d / 100)) * 100 : o.m_new, cls_note: k[`Why_${c}`],
        cls_lo: k[`Range_${c}_Low_KZ`], cls_hi: k[`Range_${c}_High_KZ`], cls_base: k.Price_C_KZ }); }
    return o; });
  const days = PW ? Math.round((utc(PER.to) - utc(PER.from)) / dayMs) + 1 : 364;
  const count = el('span', { class: 'count' });
  const filt = () => all.filter((s) => (!PL.cls || s.cls_base != null) && (!PL.q || s.name.toLowerCase().includes(PL.q) || s.code.includes(PL.q)) && inSel(s, PL) && (!PL.wave || s.wave === PL.wave)
    && (!PL.conf || s.conf === PL.conf) && (!PL.role || s.role === PL.role) && (PL.dir === 'all' || (PL.dir === 'changed' && s.chg !== 0) || (PL.dir === 'held' && s.chg === 0 && s.shelf) || (PL.dir === 'flags' && s.flags > 0 && s.chg !== 0) || (PL.dir === 'off' && !s.shelf)));
  const cols = [
    { h: 'Article', key: 'name', f: artCell },
    { h: 'Today', key: 'price', num: 1, f: (r) => fmt.kz(r.price) }, { h: 'Recommended', key: 'new_price', num: 1, f: (r) => {
      const main = r.chg ? el('b', {}, fmt.kz(r.new_price)) : fmt.kz(r.price);
      if (r.cls_lo == null || !(PL.cls === 'A' || PL.cls === 'B')) return main;
      return el('div', { class: 'cp-cell2', title: r.cls_note || '' }, main, el('div', { class: 'cp-range' }, `best range ${fmt.n(r.cls_lo, 2)} – ${fmt.n(r.cls_hi, 2)}`),
        el('div', { class: 'cp-range' }, `base (C, P) ${fmt.n(r.cls_base, 2)}`)); } },
    { h: 'Change', key: 'chg', num: 1, f: (r) => chgPill(r.chg) }, { h: 'Units in the week', key: 'pu1', num: 1, f: (r) => r.chg && r.pun ? fmt.pct((r.pu1 / r.pun - 1) * 100) : '–' },
    { h: 'Margin now → new', key: 'm_now', num: 1, f: (r) => r.m_now == null ? '–' : r.chg ? `${r.m_now.toFixed(1)}% → ${r.m_new.toFixed(1)}%` : `${r.m_now.toFixed(1)}%` },
    { h: 'Gain in the week', key: 'pg', num: 1, f: (r) => Math.abs(r.pg) >= 0.5 ? fmt.usdSigned(r.pg) : '–' },
  ];
  const table = dataTable({ cols, rows: filt(), sort: { k: 'pg', dir: -1 }, onRow: (r) => openSku(r.code), pageSize: 100,
    groups: [['Article', 1, 0], ['Today', 1, 2], ['Recommended', 2, 1], ['Effect in the planning week', 3, 3]] });
  /* knock-on of these price changes on linked articles in other families (cross_links.json), first-order: each change on its own */
  const knock = (rs) => CROSS ? d3.sum(rs.filter((r) => r.chg), (r) => knockOn(r, r.chg / 100, PW ? perShare : () => 1).gp) : null;
  const refresh = () => { const rs = filt(); table.update(rs); const k = knock(rs);
    count.textContent = `${fmt.n(rs.length)} articles · their gain ${fmt.usd(d3.sum(rs, (r) => r.pg))} in the planning week` + (k ? ` · knock-on on linked articles in other families ${fmt.usdSigned(k)}` : ''); };
  if (CROSS === undefined) loadCross().then(() => refresh());
  const chip = (key, val, label, n) => { const b = el('button', { class: 'chip', 'aria-pressed': String(PL[key] === val), onclick: () => { PL[key] = val; b.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); refresh(); } }, label, n != null ? el('span', { class: 'n' }, fmt.n(n)) : null); return b; };
  const sel = (key, label, opts) => el('select', { class: 'sel', 'aria-label': label, onchange: (e) => { PL[key] = e.target.value; refresh(); } }, el('option', { value: '' }, label), opts.map((o) => el('option', { value: o, selected: PL[key] === o || null }, o)));
  const exportBtn = el('button', { class: 'btn', onclick: () => csvDownload(PL.plan === 'custom' ? 'fresmart_recommended_prices_your_plan.csv' : 'fresmart_recommended_prices.csv', [['Code', 'code'], ['Article', 'name'], ['MainGroup', 'group'], ['SubGroup', 'sub'],
    ['ShortDesc', 'sd'], ['Shelf price today Kz', 'price'], ['Recommended price Kz', (r) => (r.chg ? r.new_price : r.price)], ['Change %', (r) => r.chg.toFixed(2)], ['Units change %', 'units_chg'], ['Margin now %', 'm_now'], ['Margin new %', 'm_new'],
    ['Store class', () => PL.cls ? `Class ${PL.cls}` : 'All stores'], ['Period start', () => PER.from], ['Period end', () => PER.to], ['GP gain in period USD', (r) => Math.round(r.pg)], ['GP gain in period cautious USD', (r) => Math.round(r.pgc)], ['Units in period today', (r) => Math.round(r.pun)], ['Units in period new price', (r) => Math.round(r.pu1)], ['GP gain 52w USD', 'gain'], ['Confidence', 'conf'], ['Wave', 'wave'], ['Role', 'role'], ['Import', 'imp'], ['Price date', 'price_date'], ['Reason', 'reason']], filt()) }, '↓ Export CSV');
  const planSeg = el('div', { class: 'seg' }, el('button', { 'aria-pressed': String(PL.plan === 'official'), onclick: () => { PL.plan = 'official'; render(); } }, 'Official plan'),
    el('button', { 'aria-pressed': String(PL.plan === 'custom'), disabled: FC.result ? null : true, title: FC.result ? null : 'Build a plan on the Forecast & target page first', onclick: () => { PL.plan = 'custom'; render(); } }, 'Your plan'));
  const hier = el('div', {});
  const drawHier = () => { hier.replaceChildren(hierFilter(PL, () => { drawHier(); refresh(); })); };
  drawHier();
  const dirChips = el('div', { class: 'chips' }, chip('dir', 'changed', 'Price changes', all.filter((s) => s.chg).length), chip('dir', 'held', 'On shelf, held', all.filter((s) => !s.chg && s.shelf).length),
    chip('dir', 'flags', 'Changes with flags', all.filter((s) => s.chg && s.flags > 0).length), chip('dir', 'off', 'Not on shelf', all.filter((s) => !s.shelf).length), chip('dir', 'all', 'All', all.length));
  later(refresh);
  return [head('Step 5', 'Recommended price', 'Today’s shelf price and the recommended price for every active article, with its expected effect. Click a row for the full detail.', planSeg, exportBtn),
    PL.cls ? el('div', { class: 'banner info' }, el('b', {}, `Class ${PL.cls} stores`), PL.cls === 'A' || PL.cls === 'B'
      ? ` (${CP.summary.stores[PL.cls]} stores): their own price set for the other imported articles, from how their customers react to price; KVIs, Power SKUs and SOPH keep one base price in every store. Units and gain are for this class’s sales only (base articles: whole chain). See Store class prices for the details.`
      : ` (${CP.summary.stores[PL.cls]} stores): the base price (the plan’s recommended price). Units and gain are for this class’s sales only.`) : null,
    PL.plan === 'custom' ? el('div', { class: 'banner info' }, `Showing your plan from the Forecast & target page: ${fmt.n(FC.result.rises)} rises, gain ${fmt.usd(FC.result.gain)} a year. It is built from each article’s own sales, without brand switching or price endings.`) : null,
    periodCard(all, days),
    (plView.apply(), plSec.append(hier, dirChips,
      el('div', { class: 'toolbar' }, el('input', { class: 'inp grow', type: 'search', placeholder: 'Search name or code', value: PL.q, oninput: (e) => { PL.q = e.target.value.trim().toLowerCase(); refresh(); } }),
        clsOn && CP ? el('select', { class: 'sel cls-sel', 'aria-label': 'Store class', title: 'Store class price set (imported articles)', onchange: (e) => { PL.cls = e.target.value; render(); } },
          [['', 'All stores (base price)'], ['A', `Class A stores (${CP.summary.stores.A})`], ['B', `Class B stores (${CP.summary.stores.B})`], ['C', `Class C stores (${CP.summary.stores.C}, base)`], ['P', `Class P stores (${CP.summary.stores.P}, base)`]]
            .map(([v, label]) => el('option', { value: v, selected: PL.cls === v || null }, label))) : null,
        count, plView.btns),
      table), plSec)];
};

function periodCard(all, days) {   // the planning week (fixed: today + 6 days), shown in one line
  if (!PW) return el('div', { class: 'banner warn' }, 'No weekly plan data (run scripts/build_studio_data.py): gains are for 52 weeks.');
  const g = d3.sum(all, (r) => r.pg), gc = d3.sum(all, (r) => r.pgc), fd = (d) => d3.utcFormat('%d %b %Y')(utc(d));
  return el('div', { class: 'banner info' }, el('b', {}, `Planning week: ${fd(PER.from)} – ${fd(PER.to)}`), ` (${fmt.n(days)} days from today). Gains and units are for this week: GP ${fmt.usdSigned(g)}, cautious ${fmt.usdSigned(gc)}, ${SETK === 'all' ? 'all articles' : (SETS.find(([k]) => k === SETK) || [, ''])[1]}.`);
}
const SIM = { code: null, d: 0 };
/* simulator, group mode: every article of a sub group or short description at once, over the planning week */
const GS = Object.assign({ mode: 'one', d: 0, over: {} }, store.get('gsim', {}));
const GSEL = Object.assign({ group: '', sub: '', sd: '', code: '' }, store.get('gsel', {}));
const gsSave = () => { store.set('gsim', GS); store.set('gsel', GSEL); };
function perShare(code) {   // share of the article's 52-week units that falls in the planning week
  const w = PW && PW.skus[code]; if (!w) return (utc(PER.to) - utc(PER.from) + dayMs) / (364 * dayMs);
  const all = d3.sum(w.un); return all ? perVals(code).pun / all : 0;
}
function groupSim() {
  if (PW) perFix();
  const out = el('div', { style: 'display:grid;gap:18px' });
  const pool = SKUS.filter((x) => x.shelf && simulate(x, 0));
  const filt = el('section', { class: 'card' }), body = el('div', { style: 'display:grid;gap:18px' });
  out.append(filt, body);
  const fd = (d) => d3.utcFormat('%d %b %Y')(utc(d));
  function draw() {
    filt.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Choose the articles'),
      el('p', { class: 'sub' }, 'Pick a sub group, or narrow to a short description: every article in it is shown at once'))),
      hierFilter(GSEL, () => { GS.over = {}; gsSave(); draw(); }));
    if (!GSEL.sub && !GSEL.sd) { body.replaceChildren(el('div', { class: 'banner info' }, 'Choose a sub group (and a short description if you like) to see its articles.')); return; }
    const arts = pool.filter((x) => inSel(x, GSEL)).sort((a, b) => b.rev - a.rev);
    if (!arts.length) { body.replaceChildren(el('div', { class: 'banner warn' }, 'No article on the shelf with a price effect in this selection.')); return; }
    const dOf = (x) => GS.over[x.code] != null ? GS.over[x.code] : GS.d;
    const rows = arts.map((x) => { const f = perShare(x.code), d = dOf(x), p = simulate(x, d / 100), r = simulate(x, (x.chg || 0) / 100);
      return { x, d, p, r, f, gain: p.gain * f, gainS: p.gainS * f, gainO: p.gainO * f, gp: p.gp * f, u0: x.units * f, u1: p.units * f, rgain: r.gain * f, ru1: r.units * f }; });
    // the best single change for the whole selection (likely gain in the period), inside -15..+15
    const best = d3.range(-15, 16).map((d) => [d, d3.sum(arts, (x) => simulate(x, d / 100).gain * perShare(x.code))]).sort((a, b) => b[1] - a[1])[0];
    const tot = (k) => d3.sum(rows, (r) => r[k]), u0 = tot('u0');
    const basket = (k) => d3.sum(rows, (r) => r.x.rev * (k === 'you' ? r.d : (r.x.chg || 0))) / d3.sum(rows, (r) => r.x.rev);
    const slider = el('input', { class: 'slider', type: 'range', min: -15, max: 15, step: 1, value: GS.d, 'aria-label': 'Price change for all articles', oninput: (e) => { GS.d = +e.target.value; GS.over = {}; gsSave(); draw(); } });
    const ctl = el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, `Price change for all ${fmt.n(arts.length)} articles`),
        el('p', { class: 'sub' }, `${GSEL.sd || GSEL.sub} · planning week ${fd(PER.from)} – ${fd(PER.to)}`))),
      el('div', { class: 'sim-big' }, GS.d ? fmt.pct(GS.d, 0) : 'Current price'), slider, sliderScale(),
      el('div', { class: 'toolbar' }, el('button', { class: 'btn', onclick: () => { GS.d = 0; GS.over = {}; gsSave(); draw(); } }, 'Today'),
        el('button', { class: 'btn primary', onclick: () => { GS.over = Object.fromEntries(arts.map((x) => [x.code, Math.round(x.chg || 0)])); gsSave(); draw(); } }, 'Use the recommended price of each article'),
        el('button', { class: 'btn', onclick: () => { GS.d = best[0]; GS.over = {}; gsSave(); draw(); } }, `Best single change: ${fmt.pct(best[0], 0)} (${fmt.usdSigned(best[1])})`),
        Object.keys(GS.over).length ? el('button', { class: 'linkbtn', onclick: () => { GS.over = {}; gsSave(); draw(); } }, 'Clear article changes') : null,
        el('button', { class: 'btn primary', onclick: () => { arts.forEach((x) => { FINAL[x.code] = dOf(x); }); finalSave(); flowChanged('final'); draw(); } }, `Set these ${fmt.n(arts.length)} as final prices`),
        arts.some((x) => FINAL[x.code] != null) ? el('button', { class: 'linkbtn', onclick: () => { arts.forEach((x) => delete FINAL[x.code]); finalSave(); flowChanged('final'); draw(); } }, `${fmt.n(arts.filter((x) => FINAL[x.code] != null).length)} set as final · back to recommended`) : null),
      el('div', { class: 'kpis' }, kpi('Your prices: gain', fmt.usdSigned(tot('gain')), `cautious ${fmt.usdSigned(tot('gainS'))}`, tot('gain') >= 0 ? 'up' : 'down'),
        kpi('Your prices: units', u0 ? fmt.pct((tot('u1') / u0 - 1) * 100) : '–', `basket ${fmt.pct(basket('you'), 1)}`),
        kpi('Recommended: gain', fmt.usdSigned(tot('rgain')), `${fmt.n(rows.filter((r) => r.x.chg).length)} of ${fmt.n(rows.length)} articles change`, 'up'),
        kpi('Recommended: units', u0 ? fmt.pct((tot('ru1') / u0 - 1) * 100) : '–', `basket ${fmt.pct(basket('rec'), 1)}`)));
    const sec = el('section', { class: 'card xr-card pl-card' }), view = xrView(sec);
    const inp = (r) => el('input', { class: 'inp', type: 'number', step: 1, min: -15, max: 30, value: r.d, style: 'width:76px;text-align:right', onclick: (e) => e.stopPropagation(),
      onchange: (e) => { const v = e.target.value === '' ? null : +e.target.value; if (v == null || v === GS.d) delete GS.over[r.x.code]; else GS.over[r.x.code] = v; gsSave(); draw(); } });
    const cols = [
      { h: 'Article', key: 'name', sortv: (r) => r.x.name, f: (r) => artCell(r.x) },
      { h: 'Today', key: 'today', num: 1, sortv: (r) => r.x.price, f: (r) => fmt.kz(r.x.price) },
      { h: 'Your change %', key: 'd', num: 1, f: inp },
      { h: 'Your price', key: 'yp', num: 1, sortv: (r) => r.p.shelf, f: (r) => r.d ? el('b', {}, fmt.kz(r.p.shelf)) : fmt.kz(r.x.price) },
      { h: 'Units in period', key: 'u1', num: 1, f: (r) => `${fmt.n(r.u1)} (${fmt.pct(r.p.unitsPct)})` },
      { h: 'Margin now → yours', key: 'm', num: 1, sortv: (r) => r.p.margin, f: (r) => `${fmt.pct(r.x.m_now, 1, false)} → ${fmt.pct(r.p.margin, 1, false)}` },
      { h: 'Gross profit in period', key: 'gp', num: 1, f: (r) => fmt.usd(r.gp) },
      { h: 'Gain, likely', key: 'gain', num: 1, f: (r) => el('b', { class: r.gain >= 0 ? 'up' : 'down' }, fmt.usdSigned(r.gain)) },
      { h: 'Gain, cautious', key: 'gainS', num: 1, f: (r) => fmt.usdSigned(r.gainS) },
      { h: 'Gain, optimistic', key: 'gainO', num: 1, f: (r) => fmt.usdSigned(r.gainO) },
      { h: 'Best recommended', key: 'rec', num: 1, sortv: (r) => r.x.chg || 0, f: (r) => r.x.chg ? el('span', {}, el('b', {}, fmt.kz(r.x.new_price)), ' ', chgPill(r.x.chg)) : el('span', { class: 'muted' }, 'hold') },
      { h: 'Recommended gain', key: 'rgain', num: 1, f: (r) => r.x.chg ? fmt.usdSigned(r.rgain) : '–' }];
    const table = dataTable({ cols, rows, sort: { k: 'gain', dir: -1 }, onRow: (r) => openSku(r.x.code),
      groups: [['Article', 1, 0], ['Today', 1, 2], ['Your price', 4, 1], ['Effect in the period', 4, 3], ['Recommended', 2, 4]] });
    sec.append(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Every article'), el('p', { class: 'sub' }, 'Change one article’s % to override the group change. Gains are gross profit in the planning week. Click a row for the article.')), view.btns), table);
    view.apply();
    body.replaceChildren(ctl, sec,
      el('p', { class: 'note' }, 'Each article’s own price sensitivity only: shoppers moving between these articles are not counted, so the totals differ a little from the official plan. Outside an article’s tested range the model has no evidence.'));
  }
  draw();
  return out;
}
const simMode = () => el('div', { class: 'seg' }, [['one', 'One article'], ['group', 'Sub group / short description']].map(([k, t]) =>
  el('button', { 'aria-pressed': String(GS.mode === k), onclick: () => { GS.mode = k; gsSave(); render(); } }, t)));
V.simulator = () => {
  if (GS.mode === 'group') {
    if (PW === undefined) { loadPW().then(() => render()); return [head('Try a price', 'Price simulator', 'Loading…')]; }
    return [head('Try a price', 'Price simulator', 'Pick a sub group or short description and change the price of all its articles at once, against the recommended prices.', simMode()), groupSim()];
  }
  if (PW === undefined) { loadPW().then(() => render()); return [head('Try a price', 'Price simulator', 'Loading…')]; }
  if (PW) perFix();
  const fd = (d) => d3.utcFormat('%d %b %Y')(utc(d)), perTxt = PW ? `${fd(PER.from)} – ${fd(PER.to)}` : '52 weeks';
  const pool = SKUS.filter((s) => s.shelf && simulate(s, 0)).sort((a, b) => b.rev - a.rev);
  if (!SIM.code || !BY_CODE.get(SIM.code) || !simulate(BY_CODE.get(SIM.code), 0)) { SIM.code = (pool.find((s) => s.chg) || pool[0]).code; SIM.d = Math.round(BY_CODE.get(SIM.code).chg); }
  const out = el('div', { class: 'sim-grid' });
  const left = el('section', { class: 'card' }); const right = el('section', { class: 'card' });
  const chart = el('div', { class: 'chart' });
  out.append(left, right);
  const input = el('input', { class: 'inp', type: 'search', placeholder: 'Pick an article', autocomplete: 'off', style: 'width:100%' });
  const res = el('div', { class: 'results', hidden: true });
  input.addEventListener('input', () => { const q = input.value.trim().toLowerCase(); if (!q) { res.hidden = true; return; }
    const m = pool.filter((s) => s.name.toLowerCase().includes(q) || s.code.includes(q)).slice(0, 8);
    res.replaceChildren(...(m.length ? m.map((s) => el('button', { class: 'result', onclick: () => { SIM.code = s.code; SIM.d = Math.round(s.chg); input.value = ''; res.hidden = true; draw(); } },
      el('span', { class: 'r-name' }, s.name), el('span', { class: 'r-sub' }, `${s.group} › ${s.sub} › ${s.sd} · ${s.code}`), el('span', { class: 'r-chg' }, chgPill(s.chg)))) : [el('div', { class: 'note', style: 'padding:8px' }, 'No article on the shelf matches')])); res.hidden = false; });
  function draw() {
    const s = BY_CODE.get(SIM.code), f = PW ? perShare(s.code) : 1; const p = simScaled(s, SIM.d / 100, f);
    const knockBox = el('div', {});
    const slider = el('input', { class: 'slider', type: 'range', min: -15, max: 15, step: 1, value: SIM.d, 'aria-label': 'Price change', oninput: (e) => { SIM.d = +e.target.value; draw(); } });
    left.replaceChildren(el('div', { class: 'combo' }, input, res),
      el('div', {}, pathEl(s, s.code), el('h2', { style: 'font-family:var(--f-display);font-weight:500;font-size:21px;margin:4px 0 6px;color:var(--ink)' }, s.name),
        el('div', { class: 'chips' }, chgPill(s.chg), pill(s.conf + ' confidence', s.conf === 'High' ? 'ok' : s.conf === 'Low' ? 'warn' : ''), s.kvi ? pill('Everyday KVI', 'plum') : null)),
      el('div', {}, el('div', { class: 'note' }, `Price change · planning week ${perTxt}`), el('div', { class: 'sim-big' }, SIM.d ? fmt.pct(SIM.d, 0) : 'Current price'), slider, sliderScale(),
        el('div', { class: 'toolbar', style: 'margin-top:6px' }, el('button', { class: 'btn', onclick: () => { SIM.d = 0; draw(); } }, 'Today'), s.chg ? el('button', { class: 'btn primary', onclick: () => { SIM.d = Math.round(s.chg); draw(); } }, `Plan ${fmt.pct(s.chg, 1)}`) : null,
          el('button', { class: 'btn primary', onclick: () => { FINAL[s.code] = SIM.d; finalSave(); flowChanged('final'); draw(); } }, FINAL[s.code] === SIM.d ? '✓ Set as final price' : 'Set as final price'),
          FINAL[s.code] != null ? el('button', { class: 'linkbtn', onclick: () => { delete FINAL[s.code]; finalSave(); flowChanged('final'); draw(); } }, `Final: ${FINAL[s.code] ? fmt.pct(FINAL[s.code], 0) : 'current price'} · back to recommended`) : null)),
      el('dl', { class: 'kv' }, el('dt', {}, 'Shelf price'), el('dd', {}, p.shelf ? fmt.kz(p.shelf) : '–'), el('dt', {}, 'Units in period'), el('dd', {}, `${fmt.n(p.units)} (${fmt.pct(p.unitsPct)})`),
        el('dt', {}, 'Margin after IVA'), el('dd', {}, fmt.pct(p.margin, 1, false)), el('dt', {}, 'Gross profit in period'), el('dd', {}, fmt.usd(p.gp)),
        el('dt', {}, 'Gain, likely'), el('dd', { class: p.gain >= 0 ? 'up' : 'down' }, el('b', {}, fmt.usdSigned(p.gain))), el('dt', {}, 'Gain, cautious'), el('dd', {}, fmt.usdSigned(p.gainS)), el('dt', {}, 'Gain, optimistic'), el('dd', {}, fmt.usdSigned(p.gainO))),
      knockBox,
      el('p', { class: 'note' }, `Tested range ${s.down != null ? `−${(s.down * 100).toFixed(0)}% to +${(s.up * 100).toFixed(0)}%` : 'unknown'} (shaded). Outside it the model has no evidence. Like articles (same short description) are not counted here; the plan counts them.`));
    loadCross().then(() => { const k = knockOn(s, SIM.d / 100, PW ? perShare : () => 1);
      if (!k.rows.length) { knockBox.replaceChildren(el('p', { class: 'note' }, 'No proven link with articles from other families: the gain is this article\'s own.')); return; }
      knockBox.replaceChildren(el('div', { class: 'section-t' }, `Knock-on on ${k.rows.length} linked article${k.rows.length > 1 ? 's' : ''}, other families`),
        el('dl', { class: 'kv' }, ...k.rows.sort((a, b) => Math.abs(b.gp) - Math.abs(a.gp)).slice(0, 8).flatMap((r) => [el('dt', {}, r.b.name, ' ', linkType(r.c)),
          el('dd', {}, `${fmt.n(r.du)} units · `, el('b', { class: r.gp >= 0 ? 'up' : 'down' }, fmt.usdSigned(r.gp)))]),
          el('dt', {}, el('b', {}, 'Knock-on gross profit')), el('dd', {}, el('b', { class: k.gp >= 0 ? 'up' : 'down' }, fmt.usdSigned(k.gp)), ` (${fmt.usdSigned(k.lo)} to ${fmt.usdSigned(k.hi)})`),
          el('dt', {}, el('b', {}, 'Total gain incl. linked')), el('dd', {}, el('b', { class: p.gain + k.gp >= 0 ? 'up' : 'down' }, fmt.usdSigned(p.gain + k.gp))))); });
    right.replaceChildren(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Gross-profit gain at every price'), el('p', { class: 'sub' }, `In the period ${perTxt}. ` + 'Likely gain (line), cautious to optimistic range (gold), the plan’s price (gold dot) and your price (dashed)'))), chart,
      el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Likely'), el('span', {}, el('i', { style: 'background:var(--gold-100)' }), 'Cautious – optimistic'), el('span', {}, el('i', { style: 'background:var(--plum-50);border:1px solid var(--line)' }), 'Tested range')));
    later(() => curveChart(chart, s, SIM.d, 360, f));
  }
  draw();
  return [head('Try a price', 'Price simulator', 'Move the price of any article on the shelf and see units, margin and gross profit over the planning week (today and the next 6 days).', simMode()), out];
};

/* final prices: the recommended price, unless a price was set in the Price simulator (store 'final': code -> % change) */
const FINAL = store.get('final', {});
const finalSave = () => store.set('final', FINAL);
function finalRow(x) {
  const f = PW ? perShare(x.code) : 1, set = FINAL[x.code] != null, d = set ? FINAL[x.code] : (x.chg || 0);
  let pg, pgc, units;
  if (set) { const p = simScaled(x, d / 100, f); pg = p ? p.gain : 0; pgc = p ? p.gainS : 0; units = p ? p.unitsPct : 0; }
  else { const v = PW ? perVals(x.code) : { pg: x.gain || 0, pgc: x.gain_c || 0, pun: 0, pu1: 0 }; pg = v.pg; pgc = v.pgc; units = x.chg && v.pun ? (v.pu1 / v.pun - 1) * 100 : x.units_chg || 0; }
  const final = d ? (set ? x.price * (1 + d / 100) : x.new_price) : x.price;
  const m = x.p_net ? (x.p_net * (1 + d / 100) - x.cost) / (x.p_net * (1 + d / 100)) * 100 : null;
  return { x, set, d, final, pg, pgc, units, m, rec: x.chg ? x.new_price : x.price };
}
const FN = { group: '', sub: '', sd: '', code: '', dir: 'changed', q: '' };
V.final = () => {
  if (PW === undefined) { loadPW().then(() => render()); return [head('Step 7', 'Final price', 'Loading…')]; }
  if (PW) perFix();
  const fd = (d) => d3.utcFormat('%d %b %Y')(utc(d));
  const all = SKUS.filter((x) => x.shelf && x.price).map(finalRow);
  const sec = el('section', { class: 'card xr-card pl-card' }), view = xrView(sec), count = el('span', { class: 'count' });
  const filt = () => all.filter((r) => inSel(r.x, FN) && (!FN.q || r.x.name.toLowerCase().includes(FN.q) || r.x.code.includes(FN.q))
    && (FN.dir === 'all' || (FN.dir === 'changed' && r.d) || (FN.dir === 'yours' && r.set) || (FN.dir === 'held' && !r.d)));
  const cols = [
    { h: 'Article', key: 'name', sortv: (r) => r.x.name, f: (r) => artCell(r.x) },
    { h: 'Today', key: 'today', num: 1, sortv: (r) => r.x.price, f: (r) => fmt.kz(r.x.price) },
    { h: 'Recommended', key: 'rec', num: 1, sortv: (r) => r.x.chg || 0, f: (r) => r.x.chg ? el('span', {}, fmt.kz(r.rec), ' ', chgPill(r.x.chg)) : el('span', { class: 'muted' }, 'hold') },
    { h: 'Final price', key: 'final', num: 1, f: (r) => el('b', {}, fmt.kz(r.final)) },
    { h: 'Final change', key: 'd', num: 1, f: (r) => chgPill(r.d) },
    { h: 'Set by', key: 'set', sortv: (r) => r.set ? 1 : 0, f: (r) => r.set ? pill('You, in the simulator', 'plum') : el('span', { class: 'muted' }, 'Recommended') },
    { h: 'Units in period', key: 'units', num: 1, f: (r) => r.d ? fmt.pct(r.units) : '–' },
    { h: 'Margin now → final', key: 'm', num: 1, f: (r) => r.x.m_now == null || r.m == null ? '–' : r.d ? `${r.x.m_now.toFixed(1)}% → ${r.m.toFixed(1)}%` : `${r.x.m_now.toFixed(1)}%` },
    { h: 'Gain, likely', key: 'pg', num: 1, f: (r) => Math.abs(r.pg) >= 0.5 ? el('b', { class: r.pg >= 0 ? 'up' : 'down' }, fmt.usdSigned(r.pg)) : '–' },
    { h: 'Gain, cautious', key: 'pgc', num: 1, f: (r) => Math.abs(r.pgc) >= 0.5 ? fmt.usdSigned(r.pgc) : '–' },
    { h: '', key: 'undo', f: (r) => r.set ? el('button', { class: 'linkbtn', onclick: (e) => { e.stopPropagation(); delete FINAL[r.x.code]; finalSave(); flowChanged('final'); render(); } }, 'Back to recommended') : '' }];
  const table = dataTable({ cols, rows: filt(), sort: { k: 'pg', dir: -1 }, onRow: (r) => openSku(r.x.code), pageSize: 100,
    groups: [['Article', 1, 0], ['Today', 1, 2], ['Recommended', 1, 4], ['Final price', 3, 1], ['Effect in the period', 4, 3], ['', 1, 0]] });
  const refresh = () => { const rs = filt(); table.update(rs); count.textContent = `${fmt.n(rs.length)} articles · gain ${fmt.usdSigned(d3.sum(rs, (r) => r.pg))} in the period`; };
  const chip = (val, label, n) => { const b = el('button', { class: 'chip', 'aria-pressed': String(FN.dir === val), onclick: () => { FN.dir = val; b.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); refresh(); } }, label, el('span', { class: 'n' }, fmt.n(n))); return b; };
  const hier = el('div', {}); const drawHier = () => hier.replaceChildren(hierFilter(FN, () => { drawHier(); refresh(); })); drawHier();
  const ch = all.filter((r) => r.d), yours = all.filter((r) => r.set), rev = d3.sum(all, (r) => r.x.rev || 0);
  const basket = rev ? d3.sum(all, (r) => (r.x.rev || 0) * r.d) / rev : 0, recG = d3.sum(all, (r) => r.set ? (PW ? perVals(r.x.code).pg : r.x.gain || 0) : r.pg);
  const exportBtn = el('button', { class: 'btn', onclick: () => csvDownload('fresmart_final_prices.csv', [['Code', (r) => r.x.code], ['Article', (r) => r.x.name], ['MainGroup', (r) => r.x.group], ['SubGroup', (r) => r.x.sub], ['ShortDesc', (r) => r.x.sd], ['Role', (r) => r.x.role || ''],
    ['Shelf price today Kz', (r) => r.x.price], ['Recommended price Kz', (r) => r.rec], ['Final price Kz', (r) => Math.round(r.final * 100) / 100], ['Final change %', (r) => (+r.d).toFixed(2)], ['Set by', (r) => r.set ? 'Simulator' : 'Recommended'],
    ['Period start', () => PER.from], ['Period end', () => PER.to], ['Units change in period %', (r) => r.d ? r.units.toFixed(1) : 0], ['GP gain in period USD', (r) => Math.round(r.pg)], ['GP gain in period cautious USD', (r) => Math.round(r.pgc)]], filt()) }, '↓ CSV');
  later(refresh);
  view.apply();
  sec.append(el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Final prices'), el('p', { class: 'sub' }, 'The recommended price for every article, or the price you set in the Price simulator. Click a row for the article.')), view.btns),
    hier, el('div', { class: 'chips' }, chip('changed', 'Price changes', ch.length), chip('yours', 'Set by you', yours.length), chip('held', 'Held', all.length - ch.length), chip('all', 'All', all.length)),
    el('div', { class: 'toolbar' }, el('input', { class: 'inp grow', type: 'search', placeholder: 'Search name or code', value: FN.q, oninput: (e) => { FN.q = e.target.value.trim().toLowerCase(); refresh(); } }), count), table);
  return [head('Step 7', 'Final price', `The prices to put on the shelf: the recommended price, with the changes you set in the Price simulator. Planning week ${PW ? `${fd(PER.from)} – ${fd(PER.to)}` : '52 weeks'}.`, exportBtn,
      yours.length ? el('button', { class: 'btn', onclick: () => { if (confirm(`Put all ${yours.length} articles you set back to the recommended price?`)) { Object.keys(FINAL).forEach((k) => delete FINAL[k]); finalSave(); flowChanged('final'); render(); } } }, 'All back to recommended') : null),
    el('div', { class: 'kpis' }, kpi('Price changes', fmt.n(ch.length), `${fmt.n(ch.filter((r) => r.d > 0).length)} up, ${fmt.n(ch.filter((r) => r.d < 0).length)} down · ${fmt.n(yours.length)} set by you`),
      kpi('Gain, likely', fmt.usdSigned(d3.sum(all, (r) => r.pg)), `recommended only: ${fmt.usdSigned(recG)}`, d3.sum(all, (r) => r.pg) >= 0 ? 'up' : 'down'),
      kpi('Gain, cautious', fmt.usdSigned(d3.sum(all, (r) => r.pgc)), 'customers react more strongly'),
      kpi('Basket', fmt.pct(basket, 2), 'average price change, weighted by sales')),
    sec,
    el('p', { class: 'note' }, 'Prices you set in the simulator use that article’s own price sensitivity and are not rounded to a price ending; recommended prices come from the optimiser (rounded, with brand switching).')];
};
V.rollout = () => {
  const ctrl = M.store_list.filter((s) => s.Role.startsWith('Control')); const chg = M.store_list.filter((s) => !s.Role.startsWith('Control'));
  const chosen = M.store_size.find((r) => r.Chosen); const old = M.store_size.find((r) => r.Control_stores === 30);
  const gp4 = M.store_power.find((r) => r.Metric === 'GP' && r.Weeks === 4);
  const lab = Object.fromEntries(M.labels.map((l) => [l.Wave, l]));
  const wv = ['Wave 1', 'Review then Wave 1', 'Test'].map((w) => M.waves.find((x) => x.Wave === w)).filter(Boolean);
  const byZone = d3.groups(ctrl, (s) => s.Zone).sort((a, b) => b[1].length - a[1].length);
  const size = el('div', { class: 'chart' });
  later(() => colChart(size, M.store_size.map((r) => ({ label: r.Control_stores + ' stores', a: r['Gain_given_up_8w_$'], color: r.Chosen ? 'var(--plum)' : 'var(--plum-200)' })), { h: 230, names: ['Gain given up'] }));
  return [head('Go-live', 'Rollout & test', 'Rollout waves, the store test that proves the gain, and the rules for pausing or rolling back.'),
    el('div', { class: 'waves' }, wv.map((w) => el('div', { class: 'wave', style: `--wave:${WAVE_COLOR[w.Wave]}` }, el('div', { class: 'wn' }, w.Wave), el('div', { class: 'wv' }, fmt.usd(w.GP_gain_52w)),
      el('div', { class: 'ws' }, `${fmt.n(w.SKUs)} articles · average ${fmt.pct(w.Avg_change)}`), el('div', { class: 'ws' }, `about ${fmt.n(lab[w.Wave] ? lab[w.Wave].median : null)} shelf labels per store`)))),
    el('div', { class: 'kpis' }, kpi('Control stores', fmt.n(chosen.Control_stores), `${fmt.n(chosen.Changed_stores)} stores take the new prices`), kpi('Smallest change it can show', fmt.pct(chosen['GP_MDE_4w_%'], 1, false), `after 4 weeks; plan expects ${fmt.pct(gp4['Expected_change_%'])}`),
      kpi('Gain given up', fmt.usd(chosen['Gain_given_up_8w_$']), `8 weeks; ${fmt.usd(old['Gain_given_up_8w_$'])} with 30 pairs`), kpi('Read-outs', 'Week 4 · 8', 'gross profit of the changed articles')),
    el('div', { class: 'grid-2' }, card('Control stores', 'They keep today’s prices for 8 weeks; chosen to match the other stores over the last 26 weeks',
      el('div', { style: 'display:grid;gap:10px' }, byZone.map(([z, ss]) => el('div', {}, el('div', { class: 'note', style: 'margin-bottom:4px' }, z), el('div', { class: 'zone-list' }, ss.map((s) => pill(`${s.Store} · ${fmt.usd(s['Weekly_Sales_13w_$'], 0)}/wk`, 'plum'))))))),
      card('How many control stores', 'Gain given up for 8 weeks; the chosen size is the smallest that still shows half the expected gain', size)),
    card('Pause and rollback rules', 'Checked every week from week 2', dataTable({ rows: M.rollback, cols: [{ h: 'Level', key: 'Level' }, { h: 'What', key: 'Check' }, { h: 'Pause the next wave if', f: (r) => r['Pause next wave if'] }, { h: 'Roll back if', f: (r) => r['Roll back the wave if'] }] })),
    card('Gain by date window', 'From the weekly plan', dataTable({ rows: M.windows, cols: [{ h: 'From', f: (r) => fmt.date(r.Start) }, { h: 'To', f: (r) => fmt.date(r.End) }, { h: 'Weeks', num: 1, key: 'Weeks' },
      { h: 'Gain, likely', num: 1, f: (r) => el('b', {}, fmt.usd(r['GP_gain_likely_$'])) }, { h: 'Cautious', num: 1, f: (r) => fmt.usd(r['GP_gain_cautious_$']) }, { h: 'Units', num: 1, f: (r) => fmt.pct(r['Units_change_%']) }] }))];
};

let MON;
function loadMon() { return MON !== undefined ? Promise.resolve(MON) : getJSON('data/monitor.json').then((j) => { MON = j; return j; }).catch(() => { MON = null; return null; }); }
const MV = Object.assign({ tab: 'live', status: 'measured', dir: '', q: '', key: null }, store.get('monview', {}));
const monSave = () => store.set('monview', { tab: MV.tab, status: MV.status, dir: MV.dir, key: MV.key });
const MON_TONE = { 'On track': 'ok', 'Better than expected': 'plum', 'Worse than expected': 'bad', 'Supply change': 'warn', 'Too recent': '', 'Not enough sales before': '', 'No price sensitivity': '' };
function monGraph(r, box) {   // weekly units (actual and expected) and price around one change
  const S = MON.series[`${r.code}|${r.date}`]; if (!S) { box.replaceChildren(el('p', { class: 'note' }, 'No weekly data for this change.')); return; }
  const ds = S.weeks.map((d) => new Date(d + 'T00:00:00Z')), mk = new Date(S.step + 'T00:00:00Z');
  const u = el('div', { class: 'chart' }), p = el('div', { class: 'chart' });
  box.replaceChildren(card(r.name, `${r.code} · ${r.group} › ${r.sub} · price ${fmt.pct(r.chg, 1)} in the week of ${fmt.date(r.date)} · ${r.status}`,
    el('div', { class: 'kpis' },
      kpi('Units a week', `${fmt.n(r.u_before, 0)} → ${fmt.n(r.u_after, 0)}`, `4 weeks before → weeks 2-5 after`),
      r.stores_before != null ? kpi('Stores selling a week', `${fmt.n(r.stores_before)} → ${fmt.n(r.stores_after)}`, r.status === 'Supply change' ? 'a supply change, not the price: left out of the verdicts' : 'supply steady', r.status === 'Supply change' ? 'warnc' : '') : null,
      kpi('Units change', fmt.pct(r.actual, 1), `expected ${fmt.pct(r.expected, 1)} (price sensitivity ${fmt.n(r.elast, 2)}, market ${fmt.pct(r.market, 1)})`, r.gap > MON.summary.band ? 'up' : r.gap < -MON.summary.band ? 'down' : ''),
      kpi('Difference', r.gap == null ? '–' : `${r.gap > 0 ? '+' : ''}${fmt.n(r.gap, 1)} pts`, `on track within ±${fmt.n(MON.summary.band, 0)} pts (normal weekly noise)`),
      kpi('Gross profit a week', `${fmt.usd(r.gp_before)} → ${fmt.usd(r.gp_after)}`, `after IVA · ${fmt.usdSigned(r.gp_chg)} a week`, r.gp_chg > 0 ? 'up' : r.gp_chg < 0 ? 'down' : '')),
    el('div', { class: 'grid-2' }, el('div', {}, el('div', { class: 'section-t' }, 'Units a week'), u,
      el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Actual'), el('span', {}, el('i', { style: 'background:var(--gold-400)' }), 'Expected (before level × price effect × market)'), el('span', {}, el('i', { style: 'background:var(--bad)' }), 'Price change'))),
      el('div', {}, el('div', { class: 'section-t' }, 'Price per unit (Kz, with IVA)'), p,
        el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--navy)' }), 'Regular shelf price'), el('span', {}, el('i', { style: 'background:var(--plum-200)' }), 'Price paid (after markdowns)')))),
    r.note ? el('p', { class: 'note' }, `Note: ${r.note}.`) : null));
  requestAnimationFrame(() => {
    lineChart(u, { dates: ds, h: 260, mark: mk, markLabel: fmt.pct(r.chg, 1), series: [{ name: 'Actual units', values: S.units, color: 'var(--plum)', width: 2.6 }, { name: 'Expected units', values: S.expected, color: 'var(--gold-400)', width: 2, dash: '5 4' }] });
    lineChart(p, { dates: ds, h: 260, mark: mk, yfmt: (v) => fmt.n(v, 0), series: [{ name: 'Regular price', values: S.regular, color: 'var(--navy)', width: 2.4 }, { name: 'Price paid', values: S.price, color: 'var(--plum-200)', width: 2 }] });
  });
}
V.monitoring = () => {
  if (MON === undefined) { loadMon().then(() => render()); return [head('Track the plan', 'Monitoring', 'Loading…')]; }
  const out = [head('Track the plan', 'Monitoring', 'How each article performed after its price changed: units and gross profit before and after, against what the model expected. Click a row for its graph.')];
  const tabs = el('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, [['live', 'Price changes in the stores'], ['plan', 'Plan changes (not live yet)'], ['forecast', 'Plan forecast']].map(([k, label]) =>
    el('button', { 'aria-pressed': String(MV.tab === k), onclick: () => { MV.tab = k; monSave(); render(); } }, label)));
  out.push(el('div', { class: 'toolbar' }, tabs));
  if (MV.tab === 'forecast') return out.concat(monForecast());
  if (MV.tab === 'plan') return out.concat(monPlan());
  if (!MON) return out.concat(el('div', { class: 'banner warn' }, 'No monitoring data yet: run python scripts/build_monitoring.py.'));
  const S = MON.summary, band = S.band;
  const all = MON.rows.filter((r) => inSetCode(r.code));
  const ra = S.rises_agg, ca = S.cuts_agg;
  const meas = all.filter((r) => r.gap != null && r.status !== 'Supply change');
  out.push(el('div', { class: 'kpis' },
    kpi('Price changes tracked', fmt.n(all.length), `${fmt.n(new Set(all.map((r) => r.code)).size)} articles · ${fmt.date(S.from)} – ${fmt.date(S.to)}, sales to ${fmt.date(S.sales_to)}`),
    kpi('On track', fmt.n(meas.filter((r) => r.status === 'On track').length), `within ±${fmt.n(band, 0)} pts of the expected units (normal weekly noise)`, 'up'),
    kpi('Better than expected', fmt.n(meas.filter((r) => r.status === 'Better than expected').length), 'more units than the model expected'),
    kpi('Worse than expected', fmt.n(meas.filter((r) => r.status === 'Worse than expected').length), 'fewer units than expected: look first', 'down'),
    kpi('Gross profit a week', fmt.usdSigned(d3.sum(meas, (r) => r.gp_chg || 0)), 'after vs before, all measured changes', d3.sum(meas, (r) => r.gp_chg || 0) >= 0 ? 'up' : 'down')));
  const aggCard = (t, a) => !a ? null : el('div', { class: 'mon-agg' }, el('div', { class: 'section-t' }, `${t}: ${fmt.n(a.n)} changes, average ${fmt.pct(a.avg_chg, 1)}`),
    barList([{ label: 'Units, actual', value: Math.abs(a.actual), text: fmt.pct(a.actual, 1), cls: '' }, { label: 'Units, expected', value: Math.abs(a.expected), text: fmt.pct(a.expected, 1), cls: 'gold' }], { max: Math.max(Math.abs(a.actual), Math.abs(a.expected), 1) }),
    el('p', { class: 'note' }, `Gross profit a week ${fmt.usd(a.gp_before)} → ${fmt.usd(a.gp_after)} (${fmt.pct((a.gp_after / a.gp_before - 1) * 100, 1)}).`));
  out.push(card('All changes together', `Volume-weighted, so the weekly noise of single articles averages out (whole history, not filtered; supply changes left out). Customers reacted about ${ra && ra.expected ? fmt.n(ra.actual / ra.expected, 1) : '–'}× more than the model expected in the first weeks after a rise, yet gross profit still went up.`,
    el('div', { class: 'grid-2' }, aggCard('Price rises', ra), aggCard('Price cuts', ca))));
  const graph = el('div', {});
  const pick = (r, scroll) => { MV.key = `${r.code}|${r.date}`; monSave(); monGraph(r, graph); if (scroll !== false) graph.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const stOk = (r, v) => !v || (v === 'measured' ? r.gap != null && r.status !== 'Supply change' : r.status === v);
  const filt = () => all.filter((r) => stOk(r, MV.status) && (!MV.dir || (MV.dir === 'up' ? r.chg > 0 : r.chg < 0)) && (!MV.q || r.name.toLowerCase().includes(MV.q) || r.code.includes(MV.q)));
  const arrow = (a, b, f) => a == null ? '–' : `${f(a)} → ${f(b)}`;
  const table = dataTable({ rows: filt(), pageSize: 50, sort: { k: 'date', dir: -1 }, onRow: pick, rowKey: (r) => `${r.code}|${r.date}`, hi: (r) => MV.key === `${r.code}|${r.date}`,
    groups: [['Price change', 4, 0], ['Units a week', 4, 1], ['Gross profit a week', 2, 3], ['', 1, 4]],
    cols: [
      { key: 'name', h: 'Article', cls: 'kvi-name', f: (r) => el('div', {}, el('div', {}, r.name), el('div', { class: 'muted', style: 'font-size:11.5px' }, `${r.sub} · ${r.code}`)) },
      { key: 'date', h: 'Week', f: (r) => d3.utcFormat('%d %b %y')(new Date(r.date)) },
      { key: 'chg', h: 'Change', num: true, f: (r) => chgPill(r.chg) },
      { key: 'p_before', h: 'Price / unit', num: true, f: (r) => arrow(r.p_before, r.p_after, (v) => fmt.n(v, 0)) },
      { key: 'u_before', h: 'Before → after', num: true, f: (r) => arrow(r.u_before, r.u_after, (v) => fmt.n(v, 0)) },
      { key: 'actual', h: 'Actual', num: true, f: (r) => r.actual == null ? '–' : el('b', {}, fmt.pct(r.actual, 1)) },
      { key: 'expected', h: 'Expected', num: true, f: (r) => fmt.pct(r.expected, 1) },
      { key: 'gap', h: 'Difference', num: true, f: (r) => r.gap == null ? '–' : el('span', { class: r.gap > band ? 'up' : r.gap < -band ? 'down' : '' }, `${r.gap > 0 ? '+' : ''}${fmt.n(r.gap, 1)} pts`) },
      { key: 'gp_before', h: 'Before → after', num: true, f: (r) => arrow(r.gp_before, r.gp_after, (v) => fmt.usd(v)) },
      { key: 'gp_chg', h: 'Change', num: true, f: (r) => r.gp_chg == null ? '–' : el('span', { class: r.gp_chg > 0 ? 'up' : r.gp_chg < 0 ? 'down' : '' }, fmt.usdSigned(r.gp_chg)) },
      { key: 'status', h: 'Status', f: (r) => pill(r.status, MON_TONE[r.status] || '') }] });
  table.classList.add('kvi-tbl');
  const refresh = () => table.update(filt());
  const chips = (key, opts) => el('div', { class: 'chips' }, opts.map(([v, label]) => el('button', { class: 'chip', 'aria-pressed': String(MV[key] === v), onclick: (e) => { MV[key] = v; monSave(); e.currentTarget.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget))); refresh(); } },
    label, el('span', { class: 'n' }, fmt.n(all.filter((r) => key === 'status' ? stOk(r, v) : (!v || (v === 'up' ? r.chg > 0 : r.chg < 0))).length)))));
  const csv = el('button', { class: 'btn', onclick: () => csvDownload('fresmart_price_change_monitoring.csv', [['Code', 'code'], ['Article', 'name'], ['MainGroup', 'group'], ['SubGroup', 'sub'], ['Week', 'date'], ['Change %', 'chg'],
    ['Price per unit before', 'p_before'], ['Price per unit after', 'p_after'], ['Units a week before', 'u_before'], ['Units a week after', 'u_after'], ['Units actual %', 'actual'], ['Units expected %', 'expected'], ['Market %', 'market'],
    ['Difference pts', 'gap'], ['GP a week before USD', 'gp_before'], ['GP a week after USD', 'gp_after'], ['GP change a week USD', 'gp_chg'], ['Status', 'status'], ['Note', 'note']], filt()) }, '↓ CSV');
  out.push(el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Every price change and how the article did'),
    el('p', { class: 'sub' }, `Units: the 4 weeks before vs weeks 2–5 after (the change week and the next are the shelf transition). Expected = the article’s price sensitivity × the market move of its sub group. Difference within ±${fmt.n(band, 0)} pts is on track: half of all 4-week windows move that much with no price change. Click a row for its graph.`)), csv),
    el('div', { class: 'toolbar' }, el('input', { class: 'inp grow', type: 'search', placeholder: 'Search article or code', value: MV.q, oninput: (e) => { MV.q = e.target.value.trim().toLowerCase(); refresh(); } })),
    chips('status', [['measured', 'Measured'], ['', 'All'], ['On track', 'On track'], ['Better than expected', 'Better'], ['Worse than expected', 'Worse'], ['Supply change', 'Supply change'], ['Too recent', 'Too recent']]),
    chips('dir', [['', 'Rises and cuts'], ['up', 'Rises'], ['down', 'Cuts']]), table), graph);
  const cur = MV.key && all.find((r) => `${r.code}|${r.date}` === MV.key) || meas.slice().sort((a, b) => Math.abs(b.gp_chg || 0) - Math.abs(a.gp_chg || 0))[0];
  if (cur) later(() => pick(cur, false));
  return out;
};
function monPlan() {   // the plan's changes: not in the stores yet; filled in once they are live and new sales are loaded
  const rows = SKUS.filter((s) => s.chg).sort((a, b) => b.gain - a.gain);
  const t = dataTable({ rows, pageSize: 50, sort: { k: 'gain', dir: -1 }, onRow: (r) => openSku(r.code), cols: [
    { h: 'Article', key: 'name', f: artCell }, { h: 'Today', key: 'price', num: 1, f: (r) => fmt.kz(r.price) }, { h: 'New price', key: 'new_price', num: 1, f: (r) => fmt.kz(r.new_price) },
    { h: 'Change', key: 'chg', num: 1, f: (r) => chgPill(r.chg) }, { h: 'Expected units', key: 'units_chg', num: 1, f: (r) => fmt.pct(r.units_chg, 1) },
    { h: 'Expected GP a year', key: 'gain', num: 1, f: (r) => fmt.usdSigned(r.gain) }, { h: 'Wave', key: 'wave' }, { h: 'Status', f: () => pill('Not live yet', 'gold') }] });
  return [el('div', { class: 'banner info' }, `${fmt.n(rows.length)} plan price changes are not in the stores yet (planning week ${PER.from ? d3.utcFormat('%d %b')(new Date(PER.from)) : ''}). Once they are live and the next sales extract is loaded, each one moves to “Price changes in the stores” with its actual units and gross profit against these expectations.`),
    card('Plan price changes', 'Expected effect over 52 weeks; click a row for the article', t)];
}
function monForecast() {
  const ds = WEEKLY.weeks.map((d) => new Date(d)); const c = WEEKLY.chain;
  const units = el('div', { class: 'chart' }), gp = el('div', { class: 'chart' }), one = el('div', { class: 'chart' });
  later(() => {
    lineChart(units, { dates: ds, yfmt: (v) => fmt.n(v / 1000, 0) + 'K', series: [{ name: 'Today’s prices', values: c.map((r) => r.Units_now), color: 'var(--plum-200)', width: 2 }, { name: 'New prices', values: c.map((r) => r.Units_new_L), color: 'var(--plum)', width: 2.4 }],
      band: { lo: c.map((r) => r.Units_new_S), hi: c.map((r) => r.Units_new_O), color: 'var(--plum-50)', name: 'Cautious – optimistic' } });
    lineChart(gp, { dates: ds, yfmt: (v) => fmt.usd(v, 0), series: [{ name: 'Today’s prices', values: c.map((r) => r.GP_now_KZ), color: 'var(--plum-200)', width: 2 }, { name: 'New prices', values: c.map((r) => r.GP_new_L_KZ), color: 'var(--gold)', width: 2.4 }] });
  });
  const changed = SKUS.filter((s) => s.chg).sort((a, b) => b.gain - a.gain);
  const pick = el('select', { class: 'sel', 'aria-label': 'Article', onchange: (e) => drawOne(e.target.value) }, changed.map((s) => el('option', { value: s.code }, `${s.group} › ${s.sub} › ${s.sd} › ${s.name} (${fmt.pct(s.chg)})`)));
  function drawOne(code) { loadWeeklySku().then(() => { const w = WSKU.skus[code]; if (!w) return; lineChart(one, { dates: WSKU.weeks.slice(0, w.now.length).map((d) => new Date(d)), yfmt: (v) => fmt.n(v),
    series: [{ name: 'Today’s price', values: w.now, color: 'var(--plum-200)' }, { name: 'New price', values: w.new, color: 'var(--plum)', width: 2.4 }], band: { lo: w.low, hi: w.high, color: 'var(--plum-50)', name: 'Cautious – optimistic' } }); }); }
  if (changed.length) later(() => drawOne(changed[0].code));
  const legend = el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum-200)' }), 'Today’s prices'), el('span', {}, el('i', { style: 'background:var(--plum)' }), 'New prices'), el('span', {}, el('i', { style: 'background:var(--plum-50);border:1px solid var(--line)' }), 'Cautious – optimistic'));
  return [card('Weekly units, all articles', 'Expected at the new prices: chain total; the forecast includes Christmas and the seasonal path', units, legend),
    el('div', { class: 'grid-2' }, card('Weekly gross profit after IVA', 'All priced articles', gp), card('One article, week by week', 'Every changed article', pick, one))];
}

let CP;
function loadCP() { return CP !== undefined ? Promise.resolve(CP) : getJSON('data/class_prices.json').then((j) => { CP = j; j.items = j.rows.map((r) => Object.fromEntries(j.columns.map((c, i) => [c, r[i]]))); j.items.forEach((r) => { r.Code = String(r.Code); }); return j; }).catch(() => { CP = null; return null; }); }
const CPV = Object.assign({ only: 'all', q: '' }, store.get('cpview', {}), { only: 'all' });
// ---------------------------------------------------------------- Cross elasticity (all links, both kinds)
const CXV = Object.assign({ kind: '', type: '', band: '', q: '' }, store.get('cxview', {}));
V.cross = () => {
  const out = el('div', { style: 'display:grid;gap:18px;min-width:0' }, el('div', { class: 'loading' }, 'Loading the cross elasticity…'));
  loadCross().then((j) => {
    if (!j || !j.all) { out.replaceChildren(el('div', { class: 'banner warn' }, 'No cross elasticity data. Run scripts/allsku_cross_family.py.')); return; }
    const S = j.summary, save = () => store.set('cxview', CXV);
    const nm = (code) => { const b = BY_CODE.get(code); return b ? [b.name, b.group, b.sub] : (j.names[code] || [code, '', '']); };
    // different families: measured pair by pair (A's price -> B's units)
    const diff = j.all.map((r) => Object.fromEntries(j.all_cols.map((c, i) => [c, r[i]]))).map((r) => ({ ...r, kind: 'diff', dn: nm(r.driver), tn: nm(r.target), dcode: r.driver, tcode: r.target }));
    // same family: measured per article against the other members of its family (only real switching, cross > 0)
    const fams = j.families.map((r) => Object.fromEntries(j.fam_cols.map((c, i) => [c, r[i]])));
    const same = fams.filter((f) => f.cross > 0).map((f) => {
      const fn = f.family.split(' | ')[1] || f.family, sc = f.measured ? f.score : null;
      return { kind: 'same', type: 'Substitute', cross: f.cross, raw: f.raw, se: f.se, t: f.measured && f.se ? f.raw / f.se : null, score: sc, band: scoreBand(sc), measured: f.measured,
        dn: [`Other ${fn} articles`, f.group, `${f.sub} · ${f.size - 1} other${f.size > 2 ? 's' : ''} in the family`], tn: BY_CODE.has(f.code) ? nm(f.code) : [f.name, f.group, f.sub], dcode: '', tcode: f.code, family: fn, famKey: f.family };
    });
    const all = diff.concat(same); all.forEach((r) => { r.sure = linkSureK(r.score); r.str = linkStr(r.cross); });
    const cnt = (rs) => `${fmt.n(rs.filter((r) => r.sure === 'High').length)} very sure · ${fmt.n(rs.filter((r) => r.sure === 'Medium').length)} fairly sure · ${fmt.n(rs.filter((r) => r.sure === 'Low').length)} not so sure`;
    const kp = el('div', { class: 'kpis' },
      kpi('Same family links', fmt.n(same.length), `${cnt(same)} · ${fmt.n(new Set(same.map((r) => r.famKey)).size)} families`, 'up'),
      kpi('Different family links', fmt.n(diff.length), cnt(diff)),
      kpi('Bought together', fmt.n(diff.filter((r) => r.type === 'Complement').length), 'one dearer → both sell less (complements)', 'down'),
      kpi('Shoppers switch', fmt.n(all.filter((r) => r.type === 'Substitute').length), 'one dearer → the other sells more (substitutes)', 'up'),
      kpi('Pairs tested, different families', fmt.n(S['Directed pairs screened (A price -> B units)']), `top ${fmt.n(S['Candidate articles (top revenue, ACTIVE)'])} articles by revenue`));
    const funnel = card('How the different-family links were found', 'Every pair must pass all the checks; how many pairs are left after each one',
      barList([['Pairs tested', 'Pairs with an estimate'], ['Significant (p < 5%)', 'Significant at p<5% (before FDR)'], ['False-discovery check 5%', 'Pass FDR 5% (Benjamini-Hochberg)'],
        ['Placebo: price 8 weeks ahead explains nothing', '... and pass the placebo (price 8 weeks ahead)'], ['Same sign in both halves of the period', '... and same sign in both halves of the period'],
        ['Smaller than the article’s own price effect', "... and smaller than the article's own price effect"], ['Substitutes in the same main group = links', '... and substitutes only in the same MainGroup = LINKS']]
        .map(([label, k]) => ({ label, value: S[k], text: fmt.n(S[k]) }))),
      el('p', { class: 'note' }, 'Weekly sales by store, with store and week effects taken out: only differences between stores in the same week count, so chain-wide inflation, repricing waves and seasons drop out. From weekly sales, not till receipts: a link means the sales respond to the other article’s price, not that they share a basket.'));
    const body = el('div', { style: 'display:grid;gap:12px;min-width:0' });
    const artC = (name, grp, sub2, code) => el('div', { class: 'art', style: 'min-width:210px' }, el('div', { class: 'name' }, name), el('div', { class: 'path' }, [grp, sub2, code].filter(Boolean).join(' › ')));
    const dash = (r, f) => r.kind === 'same' ? '–' : f();
    function draw() {
      const q = (CXV.q || '').toLowerCase();
      const search = el('input', { class: 'inp', type: 'search', placeholder: 'Search an article, code or family', value: CXV.q, style: 'min-width:260px', oninput: (e) => { CXV.q = e.target.value; save(); clearTimeout(search.t); search.t = setTimeout(() => { draw(); const s2 = body.querySelector('input[type=search]'); s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); }, 250); } });
      const rs = all.filter((r) => (!CXV.kind || r.kind === CXV.kind) && (!CXV.type || r.type === CXV.type) && (!CXV.band || r.sure === CXV.band)
        && (!q || [r.dcode, r.tcode, r.dn[0], r.tn[0], r.family || ''].some((x) => String(x).toLowerCase().includes(q))));
      const chip = (key, val, label) => el('button', { class: 'chip', 'aria-pressed': String(CXV[key] === val), onclick: () => { CXV[key] = val; save(); draw(); } }, label);
      body.replaceChildren(el('div', { class: 'toolbar', style: 'flex-wrap:wrap;gap:8px' }, search,
          el('div', { class: 'chips' }, chip('kind', '', 'Both'), chip('kind', 'same', `Same family (${same.length})`), chip('kind', 'diff', `Different family (${diff.length})`)),
          el('div', { class: 'chips' }, chip('type', '', 'All'), chip('type', 'Complement', 'Bought together'), chip('type', 'Substitute', 'Shoppers switch')),
          el('div', { class: 'chips' }, chip('band', '', 'Any'), chip('band', 'High', 'Very sure'), chip('band', 'Medium', 'Fairly sure'), chip('band', 'Low', 'Not so sure'))),
        dataTable({ rows: rs, sort: { k: 'score', dir: -1 }, unit: 'links', groups: [['The link', 3, 0], ['For everyone', 4, 1], ['For analysts', 8, 2]], onRow: (r) => BY_CODE.has(r.tcode) ? openSku(r.tcode) : BY_CODE.has(r.dcode) && openSku(r.dcode), cols: [
          { h: 'Family', key: 'kind', f: (r) => r.kind === 'same' ? pill('Same family', 'ok') : pill('Different family', '') },
          { h: 'Price moves on', key: 'dn', sortv: (r) => r.dn[0], f: (r) => artC(r.dn[0], r.dn[1], r.dn[2], r.dcode) },
          { h: 'Article affected', key: 'tn', sortv: (r) => r.tn[0], f: (r) => artC(r.tn[0], r.tn[1], r.tn[2], r.tcode) },
          { h: 'What happens', key: 'type', f: (r) => linkType(r.cross) },
          { h: 'Link strength', key: 'str', sortv: (r) => r.str, f: (r) => el('div', { class: 'sens-cell' }, linkPill(r.cross), linkMini(r.cross)) },
          { h: 'If the first goes up 10%', key: 'eff', sortv: (r) => r.cross, f: (r) => el('span', {}, 'the second ', el('b', { class: r.cross < 0 ? 'down' : 'up' }, linkSays(r.cross))) },
          { h: 'How sure', key: 'score', sortv: (r) => r.score == null ? -1 : r.score, f: (r) => linkSure(r.score) },
          { h: 'Cross elasticity', key: 'cross', num: 1, f: (r) => el('b', {}, r.cross.toFixed(3)) },
          { h: 'Reliability score', key: 'score2', num: 1, sortv: (r) => r.score == null ? -1 : r.score, f: (r) => r.score == null ? pill('Family value', '') : scorePill(r.score) },
          { h: 'Measured', key: 'raw', num: 1, f: (r) => r.raw == null ? 'not measured' : `${r.raw.toFixed(2)} ± ${r.se.toFixed(2)}` },
          { h: 't', key: 't', num: 1, sortv: (r) => r.t == null ? -1 : Math.abs(r.t), f: (r) => r.t == null ? '–' : fmt.n(r.t, 1) },
          { h: 'False-link risk', key: 'q', num: 1, f: (r) => dash(r, () => r.q < 0.001 ? '<0.1%' : fmt.pct(r.q * 100, 1, false)) },
          { h: 'Placebo t', key: 'lead_t', num: 1, sortv: (r) => r.lead_t == null ? -1 : Math.abs(r.lead_t), f: (r) => dash(r, () => fmt.n(r.lead_t, 2)) },
          { h: '1st / 2nd half', key: 'h1', num: 1, f: (r) => dash(r, () => `${fmt.n(r.h1, 2)} / ${fmt.n(r.h2, 2)}`) },
          { h: 'Stores', key: 'stores', num: 1, f: (r) => dash(r, () => fmt.n(r.stores)) }] }),
        el('p', { class: 'note' }, 'Same family = like articles (same sub group and short description, e.g. rice brands): measured for each article against the other members of its family together, so the row reads “the others get 10% dearer → this article sells X% more”; only real switching (value above 0) is listed. Shown after pooling toward the family mean, never above 60% of the article’s own price effect. Score 0-100: evidence strength (60) + how much of the value comes from the article’s own data (40); “Family value” = too little own data, the family’s value is used.'),
        el('p', { class: 'note' }, 'Different family = pair by pair (A’s price → B’s units). Cross elasticity = the measured value pulled toward 0 by how sure it is (empirical Bayes), capped at ±0.5. False-link risk = Benjamini-Hochberg q value. Placebo t = the effect of the price 8 weeks ahead (should be near 0). Score 0-100 = evidence strength (35) + false-link risk (20) + placebo (15) + same size in both halves (15) + stores seen (15). High ≥ 70, Medium 50-69, Low < 50. Some High links between unrelated articles (e.g. gin → eggs) pass the statistics but should be confirmed by the business.'));
    }
    draw();
    out.replaceChildren(kp, el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Cross elasticity and score'),
      el('p', { class: 'sub' }, 'When one article’s price moves, another article’s sales move. Click a row to open the article.'))), body), funnel);
  });
  return [head('Insights', 'Cross elasticity', 'How a price change on one article moves the sales of others: inside the same family (like articles) and between different families (bread and butter), each with a simple strength score and how sure we are.'),
    el('div', { class: 'explain sens-explain' }, el('b', {}, 'How to read it. '), el('b', {}, 'Shoppers switch'), ': when one article gets dearer, shoppers buy the other instead (e.g. two rice brands). ',
      el('b', {}, 'Bought together'), ': when one gets dearer, both sell less (e.g. bread and butter). ', el('b', {}, 'Link strength 0-100'), ' = how much the other article’s sales move on a 10% price rise: ',
      el('b', {}, '0-19 Very weak'), ' (under 1%), ', el('b', {}, '20-39 Weak'), ', ', el('b', {}, '40-59 Moderate'), ', ', el('b', {}, '60-79 Strong'), ', ', el('b', {}, '80-100 Very strong'), ' (over 6%). ',
      el('b', {}, 'How sure'), ': Very sure, Fairly sure or Not so sure, from the statistical checks. The technical values stay under “For analysts”.'), out];
};

V.classes = () => {
  if (CP === undefined) { loadCP().then(() => render()); return [head('Imported articles', 'Store class prices', 'Loading…')]; }
  const H = head('Imported articles', 'Store class prices', 'Price sets by store class for the other imported articles (not KVIs, Power SKUs or SOPH, which keep one base price in every store): class C and P stores keep the plan’s price (the base); class A and class B stores get their own price, set by the model from how each class’s customers react to price.');
  if (!CP) return [H, el('div', { class: 'banner warn' }, 'No class prices yet: run python scripts/class_prices.py.')];
  const S = CP.summary, items = CP.items.filter((r) => r.Class_Pricing && inSetCode(r.Code));
  const G = S.groups || {};
  const sens = (c) => `${S.sens_all[c] > 0 ? 'less' : 'more'} sensitive than C (${S.sens_all[c] >= 0 ? '+' : ''}${fmt.n(S.sens_all[c], 2)} ± ${fmt.n(S.sens_all_se[c], 2)})`;
  const sig = (c) => Math.abs(S.sens_all[c]) > 2 * S.sens_all_se[c];
  const dA = items.filter((r) => Math.abs(r['Change_A_%'] - r['Base_Change_%']) > 0.05), dB = items.filter((r) => Math.abs(r['Change_B_%'] - r['Base_Change_%']) > 0.05);
  const kp = el('div', { class: 'kpis' },
    kpi('Imported articles with class prices', fmt.n(items.length), `other imports on the shelf · KVIs ${fmt.n(G.KVI || 0)}, Power SKUs ${fmt.n(G['Power SKU'] || 0)} and SOPH ${fmt.n(G.SOPH || 0)} keep one base price`),
    kpi('Class A: base +3% to +7%', `+${fmt.n(d3.median(items, (r) => r['Change_A_%'] - r['Base_Change_%']), 1)}%`, `median over C, tier 5% tuned to each article’s sensitivity · A customers ${sens('A')}`, 'up'),
    kpi('Class B: base +2% to +5%', `+${fmt.n(d3.median(items, (r) => r['Change_B_%'] - r['Base_Change_%']), 1)}%`, `median over C, tier 3.5% tuned to each article’s sensitivity · always below A`),
    kpi('Extra GP from class prices', fmt.usdSigned(d3.sum(items, (r) => r['GP_gain_AB_vs_base_$'] || 0)), 'a year, A and B prices against giving them the base price', 'up'));
  const expl = card('What the model found', 'Price sensitivity by store class, measured on the same price moves (article × week effects take out the season and chain-wide changes); 1M store-weeks of imported articles.',
    barList([['A', 'Class A stores'], ['B', 'Class B stores'], ['P', 'Class P (province) stores']].map(([c, label]) => ({ label, value: Math.abs(S.sens_all[c]) + 0.001, cls: S.sens_all[c] > 0 ? '' : 'gold',
      text: `${S.sens_all[c] >= 0 ? '+' : ''}${fmt.n(S.sens_all[c], 2)} vs C (± ${fmt.n(S.sens_all_se[c], 2)})` }))),
    el('p', { class: 'note' }, `+ = customers react less to price than in class C stores. The prices follow the business tiers, A +5% and B +3.5% over the base, fine-tuned per article: an article customers react to strongly (e.g. chicken, fish) gets a smaller premium (A +3%, B +2%), one they barely react to (e.g. spices) a larger one (A +7%, B +5%). A is always above B and B above C (at least one Fresmart price ending apart); the total rise limit (+8%, Low confidence +5%) caps the premium where the base already rises a lot. Switching between stores of different classes is not modelled. P stores keep the C price.`));
  const fmtP = (v) => v == null ? '–' : fmt.n(v, 2);
  const cell = (r, c) => { const d = r[`Change_${c}_%`], lo = r[`Range_${c}_Low_KZ`], hi = r[`Range_${c}_High_KZ`];
    return el('div', { class: 'cp-cell2' }, el('div', { class: 'cp-cell' }, el('b', {}, fmtP(r[`Price_${c}_KZ`])), ' ', chgPill(+d.toFixed(1))),
      c !== 'C' && lo != null ? el('div', { class: 'cp-range', title: r[`Why_${c}`] }, `range ${fmtP(lo)} – ${fmtP(hi)}`) : c === 'C' ? el('div', { class: 'cp-range' }, 'base, also P') : null); };
  const filt = () => items.filter((r) => (CPV.only !== 'diff' || Math.abs(r['Change_A_%'] - r['Base_Change_%']) > 0.05 || Math.abs(r['Change_B_%'] - r['Base_Change_%']) > 0.05)
    && (!CPV.q || r.Name.toLowerCase().includes(CPV.q) || r.Code.includes(CPV.q)));
  const t = dataTable({ rows: filt(), pageSize: 50, sort: { k: 'GP_gain_AB_vs_base_$', dir: -1 }, onRow: (r) => BY_CODE.has(r.Code) && openSku(r.Code),
    groups: [['Article', 2, 0], ['Class C and P (base)', 1, 1], ['Class A', 1, 3], ['Class B', 1, 4], ['', 2, 2]],
    cols: [
      { key: 'Name', h: 'Article', cls: 'kvi-name', f: (r) => el('div', {}, el('div', {}, r.Name, r.Is_KVI ? ' ' : null, r.Is_KVI ? pill('KVI', 'plum') : null), el('div', { class: 'muted', style: 'font-size:11.5px' }, `${r.SubGroup} · ${r.Code} · per ${r.Sales_UOM || 'pack'}`)) },
      { key: 'Shelf_Price_KZ', h: 'Today', num: true, f: (r) => fmtP(r.Shelf_Price_KZ) },
      { key: 'Price_C_KZ', h: 'New price', num: true, f: (r) => cell(r, 'C') },
      { key: 'Price_A_KZ', h: 'New price', num: true, sortv: (r) => r['Change_A_%'] - r['Base_Change_%'], f: (r) => cell(r, 'A') },
      { key: 'Price_B_KZ', h: 'New price', num: true, sortv: (r) => r['Change_B_%'] - r['Base_Change_%'], f: (r) => cell(r, 'B') },
      { key: 'E_A', h: 'Sens. A/B/C', num: true, f: (r) => el('span', { style: 'font-size:12px;white-space:nowrap' }, `${fmt.n(r.E_A, 1)} / ${fmt.n(r.E_B, 1)} / ${fmt.n(r.E_C, 1)}`) },
      { key: 'GP_gain_AB_vs_base_$', h: 'Extra GP/yr', num: true, f: (r) => el('span', { class: r['GP_gain_AB_vs_base_$'] > 0.5 ? 'up' : r['GP_gain_AB_vs_base_$'] < -0.5 ? 'down' : '' }, Math.abs(r['GP_gain_AB_vs_base_$']) < 0.5 ? '–' : fmt.usdSigned(r['GP_gain_AB_vs_base_$'])) }] });
  t.classList.add('kvi-tbl');
  const only = el('div', { class: 'seg' }, [['all', `All other imports (${fmt.n(items.length)})`]].map(([k, label]) =>
    el('button', { 'aria-pressed': String(CPV.only === k), onclick: () => { CPV.only = k; store.set('cpview', CPV); render(); } }, label)));
  const csv = el('button', { class: 'btn', onclick: () => csvDownload('fresmart_store_class_prices.csv', [['Code', 'Code'], ['Article', 'Name'], ['MainGroup', 'MainGroup'], ['SubGroup', 'SubGroup'], ['Sales UOM', 'Sales_UOM'], ['KVI', 'Is_KVI'], ['Shelf price today Kz', 'Shelf_Price_KZ'],
    ['Class C and P price Kz', 'Price_C_KZ'], ['Class C and P change %', 'Change_C_%'], ['Class A price Kz', 'Price_A_KZ'], ['Class A change %', 'Change_A_%'], ['Class B price Kz', 'Price_B_KZ'], ['Class B change %', 'Change_B_%'],
    ['Sensitivity A', 'E_A'], ['Sensitivity B', 'E_B'], ['Sensitivity C', 'E_C'], ['Sensitivity P', 'E_P'], ['Units share A %', 'Share_A_%'], ['Units share B %', 'Share_B_%'], ['Units share C %', 'Share_C_%'], ['Units share P %', 'Share_P_%'],
    ['Class A range low Kz', 'Range_A_Low_KZ'], ['Class A range high Kz', 'Range_A_High_KZ'], ['Class B range low Kz', 'Range_B_Low_KZ'], ['Class B range high Kz', 'Range_B_High_KZ'], ['GP gain A $/yr', 'GP_gain_A_$'], ['GP gain B $/yr', 'GP_gain_B_$'], ['GP gain C $/yr', 'GP_gain_C_$'], ['GP gain P $/yr', 'GP_gain_P_$'], ['Extra GP from class prices $/yr', 'GP_gain_AB_vs_base_$'], ['Why A', 'Why_A'], ['Why B', 'Why_B']], filt()) }, '↓ CSV');
  return [H, kp, expl, el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Prices by store class'),
      el('p', { class: 'sub' }, 'Shelf prices with IVA per sales pack, rounded to Fresmart endings: the recommended price for each class and its range (A: base +3% to +7%, B: base +2% to +5%, within the rise limit). The plan’s rules (price order, sub group and basket limits, Sakidila floor) stay in the base. Click a row for the article.')), csv),
    el('div', { class: 'toolbar' }, only, el('input', { class: 'inp grow', type: 'search', placeholder: 'Search article or code', value: CPV.q, oninput: (e) => { CPV.q = e.target.value.trim().toLowerCase(); t.update(filt()); } })), t)];
};

V.rules = () => {
  const rc = M.rules.filter((r) => r.FLAG + r.FAIL > 0).sort((a, b) => b.FLAG - a.FLAG);
  const R = { rule: '' };
  const flagged = SKUS.filter((s) => FLAGS[s.code] && s.chg);
  const table = dataTable({ rows: flagged, sort: { k: 'gain', dir: -1 }, onRow: (r) => openSku(r.code), pageSize: 50, cols: [
    { h: 'Article', key: 'name', f: artCell }, { h: 'Change', key: 'chg', num: 1, f: (r) => chgPill(r.chg) },
    { h: 'Flags', f: (r) => el('div', { class: 'chips' }, FLAGS[r.code].map(([k, v]) => pill(k.replace(/^R\d+ /, ''), v === 'FAIL' ? 'bad' : 'warn'))) }, { h: 'Gain', key: 'gain', num: 1, f: (r) => fmt.usdSigned(r.gain) }, { h: 'Wave', key: 'wave' }] });
  const chips = el('div', { class: 'chips' });
  const setRule = (r) => { R.rule = r; chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.r === r))); table.update(flagged.filter((s) => !r || FLAGS[s.code].some(([k]) => k === r))); };
  chips.append(el('button', { class: 'chip', 'data-r': '', 'aria-pressed': 'true', onclick: () => setRule('') }, 'All', el('span', { class: 'n' }, fmt.n(flagged.length))),
    ...rc.map((r) => el('button', { class: 'chip', 'data-r': r.Rule, 'aria-pressed': 'false', onclick: () => setRule(r.Rule) }, r.Rule.replace(/^R\d+ /, ''), el('span', { class: 'n' }, fmt.n(r.FLAG + r.FAIL)))));
  const all = M.rules;
  return [head('Guardrails', 'Business rules', 'Every price change checked against the rule catalogue. A FAIL blocks the price; a FLAG needs a person to look.'),
    el('div', { class: 'kpis' }, kpi('Rules checked', fmt.n(all.length), 'per article'), kpi('Failures', fmt.n(d3.sum(all, (r) => r.FAIL)), 'no price change breaks a hard rule', d3.sum(all, (r) => r.FAIL) ? 'down' : 'up'),
      kpi('Changes with flags', fmt.n(flagged.length), 'reviewed before release'), kpi('Held articles', fmt.n(M.plan.held), 'no price change')),
    el('div', { class: 'grid-2' }, card('Flags by rule', 'How many price changes each rule flags', barList(rc.map((r) => ({ label: r.Rule, value: r.FLAG, text: fmt.n(r.FLAG), cls: 'gold' })))),
      card('Why articles are held', 'No price change', barList(M.holds.map((h) => ({ label: h.Hold_Reason, value: h.SKUs, text: fmt.n(h.SKUs), cls: 'soft' }))))),
    card('Price changes with flags', 'Filter by rule; click an article for its detail', chips, table)];
};

V.stockouts = () => {
  const s = M.stockouts;
  return [head('Control', 'Stock health', 'Weeks when a store that normally sells an article sold none: an estimate from sales, since stock is only recorded monthly.'),
    el('div', { class: 'kpis' }, kpi('Store-weeks out of stock', fmt.pct(s.gap_pct, 1, false), `plus ${fmt.pct(s.edge_pct, 1, false)} ran out mid-week`), kpi('Lost sales', '$' + s.lost_sales_m.toFixed(1) + 'M', fmt.pct(s.lost_sales_pct, 1, false) + ' of sales, last 52 weeks', 'down'),
      kpi('Lost gross profit', '$' + s.lost_gp_m.toFixed(2) + 'M', fmt.pct(s.lost_gp_pct, 1, false) + ' of gross profit after IVA', 'down'), kpi('Articles affected', fmt.n(s.skus), 'at least one stock-out week')),
    el('div', { class: 'grid-2' }, card('Lost sales by group', 'Last 52 weeks', barList(M.stock_groups.map((g) => ({ label: g.MainGroup, value: g.Lost_sales_USD, text: fmt.usd(g.Lost_sales_USD), title: `${fmt.pct(g['Lost_units_%'], 1, false)} of units` })))),
      card('What the plan does about it', null, el('ul', { class: 'step-list' },
        el('li', {}, el('div', {}, el('b', {}, 'Cleaner price effects'), el('span', {}, 'Weeks where a store ran out mid-week are left out of the price model.'))),
        el('li', {}, el('div', {}, el('b', {}, 'No cuts on short supply'), el('span', {}, 'Articles out of stock in 20% or more of store-weeks get no price cut.'))),
        el('li', {}, el('div', {}, el('b', {}, 'Realistic forecast'), el('span', {}, 'The forecast stays on what can really be sold with today’s supply.'))),
        el('li', {}, el('div', {}, el('b', {}, 'For the supply team'), el('span', {}, 'The lost sales below are worth more than many price moves.')))))),
    card('Articles losing most sales', 'Click an article for its detail', dataTable({ rows: M.stock_skus, onRow: (r) => openSku(String(r.Code)), cols: [
      { h: 'Article', f: (r) => artCellRaw(r.Code, r.Name) }, { h: 'Out-of-stock weeks', num: 1, f: (r) => fmt.pct(r['Stock-out_weeks_%'], 1, false) },
      { h: 'Units lost', num: 1, f: (r) => fmt.pct(r['Lost_units_%'], 1, false) }, { h: 'Lost sales', num: 1, f: (r) => el('b', {}, fmt.usd(r.Lost_sales_USD)) }, { h: 'Lost gross profit', num: 1, f: (r) => fmt.usd(r.Lost_GP_net_USD) }] }))];
};

V.health = () => {
  const pass = M.checks.filter((c) => c.Result === 'PASS').length, fail = M.checks.filter((c) => c.Result === 'FAIL').length;
  const ev8 = M.events.find((r) => r.Window_weeks === 8 && r.Direction === 'All'), best = M.holdout.find((r) => r.Chosen);
  const steps = el('div', { class: 'chart' });
  later(() => colChart(steps, M.steps.map((r) => ({ label: r.stage, a: r.gain, b: r.cautious })), { h: 260 }));
  return [head('Quality', 'Model health', 'Automated checks and the tests the price effects had to pass.'),
    el('div', { class: 'kpis' }, kpi('Automated checks', `${pass}/${M.checks.length}`, fail ? `${fail} failing` : 'all pass', fail ? 'down' : 'up'), kpi('Unseen months: size match', best.Calib_slope_hold.toFixed(2), `1.00 is exact · ${fmt.n(best.SKUs)} articles`),
      kpi('Past price changes: size match', ev8.Calibration_slope.toFixed(2), `± ${ev8.Calibration_SE.toFixed(2)} on ${fmt.n(ev8.Events)} changes`), kpi('Rule failures', fmt.n(M.plan.fails), 'in the final price list', M.plan.fails ? 'down' : 'up')),
    card('Planned gain after each fix', 'Dark = likely, light = cautious; after shelf-price rounding', steps, el('p', { class: 'note' }, 'Stock-outs fixed: 247 articles were dropped by mistake, fixed in the next step. Price effects re-checked: overstated effects pulled toward the average. Limits + checks: stricter limits on rises and a rounding fix.')),
    el('div', { class: 'grid-2' }, card('Test 1 · unseen months', 'Estimated to May 2026, re-measured on May–Nov 2026', dataTable({ rows: M.holdout, hi: (r) => r.Chosen, cols: [{ h: 'Method', f: (r) => r.Method + (r.Chosen ? ' ✓' : '') },
      { h: 'Error', num: 1, f: (r) => r.Pred_error_RMSE.toFixed(2) }, { h: 'Size match', num: 1, f: (r) => r.Corr_hold == null ? '–' : r.Calib_slope_hold.toFixed(2) }, { h: 'Correlation', num: 1, f: (r) => r.Corr_hold == null ? '–' : r.Corr_hold.toFixed(2) }] })),
      card('Test 2 · real lasting price changes', 'Fresmart’s own price changes, 2024–2026', dataTable({ rows: M.events, hi: (r) => r === ev8, cols: [{ h: 'Window', f: (r) => r.Window_weeks + ' wks' }, { h: 'Change', key: 'Direction' },
        { h: 'Events', num: 1, f: (r) => fmt.n(r.Events) }, { h: 'Real', num: 1, f: (r) => r.Event_elasticity.toFixed(2) }, { h: 'Model', num: 1, f: (r) => r.Model_avg_elasticity.toFixed(2) },
        { h: 'Size match', num: 1, f: (r) => `${r.Calibration_slope.toFixed(2)} ± ${r.Calibration_SE.toFixed(2)}` }] }))),
    card('Automated checks', 'python scripts/allsku_checks.py --deep', dataTable({ rows: M.checks, cols: [{ h: '#', key: 'Check' }, { h: 'What it checks', key: 'What' }, { h: 'Result', f: (r) => pill(r.Result, r.Result === 'PASS' ? 'ok' : r.Result === 'FAIL' ? 'bad' : 'warn') },
      { h: 'Detail', f: (r) => el('span', { class: 'muted' }, r.Detail) }] }))];
};

V.portfolio = () => {
  const seg = d3.rollups(SKUS, (v) => ({ n: v.length, rev: d3.sum(v, (s) => s.rev), gp: d3.sum(v, (s) => s.rev * (s.m_now || 0) / 100), shelf: v.filter((s) => s.shelf).length }), (s) => s.segment)
    .map(([k, v]) => ({ k, ...v })).sort((a, b) => b.rev - a.rev);
  const tot = d3.sum(seg, (s) => s.rev);
  const scat = el('div', { class: 'chart' });
  later(() => {
    const pts = SKUS.filter((s) => s.rev > 0 && s.m_now != null && s.shelf); const box = scat; box.replaceChildren(); const h = 380; const { w } = measure(box, h); const m = { t: 10, r: 14, b: 34, l: 50 };
    const x = d3.scaleLog().domain(d3.extent(pts, (s) => s.rev)).range([m.l, w - m.r]).nice(); const y = d3.scaleLinear().domain([-30, 60]).range([h - m.b, m.t]);
    const segs = seg.map((s) => s.k); const col = d3.scaleOrdinal(segs, ['#3F7A1C', '#235787', '#72BD44', '#F28C28', '#8A8F86', '#B9DDA1', '#B23A3A']);
    const svg = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'Revenue against margin, articles on the shelf');
    svg.append('g').attr('class', 'gridl').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickSize(-(w - m.l - m.r)).tickFormat(''));
    svg.append('g').attr('class', 'ax').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickFormat((v) => v + '%').tickSize(0)).call((g) => g.select('.domain').remove()).selectAll('text').attr('dx', -6);
    svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(6, '$~s').tickSizeOuter(0));
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--bad)').attr('stroke-dasharray', '3 3').attr('opacity', .5);
    svg.append('g').selectAll('circle').data(pts).join('circle').attr('cx', (s) => x(s.rev)).attr('cy', (s) => y(Math.max(-30, Math.min(60, s.m_now)))).attr('r', 3.4).attr('fill', (s) => col(s.segment)).attr('opacity', .62)
      .style('cursor', 'pointer').on('mousemove', (ev, s) => showTip(ev, s.name, [['Revenue', fmt.usd(s.rev)], ['Margin after IVA', fmt.pct(s.m_now, 1, false)], ['Group', s.segment], ['Change', s.chg ? fmt.pct(s.chg) : 'hold']])).on('mouseleave', hideTip).on('click', (ev, s) => openSku(s.code));
    box.append(el('div', { class: 'legend' }, segs.map((s) => el('span', {}, el('i', { style: `background:${col(s)}` }), s))));
  });
  return [head('Reference', 'Portfolio', 'Every active article by its role: revenue, margin after IVA and the group it belongs to.'),
    el('div', { class: 'kpis' }, kpi('Active articles', fmt.n(SKUS.length), `${fmt.n(M.plan.on_shelf)} on the shelf now`), kpi('Revenue, 52 weeks', fmt.usd(tot), 'with IVA, as recorded'),
      kpi('Net margin today', fmt.pct(+M.before.find((b) => b.KPI.startsWith('Net margin')).Value, 1, false), 'after IVA'), kpi('Sales below cost', fmt.pct(+M.before.find((b) => b.KPI.startsWith('Share of sales sold below')).Value, 1, false), 'of sales, last 52 weeks', 'down')),
    el('div', { class: 'split' }, card('Revenue against margin', 'Articles on the shelf; click a dot for its detail. Below the red line = sold below cost.', scat),
      card('Seven groups', 'Share of revenue and margin after IVA', dataTable({ rows: seg, cols: [{ h: 'Group', f: (r) => el('b', {}, r.k) }, { h: 'Articles', num: 1, f: (r) => fmt.n(r.n) },
        { h: 'Revenue', num: 1, f: (r) => fmt.pct(r.rev / tot * 100, 1, false) }, { h: 'Margin', num: 1, f: (r) => fmt.pct(r.gp / r.rev * 100, 1, false) }] })))];
};

V.method = () => {
  const fc = M.forecast; const fs = Object.fromEntries(M.forecast_summary.map((r) => [r.Item, r.Value]));
  const q = el('div', { class: 'chart' });
  later(() => lineChart(q, { dates: M.by_quarter.map((r) => { const [y, qq] = r.Quarter.split('Q'); return new Date(Date.UTC(+y, (+qq - 1) * 3, 15)); }), yfmt: (v) => v.toFixed(0) + '%', h: 220,
    series: [{ name: 'Net margin after IVA', values: M.by_quarter.map((r) => r['Net_margin_%']), color: 'var(--plum)', width: 2.4 }, { name: 'Sales below cost', values: M.by_quarter.map((r) => r['Sales_below_cost_%']), color: 'var(--bad)', width: 2 }] }));
  return [head('Reference', 'Method', 'How the prices were set, from raw sales to the price list, and how good each part is.'),
    el('div', { class: 'grid-2' }, card('How the prices were set', null, el('ol', { class: 'step-list' },
      el('li', {}, el('div', {}, el('b', {}, 'Clean data'), el('span', {}, 'Sales, costs and prices from Azure SQL, Jan 2023 – Nov 2026; active articles only; IVA taken out of sales.'))),
      el('li', {}, el('div', {}, el('b', {}, 'Stock-outs'), el('span', {}, 'Weeks a store ran out found from sales and left out of the price model.'))),
      el('li', {}, el('div', {}, el('b', {}, 'Forecast'), el('span', {}, `52-week demand at today’s prices: ${fs['Benchmark winner (E3/E4)'] || 'blend'}.`))),
      el('li', {}, el('div', {}, el('b', {}, 'Price effects'), el('span', {}, 'How units react to price, per article, pooled within its sub-group and checked on unseen months and past price changes.'))),
      el('li', {}, el('div', {}, el('b', {}, 'Optimiser'), el('span', {}, 'Best price per article (MILP) within the limits, keeping each sub-group’s cautious profit up.'))),
      el('li', {}, el('div', {}, el('b', {}, 'Rules and rounding'), el('span', {}, 'Fresmart price endings, 20 business rules, waves and the store test.'))))),
      card('Net margin over time', 'All active articles, by quarter', q, el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Net margin after IVA'), el('span', {}, el('i', { style: 'background:var(--bad)' }), 'Share of sales below cost')))),
    el('div', { class: 'grid-2' }, card('Forecast accuracy', 'Weekly error on past forecasts (lower is better)', dataTable({ rows: fc, hi: (r) => r.Method === fs['Benchmark winner (E3/E4)'], cols: [{ h: 'Method', key: 'Method' },
      { h: 'Weekly error', num: 1, f: (r) => fmt.pct(r.Mean_WAPE_week, 1, false) }, { h: '13-week error', num: 1, f: (r) => fmt.pct(r.Mean_WAPE_13w, 1, false) }, { h: 'Bias', num: 1, f: (r) => fmt.pct(r.Mean_abs_bias, 1, false) }] })),
      card('Price sensitivity', 'How strongly units react to a 1% price change', barList(M.bands.map((b) => ({ label: b.Band, title: `median ${b.Median.toFixed(2)}`, value: b.Rev_Pct, text: `${fmt.n(b.SKUs)} · ${b.Rev_Pct.toFixed(0)}% of sales` }))),
        el('p', { class: 'note' }, M.conf.map((c) => `${c.Confidence}: ${fmt.n(c.SKUs)} articles (${c.Rev_Pct.toFixed(0)}% of sales)`).join(' · '))))];
};

// ---------------------------------------------------------------- KVI competitors (weekly KVI shopping reports + the KVI price model)
/* data/kvi.json from scripts/kvi_competitor_model.py; the weekly upload goes to scripts/studio_server.py (local only) */
let KVI = null, KVI_API = null;
const KV = Object.assign({ code: null, group: '', q: '', chains: false, view: 'table' }, store.get('kviview', {}));
const kviSave = () => store.set('kviview', { group: KV.group, chains: KV.chains, code: KV.code, view: KV.view });
function kviLoad(force) {
  if (KVI && !force) return Promise.resolve(KVI);
  return getJSON('data/kvi.json' + (force && !KEY ? `?t=${Date.now()}` : '')).then((j) => {
    j.dates = j.dates.map((s) => new Date(s + 'T00:00:00Z'));
    j.items = j.rows.map((r) => Object.fromEntries(j.columns.map((c, i) => [c, r[i]])));
    j.items.forEach((r) => { r.Code = String(r.Code); });
    KVI = j; return j; }).catch(() => null);
}
function kviApi() {   // is the local upload server running?
  if (KVI_API !== null) return Promise.resolve(KVI_API);
  if (KEY) { KVI_API = false; return Promise.resolve(false); }
  return fetch('/api/kvi/status', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((j) => { KVI_API = j && j.upload ? j : false; return KVI_API; }).catch(() => { KVI_API = false; return false; });
}
const kviTone = (v) => v > 100.05 ? 'down' : v < 99.95 ? 'up' : '';
function kviUpload(onDone) {
  const msg = el('div', {}), list = el('div', {});
  const file = el('input', { type: 'file', accept: '.xlsx', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) send(f); } });
  const zone = el('div', { class: 'drop kvi-drop', role: 'button', tabindex: '0', onclick: () => file.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } },
    ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); }, ondragleave: () => zone.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); zone.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) send(f); } },
  el('b', {}, '⬆ Upload this week’s competitor file'), el('span', { class: 'note' }, 'Drop the .xlsx here or click to choose it: the weekly Competitor Benchmarking 3.1.1-A (sheet “Price Benchmark”) or the Controlo Shopping report (sheet “Rosto”). The survey date comes from the file name or the benchmark date; if neither has it, you pick it.'));
  let busy = false;
  function askDate(f, j) {   // the file name has no survey date: confirm it (the sheet's own date row is often day/month swapped)
    const loaded = (j.loaded || []).sort(), lastL = loaded[loaded.length - 1] || '';
    const sug = (j.suggest || []).find((d) => d > lastL) || (j.suggest || [])[0] || new Date().toISOString().slice(0, 10);
    const inp = el('input', { class: 'inp', type: 'date', value: sug, max: new Date().toISOString().slice(0, 10), 'aria-label': 'Survey date', id: 'kvi-date' });
    const warn = el('span', { class: 'note' });
    const chk = () => { warn.textContent = loaded.includes(inp.value) ? 'A report for this date is already loaded: it will be replaced.' : inp.value <= lastL ? 'This date is before the latest loaded week.' : ''; };
    inp.addEventListener('input', chk); chk();
    msg.replaceChildren(el('form', { class: 'banner info kvi-date', onsubmit: (e) => { e.preventDefault(); if (inp.value) send(f, inp.value); } },
      el('span', {}, el('b', {}, f.name), ' has no date in its name. Survey date:'), inp,
      el('button', { class: 'btn primary', type: 'submit' }, 'Add this week'), el('button', { class: 'linkbtn', type: 'button', onclick: () => msg.replaceChildren() }, 'Cancel'), warn,
      (j.suggest || []).length ? el('span', { class: 'note' }, `The sheet’s date row reads ${j.suggest.map((d) => d3.utcFormat('%d %b')(new Date(d))).join(' or ')}; latest loaded week ${lastL ? d3.utcFormat('%d %b %Y')(new Date(lastL)) : '–'}.`) : null));
    inp.focus();
  }
  function send(f, day) {
    if (busy) return;
    if (!/\.xlsx$/i.test(f.name)) { msg.replaceChildren(el('div', { class: 'banner warn' }, `${f.name} is not an .xlsx file.`)); return; }
    busy = true; zone.classList.add('busy');
    const st = el('span', {}, 'Checking the file…');
    msg.replaceChildren(el('div', { class: 'banner info kvi-progress' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), el('b', {}, f.name), ' · ', st));
    const poll = setInterval(() => fetch('/api/kvi/status', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (j.step) st.textContent = j.step + '…'; }).catch(() => {}), 1500);
    f.arrayBuffer().then((b) => fetch('/api/kvi/upload', { method: 'POST', headers: Object.assign({ 'X-File-Name': f.name, 'Content-Type': 'application/octet-stream' }, day ? { 'X-Survey-Date': day } : {}), body: b }))
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (j && j.need_date) { askDate(f, j); return; }
        if (!ok || !j.ok) throw new Error(j.error || 'upload failed');
        const s = j.summary || {};
        msg.replaceChildren(el('div', { class: 'banner ok' }, el('b', {}, `Week of ${j.survey_date} ${j.replaced.length ? 'updated' : 'added'}`), ` (date from the ${j.date_from}${j.replaced.length ? `; replaced ${j.replaced.join(', ')}` : ''}): ${fmt.n(j.articles)} articles, ${fmt.n(j.stores)} competitor stores, ${fmt.n(j.prices)} prices${j.promo ? `, ${fmt.n(j.promo)} on promotion (left out)` : ''}. `,
          `Model retrained: ${s['KVIs priced'] ?? '–'} KVIs priced, GP gain ${fmt.usd(s['GP gain likely ($)'])} a year. `,
          el('button', { class: 'linkbtn', onclick: () => go('kvi') }, 'Best prices and Update the price plan →')));
        KVI_API = null; return kviLoad(true).then(() => onDone && onDone());
      })
      .catch((x) => msg.replaceChildren(el('div', { class: 'banner warn' }, `Could not add ${f.name}: ${x.message}`)))
      .finally(() => { clearInterval(poll); busy = false; zone.classList.remove('busy'); });
  }
  function drawList(api) {
    const fs = (api.files || []).slice().reverse();
    list.replaceChildren(el('details', { class: 'kvi-files' }, el('summary', {}, `${fs.length} weekly reports loaded · latest ${fs[0] && fs[0].date ? fmt.date(fs[0].date) : '–'}`),
      el('div', { class: 'kvi-file-list' }, fs.map((f) => el('div', { class: 'kvi-file' }, el('span', { class: 'kvi-file-d' }, f.date ? d3.utcFormat('%d %b %Y')(new Date(f.date)) : 'no date'), el('span', { class: 'note' }, f.file),
        el('button', { class: 'linkbtn', onclick: () => { if (!confirm(`Remove the week ${f.file} and retrain? The file is kept in raw/kvi_reports/_removed.`)) return;
          msg.replaceChildren(el('div', { class: 'banner info kvi-progress' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), `Removing ${f.file} and retraining…`));
          fetch('/api/kvi/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: f.file }) }).then((r) => r.json())
            .then((j) => { if (!j.ok) throw new Error(j.error); KVI_API = null; msg.replaceChildren(el('div', { class: 'banner ok' }, `${f.file} removed; model retrained.`)); return kviLoad(true).then(() => onDone && onDone()); })
            .catch((x) => msg.replaceChildren(el('div', { class: 'banner warn' }, `Could not remove: ${x.message}`))); } }, 'Remove'))))));
  }
  const box = el('div', { class: 'kvi-up' }, zone, file, msg, list);
  kviApi().then((api) => { if (api) drawList(api); else box.replaceChildren(el('div', { class: 'banner info' }, 'Uploading works on the local studio: run ', el('code', {}, 'python scripts/studio_server.py'), ' and open http://localhost:8050/studio/. This copy shows the latest history and recommendations.')); });
  return box;
}
function kviPlan() {   // the whole price plan with the latest KVI prices (local server: optimiser -> price list -> checks -> studio data)
  const box = el('div', { class: 'kvi-up' });
  let timer = null;
  function draw(api) {
    if (!api) { box.replaceChildren(el('p', { class: 'note' }, 'The price plan is updated on the local studio (python scripts/studio_server.py).')); return; }
    const P = api.plan || {}, stale = api.kvi_built && api.plan_built && api.kvi_built > api.plan_built;
    const btn = el('button', { class: 'btn primary', disabled: P.running || null, onclick: () => {
      if (!confirm('Re-run the whole price plan with the latest KVI prices? It takes about 10 minutes; the studio keeps working meanwhile.')) return;
      fetch('/api/kvi/replan', { method: 'POST' }).then((r) => r.json()).then((j) => { if (!j.ok) throw new Error(j.error); poll(); })
        .catch((x) => box.prepend(el('div', { class: 'banner warn' }, `Could not start: ${x.message}`))); } }, P.running ? 'Updating…' : '↻ Update the price plan');
    box.replaceChildren(
      P.running ? el('div', { class: 'banner info kvi-progress' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), el('b', {}, 'Updating the price plan'), ` · ${P.step || 'starting'}… (started ${P.started})`)
        : P.ok === true ? el('div', { class: 'banner ok' }, `Price plan updated ${P.finished} with the latest KVI prices. `, el('button', { class: 'linkbtn', onclick: () => location.reload() }, 'Reload the studio to see it'))
        : P.ok === false ? el('div', { class: 'banner warn' }, `The update stopped: ${P.error}`)
        : stale ? el('div', { class: 'banner warn' }, `The KVI prices (${api.kvi_built}) are newer than the price plan (${api.plan_built}): update the plan so Recommended and Final price use them.`)
        : el('p', { class: 'note' }, `The price plan (${api.plan_built}) already uses these KVI prices.`),
      el('div', { class: 'toolbar' }, btn, el('span', { class: 'note' }, 'Optimiser, price list and rules, checks, studio data: about 10 minutes.')));
    if (P.running && !timer) timer = setInterval(poll, 5000);
    if (!P.running && timer) { clearInterval(timer); timer = null; }
  }
  function poll() { fetch('/api/kvi/status', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (!box.isConnected && timer) { clearInterval(timer); timer = null; return; } draw(j); }).catch(() => {}); }
  kviApi().then((api) => { if (api) poll(); else draw(null); });
  return box;
}
function kviIdxCard(J) {   // Fresmart's price index against the market median, per weekly survey
  const idxBox = el('div', { class: 'chart' });
  requestAnimationFrame(() => lineChart(idxBox, { dates: J.dates, series: [{ name: 'Market = 100', values: J.dates.map(() => 100), color: 'var(--plum-200)', width: 1.5, dash: '4 4' },
    { name: 'Fresmart price index', values: J.market_index, color: 'var(--plum)', width: 3 }], yfmt: (v) => v == null ? '–' : fmt.n(v, 1), h: 240 }));
  const first = J.market_index.find((v) => v != null), last = [...J.market_index].reverse().find((v) => v != null);
  return card(`Fresmart is ${fmt.n(Math.abs(100 - last), 1)}% ${last <= 100 ? 'below' : 'above'} the market median on KVIs`, `Each weekly survey: geometric mean of Fresmart’s surveyed price / competitor median, same article only. ${fmt.n(first, 1)} on ${fmt.date(J.dates[0])} → ${fmt.n(last, 1)} on ${fmt.date(J.dates[J.dates.length - 1])}.`, idxBox);
}
function kviMoveCard(J) {   // price level of competitors and Fresmart since the first survey
  const L = J.level || { market: [], fresmart: [] }, lm = L.market[L.market.length - 1], lf = L.fresmart[L.fresmart.length - 1];
  const mvBox = el('div', { class: 'chart' });
  requestAnimationFrame(() => lineChart(mvBox, { dates: J.dates, series: [{ name: 'Start = 100', values: J.dates.map(() => 100), color: 'var(--plum-200)', width: 1.5, dash: '4 4' },
    { name: 'Competitors (median price)', values: L.market, color: 'var(--navy)', width: 3 }, { name: 'Fresmart (surveyed price)', values: L.fresmart, color: 'var(--plum)', width: 3 }],
    yfmt: (v) => v == null ? '–' : fmt.n(v, 1), h: 240 }));
  return card(`Competitors ${lm >= 100 ? 'raised' : 'cut'} KVI prices ${fmt.pct(lm - 100, 1)} since ${fmt.date(J.dates[0])}; Fresmart ${fmt.pct(lf - 100, 1)}`,
    'Price level, first survey = 100: chain-linked geometric mean of week-to-week price changes, same articles in both weeks, promotions and other brands left out.',
    mvBox, el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--navy)' }), 'Competitors (median of the stores)'), el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Fresmart (surveyed price)')));
}
/* now -> recommended price index per KVI (dumbbell), market median = 100 */
function kviDumbbell(box, rs, onPick) {
  box.replaceChildren();
  if (!rs.length) { box.append(el('p', { class: 'note' }, 'No KVI matches the filter.')); return; }
  const w = Math.max(320, box.clientWidth || 700), narrow = w < 640, rowH = 24, m = { t: 30, r: 54, b: 26, l: narrow ? 128 : 250 };
  const h = m.t + m.b + rs.length * rowH;
  const vals = rs.flatMap((r) => [r.Index_now, r.Index_new]).filter((v) => v != null);
  const x = d3.scaleLinear().domain([Math.max(40, Math.min(80, d3.min(vals) - 3)), Math.min(135, Math.max(106, d3.max(vals) + 3))]).range([m.l, w - m.r]);
  const svg = d3.select(box).append('svg').attr('width', w).attr('height', h).attr('role', 'img').attr('aria-label', 'Price index now and recommended per KVI');
  svg.append('rect').attr('x', x(x.domain()[0])).attr('y', m.t - 8).attr('width', x(100) - x(x.domain()[0])).attr('height', h - m.t - m.b + 8).attr('fill', 'var(--plum-50)');
  svg.append('g').attr('class', 'gridl').attr('transform', `translate(0,${m.t - 8})`).call(d3.axisTop(x).ticks(narrow ? 4 : 8).tickSize(-(h - m.t - m.b + 8)).tickFormat(''));
  svg.append('g').attr('class', 'ax').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(narrow ? 4 : 8).tickSizeOuter(0));
  svg.append('line').attr('x1', x(100)).attr('x2', x(100)).attr('y1', m.t - 12).attr('y2', h - m.b).attr('stroke', 'var(--bad)').attr('stroke-width', 1.5).attr('stroke-dasharray', '4 3');
  svg.append('text').attr('class', 'lbl-strong').attr('x', x(100)).attr('y', m.t - 16).attr('text-anchor', 'middle').text('Market median = 100');
  svg.append('text').attr('class', 'lbl').attr('x', x(x.domain()[0]) + 4).attr('y', m.t - 16).text('cheaper than the market');
  const g = svg.selectAll('g.r').data(rs).join('g').attr('class', 'r').attr('transform', (r, i) => `translate(0,${m.t + i * rowH + rowH / 2})`).style('cursor', 'pointer')
    .on('click', (ev, r) => onPick(r))
    .on('mousemove', (ev, r) => showTip(ev, r.Article, [['Index today', fmt.n(r.Index_now, 1)], ['Recommended', `${fmt.n(r.Index_new, 1)} (${fmt.pct(r.Change_pct, 1)})`],
      ['GP a year', fmt.usdSigned(r.GP_gain_USD)], ['Units', fmt.pct(r.Units_chg_pct, 1)], ['Why', r.Decision || '–']])).on('mouseleave', hideTip);
  g.append('rect').attr('x', 0).attr('y', -rowH / 2).attr('width', w).attr('height', rowH).attr('fill', 'transparent');
  const nm = (t) => { const n = narrow ? 17 : 34; return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  g.append('text').attr('class', 'lbl').attr('x', m.l - 10).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => nm(r.Article));
  g.append('line').attr('x1', (r) => x(r.Index_now)).attr('x2', (r) => x(r.Index_new ?? r.Index_now)).attr('stroke', (r) => r.Change_pct < 0 ? 'var(--gold-400)' : 'var(--plum-400)').attr('stroke-width', 4).attr('stroke-linecap', 'round');
  g.append('circle').attr('cx', (r) => x(r.Index_now)).attr('r', 5).attr('fill', 'var(--panel)').attr('stroke', 'var(--muted)').attr('stroke-width', 2);
  g.append('circle').attr('cx', (r) => x(r.Index_new ?? r.Index_now)).attr('r', 5.5).attr('fill', (r) => r.Change_pct < 0 ? 'var(--gold)' : r.Change_pct > 0 ? 'var(--plum)' : 'var(--muted)');
  g.append('text').attr('class', 'lbl-strong').attr('x', (r) => Math.max(x(r.Index_new ?? r.Index_now), x(r.Index_now)) + 10).attr('dy', '0.35em').text((r) => fmt.n(r.Index_new ?? r.Index_now, 1));
}
/* Fresmart / competitor median x 100 per KVI and survey (heatmap) */
function kviHeat(rs, J, onPick) {
  const H = J.idx_hist || {}, ds = J.dates.map((d) => d3.utcFormat('%d %b')(d));
  const tone = (v) => v == null ? '' : v < 100 ? `background:color-mix(in srgb, var(--ok) ${Math.round(Math.min(1, (100 - v) / 25) * 55 + 6)}%, transparent)`
    : `background:color-mix(in srgb, var(--bad) ${Math.round(Math.min(1, (v - 100) / 15) * 55 + 8)}%, transparent)`;
  const last = (r) => { const a = H[r.Code] || []; for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
  const rows = rs.filter((r) => H[r.Code]).sort((a, b) => (last(a) ?? 999) - (last(b) ?? 999));
  if (!rows.length) return el('p', { class: 'note' }, 'No survey history for these KVIs.');
  const t = el('table', { class: 't kvi-heat' }, el('thead', {}, el('tr', {}, el('th', { class: 'kh-name' }, 'KVI'), ds.map((d) => el('th', { class: 'num' }, d)), el('th', { class: 'num kh-rec' }, 'Recommended'))),
    el('tbody', {}, rows.map((r) => el('tr', { class: 'click', onclick: () => onPick(r) }, el('td', { class: 'kh-name', title: r.Article }, r.Article),
      (H[r.Code] || []).map((v) => el('td', { class: 'num', style: tone(v) }, v == null ? '' : fmt.n(v, 0))),
      el('td', { class: 'num kh-rec', style: tone(r.Index_new) }, r.Index_new == null ? '–' : el('b', {}, fmt.n(r.Index_new, 0)))))));
  const tb = el('div', { class: 'tablebox' }, t);
  requestAnimationFrame(() => { tb.scrollLeft = tb.scrollWidth; });   // open on the latest weeks
  return el('div', { style: 'display:grid;gap:8px' }, tb,
    el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:color-mix(in srgb, var(--ok) 55%, transparent)' }), 'cheaper than the median'), el('span', {}, el('i', { style: 'background:color-mix(in srgb, var(--bad) 50%, transparent)' }), 'dearer than the median'),
      el('span', {}, 'Fresmart’s chain price that week (its till price; the surveyed Cuca price before sales data arrive) / competitor median × 100, per weekly survey; blank = no same-article competitor price. Sorted by the latest week.')));
}
function kviHistory(r, J) {
  const h = J.hist[r.Code]; const box = el('div', { class: 'chart' }), wrap = el('div', { style: 'display:grid;gap:12px' });
  if (!h) return el('p', { class: 'note' }, 'No competitor history for this KVI.');
  const chains = Object.keys(h.chains).sort();
  const CH = ['#8E9A86', '#B08D6A', '#7E93A8', '#A68FA8', '#9AA36B', '#C49A9A', '#6F9C98', '#A39E8F'];
  const draw = () => {
    const series = [
      ...(KV.chains ? chains.map((c, i) => ({ name: c, values: h.chains[c], color: CH[i % CH.length], width: 1.3 })) : []),
      { name: 'Cheapest competitor', values: h.min, color: 'var(--gold-400)', width: 2, dash: '5 4' },
      { name: 'Market median', values: h.med, color: 'var(--navy)', width: 2.5 },
      { name: 'Fresmart (report, Cuca)', values: h.fm, color: 'var(--plum)', width: 3 }];
    if (r.New_Shelf_Price_Kz != null && h.till_unit) series.push({ name: 'Recommended shelf price', values: J.dates.map(() => r.New_Shelf_Price_Kz), color: 'var(--bad)', width: 1.5, dash: '2 3' });
    requestAnimationFrame(() => lineChart(box, { dates: J.dates, series, yfmt: (v) => v == null ? '–' : fmt.n(v, 0), h: 300 }));
  };
  const leg = el('div', { class: 'legend' }, el('span', {}, el('i', { style: 'background:var(--plum)' }), 'Fresmart (surveyed at Cuca)'), el('span', {}, el('i', { style: 'background:var(--navy)' }), 'Market median'),
    el('span', {}, el('i', { style: 'background:var(--gold-400)' }), 'Cheapest competitor'), h.till_unit && r.New_Shelf_Price_Kz != null ? el('span', {}, el('i', { style: 'background:var(--bad)' }), `Recommended ${fmt.n(r.New_Shelf_Price_Kz, 0)} Kz`) : null,
    el('button', { class: 'chip', 'aria-pressed': String(KV.chains), onclick: (e) => { KV.chains = !KV.chains; kviSave(); e.target.setAttribute('aria-pressed', String(KV.chains)); draw(); } }, `Show the ${chains.length} chains`));
  draw();
  // last survey per chain
  const li = J.dates.length - 1; const lastOf = (arr) => { for (let i = li; i >= 0; i--) if (arr[i] != null) return [arr[i], i]; return [null, -1]; };
  const chainRows = chains.map((c) => { const [p, i] = lastOf(h.chains[c]); return { c, p, i }; }).filter((x) => x.p != null).sort((a, b) => a.p - b.p);
  const fmNow = h.till_unit ? r.Shelf_Price_Kz : lastOf(h.fm)[0];
  wrap.append(leg, box,
    el('p', { class: 'note' }, h.till_unit ? 'Prices with IVA in Fresmart’s selling unit (report prices converted with this article’s pack ratio). Promotions, other brands and outliers are left out.' : 'Prices with IVA in the report’s unit (this article’s report and till units do not line up, so it has no recommendation).'),
    chainRows.length ? barList(chainRows.map((x) => ({ label: x.c, value: x.p, cls: fmNow && x.p < fmNow ? 'gold' : '', title: `survey of ${d3.utcFormat('%d %b')(J.dates[x.i])}`,
      text: `${fmt.n(x.p, 0)} Kz${fmNow ? ` · ${fmt.pct((fmNow / x.p - 1) * 100, 1)}` : ''}${x.i < li ? ` · ${d3.utcFormat('%d %b')(J.dates[x.i])}` : ''}` }))) : null,
    chainRows.length ? el('p', { class: 'note' }, 'Latest price by chain (median of its stores); the % is Fresmart’s shelf price against it. Orange = cheaper than Fresmart.') : null);
  return wrap;
}
V.kvi = () => {
  const out = el('div', { style: 'display:grid;gap:18px' }, el('div', { class: 'loading' }, 'Loading the KVI competitor data…'));
  const head_ = head('KVI', 'KVI competitor prices', 'Competitor prices for Fresmart’s KVIs from the weekly shopping reports, a model trained on them and Fresmart’s sales, and the best price for each KVI. Add each new week with the upload.');
  const deep = new URLSearchParams(location.search).get('kvi'); if (deep) KV.code = deep;   // ?kvi=<code> opens one KVI
  const vw = new URLSearchParams(location.search).get('kviview'); if (['table', 'chart', 'heat'].includes(vw)) KV.view = vw;   // ?kviview=chart|heat
  function draw() {
    const J = KVI;
    if (!J) { out.replaceChildren(card('No KVI data yet', '', el('p', { class: 'note' }, 'Run scripts/kvi_competitor_model.py, or upload a weekly KVI report below.'), kviUpload(() => draw()))); return; }
    const S = J.summary, Md = J.model, items = J.items.filter((r) => inSetCode(r.Code)), priced = items.filter((r) => r.Change_pct != null);
    const gain = d3.sum(priced, (r) => r.GP_gain_USD), gainS = d3.sum(priced, (r) => r.GP_gain_cautious_USD);
    const raise = priced.filter((r) => r.Change_pct > 0.05).length, cut = priced.filter((r) => r.Change_pct < -0.05).length;
    const review = priced.filter((r) => /review/.test(r.Decision || '')).length;
    const kp = el('div', { class: 'kpis' },
      kpi('Latest survey', J.latest_survey, `${J.files} weekly reports · ${J.stores} competitor stores`),
      kpi('Price index vs market', `${fmt.n(S['Price index vs median now (sales-weighted)'], 1)} → ${fmt.n(S['Price index vs median new (sales-weighted)'], 1)}`, 'Fresmart / competitor median × 100, sales-weighted (100 = same price)'),
      kpi('GP gain a year', fmt.usdSigned(gain), `cautious ${fmt.usdSigned(gainS)} · now ${fmt.usd(S['GP now, 52 weeks ($)'])}`, gain > 0 ? 'up' : ''),
      kpi('KVI units', fmt.pct(S['Units change (%)'], 1), `limit −${fmt.n(J.limits.unit_loss_max_pct)}% in total`),
      kpi('Moves', `${raise} up · ${cut} down`, `${priced.length - raise - cut} hold · ${review} to review`, review ? 'warnc' : ''));
    const idxCard = kviIdxCard(J), moveCard = kviMoveCard(J);
    const p = (v) => v == null ? '–' : v < 0.001 ? '< 0.001' : fmt.n(v, 3);
    const modelCard = card('What the model learned', `Trained on ${fmt.n(Md.kvis)} KVIs × ${fmt.n(Md.weeks)} weeks (${fmt.n(Md.rows)} rows), Fresmart sales to ${J.sales_to}. Retrained after every upload.`,
      el('div', { class: 'kv-list' },
        el('div', {}, el('b', {}, 'Price gap matters. '), `If Fresmart gets 10% dearer against the competitor median, KVI units fall about ${fmt.n(Math.abs(Md.g1) * 10, 1)}% on top of the usual own-price effect (gap effect ${fmt.n(Md.g1, 2)}, ± ${fmt.n(Md.g1_se, 2)}, p ${p(Md.g1_p)}).`),
        el('div', {}, el('b', {}, 'Above the market. '), `No clear extra effect when above the median (p ${p(Md.g2_p)}): Fresmart is rarely above it, so the rule below keeps KVIs at or under the median.`),
        el('div', {}, el('b', {}, 'Forecast test. '), `On the last ${Md.test_weeks} weeks, unseen in training: error one week ahead ${fmt.n(Md.wape1_without, 1)}% → ${fmt.n(Md.wape1_with, 1)}% with competitor prices; four weeks ahead ${fmt.n(Md.wape4_without, 1)}% → ${fmt.n(Md.wape4_with, 1)}%. Competitor prices sharpen the price decision more than the weekly forecast.`),
        el('div', {}, el('b', {}, 'Limits. '), `Shelf price at most the competitor median${J.limits.cap_pct ? ` + ${fmt.n(J.limits.cap_pct)}%` : ''}; rise at most +${fmt.n(J.limits.max_rise_pct)}% a KVI; never below cost or the Sakidila floor; total KVI units fall at most ${fmt.n(J.limits.unit_loss_max_pct)}%. Own price sensitivity from the 3-year model.`)));
    // table
    const groups = [...new Set(items.map((r) => r.MainGroup))].sort();
    const q = el('input', { class: 'inp grow', type: 'search', placeholder: 'Find a KVI by name or code', value: KV.q, oninput: (e) => { KV.q = e.target.value; tbl.update(rows()); drawView(); } });
    const rows = () => items.filter((r) => (!KV.group || r.MainGroup === KV.group) && (!KV.q || r.Article.toLowerCase().includes(KV.q.toLowerCase()) || r.Code.includes(KV.q)));
    const chips = el('div', { class: 'chips' }, ['', ...groups].map((g) => el('button', { class: 'chip', 'aria-pressed': String(KV.group === g), onclick: () => { KV.group = g; kviSave(); draw(); } }, g || 'All groups')));
    const detail = el('div', {});
    const pick = (r) => { KV.code = r.Code; kviSave(); showDetail(r); document.querySelectorAll('.kvi-tbl tr[data-key]').forEach((t) => t.classList.toggle('hi', t.dataset.key === r.Code)); detail.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const dec = (r) => { const d = r.Decision || '';
      const [t, tone] = /Sakidila/.test(d) ? ['Sakidila floor', 'gold'] : /review/.test(d) ? ['Review', 'warn'] : /cut to the median/.test(d) ? ['Cut to median', 'gold'] : /median/.test(d) ? ['At median', 'plum']
        : /unit-loss|overstock|supply|not on shelf/.test(d) ? ['Rule: hold', ''] : /max rise/.test(d) ? [`Max +${fmt.n(KVI.limits.max_rise_pct)}%`, 'plum']
        : /^hold:/.test(d) ? ['No data', ''] : /^hold/.test(d) ? ['Hold', ''] : ['Best GP', 'ok'];
      const e = pill(t, tone); e.title = d; return e; };
    const tbl = dataTable({ rowKey: (r) => r.Code, onRow: pick, hi: (r) => r.Code === KV.code, sort: { k: 'GP_gain_USD', dir: -1 }, rows: rows(),
      groups: [['KVI', 2, 0], ['Today, with competitors', 3, 1], ['Recommended', 4, 3], ['', 2, 4]],
      cols: [
        { key: 'Code', h: 'Code' }, { key: 'Article', h: 'Article', cls: 'kvi-name' },
        { key: 'Shelf_Price_Kz', h: 'Shelf', num: true, f: (r) => fmt.n(r.Shelf_Price_Kz, 0) },
        { key: 'Comp_Median_Kz', h: 'Median', num: true, f: (r) => fmt.n(r.Comp_Median_Kz, 0) },
        { key: 'Index_now', h: 'Index', num: true, f: (r) => r.Index_now == null ? '–' : el('span', { class: kviTone(r.Index_now) }, fmt.n(r.Index_now, 1)) },
        { key: 'Change_pct', h: 'Change', num: true, f: (r) => r.Change_pct == null ? '–' : chgPill(+r.Change_pct.toFixed(1)) },
        { key: 'Index_new', h: 'New index', num: true, f: (r) => r.Index_new == null ? '–' : el('span', { class: kviTone(r.Index_new) }, fmt.n(r.Index_new, 1)) },
        { key: 'Units_chg_pct', h: 'Units', num: true, f: (r) => fmt.pct(r.Units_chg_pct, 1) },
        { key: 'GP_gain_USD', h: 'GP/yr', num: true, f: (r) => r.GP_gain_USD == null ? '–' : el('span', { class: r.GP_gain_USD < 0 ? 'down' : '' }, fmt.usdSigned(r.GP_gain_USD)) },
        { key: 'Decision', h: 'Why', f: dec, sortv: (r) => dec(r).textContent },
        { key: 'Plan', h: 'In plan', num: true, sortv: (r) => (BY_CODE.get(r.Code) || {}).chg, f: (r) => { const s = BY_CODE.get(r.Code); if (!s) return el('span', { class: 'muted', title: 'not in this studio selection' }, '–');
          const e = chgPill(+(+s.chg).toFixed(1)); e.title = `Final price after rounding to Fresmart endings: ${fmt.kz(s.price)} → ${fmt.kz(s.chg ? s.new_price : s.price)} per ${s.uom || 'sales pack'} · ${s.wave}`; return e; } }] });
    tbl.classList.add('kvi-tbl');
    const viewBox = el('div', { style: 'min-width:0' });
    const viewSeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, [['table', 'Table'], ['chart', 'Now vs recommended'], ['heat', 'History']].map(([k, label]) =>
      el('button', { 'aria-pressed': String(KV.view === k), onclick: (e) => { KV.view = k; kviSave(); viewSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); drawView(); } }, label)));
    const dl = el('button', { class: 'btn', onclick: () => csvDownload(`Fresmart_KVI_best_prices_${J.latest_survey.replace(/ /g, '-')}.csv`,
      [['Code', 'Code'], ['Article', 'Article'], ['MainGroup', 'MainGroup'], ['SubGroup', 'SubGroup'], ['Shelf price Kz', 'Shelf_Price_Kz'], ['Cost Kz', 'Cost_Kz'], ['Competitor median Kz', 'Comp_Median_Kz'],
        ['Cheapest competitor Kz', 'Comp_Min_Kz'], ['Index now', 'Index_now'], ['Change %', 'Change_pct'], ['New shelf price Kz', 'New_Shelf_Price_Kz'], ['Index new', 'Index_new'], ['Units change %', 'Units_chg_pct'],
        ['GP gain $/yr', 'GP_gain_USD'], ['GP gain cautious $/yr', 'GP_gain_cautious_USD'], ['Margin now %', 'Margin_now_pct'], ['Margin new %', 'Margin_new_pct'], ['Decision', 'Decision']], rows()) }, '↧ Download CSV');
    const tableCard = el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, 'Best price for each KVI'),
      el('p', { class: 'sub' }, `${priced.length} KVIs priced from the ${J.latest_survey} survey. Prices per till unit, as in the competitor report. Index = Fresmart price / competitor median × 100 (red above 100). In plan = the final change in the price plan after rounding to Fresmart endings. Click a KVI for its competitor history.`))),
      el('div', { class: 'toolbar' }, q, viewSeg, dl), chips, viewBox);
    function drawView() {
      const rs = rows();
      if (KV.view === 'chart') {
        const top = rs.filter((r) => r.Index_now != null).sort((a, b) => Math.abs(b.GP_gain_USD || 0) - Math.abs(a.GP_gain_USD || 0)).slice(0, 40).sort((a, b) => a.Index_now - b.Index_now);
        const fig = el('div', { class: 'chart' });
        viewBox.replaceChildren(el('p', { class: 'note' }, `Price index today (hollow) → recommended (filled) for the ${top.length} KVIs with the biggest GP effect${rs.length > top.length ? ` of ${rs.length}` : ''}. Green band = cheaper than the market median. Click a KVI for its history.`), fig);
        requestAnimationFrame(() => kviDumbbell(fig, top, pick));
      } else if (KV.view === 'heat') viewBox.replaceChildren(kviHeat(rs, J, pick));
      else viewBox.replaceChildren(tbl);
    }
    function showDetail(r) {
      detail.replaceChildren(el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('div', {}, el('h2', {}, r.Article),
        el('p', { class: 'sub' }, `${r.Code} · ${r.MainGroup} › ${r.SubGroup}`)), el('div', { class: 'toolbar' }, BY_CODE.has(r.Code) ? el('button', { class: 'btn', onclick: () => openSku(r.Code) }, 'Article detail') : null,
          el('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => { KV.code = null; kviSave(); detail.replaceChildren(); } }, '✕'))),
        el('div', { class: 'kpis' },
          kpi('Shelf price now', fmt.kz(r.Shelf_Price_Kz), r.Index_now != null ? `index ${fmt.n(r.Index_now, 1)} vs median ${fmt.n(r.Comp_Median_Kz, 0)} Kz` : 'no competitor price'),
          kpi('Recommended', r.New_Shelf_Price_Kz != null ? fmt.kz(r.New_Shelf_Price_Kz) : '–', r.Change_pct != null ? `${fmt.pct(r.Change_pct, 1)} · index ${fmt.n(r.Index_new, 1)}` : r.Decision, r.Change_pct > 0 ? 'up' : r.Change_pct < 0 ? 'down' : ''),
          kpi('GP gain a year', fmt.usdSigned(r.GP_gain_USD), `cautious ${fmt.usdSigned(r.GP_gain_cautious_USD)} · units ${fmt.pct(r.Units_chg_pct, 1)}`),
          kpi('Margin', `${fmt.n(r.Margin_now_pct, 1)}% → ${fmt.n(r.Margin_new_pct, 1)}%`, `after IVA · cost ${fmt.n(r.Cost_Kz, 0)} Kz`, r.Margin_now_pct < 0 ? 'down' : ''),
          kpi('Price sensitivity', fmt.n(r.Elasticity_3y, 2), `own (3-year) · gap ${fmt.n(r.Gap_sens, 2)} · ${r.Confidence || '–'} confidence`)),
        (() => { const s = BY_CODE.get(r.Code); return el('p', { class: 'note' }, `Why: ${r.Decision || '–'}.`, s ? ` In the price plan: ${fmt.kz(s.price)} → ${fmt.kz(s.chg ? s.new_price : s.price)} per sales pack (${fmt.pct(+s.chg, 1)}, ${s.wave}).` : ' Not in this studio selection.'); })(), kviHistory(r, J)));
    }
    const cur = KV.code && items.find((r) => r.Code === KV.code); if (cur) showDetail(cur);
    drawView();
    out.replaceChildren(kp, el('div', { class: 'grid-2' }, idxCard, moveCard), el('div', { class: 'grid-2' }, modelCard,
      card('Weekly KVI report', 'Each upload is cleaned like the history (promotions, other brands, pack prices and outliers flagged), added to it, and the model is retrained.', kviUpload(() => draw()))),
      card('Price plan', `The KVI prices go into the whole price plan (Recommended and Final price): ${fmt.n(J.limits.max_rise_pct)}% rise limit and the competitor median hold there too; price order with like articles and the 60% SubGroup limit can hold a KVI back (shown as “In plan”).`, kviPlan()),
      tableCard, detail,
      el('p', { class: 'note' }, `Data built ${J.generated}. Prices with IVA. GP after IVA over 52 weeks, $ at ${FX} Kz. Like-article families are priced one by one here; check the family on Today’s price before changing shelf prices.`));
  }
  kviLoad().then(draw);
  return [head_, out];
};

// ---------------------------------------------------------------- router, nav, search
function buildNav() {
  flowSet();
  const nav = $('#nav');
  nav.replaceChildren(...PAGES.map(([g, ps]) => el('div', { class: 'nav-group' }, el('div', { class: 'nav-label' }, g),
    ps.filter(([id]) => pageShown(id)).map(([id, t, ic]) => { const lk = locked(id); const b = el('button', { class: 'nav-btn' + (lk ? ' locked' : ''), 'data-page': id, 'aria-disabled': lk ? 'true' : null, title: lk ? 'Opens after the step before is confirmed' : null, onclick: () => go(id) }, svgIcon(ic), t);
      if (FLOW.includes(id)) b.append(el('span', { class: 'nav-flow' + (DONE.includes(id) ? ' done' : '') }, DONE.includes(id) ? '✓' : lk ? '🔒' : String(FLOW.indexOf(id) + 1)));
      if (id === 'prices' && !lk) b.append(el('span', { class: 'nav-count' }, fmt.n(M.plan.rises)));
      if (id === 'rules') b.append(el('span', { class: 'nav-count' }, fmt.n(M.plan.flagged)));
      return b; }))));
}
// guided flow: the pricing steps open one at a time, each after the one before is confirmed
/* Competitor prices is a KVI step: it shows (sidebar and steps) only when the KVIs set is picked */
const ALL_FLOW = PAGES[0][1].map(([id]) => id);
const pageShown = (id) => id !== 'competitors' || SETK === 'kvi';
let FLOW = ALL_FLOW.filter(pageShown);
function flowSet() { FLOW = ALL_FLOW.filter(pageShown); }
let DONE = store.get('flow', []).filter((id) => ALL_FLOW.includes(id)), NOTICE = '';
const flowOpen = () => { const i = FLOW.findIndex((id) => !DONE.includes(id)); return i < 0 ? FLOW.length - 1 : i; };   // last step that can be opened
const locked = (id) => FLOW.includes(id) && FLOW.indexOf(id) > flowOpen();
function flowSave() { store.set('flow', DONE); buildNav(); }
/* a change on a confirmed step un-confirms it and every step after it */
function flowChanged(id) { if (id === 'forecast') FC.stale = true; if (!DONE.includes(id)) return; DONE = DONE.filter((d) => FLOW.indexOf(d) < FLOW.indexOf(id)); flowSave(); }
const TARGET_LOCKED = true;   // Target and limits locked for now: the plan is the official optimiser run
const FLOW_NEED = {
  prices: () => '',
  forecast: () => TARGET_LOCKED ? '' : !FC.result ? 'Build your plan first: choose the forecast, set the target and press Build my plan.' : FC.stale ? 'You changed the forecast or a limit: press Build my plan again first.' : '',
};
function confirmStep(id) { const need = FLOW_NEED[id] && FLOW_NEED[id](); if (need) { NOTICE = need; render(); return; }
  if (!DONE.includes(id)) DONE.push(id); flowSave(); const i = FLOW.indexOf(id); if (i < FLOW.length - 1) go(FLOW[i + 1]); else render(); }
function flowReset() { DONE = []; flowSave(); go('today'); }
function flowBar(id) {
  const i = FLOW.indexOf(id); const all = FLOW.every((f) => DONE.includes(f));
  return el('div', { class: 'flow-bar' }, el('div', { class: 'flow-steps' }, FLOW.map((f, j) => el('button', { class: 'flow-step' + (DONE.includes(f) ? ' done' : '') + (f === id ? ' cur' : ''), disabled: locked(f) || null,
      title: locked(f) ? 'Confirm the steps before to open this' : TITLES[f], onclick: () => go(f) }, el('span', { class: 'flow-n' }, DONE.includes(f) ? '✓' : locked(f) ? '🔒' : String(j + 1)), el('span', { class: 'flow-t' }, TITLES[f])))),
    el('div', { class: 'flow-meta' }, all ? `All ${FLOW.length} steps confirmed` : `Step ${i + 1} of ${FLOW.length}`, DONE.length ? el('button', { class: 'linkbtn', onclick: () => { if (confirm('Lock all steps again and start from Today’s price?')) flowReset(); } }, 'Start again') : null));
}
function flowFoot(id) {
  const i = FLOW.indexOf(id), done = DONE.includes(id), last = i === FLOW.length - 1;
  const label = id === 'promos' && !PROMO.items.length ? 'No promotion, continue →' : last ? 'Confirm and finish ✓' : `Confirm and continue to ${TITLES[FLOW[i + 1]]} →`;
  return el('div', { class: 'flow-foot' + (done ? ' done' : '') },
    i > 0 ? el('button', { class: 'btn', onclick: () => go(FLOW[i - 1]) }, `← ${TITLES[FLOW[i - 1]]}`) : el('span'),
    el('div', { class: 'flow-foot-r' }, done ? el('span', { class: 'flow-ok' }, '✓ Confirmed') : el('span', { class: 'note' }, last ? 'Confirm to finish the pricing steps' : `Confirm this step to open ${TITLES[FLOW[i + 1]]}`),
      done && !last ? el('button', { class: 'btn primary', onclick: () => go(FLOW[i + 1]) }, `${TITLES[FLOW[i + 1]]} →`) : done ? null : el('button', { class: 'btn primary', onclick: () => confirmStep(id) }, label)));
}
function go(id) { if (!V[id] || !TITLES[id]) id = 'today'; if (locked(id)) { NOTICE = `${TITLES[id]} opens after you confirm ${TITLES[FLOW[flowOpen()]]}.`; id = FLOW[flowOpen()]; }
  if (location.hash === '#' + id) render(); else location.hash = id; }
function render() {
  let id = V[location.hash.slice(1)] && TITLES[location.hash.slice(1)] ? location.hash.slice(1) : 'today';
  if (!pageShown(id)) { id = 'today'; history.replaceState(null, '', '#today'); }
  if (locked(id)) { NOTICE = NOTICE || `${TITLES[id]} opens after you confirm ${TITLES[FLOW[flowOpen()]]}.`; id = FLOW[flowOpen()]; history.replaceState(null, '', '#' + id); }
  document.querySelectorAll('.nav-btn').forEach((b) => b.setAttribute('aria-current', b.dataset.page === id ? 'page' : 'false'));
  $('#crumb').textContent = TITLES[id];
  const c = $('#content'); const kids = V[id]().filter(Boolean);
  if (FLOW.includes(id)) { const eb = kids[0] && kids[0].querySelector && kids[0].querySelector('.eyebrow'); if (eb) eb.textContent = `Step ${FLOW.indexOf(id) + 1}`; kids.unshift(flowBar(id)); if (NOTICE) kids.splice(1, 0, el('div', { class: 'banner warn' }, NOTICE)); kids.push(flowFoot(id)); }

  NOTICE = ''; c.replaceChildren(...kids); window.scrollTo(0, 0); $('.side').classList.remove('open');
}
let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(render, 180); });
addEventListener('hashchange', render);
$('#menu').addEventListener('click', () => $('.side').classList.toggle('open'));

const gs = $('#gsearch'), gr = $('#gresults'); let gsel = 0, gm = [];
function gdraw() { const q = gs.value.trim().toLowerCase(); if (!q) { gr.hidden = true; return; }
  gm = SKUS.filter((s) => s.name.toLowerCase().includes(q) || s.code.includes(q)).sort((a, b) => b.rev - a.rev).slice(0, 8); gsel = Math.min(gsel, Math.max(0, gm.length - 1));
  gr.replaceChildren(...(gm.length ? gm.map((s, i) => el('button', { class: 'result', 'aria-selected': String(i === gsel), onclick: () => { openSku(s.code); gs.value = ''; gr.hidden = true; } },
    el('span', { class: 'r-name' }, s.name), el('span', { class: 'r-sub' }, `${s.group} › ${s.sub} › ${s.sd} · ${s.code}`), el('span', { class: 'r-chg' }, chgPill(s.chg)))) : [el('div', { class: 'note', style: 'padding:10px' }, 'No article matches')]));
  gr.hidden = false; }
gs.addEventListener('input', () => { gsel = 0; gdraw(); });
gs.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { gsel = Math.min(gsel + 1, gm.length - 1); gdraw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { gsel = Math.max(gsel - 1, 0); gdraw(); e.preventDefault(); }
  else if (e.key === 'Enter' && gm[gsel]) { openSku(gm[gsel].code); gs.value = ''; gr.hidden = true; } });
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) gr.hidden = true; });

// ---------------------------------------------------------------- boot
/* published copy (docs/): data files are AES-GCM encrypted (scripts/publish_studio.py); the password unlocks them in the browser */
let KEY = null;
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function decrypt(buf) {
  const iv = buf.slice(0, 12), plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, KEY, buf.slice(12));
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
function getJSON(path) {
  if (!KEY) return fetch(path).then((r) => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); });
  return fetch(path + '.enc').then((r) => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.arrayBuffer(); }).then((b) => decrypt(new Uint8Array(b))).then(JSON.parse);
}
async function deriveKey(pw, lock) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(lock.salt), iterations: lock.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
}
async function tryKey(k, lock) { KEY = k; try { return (await decrypt(b64(lock.check))) === 'fresmart'; } catch (e) { KEY = null; return false; } }
function unlock(lock) {
  return new Promise((resolve) => {
    const err = el('div', { class: 'lock-err', role: 'alert' });
    const pw = el('input', { class: 'inp', type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' });
    const btn = el('button', { class: 'btn primary', type: 'submit' }, 'Open the studio');
    const form = el('form', { class: 'lock-card', onsubmit: async (e) => { e.preventDefault(); btn.disabled = true; err.textContent = '';
      const k = await deriveKey(pw.value, lock);
      if (await tryKey(k, lock)) { try { sessionStorage.setItem('fps-key', btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('raw', k))))); } catch (x) { /* storage blocked */ } $('#lock').remove(); resolve(); }
      else { err.textContent = 'That password is not right.'; btn.disabled = false; pw.select(); } } },
      el('img', { src: 'fresmart_logo.png', alt: 'Fresmart', class: 'lock-logo' }), el('h1', {}, 'Pricing Studio'), el('p', {}, 'Confidential. Enter the password you were given.'), pw, btn, err);
    document.body.append(el('div', { class: 'lock', id: 'lock' }, form)); pw.focus();
  });
}
async function boot() {
  const lr = await fetch('data/lock.json').catch(() => null);
  if (!lr || !lr.ok) return;   // local copy: plain data
  const lock = await lr.json();
  let saved = null; try { saved = sessionStorage.getItem('fps-key'); } catch (e) { /* storage blocked */ }
  if (saved && await tryKey(await crypto.subtle.importKey('raw', b64(saved), 'AES-GCM', true, ['decrypt']), lock)) return;
  await unlock(lock);
}
boot().then(() => Promise.all(['meta', 'skus', 'weekly', 'flags'].map((n) => getJSON(`data/${n}.json`))))
  .then(([meta, skus, weekly, flags]) => {
    M = meta; WEEKLY = weekly; FLAGS = flags;
    SKUS = skus.rows.map((row) => Object.fromEntries(skus.columns.map((c, i) => [c, row[i]])));
    SKUS.forEach((s) => { s.code = String(s.code); s.chg = s.chg || 0; });
    BY_CODE = new Map(SKUS.map((s) => [s.code, s]));
    ALL_SKUS = SKUS;
    if (M.selection) $('.brand-sub').textContent = M.selection.label;
    setPicker();
    const art = new URLSearchParams(location.search).get('article'); const sa = art && BY_CODE.get(art);   // ?article=<code> selects it on Today's price / elasticity
    if (sa) Object.assign(SEL, { group: sa.group, sub: sa.sub, sd: sa.sd, code: sa.code });
    buildNav(); render();
    const deep = new URLSearchParams(location.search).get('sku'); if (deep) openSku(deep);   // ?sku=<code> opens an article
  })
  .catch((e) => { $('#loading').textContent = 'Could not load the data (' + e.message + '). Run scripts/build_studio_data.py and serve the dashboard folder.'; console.error(e); });
})();
