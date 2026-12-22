/* Report components, served as /html/components.js (styles: /html/components.css).

   A report places a component as an element with data-mc and its data as JSON:

     <div data-mc="bar-chart-card"><script type="application/json">{ ... }</script></div>

   (copy-block also takes its text as a child <script type="text/plain">.)

   On load every [data-mc] element is rendered in place. window.HostComponents exposes
   mount(el[, data]), mountAll([scope]), get(id) and the pure renderers under render.

   Components: bar-chart-card, line-chart-card, multi-line-chart, section-nav, keyword-table, spark-cards,
   client-bar-chart, page-bar-chart, trend-table, article-table, share-bars, task-table, update-list, goal-list, milestones, kpi-row, callout,
   competitor-table, ranking-table, lift-table, heatmap-table, client-title, month-tabs, monthly-priorities, news-card, activity-calendar, copy-block,
   handover-chart, pair-table. Text fields are escaped; the fields documented as HTML (keyword-table note
   points) are inserted as written, so they carry the same trust as the report itself. */
(function (root) {
  'use strict';

  var doc = root.document;
  var VERSION = '2';
  var MINUS = '−', ARROW = '→', DOT = '·', ELL = '…';
  var NS = 'http://www.w3.org/2000/svg';
  var FONT = 'Geist, sans-serif';

  /* The token values of components.css, for SVG attributes (an exported PNG has no stylesheet). */
  var COLOR = {
    ink: '#131722', ink2: '#434a59', ink3: '#667085', line: '#e3e6eb', hair: '#eef0f3', before: '#c4c9d2', link: '#1d5fd6',
    clicks: '#3a86f0', visits: '#1f9d55', impr: '#8530c4', ctr: '#00937a', pos: '#e06a0c', demos: '#c23b6e',
    good: '#12793a', bad: '#c03328', tip: '#c27400'
  };
  var UP = 'rgba(18,121,58,.55)', DOWN = 'rgba(192,51,40,.5)', REST = 'rgba(19,23,34,.16)';

  /* ---------------------------------------------------------------- helpers */
  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function num(v) { return Math.round(v).toLocaleString('en-US'); }
  function signed(v) { return (v > 0 ? '+' : v < 0 ? MINUS : '') + num(Math.abs(v)); }
  function f1(x) { return (Math.round(x * 10) / 10).toFixed(1); }
  function fy(v) { return Math.round(v) === v ? String(v) : v.toFixed(2); }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function slug(n) { return String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function pctText(v) { return (v >= 0 ? '+' : MINUS) + Math.abs(v).toFixed(1) + '%'; }
  function isDown(text) { return /^\s*[−-]/.test(String(text)); }
  function colorOf(name, fallback) { return has(COLOR, name) ? COLOR[name] : (name || fallback); }
  /* A token name becomes var(--mc-name); anything else is used as a CSS colour. */
  function cssColor(name) {
    if (!name) return 'var(--mc-ink-3)';
    return /^[a-z][a-z0-9-]*$/.test(name) && has(COLOR, name.replace(/-/g, '')) ? 'var(--mc-' + name + ')' : name;
  }
  function niceStep(range, maxTicks) {
    var raw = range / maxTicks, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), c = [1, 2, 5, 10];
    for (var i = 0; i < c.length; i++) { if (c[i] * p >= raw * (1 - 1e-9)) return c[i] * p; }
    return 10 * p;
  }
  /* tone: ok, warn, bad, info, neutral, watch, mute or gold */
  function pillHtml(label, tone, title) {
    return '<span class="mc-pill mc-' + esc(tone || 'neutral') + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + esc(label) + '</span>';
  }
  function logoImg(src) {
    return src ? '<img class="mc-logo" src="' + esc(src) + '" width="14" height="14" alt="">' : '';
  }

  var ICON = {
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>'
  };

  /* ---------------------------------------------------------------- sparkline (pure)
     An area, a line and an end dot. Green when the series ends at or above its start. */
  function sparkPoints(values, o) {
    var w = o.w, h = o.h, pad = o.pad, n = values.length;
    var max = Math.max.apply(null, values), min = Math.min.apply(null, values), span = max - min;
    return values.map(function (v, i) {
      var x = n > 1 ? pad + i * (w - 2 * pad) / (n - 1) : w / 2;
      var y = span > 0 ? pad + (max - v) / span * (h - 2 * pad) : h / 2;
      return [x.toFixed(1), y.toFixed(1)];
    });
  }
  function sparkline(values, opt) {
    var o = { w: 120, h: 28, pad: 2, r: 2.4, label: '', color: '', invert: false };
    for (var k in (opt || {})) { if (has(opt, k)) o[k] = opt[k]; }
    if (!values || !values.length) return '';
    var shown = o.invert ? values.map(function (v) { return -v; }) : values;
    var pts = sparkPoints(shown, o), last = pts[pts.length - 1], base = o.h - o.pad;
    var col = o.color ? colorOf(o.color, COLOR.ink3) : shown[shown.length - 1] >= shown[0] ? COLOR.good : COLOR.bad;
    var line = pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' L');
    var area = 'M' + pts[0][0] + ',' + base + ' L' + line + ' L' + last[0] + ',' + base + ' Z';
    var label = o.label ? esc(o.label + ': ' + values.join(', ')) : '';
    return '<svg class="mc-spark" viewBox="0 0 ' + o.w + ' ' + o.h + '" width="' + o.w + '" height="' + o.h + '"' +
      (label ? ' role="img" aria-label="' + label + '"><title>' + label + '</title>' : ' aria-hidden="true">') +
      '<path d="' + area + '" fill="' + col + '" fill-opacity=".12"/>' +
      '<path d="M' + line + '" fill="none" stroke="' + col + '" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="' + o.r + '" fill="' + col + '"/></svg>';
  }
  /* The sparkline of a trend column (pure): one size for trend-table, article-table and the update list's dialog. */
  function trendSpark(values, label) {
    return sparkline(values, { w: 132, h: 32, pad: 3, r: 2.6, label: label || '' });
  }
  function sparkArea(values, opt) {
    var m = /<path d="([^"]+)" fill="[^"]+" fill-opacity/.exec(sparkline(values, opt));
    return m ? m[1] : '';
  }

  /* ---------------------------------------------------------------- bar chart (pure)
     Daily bars in one colour, shaded by period, with a marker line and dashed averages. */
  function barChartSvg(d, W) {
    var H = 230, S = d.series || [], m = { l: 34, r: 64, t: 22, b: 26 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var max = Math.max.apply(null, S.map(function (s) { return s.value; })) * 1.1;
    if (!(max > 0)) max = 1;
    var bw = iw / S.length, y = function (v) { return m.t + ih - v / max * ih; };
    var col = colorOf(d.color, COLOR.impr), unit = d.unit ? ' ' + d.unit : '';
    var idx = function (date) {
      for (var i = 0; i < S.length; i++) { if (S[i].date >= date) return i; }
      return -1;
    };
    var periods = (d.periods || []).map(function (p) { return { i: idx(p.from), o: p.opacity }; })
      .filter(function (p) { return p.i >= 0; }).sort(function (a, b) { return a.i - b.i; });
    var li = d.marker ? idx(d.marker.date) : -1;
    var ticks = d.yTicks;
    if (!ticks) {
      var step = niceStep(max, 4);
      ticks = [];
      for (var t0 = 0; t0 <= max; t0 += step) ticks.push(t0);
    }
    var first = S.length ? new Date(S[0].date + 'T12:00:00').getDay() : 0;
    var labelDay = d.labelWeekday != null ? d.labelWeekday : first;
    var g = '';
    ticks.forEach(function (t) {
      if (t > max) return;
      g += '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="' + COLOR.hair + '"/>' +
        '<text x="' + (m.l - 8) + '" y="' + (y(t) + 4) + '" text-anchor="end" font-size="11" fill="' + COLOR.ink3 + '">' + t + '</text>';
    });
    S.forEach(function (s, i) {
      var x = m.l + i * bw + bw * .16, w = bw * .68, h = m.t + ih - y(s.value);
      var op = periods.length ? .4 : 1;
      periods.forEach(function (p) { if (i >= p.i) op = p.o; });
      g += '<rect x="' + x.toFixed(1) + '" y="' + y(s.value).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) +
        '" rx="1.5" fill="' + col + '" opacity="' + op + '"><title>' + esc(s.date + ': ' + s.value + unit) + '</title></rect>';
      var day = new Date(s.date + 'T12:00:00');
      if (day.getDay() === labelDay && (W > 560 || i % 14 === 0)) {
        g += '<text x="' + (m.l + i * bw + bw / 2).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="11" fill="' + COLOR.ink3 + '">' +
          esc(day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</text>';
      }
    });
    var lx = li >= 0 ? m.l + li * bw : null;
    if (lx != null) {
      g += '<line x1="' + lx + '" x2="' + lx + '" y1="' + (m.t - 10) + '" y2="' + (m.t + ih) + '" stroke="' + COLOR.ink3 + '" stroke-dasharray="3 3"/>' +
        '<polygon points="' + (lx - 5) + ',' + (m.t + ih + 1) + ' ' + (lx + 5) + ',' + (m.t + ih + 1) + ' ' + lx + ',' + (m.t + ih - 7) + '" fill="' + COLOR.ink3 + '"/>' +
        '<text x="' + (lx - 6) + '" y="' + (m.t - 2) + '" text-anchor="end" font-size="11" font-weight="500" fill="' + COLOR.ink2 + '">' + esc(d.marker.label || '') + '</text>';
    }
    (d.averages || []).forEach(function (a) {
      var fi = a.from ? idx(a.from) : 0, ti = a.to ? idx(a.to) : -1;
      if (fi < 0) return;
      var x1 = fi === li ? lx + 2 : m.l + fi * bw;
      var x2 = ti < 0 ? m.l + iw : (ti === li ? lx - 2 : m.l + ti * bw);
      var c = a.tone === 'bad' ? COLOR.bad : a.tone === 'good' ? COLOR.good : COLOR.ink2;
      var lab = a.label != null ? a.label : Math.round(a.value) + (a.suffix || '');
      g += '<line x1="' + x1 + '" x2="' + x2 + '" y1="' + y(a.value) + '" y2="' + y(a.value) + '" stroke="' + c + '" stroke-width="1.5" stroke-dasharray="5 4"/>' +
        '<text x="' + (x2 + 6) + '" y="' + (y(a.value) + 4) + '" font-size="11.5" font-weight="600" fill="' + c + '">' + esc(lab) + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="' + FONT + '" role="img" aria-label="' +
      esc(d.label || d.title || '') + '">' + g + '</svg>';
  }

  /* ---------------------------------------------------------------- line chart (pure)
     One value per period as a line over a soft area. The selected period sits in a band and
     carries its value. A lane under the axis counts what happened in a period (posts published);
     a period can also carry a note, drawn as a dashed line with a label. compact: a lower lane with
     smaller pills, and the height it frees goes to the plot. */
  function hexAlpha(hex, a) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    return m ? 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a + ')' : hex;
  }
  /* Round y-axis: about four gridlines at a 1/2/2.5/5 step, the top line just above the highest value. */
  function niceScale(v) {
    if (!(v > 0)) return { max: 1, ticks: 1 };
    var raw = v / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10 + 1e-9)), step = 10 * mag;
    [1, 2, 2.5, 5, 10].some(function (m) { if (m * mag >= raw) { step = m * mag; return true; } return false; });
    var ticks = Math.ceil(v * 1.05 / step);
    return { max: step * ticks, ticks: ticks };
  }
  /* The count lanes under the axis (pure): [{def, counts}] for every lane that has a count. One lane takes
     lane and a count per point; several take lanes and counts per point, in the same order. */
  function lineChartLanes(d) {
    var pts = d.points || [], many = !!(d.lanes && d.lanes.length), defs = many ? d.lanes : [d.lane || {}];
    return defs.map(function (def, j) {
      return { def: def || {}, counts: pts.map(function (p) { var c = many ? (p.counts || [])[j] : p.count; return c > 0 ? c : 0; }) };
    }).filter(function (row) { return row.counts.some(function (c) { return c > 0; }); });
  }
  /* base with the fields of its open view over it (pure): views: [{label, ...fields}] swaps a card's data on a click. */
  function withView(base, at) {
    var views = base && base.views && base.views.length ? base.views : null, c = {}, k;
    if (!views) return base;
    for (k in base) { if (has(base, k) && k !== 'views') c[k] = base[k]; }
    for (k in views[at] || {}) { if (has(views[at], k) && k !== 'label') c[k] = views[at][k]; }
    return c;
  }
  function viewTabs(base, at, cls) {
    var views = base && base.views && base.views.length ? base.views : null;
    return views ? '<div class="mc-seg ' + cls + '" role="group">' + views.map(function (v, i) {
      return '<button type="button" data-v="' + i + '" aria-pressed="' + (i === at ? 'true' : 'false') + '">' + esc(v.label || '') + '</button>';
    }).join('') + '</div>' : '';
  }
  function lineChartGeometry(d, W, H) {
    var pts = d.points || [], n = pts.length, narrow = W < 560, compact = !!d.compact;
    var lanes = lineChartLanes(d), laneH = compact ? 28 : 40;
    var L = narrow ? 44 : 52, R = narrow ? 14 : 24, T = 34, AX = 24, LANE = lanes.length * laneH, B = AX + LANE;
    var vals = [], last = -1;
    pts.forEach(function (p, i) {
      if (p.value != null) { vals.push(p.value); last = i; }
      if (p.compare != null) vals.push(p.compare);
    });
    var sc = niceScale(Math.max.apply(null, vals));
    var colW = n > 1 ? (W - L - R) / (n - 1) : W - L - R;
    return {
      n: n, last: last, narrow: narrow, L: L, R: R, T: T, AX: AX, LANE: LANE, B: B, max: sc.max, ticks: sc.ticks, colW: colW,
      lanes: lanes, laneH: laneH,
      /* the lane's band, its pills and their numbers */
      lane: compact ? { band: 23, rx: 6, pill: 17, min: 20, pad: 9, ch: 6.5, font: 10, base: 3.5 } : { band: 30, rx: 8, pill: 22, min: 26, pad: 12, ch: 8, font: 12, base: 4 },
      x: function (i) { return n > 1 ? L + i * (W - L - R) / (n - 1) : L + (W - L - R) / 2; },
      y: function (v) { return T + (1 - v / sc.max) * (H - T - B); }
    };
  }
  function lineChartSvg(d, W, H, focusIdx) {
    var pts = d.points || [], g = lineChartGeometry(d, W, H), n = g.n, x = g.x, y = g.y, L = g.L, R = g.R, T = g.T;
    if (!n || g.last < 0) return '';
    var col = colorOf(d.color, COLOR.clicks);
    var fi = focusIdx == null ? g.last : Math.max(0, Math.min(g.last, focusIdx));
    /* a date under every column that has room for one, counted from the last period with a value */
    var every = Math.max(g.narrow ? 2 : 1, Math.ceil((g.narrow ? 38 : 44) / g.colW));
    var tickFmt = function (v) { return v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : num(v); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT + '" role="img" aria-label="' +
      esc((d.label || d.title || 'Chart') + ', ' + pts[0].label + ' to ' + pts[n - 1].label) + '">';
    var bx0 = Math.max(L, x(fi) - g.colW / 2), bx1 = Math.min(W - R + 8, x(fi) + g.colW / 2);
    s += '<rect x="' + (bx0 - (fi === 0 ? 8 : 0)) + '" y="' + (T - 8) + '" width="' + (bx1 - bx0 + (fi === 0 ? 8 : 0)) + '" height="' + (H - T - g.B + 8) +
      '" rx="6" fill="' + hexAlpha(col, .12) + '" opacity=".55"/>';
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    for (var k = 0; k <= g.ticks; k++) {
      var v = g.max * k / g.ticks, yy = y(v);
      if (k) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="' + COLOR.hair + '"/>';
      s += '<text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end">' + tickFmt(v) + '</text>';
    }
    s += '</g><line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="' + COLOR.line + '"/>';
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    pts.forEach(function (p, i) {
      if (Math.abs(g.last - i) % every) return;
      s += '<text x="' + x(i) + '" y="' + (y(0) + 17) + '" text-anchor="middle">' + esc(p.short || p.label) + '</text>';
    });
    s += '</g>';
    pts.forEach(function (p, i) {
      if (!p.note) return;
      var anchor = i > n - 3 ? 'end' : 'middle', text = g.narrow && p.noteShort ? p.noteShort : p.note;
      s += '<g><line x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (T - 12) + '" y2="' + y(0) + '" stroke="' + COLOR.tip + '" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="' + (x(i) + (anchor === 'end' ? 6 : 0)) + '" y="' + (T - 18) + '" text-anchor="' + anchor + '" font-size="11" font-weight="600" fill="#6f5200">' + esc(text) + '</text></g>';
    });
    /* the lanes: one pill per period that has a count; the first lane's periods drop a line from the curve */
    var ln = g.lane;
    g.lanes.forEach(function (row, j) {
      var lane = row.def, laneCol = colorOf(lane.color, COLOR.impr), ly = y(0) + g.AX + g.laneH / 2 + j * g.laneH;
      s += '<rect x="' + (L - 12) + '" y="' + (ly - ln.band / 2) + '" width="' + (W - L - R + 24) + '" height="' + ln.band + '" rx="' + ln.rx + '" fill="#f4f5f8"/>' +
        '<text x="' + (L - 18) + '" y="' + (ly + 4) + '" text-anchor="end" font-size="11" font-weight="600" letter-spacing=".04em" fill="' + COLOR.ink3 + '">' +
        esc(String(g.narrow ? (lane.shortLabel || lane.label || '') : (lane.label || '')).toUpperCase()) + '</text>';
      pts.forEach(function (p, i) {
        if (!(row.counts[i] > 0)) return;
        var label = String(row.counts[i]), pw = Math.max(ln.min, ln.pad + label.length * ln.ch), on = i === fi;
        s += '<g>' + (j ? '' : '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (y(p.value) + 6) + '" y2="' + y(0) + '" stroke="' + hexAlpha(laneCol, .45) + '" stroke-dasharray="2 3"/>') +
          '<rect x="' + (x(i) - pw / 2) + '" y="' + (ly - ln.pill / 2) + '" width="' + pw + '" height="' + ln.pill + '" rx="' + ln.pill / 2 + '" fill="' + (on ? laneCol : hexAlpha(laneCol, .1)) + '" stroke="' + (on ? laneCol : hexAlpha(laneCol, .45)) + '"/>' +
          '<text x="' + x(i) + '" y="' + (ly + ln.base) + '" text-anchor="middle" font-size="' + ln.font + '" font-weight="600" fill="' + (on ? '#ffffff' : COLOR.ink) + '">' + label + '</text></g>';
      });
    });
    /* the same periods last year: a dashed grey line, which can run on into periods still to come */
    var cmp = '';
    pts.forEach(function (p, i) {
      if (p.compare == null) return;
      cmp += (cmp && pts[i - 1].compare != null ? 'L' : 'M') + x(i) + ',' + y(p.compare);
    });
    if (cmp) s += '<path class="mc-lc-cmp" d="' + cmp + '" fill="none" stroke="#98a0ae" stroke-width="1.75" stroke-dasharray="5 4" stroke-linejoin="round" stroke-linecap="round"/>';
    var live = pts.slice(0, g.last + 1);
    var line = live.map(function (p, i) { return (i ? 'L' : 'M') + x(i) + ',' + y(p.value || 0); }).join('');
    s += '<path d="' + line + 'L' + x(g.last) + ',' + y(0) + 'L' + x(0) + ',' + y(0) + 'Z" fill="' + hexAlpha(col, .12) + '"/>' +
      '<path d="' + line + '" fill="none" stroke="' + col + '" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<line class="mc-lc-cross" x1="0" x2="0" y1="' + (T - 8) + '" y2="' + y(0) + '" stroke="' + COLOR.ink2 + '" opacity=".35" visibility="hidden"/>';
    live.forEach(function (p, i) {
      s += i === fi
        ? '<circle cx="' + x(i) + '" cy="' + y(p.value) + '" r="5.5" fill="' + col + '" stroke="#ffffff" stroke-width="2.5"/>'
        : '<circle cx="' + x(i) + '" cy="' + y(p.value) + '" r="4" fill="#ffffff" stroke="' + col + '" stroke-width="2"/>';
    });
    /* the selected period carries its value */
    s += '<text x="' + x(fi) + '" y="' + (y(pts[fi].value) - 12) + '" text-anchor="middle" font-size="12" font-weight="600" fill="' + COLOR.ink + '">' + num(pts[fi].value) + '</text>';
    pts.forEach(function (p, i) {
      s += '<rect class="mc-hit" data-i="' + i + '" x="' + (x(i) - g.colW / 2) + '" y="' + (T - 20) + '" width="' + g.colW + '" height="' + (H - T + 20) + '" fill="transparent"/>';
    });
    return s + '</svg>';
  }

  /* ---------------------------------------------------------------- multi-line chart (pure)
     Several series over the same periods, one line each in its own colour (visibility per AI
     engine, day by day). A series can start late or stop early: null means no value. A span of
     periods can sit in a band (the report week) and a period can carry a note. muted: a series
     drawn thin, grey and dashed, for something that is no longer tracked. */
  var MLC_COLORS = ['clicks', 'visits', 'impr', 'pos', 'demos', 'ctr', 'tip'];
  function multiLineColor(s, i) {
    return s.muted ? '#98a0ae' : colorOf(s.color || MLC_COLORS[i % MLC_COLORS.length], COLOR.clicks);
  }
  function multiLineFormat(d) {
    var dec = Number(d.decimals) || 0, suf = d.suffix || '';
    return function (v) { return (dec ? Number(v).toFixed(dec) : num(v)) + suf; };
  }
  function multiLineLabel(l, short) { return l == null ? '' : typeof l === 'string' ? l : (short && l.short) || l.label || ''; }
  /* The stretches of a series that have values (pure): [[index, value], ...] per unbroken run. */
  function multiLineRuns(values) {
    var runs = [], cur = null;
    (values || []).forEach(function (v, i) {
      if (v == null) { cur = null; return; }
      if (!cur) { cur = []; runs.push(cur); }
      cur.push([i, Number(v)]);
    });
    return runs;
  }
  /* Labels that would overlap, moved apart (pure): each at least gap below the one above it, in the
     order of their positions, and none below max. Returns the new positions in the order given. */
  function spreadLabels(ys, gap, max) {
    var idx = ys.map(function (_, i) { return i; }).sort(function (a, b) { return ys[a] - ys[b] || a - b; });
    var out = ys.slice(), k;
    for (k = 1; k < idx.length; k++) { if (out[idx[k]] < out[idx[k - 1]] + gap) out[idx[k]] = out[idx[k - 1]] + gap; }
    if (idx.length && max != null && out[idx[idx.length - 1]] > max) {
      out[idx[idx.length - 1]] = max;
      for (k = idx.length - 2; k >= 0; k--) { if (out[idx[k]] > out[idx[k + 1]] - gap) out[idx[k]] = out[idx[k + 1]] - gap; }
    }
    return out;
  }
  /* What a line's end says: the series' own value text, so it reads as in the legend; else its last value. */
  function multiLineEndText(s, v, fmt) { return s.value != null && s.value !== '' ? String(s.value) : fmt(v); }
  function multiLineGeometry(d, W, H) {
    var n = (d.labels || []).length, narrow = W < 560, hi = 0;
    (d.series || []).forEach(function (s) { (s.values || []).forEach(function (v) { if (v != null && v > hi) hi = Number(v); }); });
    var L = narrow ? 40 : 48, R = narrow ? 12 : 20, T = 30, B = 26;
    if (d.endValues) {
      /* every series counts, shown or hidden, so the plot keeps its width when a line is switched off */
      var fmt = multiLineFormat(d), wide = 0;
      (d.series || []).forEach(function (s) {
        var v = (s.values || [])[n - 1];
        if (!s.muted && v != null) wide = Math.max(wide, multiLineEndText(s, v, fmt).length);
      });
      if (wide) R = Math.max(R, 16 + Math.ceil(wide * 6.6));
    }
    var sc = d.max > 0 ? { max: d.max, ticks: d.ticks || 4 } : niceScale(hi);
    var colW = n > 1 ? (W - L - R) / (n - 1) : W - L - R;
    return {
      n: n, narrow: narrow, L: L, R: R, T: T, B: B, max: sc.max, ticks: sc.ticks, colW: colW,
      x: function (i) { return n > 1 ? L + i * (W - L - R) / (n - 1) : L + (W - L - R) / 2; },
      y: function (v) { return T + (1 - v / sc.max) * (H - T - B); }
    };
  }
  /* hot: the index of a series to bring forward (the others fade). off: { index: true } for series not drawn. */
  function multiLineSvg(d, W, H, hot, off) {
    var labels = d.labels || [], series = d.series || [], g = multiLineGeometry(d, W, H), n = g.n, x = g.x, y = g.y, L = g.L, R = g.R, T = g.T;
    if (!n) return '';
    var fmt = multiLineFormat(d), hidden = off || {}, band = d.band;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT + '" role="img" aria-label="' +
      esc((d.label || d.title || 'Chart') + ', ' + multiLineLabel(labels[0]) + ' to ' + multiLineLabel(labels[n - 1])) + '">';
    if (band && band.from >= 0 && band.from < n && band.to >= band.from) {
      var b0 = Math.max(L, x(band.from) - g.colW / 2), b1 = Math.min(W - R + 8, x(Math.min(band.to, n - 1)) + g.colW / 2);
      s += '<rect x="' + b0 + '" y="' + (T - 8) + '" width="' + (b1 - b0) + '" height="' + (H - T - g.B + 8) + '" rx="6" fill="#f4f5f8"/>';
      if (band.label) {
        s += '<text x="' + (b0 + b1) / 2 + '" y="' + (T - 14) + '" text-anchor="middle" font-size="11" font-weight="600" fill="' + COLOR.ink3 + '">' + esc(band.label) + '</text>';
      }
    }
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    for (var k = 0; k <= g.ticks; k++) {
      var v = g.max * k / g.ticks, yy = y(v);
      if (k) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="' + COLOR.hair + '"/>';
      s += '<text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end">' + esc(fmt(v)) + '</text>';
    }
    s += '</g><line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="' + COLOR.line + '"/>';
    var step = Math.max(1, Math.ceil(n / (g.narrow ? 4 : 8)));
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    labels.forEach(function (l, i) {
      if ((n - 1 - i) % step) return;
      s += '<text x="' + x(i) + '" y="' + (y(0) + 17) + '" text-anchor="middle">' + esc(multiLineLabel(l, true)) + '</text>';
    });
    s += '</g>';
    (d.notes || []).forEach(function (nt) {
      var i = nt.index;
      if (!(i >= 0 && i < n)) return;
      var anchor = i > n - 3 ? 'end' : i < 2 ? 'start' : 'middle', text = g.narrow && nt.short ? nt.short : nt.label;
      s += '<g><line x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (T - 10) + '" y2="' + y(0) + '" stroke="' + COLOR.tip + '" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="' + x(i) + '" y="' + (T - 14) + '" text-anchor="' + anchor + '" font-size="11" font-weight="600" fill="#6f5200">' + esc(text || '') + '</text></g>';
    });
    /* endValues: the last value of each line right of its end dot, moved apart where two would overlap */
    var endAt = {};
    if (d.endValues) {
      var ends = [];
      series.forEach(function (se, i) {
        var v = (se.values || [])[n - 1];
        if (!hidden[i] && !se.muted && v != null) ends.push({ i: i, v: Number(v) });
      });
      spreadLabels(ends.map(function (e) { return y(e.v); }), 13, y(0) - 2).forEach(function (yy, k) { endAt[ends[k].i] = { y: yy, text: multiLineEndText(series[ends[k].i], ends[k].v, fmt) }; });
    }
    /* muted series first, the one brought forward last, so it sits on top */
    var order = series.map(function (_, i) { return i; }).sort(function (a, b) {
      var ra = (a === hot ? 2 : series[a].muted ? 0 : 1), rb = (b === hot ? 2 : series[b].muted ? 0 : 1);
      return ra - rb || a - b;
    });
    order.forEach(function (i) {
      if (hidden[i]) return;
      var se = series[i], col = multiLineColor(se, i), runs = multiLineRuns(se.values), last = null;
      s += '<g class="mc-mlc-s" data-s="' + i + '" opacity="' + (hot != null && hot !== i ? '0.22' : '1') + '">';
      runs.forEach(function (run) {
        last = run[run.length - 1];
        if (run.length === 1) { s += '<circle cx="' + x(run[0][0]) + '" cy="' + y(run[0][1]) + '" r="2.2" fill="' + col + '"/>'; return; }
        s += '<path d="' + run.map(function (p, j) { return (j ? 'L' : 'M') + x(p[0]) + ',' + y(p[1]); }).join('') + '" fill="none" stroke="' + col +
          '" stroke-width="' + (se.muted ? 1.5 : 2.25) + '"' + (se.muted ? ' stroke-dasharray="4 4"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>';
      });
      if (last && !se.muted) s += '<circle cx="' + x(last[0]) + '" cy="' + y(last[1]) + '" r="4" fill="' + col + '" stroke="#ffffff" stroke-width="2"/>';
      if (has(endAt, i)) {
        s += '<text class="mc-mlc-end" x="' + (x(n - 1) + 10) + '" y="' + f1(endAt[i].y + 4) + '" font-size="11.5" font-weight="600" fill="' + col + '">' + esc(endAt[i].text) + '</text>';
      }
      s += '</g>';
    });
    s += '<line class="mc-lc-cross" x1="0" x2="0" y1="' + (T - 8) + '" y2="' + y(0) + '" stroke="' + COLOR.ink2 + '" opacity=".35" visibility="hidden"/><g class="mc-mlc-dots"></g>';
    labels.forEach(function (l, i) {
      s += '<rect class="mc-hit" data-i="' + i + '" x="' + (x(i) - g.colW / 2) + '" y="' + (T - 20) + '" width="' + g.colW + '" height="' + (H - T + 20) + '" fill="transparent"/>';
    });
    return s + '</svg>';
  }

  /* ---------------------------------------------------------------- client bars, overview (pure)
     One row per client, sorted as given: logo, name, a bar left or right of zero, the change in %. */
  var CB = { W: 788, X0: 200, X1: 728, TOP: 12, ROW: 22, BAR: 14, LABEL_X: 28, GAP: 5 };
  function clientBarsScale(clients) {
    var lo = 0, hi = 0;
    clients.forEach(function (c) { lo = Math.min(lo, c.pct); hi = Math.max(hi, c.pct); });
    var span = hi - lo, k = span > 0 ? (CB.X1 - CB.X0) / span : 1;
    return { lo: lo, hi: hi, k: k, zero: CB.X0 - lo * k, step: span > 0 ? niceStep(span, 8) : 20 };
  }
  function clientBarsSvg(d) {
    var clients = d.clients || [], s = clientBarsScale(clients);
    var bottom = CB.TOP + CB.ROW * clients.length, H = bottom + 20, g = '';
    for (var t = Math.ceil(s.lo / s.step - 1e-9); t <= Math.floor(s.hi / s.step + 1e-9); t++) {
      var x = f1(s.zero + t * s.step * s.k), v = t * s.step;
      g += '<line x1="' + x + '" y1="8" x2="' + x + '" y2="' + bottom + '" stroke="' + (t === 0 ? COLOR.before : COLOR.hair) + '"/>' +
        '<text x="' + x + '" y="' + (bottom + 14) + '" font-size="10" fill="' + COLOR.ink3 + '" text-anchor="middle">' + (v > 0 ? '+' : '') + v + '%</text>';
    }
    clients.forEach(function (c, i) {
      var y = CB.TOP + CB.ROW * i, up = c.pct >= 0, w = Math.abs(c.pct) * s.k, shown = c.label || c.name, text = pctText(c.pct);
      var bx = up ? s.zero : s.zero - w, vx = (up ? s.zero + w : s.zero) + CB.GAP;
      g += '<image href="' + esc(c.logo || '') + '" x="10" y="' + (y - 1) + '" width="14" height="14" preserveAspectRatio="xMidYMid meet"/>' +
        '<text x="' + CB.LABEL_X + '" y="' + (y + 11) + '" font-size="11.5" fill="' + COLOR.ink + '" text-anchor="start" data-client="' + esc(c.name) + '">' + esc(shown) + '</text>' +
        '<rect x="' + f1(bx) + '" y="' + y + '" width="' + f1(w) + '" height="' + CB.BAR + '" rx="3" fill="' + (up ? UP : DOWN) + '" data-client="' + esc(c.name) + '" class="mc-bw-bar"><title>' +
        esc(shown + ': ' + (d.metric || 'change') + ' ' + text) + '</title></rect>' +
        '<text x="' + f1(vx) + '" y="' + (y + 11) + '" font-size="10.5" font-weight="600" fill="' + (up ? COLOR.good : COLOR.bad) + '" text-anchor="start">' + text + '</text>';
    });
    return '<svg viewBox="0 0 ' + CB.W + ' ' + H + '" width="100%" font-family="' + FONT + '" role="img" aria-label="' + esc(d.label || d.title || '') + '">' + g + '</svg>';
  }

  /* ---------------------------------------------------------------- client bars, breakdown (pure)
     Bars share one scale in clicks: the largest one that still leaves each row room for its
     value label right of its bar (or right of the zero line, for a bar pointing left).
     rows: [{v, lw}] with lw the measured width of the value label; labelW the widest row label. */
  var DR = { LABEL_MAX: 240, LABEL_PAD: 14, RIGHT: 780, MIN_BAR: 1.5, TICK_GAP: 46 };
  function drillScale(rows, labelW) {
    var xMin = Math.ceil(CB.LABEL_X + labelW + DR.LABEL_PAD), lo = 0, hi = 0, k = Infinity;
    rows.forEach(function (r) { lo = Math.min(lo, r.v); hi = Math.max(hi, r.v); });
    rows.forEach(function (r) {
      var reach = -lo + (r.v > 0 ? r.v : 0);
      if (reach > 0) k = Math.min(k, (DR.RIGHT - CB.GAP - r.lw - xMin) / reach);
    });
    if (!isFinite(k) || k <= 0) k = 1;
    var zero = xMin - lo * k, span = hi - lo, ticks = [];
    var step = span > 0 ? Math.max(1, niceStep(span, Math.max(2, Math.floor(span * k / DR.TICK_GAP)))) : 1;
    for (var t = Math.ceil(lo / step - 1e-9); t <= Math.floor(hi / step + 1e-9); t++) ticks.push(t * step);
    return {
      k: k, zero: zero, step: step, ticks: ticks,
      rows: rows.map(function (r) {
        var w = Math.abs(r.v) * k, bw = r.v === 0 ? 0 : Math.max(DR.MIN_BAR, w);
        return { bw: bw, bx: r.v > 0 ? zero : zero - bw, vx: (r.v > 0 ? zero + w : zero) + CB.GAP };
      })
    };
  }

  /* ---------------------------------------------------------------- mounting */
  var instances = {}, seq = 0, mounts = {};
  function uid(prefix) { seq += 1; return prefix + '-' + seq; }
  function readData(el) {
    var s = null;
    for (var i = 0; i < el.children.length; i++) {
      var c = el.children[i];
      if (c.tagName === 'SCRIPT' && /json/i.test(c.getAttribute('type') || '')) { s = c; break; }
    }
    return s ? JSON.parse(s.textContent) : null;
  }
  /* The text of a child <script type="text/plain">, without the line breaks around it; null when there is none. */
  function plainText(el) {
    for (var i = 0; i < el.children.length; i++) {
      var c = el.children[i];
      if (c.tagName === 'SCRIPT' && /^text\/plain$/i.test(c.getAttribute('type') || '')) return c.textContent.replace(/^\s*\n/, '').replace(/\s+$/, '');
    }
    return null;
  }
  function mount(el, data) {
    var name = el.getAttribute('data-mc');
    if (el.__mc || !has(mounts, name)) return null;
    try {
      var d = data || readData(el) || (plainText(el) != null ? {} : null);
      if (!d) return null;
      el.classList.add('mc');
      el.__mc = mounts[name](el, d) || {};
      el.setAttribute('data-mc-ready', '');
      if (el.id) instances[el.id] = el.__mc;
      return el.__mc;
    } catch (err) {
      el.classList.add('mc');
      el.setAttribute('data-mc-error', '');
      el.textContent = 'This ' + name + ' could not be drawn: ' + (err && err.message ? err.message : err);
      if (root.console) root.console.error('[HostComponents] ' + name, err);
      return null;
    }
  }
  function mountAll(scope) {
    [].forEach.call((scope || doc).querySelectorAll('[data-mc]'), function (el) { mount(el); });
  }
  function emit(name, detail) {
    try { doc.dispatchEvent(new root.CustomEvent(name, { detail: detail })); } catch (err) { /* old browser: no cross-component sync */ }
  }
  function stillMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---------------------------------------------------------------- bar-chart-card */
  mounts['bar-chart-card'] = function (el, d) {
    var legend = '';
    if (d.legend) legend += '<span class="mc-k"><i style="background:' + esc(colorOf(d.color, COLOR.impr)) + '"></i>' + esc(d.legend) + '</span>';
    if (d.marker && d.marker.legend) legend += '<span class="mc-k"><i class="mc-ship"></i>' + esc(d.marker.legend) + '</span>';
    if (d.averageLegend && (d.averages || []).length) legend += '<span class="mc-k"><i class="mc-avg"></i>' + esc(d.averageLegend) + '</span>';
    el.classList.add('mc-card');
    el.innerHTML = (d.title ? '<div class="mc-card-head"><h4>' + esc(d.title) + '</h4></div>' : '') +
      (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
      (legend ? '<div class="mc-legend">' + legend + '</div>' : '') +
      '<div class="mc-chart-wrap"><div class="mc-chart"></div></div>';
    var box = el.querySelector('.mc-chart');
    function draw() {
      var W = box.clientWidth;
      if (!W) return;   /* hidden section: nothing to measure yet */
      box.innerHTML = barChartSvg(d, W);
    }
    draw();
    root.addEventListener('resize', draw);
    root.addEventListener('load', draw);
    if (root.ResizeObserver) new root.ResizeObserver(draw).observe(box);
    return { draw: draw };
  };

  /* ---------------------------------------------------------------- line-chart-card
     Hover shows a period's value and its change on the one before; a click selects it.
     The element fires "mc:point-select" ({index, point}) so a report can show that period's
     details, and the instance takes update(data) to swap in another metric.
     legend: false leaves the legend out. compact: the lower lane, and less air between the head
     and the plot. corner: { width, height } is the room a page's own control takes in the card's
     top right corner: the head keeps clear of it and the plot, with its note labels, starts below it. */
  mounts['line-chart-card'] = function (el, d) {
    var base = d, view = 0, data = withView(base, view), focus = null;
    el.classList.add('mc-card');
    function frame() {
      var pts = data.points || [], legend = '';
      lineChartLanes(data).forEach(function (row) {
        var lane = row.def, laneCol = colorOf(lane.color, COLOR.impr);
        if (lane.legend) legend += '<span class="mc-k"><i style="background:' + hexAlpha(laneCol, .1) + ';box-shadow:inset 0 0 0 1px ' + hexAlpha(laneCol, .45) + '"></i>' + esc(lane.legend) + '</span>';
      });
      if (data.noteLegend && pts.some(function (p) { return p.note; })) legend += '<span class="mc-k"><i class="mc-note"></i>' + esc(data.noteLegend) + '</span>';
      if (data.compareLegend && pts.some(function (p) { return p.compare != null; })) legend += '<span class="mc-k"><i class="mc-cmp"></i>' + esc(data.compareLegend) + '</span>';
      if (data.legend === false) legend = '';
      var corner = data.corner && (data.corner.width > 0 || data.corner.height > 0) ? data.corner : null;
      el.classList.toggle('mc-lc-compact', !!data.compact);
      el.classList.toggle('mc-lc-corner', !!corner);
      el.style.setProperty('--mc-corner-w', corner ? (Number(corner.width) || 0) + 'px' : '');
      el.style.setProperty('--mc-corner-h', corner ? (Number(corner.height) || 0) + 'px' : '');
      el.innerHTML = (data.title || corner ? '<div class="mc-card-head"><h4>' + esc(data.title || '') + '</h4></div>' : '') +
        (data.hint ? '<p class="mc-card-hint">' + esc(data.hint) + '</p>' : '') +
        viewTabs(base, view, 'mc-lc-views') +
        (legend ? '<div class="mc-legend">' + legend + '</div>' : '') +
        '<div class="mc-line-chart"></div>' + (data.caption ? '<p class="mc-cap">' + esc(data.caption) + '</p>' : '');
    }
    function box() { return el.querySelector('.mc-line-chart'); }
    function count() { return (data.points || []).length; }
    /* the last period that has a value: periods still to come carry only last year's */
    function latest() {
      var at = -1;
      (data.points || []).forEach(function (p, i) { if (p.value != null) at = i; });
      return at;
    }
    function current() { return focus == null ? (data.focus != null ? data.focus : latest()) : focus; }
    function draw() {
      var b = box(), W = b.clientWidth, H = b.clientHeight;
      if (W < 120) return;   /* not laid out yet (hidden section): the observer redraws */
      b.innerHTML = lineChartSvg(data, W, H, current()) + '<div class="mc-lc-tip" hidden></div>';
    }
    function change(cur, prev) {
      if (prev == null) return '<span class="mc-pct mc-flat">First period</span>';
      var r = Math.round(prev ? (cur - prev) / prev * 100 : 0);
      return '<span class="mc-pct ' + (r > 0 ? 'mc-up' : r < 0 ? 'mc-down' : 'mc-flat') + '">' + (r > 0 ? '+' : r < 0 ? MINUS : '') + Math.abs(r) + '%</span>';
    }
    function hover(i) {
      var b = box(), tip = b.querySelector('.mc-lc-tip'), cross = b.querySelector('.mc-lc-cross');
      if (!tip || !cross) return;
      if (i == null) { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); return; }
      var pts = data.points, p = pts[i], prev = i ? pts[i - 1].value : null;
      var g = lineChartGeometry(data, b.clientWidth, b.clientHeight), W = b.clientWidth, was = data.compareLabel || 'Last year';
      if (p.value == null && p.compare == null) { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); return; }
      tip.innerHTML = '<div class="mc-lc-t">' + esc(p.label) + '</div>' + (p.value == null
        ? '<div class="mc-lc-t">' + esc(was) + '</div><div class="mc-lc-v">' + num(p.compare) + '</div>'
        : '<div class="mc-lc-v">' + num(p.value) + '</div>' +
          '<div>' + change(p.value, prev) + (prev != null ? ' <span class="mc-lc-t">vs ' + num(prev) + '</span>' : '') + '</div>' +
          (p.compare != null ? '<div class="mc-lc-c">' + esc(was) + ' <b>' + num(p.compare) + '</b></div>' : '') +
          lineChartLanes(data).map(function (row) {
            var c = row.counts[i], lane = row.def;
            return c > 0 ? '<div class="mc-lc-p"' + (data.lanes && lane.color ? ' style="color:' + esc(cssColor(lane.color)) + '"' : '') + '>' + c + ' ' +
              esc((lane.unit || 'item') + (c > 1 ? 's' : '') + (lane.suffix || '')) + '</div>' : '';
          }).join('')) +
        (p.note ? '<div class="mc-lc-n">' + esc(p.noteText || p.note) + '</div>' : '');
      tip.hidden = false;
      tip.style.left = Math.min(Math.max(g.x(i), 90), W - 90) + 'px';
      tip.style.top = g.y(p.value == null ? p.compare : p.value) + 'px';
      cross.setAttribute('x1', g.x(i)); cross.setAttribute('x2', g.x(i)); cross.setAttribute('visibility', 'visible');
    }
    function setFocus(i, quiet) {
      if (!(i >= 0 && i < count()) || data.points[i].value == null) return;
      focus = i; draw();
      if (!quiet) {
        try { el.dispatchEvent(new root.CustomEvent('mc:point-select', { bubbles: true, detail: { index: i, point: data.points[i] } })); } catch (err) { /* old browser: no event */ }
      }
    }
    function hitIndex(ev) {
      var hit = ev.target && ev.target.closest ? ev.target.closest('.mc-hit') : null;
      return hit ? Number(hit.getAttribute('data-i')) : null;
    }
    el.addEventListener('mousemove', function (ev) { hover(hitIndex(ev)); });
    el.addEventListener('mouseleave', function () { hover(null); });
    function refocus() { if (focus != null && (focus >= count() || data.points[focus].value == null)) focus = null; }
    /* views: the segmented control swaps in another metric and keeps the selected period */
    function setView(i, quiet) {
      if (!(base.views && i >= 0 && i < base.views.length)) return;
      view = i; data = withView(base, view); refocus(); frame(); draw();
      if (!quiet) emit('mc:chart-view', { id: el.id || '', view: view });
    }
    el.addEventListener('click', function (ev) {
      var tab = ev.target && ev.target.closest ? ev.target.closest('.mc-lc-views button') : null;
      if (tab) {
        setView(Number(tab.getAttribute('data-v')) || 0);
        var again = el.querySelector('.mc-lc-views button[data-v="' + view + '"]');
        if (again) again.focus();
        return;
      }
      var i = hitIndex(ev); if (i != null) setFocus(i);
    });
    frame(); draw();
    root.addEventListener('resize', draw);
    root.addEventListener('load', draw);
    if (root.ResizeObserver) new root.ResizeObserver(draw).observe(el);
    return {
      draw: draw,
      setFocus: setFocus,
      focus: current,
      view: function (i) { setView(i, true); },
      currentView: function () { return view; },
      update: function (next) { base = next; view = 0; data = withView(base, view); refocus(); frame(); draw(); }
    };
  };

  /* ---------------------------------------------------------------- multi-line-chart
     Hover shows every series' value for that period. A legend entry brings its line forward on
     hover, and hides or shows it on a click. The instance takes update(data).
     A series' logo is drawn before its name in the legend; endValues prints each line's last value at its end. */
  mounts['multi-line-chart'] = function (el, d) {
    var base = d, view = 0, data = withView(base, view), hot = null, off = {};
    el.classList.add('mc-card');
    function frame() {
      var fmt = multiLineFormat(data), legend = '', muted = false;
      (data.series || []).forEach(function (s, i) {
        if (s.muted && data.mutedLegend) { muted = true; return; }
        var vals = (s.values || []).filter(function (v) { return v != null; });
        var val = s.value != null ? String(s.value) : vals.length ? fmt(vals[vals.length - 1]) : '';
        legend += '<button type="button" class="mc-k mc-mlc-k" data-s="' + i + '" aria-pressed="' + (off[i] ? 'false' : 'true') + '" title="Show or hide ' + esc(s.label) + '">' +
          '<i' + (s.muted ? ' class="mc-mlc-old"' : ' style="background:' + esc(multiLineColor(s, i)) + '"') + '></i>' + logoImg(s.logo) + esc(s.label) + (val ? ' <b>' + esc(val) + '</b>' : '') + '</button>';
      });
      if (muted) legend += '<span class="mc-k"><i class="mc-mlc-old"></i>' + esc(data.mutedLegend) + '</span>';
      if (data.noteLegend && (data.notes || []).length) legend += '<span class="mc-k"><i class="mc-note"></i>' + esc(data.noteLegend) + '</span>';
      /* with a switch the hint sits right of the title, so the switch comes straight under the title */
      var hint = data.hint ? '<p class="mc-card-hint">' + esc(data.hint) + '</p>' : '', side = !!(hint && base.views && base.views.length);
      el.innerHTML = (data.title || side ? '<div class="mc-card-head' + (side ? ' mc-mlc-head' : '') + '"><h4>' + esc(data.title || '') + '</h4>' + (side ? hint : '') + '</div>' : '') +
        (side ? '' : hint) +
        viewTabs(base, view, 'mc-lc-views') +
        (legend ? '<div class="mc-legend mc-mlc-legend">' + legend + '</div>' : '') +
        '<div class="mc-line-chart mc-mlc"></div>' + (data.caption ? '<p class="mc-cap">' + esc(data.caption) + '</p>' : '');
    }
    function box() { return el.querySelector('.mc-line-chart'); }
    function draw() {
      var b = box(), W = b.clientWidth, H = b.clientHeight;
      if (W < 120) return;   /* not laid out yet (hidden section): the observer redraws */
      b.innerHTML = multiLineSvg(data, W, H, hot, off) + '<div class="mc-lc-tip" hidden></div>';
    }
    function hover(i) {
      var b = box(), tip = b.querySelector('.mc-lc-tip'), cross = b.querySelector('.mc-lc-cross'), dots = b.querySelector('.mc-mlc-dots');
      if (!tip || !cross) return;
      if (i == null) { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); if (dots) dots.innerHTML = ''; return; }
      var W = b.clientWidth, g = multiLineGeometry(data, W, b.clientHeight), fmt = multiLineFormat(data), rows = [], marks = '';
      (data.series || []).forEach(function (s, k) {
        var v = (s.values || [])[i];
        if (!off[k] && v != null) rows.push({ s: s, k: k, v: Number(v) });
      });
      rows.sort(function (a, c) { return c.v - a.v; });
      var note = (data.notes || []).filter(function (nt) { return nt.index === i; })[0];
      tip.innerHTML = '<div class="mc-lc-t">' + esc(multiLineLabel((data.labels || [])[i])) + '</div>' + rows.map(function (r) {
        var col = multiLineColor(r.s, r.k);
        marks += '<circle cx="' + g.x(i) + '" cy="' + g.y(r.v) + '" r="4" fill="#ffffff" stroke="' + col + '" stroke-width="2"/>';
        return '<div class="mc-mlc-row' + (r.s.muted ? ' mc-mlc-dim' : '') + '"><i style="background:' + esc(col) + '"></i><span>' + esc(r.s.label) + '</span><b>' + esc(fmt(r.v)) + '</b></div>';
      }).join('') + (rows.length ? '' : '<div class="mc-lc-t">No values</div>') + (note ? '<div class="mc-lc-n">' + esc(note.text || note.label || '') + '</div>' : '');
      if (dots) dots.innerHTML = marks;
      tip.hidden = false;
      /* beside the crosshair, on the side with more room */
      var tw = tip.offsetWidth, left = g.x(i) + 14;
      if (left + tw > W) left = Math.max(0, g.x(i) - 14 - tw);
      tip.style.left = left + 'px';
      tip.style.top = g.T + 'px';
      cross.setAttribute('x1', g.x(i)); cross.setAttribute('x2', g.x(i)); cross.setAttribute('visibility', 'visible');
    }
    function hitIndex(ev) {
      var hit = ev.target && ev.target.closest ? ev.target.closest('.mc-hit') : null;
      return hit ? Number(hit.getAttribute('data-i')) : null;
    }
    function keyOf(ev) {
      var k = ev.target && ev.target.closest ? ev.target.closest('.mc-mlc-k') : null;
      return k ? Number(k.getAttribute('data-s')) : null;
    }
    el.addEventListener('mousemove', function (ev) { hover(hitIndex(ev)); });
    el.addEventListener('mouseleave', function () { hover(null); if (hot != null) { hot = null; draw(); } });
    el.addEventListener('mouseover', function (ev) {
      var k = keyOf(ev);
      if (k != null && off[k]) k = null;
      if (k !== hot) { hot = k; draw(); }
    });
    /* views: the segmented control swaps in another measure; the lines a reader hid stay hidden */
    function setView(i, quiet) {
      if (!(base.views && i >= 0 && i < base.views.length)) return;
      view = i; data = withView(base, view); hot = null; frame(); draw();
      if (!quiet) emit('mc:chart-view', { id: el.id || '', view: view });
    }
    el.addEventListener('click', function (ev) {
      var tab = ev.target && ev.target.closest ? ev.target.closest('.mc-lc-views button') : null;
      if (tab) {
        setView(Number(tab.getAttribute('data-v')) || 0);
        var again = el.querySelector('.mc-lc-views button[data-v="' + view + '"]');
        if (again) again.focus();
        return;
      }
      var k = keyOf(ev), shown = 0;
      if (k == null) return;
      (data.series || []).forEach(function (_, i) { if (!off[i]) shown += 1; });
      if (!off[k] && shown < 2) return;   /* the last line stays */
      off[k] = !off[k];
      ev.target.closest('.mc-mlc-k').setAttribute('aria-pressed', off[k] ? 'false' : 'true');
      hot = null; draw();
    });
    frame(); draw();
    root.addEventListener('resize', draw);
    root.addEventListener('load', draw);
    if (root.ResizeObserver) new root.ResizeObserver(draw).observe(el);
    return {
      draw: draw,
      view: function (i) { setView(i, true); },
      currentView: function () { return view; },
      update: function (next) { base = next; view = 0; data = withView(base, view); hot = null; off = {}; frame(); draw(); }
    };
  };

  /* ---------------------------------------------------------------- section-nav (footer button) */
  function secnavBtn(side, o) {
    var title = '<span class="mc-secnav-t">' + (o.icon ? '<img src="' + esc(o.icon) + '" alt="" width="18" height="18">' : '') + esc(o.title) + '</span>';
    var key = side === 'next'
      ? '<span class="mc-secnav-k">' + esc(o.label || 'Next section') + ICON.next + '</span>'
      : '<span class="mc-secnav-k">' + ICON.prev + esc(o.label || 'Previous section') + '</span>';
    return '<a class="mc-secnav-btn mc-' + side + '" href="' + esc(o.href) + '">' + (side === 'next' ? title + key : key + title) + '</a>';
  }
  mounts['section-nav'] = function (el, d) {
    var gap = '<span class="mc-secnav-gap"></span>';
    el.innerHTML = '<nav class="mc-secnav" aria-label="Previous and next section">' +
      (d.prev ? secnavBtn('prev', d.prev) : gap) + (d.next ? secnavBtn('next', d.next) : gap) + '</nav>';
  };

  /* ---------------------------------------------------------------- keyword-table */
  var tipBox = null, tipFor = null;
  function hideTip() { tipFor = null; if (tipBox) tipBox.hidden = true; }
  function showTip(el) {
    if (!tipBox) {
      tipBox = doc.createElement('div');
      tipBox.className = 'mc-tipbox';
      tipBox.setAttribute('role', 'tooltip');
      doc.body.appendChild(tipBox);
      root.addEventListener('scroll', hideTip, { passive: true });
    }
    tipFor = el; tipBox.textContent = el.getAttribute('data-tip'); tipBox.hidden = false;
    var r = el.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
    var left = Math.min(root.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
    var top = r.bottom + 8 + h > root.innerHeight - 8 ? r.top - h - 8 : r.bottom + 8;
    tipBox.style.left = left + 'px'; tipBox.style.top = top + 'px';
  }

  function notesHtml(blocks) {
    return (blocks || []).map(function (b) {
      if (b.type === 'points') return '<ul class="mc-pts">' + b.items.map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul>';
      if (b.type === 'heading') return '<p class="mc-dn-h">' + esc(b.text) + '</p>';
      if (b.type === 'mix') {
        return '<div class="mc-dn-mx"><span class="mc-kw">' + esc(b.keyword) + '</span><div class="mc-mx-bar" role="img" aria-label="' + esc(b.keyword + ': ' + b.note) + '">' +
          b.segments.map(function (s) {
            return '<span class="mc-mix-' + esc(s.kind) + '" style="flex:' + Number(s.n) + '" title="' + esc(s.label + ': ' + s.n + ' of ' + b.total) + '"></span>';
          }).join('') + '</div><span class="mc-mx-note">' + esc(b.note) + '</span></div>';
      }
      if (b.type === 'legend') {
        return '<div class="mc-mx-leg">' + b.items.map(function (i) {
          return '<span class="mc-k"><i class="mc-mix-' + esc(i.kind) + '"></i>' + esc(i.label) + '</span>';
        }).join('') + '</div>';
      }
      if (b.type === 'facts') {
        return '<dl class="mc-dn-facts">' + (b.items || []).map(function (f) {
          var v = esc(f.value);
          return '<div><dt>' + esc(f.label) + '</dt><dd>' + (f.href ? '<a href="' + esc(f.href) + '" target="_blank" rel="noopener noreferrer">' + v + '</a>' : v) + '</dd></div>';
        }).join('') + '</dl>';
      }
      if (b.type === 'chips') {
        return '<ul class="mc-dn-chips">' + (b.items || []).map(function (c) {
          var o = typeof c === 'string' ? { label: c } : c;
          return '<li>' + esc(o.label) + (o.note != null && o.note !== '' ? ' <span' + (o.title ? ' title="' + esc(o.title) + '"' : '') + '>' + esc(o.note) + '</span>' : '') + '</li>';
        }).join('') + '</ul>';
      }
      if (b.type === 'text') return '<p class="mc-dn-p">' + esc(b.text) + '</p>';
      return '';
    }).join('');
  }

  ICON.star = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6L2.5 9.5l6.6-.8z"/></svg>';
  /* Whether a keyword row shows (pure): on its own tab or the "all" tab, and in the keyword list
     when one is set. A solo row belongs to its own tab only: it is not part of "all". Keywords are
     compared without regard to case. */
  function keywordShows(r, tab, list) {
    if (tab === 'all' ? r.solo : r.tab !== tab) return false;
    if (!list) return true;
    var k = String(r.keyword == null ? '' : r.keyword).toLowerCase();
    return list.some(function (x) { return String(x).toLowerCase() === k; });
  }
  /* A metric cell (pure): text, or { value, change, dir, title } with the change under the value.
     dir up is green with an up arrow, down red, flat grey with a dash; no dir: the change alone. */
  function keywordMetric(v) {
    if (v == null || v === '') return '<span class="mc-kw-none-v">\u2013</span>';
    if (typeof v !== 'object') return esc(v);
    if (v.change == null || v.change === '') return esc(v.value);
    var dir = v.dir === 'up' || v.dir === 'down' || v.dir === 'flat' ? v.dir : '';
    return esc(v.value) + '<span class="mc-chg mc-' + (dir || 'flat') + '"' + (v.title ? ' title="' + esc(v.title) + '"' : '') + '>' +
      (dir ? '<i>' + (dir === 'up' ? '\u25B2' : dir === 'down' ? '\u25BC' : '\u2013') + '</i>' : '') + esc(v.change) + '</span>';
  }
  /* expand: false makes the table read-only: rows do not open and carry no details.
     opens: the id of another keyword-table on the page. A row's Top 5 stack is then a button that shows
     the same row there (rows are matched by their id): its tab, every keyword, the row opened. A row the
     other table does not hold keeps a plain stack.
     wrap: false keeps a row on one line: the keyword is cut with an ellipsis, its badges stay beside it,
     and the keyword column takes what the other columns leave, so the table is never wider than its box. */
  mounts['keyword-table'] = function (el, d) {
    var id = el.id || uid('mc-kw'), scope = uid('mc-fv'), expands = d.expand !== false, oneLine = d.wrap === false;
    var cols = d.columns || {}, clusters = d.clusters || {}, icons = d.icons || {};
    var rows = d.rows || [], tabs = d.tabs || [{ id: 'all', label: 'All' }];
    var metrics = d.metrics || [], NCOL = 7 + metrics.length;
    var iconClass = {}, css = '';
    function av(entry) {
      var e = typeof entry === 'string' ? { host: entry } : entry, cls = 'mc-av';
      if (e.us) cls += ' mc-us';
      if (e.watch) cls += ' mc-watch';
      if (has(icons, e.host)) {
        if (!has(iconClass, e.host)) {
          iconClass[e.host] = scope + '-' + Object.keys(iconClass).length;
          css += '.' + iconClass[e.host] + '{background-image:url(' + icons[e.host] + ')}';
        }
        return '<span class="' + cls + ' ' + iconClass[e.host] + '"></span>';
      }
      var letter = e.letter || (e.host || '?').charAt(0).toUpperCase();
      return '<span class="' + cls + ' mc-txt">' + esc(letter) + '</span>';
    }
    function clu(cid) {
      var c = clusters[cid] || { label: cid };
      return '<span class="mc-clu" title="' + esc(c.label) + '" style="--c:' + esc(cssColor(c.color)) + '"><i></i>' + esc(c.label) + '</span>';
    }
    function pill(p) {
      return pillHtml(p.label, p.tone, p.title);
    }
    function tipIcon(r) { return '<span class="mc-kw-tip" aria-hidden="true" data-tip="' + esc(r.tip) + '">' + ICON.info + '</span>'; }
    /* bare: the keyword alone. A one-line row (wrap: false) cuts the keyword with an ellipsis, so it sets the tip
       beside the keyword instead of inside it, where the cut would hide it */
    function keywordHtml(r, bare) {
      if (!r.tip || bare) return '<span class="mc-kw">' + esc(r.keyword) + '</span>';
      var at = r.keyword.lastIndexOf(' ');
      return '<span class="mc-kw">' + esc(r.keyword.slice(0, at + 1)) + '<span class="mc-nw">' + esc(r.keyword.slice(at + 1)) + tipIcon(r) + '</span></span>';
    }
    var count = {};
    rows.forEach(function (r) { count[r.tab] = (count[r.tab] || 0) + 1; });
    /* A tab can leave columns out: tabs[].hide lists their keys (action, searches, top, cluster, today,
       plan, or a metric's). The card carries the open tab, and these rules hide the cells. */
    var SAFE = /^[\w-]+$/;
    tabs.forEach(function (t) {
      (t.hide || []).forEach(function (k) {
        if (SAFE.test(t.id) && SAFE.test(k)) css += '.' + scope + '[data-tab="' + t.id + '"] [data-c="' + k + '"]{display:none}';
      });
    });
    function hidden(t) {
      for (var i = 0; i < tabs.length; i++) { if (tabs[i].id === t) return (tabs[i].hide || []).slice().sort().join(' '); }
      return '';
    }

    var body = rows.map(function (r, i) {
      var det = id + '-d' + i, tipId = id + '-t' + i, c = clusters[r.cluster] || { label: r.cluster };
      var hosts = (r.top || []).map(function (e) { return typeof e === 'string' ? e : e.host; });
      var topTitle = hosts.map(function (h, n) { return (n + 1) + '. ' + h; }).join(' ' + DOT + ' ');
      /* one badge, or several: [{ label, title, icon }, ...] */
      var badge = [].concat(r.badge || []).map(function (b) {
        return '<span class="mc-win-badge"' + (b.title ? ' title="' + esc(b.title) + '"' : '') + '>' +
          (b.icon && has(ICON, b.icon) ? ICON[b.icon] : ICON.trophy) + esc(b.label) + '</span>';
      }).join('');
      var results = (r.results || []).map(function (x, n) {
        var cls = (x.us ? 'mc-us' : '') + (x.win ? ' mc-win' : '');
        var host = String(x.slug || '').split('/')[0];
        return '<li' + (cls ? ' class="' + cls.trim() + '"' : '') + '><span class="mc-ps">' + (x.win ? ICON.trophy : (x.pos != null ? x.pos : n + 1)) + '</span>' +
          av({ host: host, letter: x.letter }) + '<span class="mc-tt"><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>' +
          (x.pill ? pill(x.pill) : '') + '<span class="mc-slug" title="' + esc(x.slug) + '">' + esc(x.slug) + '</span></span></li>';
      }).join('');
      var notes = r.notes || c.notes, act = r.action ? pill(r.action) : '';
      return '<tr data-w="' + esc(r.tab) + '" data-d="' + det + '"' + (r.id != null ? ' data-id="' + esc(r.id) + '"' : '') + (r.highlight ? ' class="mc-hl"' : '') + '>' +
        '<td class="mc-k1">' + (oneLine ? '<div class="mc-k1-line" title="' + esc(r.keyword) + '">' : '') + (expands
          ? '<button type="button" class="mc-kw-btn" aria-expanded="false" aria-controls="' + det + '"' + (r.tip ? ' aria-describedby="' + tipId + '"' : '') + '>' + keywordHtml(r, oneLine) + '</button>'
          : '<span class="mc-kw-btn"' + (r.tip ? ' aria-describedby="' + tipId + '"' : '') + '>' + keywordHtml(r, oneLine) + '</span>') +
          (oneLine && r.tip ? tipIcon(r) : '') + badge + (oneLine ? '</div>' : '') + (r.tip ? '<span class="mc-sr" id="' + tipId + '">' + esc(r.tip) + '</span>' : '') +
        '<span class="mc-m-act">' + act + clu(r.cluster) + '</span><span class="mc-m-wd">' + esc(r.plan) + '</span></td>' +
        '<td class="mc-act" data-c="action">' + act + '</td>' +
        '<td class="mc-r" data-c="searches">' + esc(r.searches) + '</td>' +
        metrics.map(function (m) { return '<td class="mc-r mc-kw-num" data-c="' + esc(m.key) + '">' + keywordMetric((r.metrics || {})[m.key]) + '</td>'; }).join('') +
        '<td class="mc-top" data-c="top">' + (hosts.length ? '<span class="mc-stack" role="img" title="' + esc(topTitle) + '" aria-label="' + esc((cols.top || 'Top') + ': ' + topTitle) + '">' +
        r.top.map(function (e) { return av(e); }).join('') + '</span>' : '<span class="mc-kw-none-v">\u2013</span>') + '</td>' +
        '<td class="mc-cl" data-c="cluster">' + clu(r.cluster) + '</td>' +
        '<td class="mc-ck" data-c="today"><span class="mc-clamp" title="' + esc(r.today) + '">' + esc(r.today) + '</span></td>' +
        '<td class="mc-wd" data-c="plan"><span class="mc-clamp" title="' + esc(r.plan) + '">' + esc(r.plan) + '</span></td></tr>' +
        (!expands ? '' : '<tr class="mc-det" id="' + det + '" hidden><td colspan="' + NCOL + '"><div class="mc-det-grid' + (results ? '' : ' mc-det-solo') + '"><div class="mc-det-main" tabindex="0">' +
        '<p class="mc-p1-w"><span><b>' + esc(cols.today || 'Today') + '</b>' + esc(r.today) + '</span><span><b>' + esc(cols.plan || 'Plan') + '</b>' + esc(r.plan) + '</span></p>' +
        (r.resultsNote ? '<p class="mc-p1-h">' + esc(r.resultsNote) + '</p>' : '') +
        (results ? '<ol class="mc-p1-list">' + results + '</ol>' : '') + '</div>' +
        (notes && notes.length ? '<aside class="mc-det-notes" tabindex="0" aria-label="' + esc(c.label + ' notes') + '"><div class="mc-dn-head">' + clu(r.cluster) +
          '<span>' + esc(d.notesLabel || 'Notes') + '</span></div>' + notesHtml(notes) + '</aside>' : '') +
        '</div></td></tr>');
    }).join('');

    var th = function (cls, key, fallback) {
      return '<th scope="col"' + (cls ? ' class="' + cls + '"' : '') + (key === 'keyword' ? '' : ' data-c="' + key + '"') + '>' + esc(cols[key] || fallback).replace(/\n/g, '<br>') + '</th>';
    };
    /* One card, like the other tables: the title and the tabs in its head, the hint under it, then
       the table in a box that scrolls inside a maximum height with its header kept in view.
       maxHeight "fill": the card is as tall as the box the page gives the element (a side column). */
    el.classList.toggle('mc-kw-fill', d.maxHeight === 'fill');
    el.innerHTML = '<style>' + css + '</style><div class="mc-card mc-kw-card">' +
      '<div class="mc-card-head mc-art-head"><h4>' + esc(d.title || '') + '</h4>' +
      '<div class="mc-seg" role="group" aria-label="' + esc(d.tabsLabel || 'Show by type of work') + '">' + tabs.map(function (t, i) {
        var n = t.id === 'all' ? rows.filter(function (r) { return !r.solo; }).length : (count[t.id] || 0);
        return '<button type="button" data-t="' + esc(t.id) + '" aria-pressed="' + (i === 0) + '">' + esc(t.label) + ' <b>' + n + '</b></button>';
      }).join('') + '</div></div>' +
      (d.sub || d.hint ? '<p class="mc-card-hint">' + esc(d.sub || d.hint) + '</p>' : '') +
      tableBox(d.maxHeight === undefined ? 560 : d.maxHeight) + '<table class="mc-table mc-kwt"><thead><tr>' +
      th('', 'keyword', 'Keyword') + th('mc-act', 'action', 'Action') + th('mc-r', 'searches', 'Searches\n/ mo') +
      metrics.map(function (m) {
        return '<th scope="col" class="mc-r" data-c="' + esc(m.key) + '"' + (m.title ? ' title="' + esc(m.title) + '"' : '') + '>' + esc(m.label || m.key).replace(/\n/g, '<br>') + '</th>';
      }).join('') + th('mc-top', 'top', 'Top 5') +
      th('mc-cl', 'cluster', 'Cluster') + th('mc-ck', 'today', 'Today') + th('mc-wd', 'plan', 'Plan') +
      '</tr></thead><tbody>' + body + '<tr class="mc-kw-none" hidden><td class="mc-empty" colspan="' + NCOL + '">' + esc(d.none || 'No keywords here.') + '</td></tr></tbody></table></div></div>';

    var seg = el.querySelector('.mc-seg'), table = el.querySelector('table'), box = el.querySelector('.mc-tw');
    var TABS = tabs.map(function (t) { return t.id; }), ROWS = [].slice.call(table.querySelectorAll('tbody tr[data-w]'));
    var curT = TABS[0], keys = null;   /* keys: the keywords a filter leaves in, or null */
    var colT = curT;                   /* the tab whose columns show: the open one, unless a filter asks for another's */
    var card = el.querySelector('.mc-kw-card'), none = table.querySelector('tr.mc-kw-none'), relock = function () {};
    card.classList.add(scope);
    card.classList.toggle('mc-kw-static', !expands);
    card.classList.toggle('mc-kw-nowrap', oneLine);
    table.classList.toggle('mc-flex-first', oneLine);   /* lockColumns leaves the keyword column what is left */
    function showDet(tr) {
      var det = doc.getElementById(tr.getAttribute('data-d'));
      if (det) det.hidden = tr.hidden || !tr.classList.contains('mc-open');
    }
    function shows(i) { return keywordShows(rows[i], curT, keys); }
    function press() {
      [].forEach.call(seg.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-t') === curT)); });
    }
    function apply() {
      press();
      card.setAttribute('data-tab', colT);
      var any = false;
      ROWS.forEach(function (tr, i) { tr.hidden = !shows(i); any = any || !tr.hidden; showDet(tr); });
      if (none) none.hidden = any;
    }

    /* ---- motion, as in the client chart's breakdown: rows that leave fade out, rows that stay glide
       to their new place, rows that arrive fade in one after another. Cells move, not rows: a
       transform on a table row is not reliable. motion: false switches at once. */
    var MOVE = 380, OUT = 120, IN = 220, GLIDE = 'cubic-bezier(.65,0,.35,1)';
    var running = [], pending = null, guard = null;
    function still() { return d.motion === false || stillMotion() || doc.hidden || !el.animate || !box.getClientRects().length; }
    function play(node, frames, opts) { running.push(node.animate(frames, opts)); }
    /* A tab that draws no frames never ends an animation, so the clock ends them too. */
    function stopMotion() {
      if (guard) root.clearTimeout(guard);
      guard = null;
      running.forEach(function (a) { a.cancel(); });
      running = [];
    }
    function cellsOf(tr) {   /* the row's cells, then its open panel's */
      var det = tr.classList.contains('mc-open') ? doc.getElementById(tr.getAttribute('data-d')) : null;
      return [].slice.call(tr.cells).concat(det && !det.hidden ? [].slice.call(det.cells) : []);
    }
    function inView() {
      var b = box.getBoundingClientRect();
      return { top: Math.max(b.top, 0), bottom: Math.min(b.bottom, root.innerHeight) };
    }
    function snapshot() {   /* where each row in view sits; null for the others */
      var v = inView();
      return ROWS.map(function (tr) {
        if (tr.hidden) return null;
        var r = tr.getBoundingClientRect();
        return r.bottom > v.top && r.top < v.bottom ? r.top : null;
      });
    }
    /* swapped: the tab shows other columns, so they are measured again and cross-fade. */
    function settle(before, swapped) {
      stopMotion(); apply(); box.scrollTop = 0;
      if (swapped) { lockedAt = -1; relock(true); }
      if (!before || still()) return;
      var v = inView(), n = 0;
      guard = root.setTimeout(stopMotion, MOVE + IN + 400);
      if (swapped) [].forEach.call(table.querySelectorAll('thead th'), function (th, i) { if (i) play(th, [{ opacity: 0 }, { opacity: 1 }], { duration: IN, easing: 'ease-out' }); });
      ROWS.forEach(function (tr, i) {
        if (tr.hidden) return;
        var top = tr.getBoundingClientRect().top, was = before[i];
        if (top > v.bottom) return;
        if (was == null) {
          var delay = 60 + Math.min(n, 14) * 14;
          n += 1;
          cellsOf(tr).forEach(function (c) { play(c, [{ opacity: 0 }, { opacity: 1 }], { duration: IN, delay: delay, easing: 'ease-out', fill: 'backwards' }); });
        } else if (swapped || Math.abs(was - top) > 0.5) {
          var from = 'translateY(' + (was - top).toFixed(1) + 'px)';
          cellsOf(tr).forEach(function (c, j) {
            play(c, swapped && j ? [{ transform: from, opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: from }, { transform: 'none' }], { duration: MOVE, easing: GLIDE });
          });
        }
      });
    }
    /* Show a tab, and only the keywords in list when there is one. like: a tab whose columns to show instead. */
    function go(t, list, instant, like) {
      if (TABS.indexOf(t) < 0) return;
      var cols = like != null && TABS.indexOf(like) >= 0 ? like : t;
      if (pending) { root.clearTimeout(pending.timer); var late = pending.swapped; pending = null; settle(null, late); }   /* a click during the fade: finish that change first */
      stopMotion();
      var before = snapshot(), swapped = hidden(cols) !== hidden(colT);
      curT = t; colT = cols; keys = list && list.length ? list.slice() : (list ? [] : null);
      press();
      emit('mc:keyword-view', { id: id, tab: curT, filtered: !!keys });
      if (instant || still()) { settle(null, swapped); return; }
      var out = [];
      ROWS.forEach(function (tr, i) {
        if (before[i] == null) return;
        var cells = cellsOf(tr);
        if (!shows(i)) out = out.concat(cells); else if (swapped) out = out.concat(cells.slice(1));
      });
      if (swapped) out = out.concat([].slice.call(table.querySelectorAll('thead th'), 1));
      if (!out.length) { settle(before, swapped); return; }
      out.forEach(function (c) { play(c, [{ opacity: 1 }, { opacity: 0 }], { duration: OUT, easing: 'ease-in', fill: 'forwards' }); });
      pending = { swapped: swapped, timer: root.setTimeout(function () { pending = null; settle(before, swapped); }, OUT) };
    }
    /* A tab click shows the whole tab: it drops a keyword filter. */
    function setTab(t, quiet) {
      if (TABS.indexOf(t) < 0) return;
      go(t, null, quiet);
      if (d.hash && !quiet) {
        try { root.history.replaceState(null, '', '#' + (t === TABS[0] ? id : t)); } catch (err) { /* no history: skip */ }
      }
    }
    /* For other elements on the page: list is the keywords to keep (null shows every keyword again),
       tab the tab to show them on (default: the open one), like a tab whose columns to show there. */
    function filter(list, tab, like) { go(tab == null ? curT : tab, list || null, false, like); }
    seg.addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (b) setTab(b.getAttribute('data-t')); });
    el.addEventListener('mouseover', function (ev) { var t = ev.target.closest('.mc-kw-tip'); if (t) showTip(t); });
    el.addEventListener('mouseout', function (ev) { var t = ev.target.closest('.mc-kw-tip'); if (t && !t.contains(ev.relatedTarget)) hideTip(); });
    box.addEventListener('scroll', hideTip, { passive: true });
    function setOpen(tr, open) {
      tr.classList.toggle('mc-open', open);
      var k = tr.querySelector('.mc-kw-btn');
      if (k) k.setAttribute('aria-expanded', String(open));
      showDet(tr);
    }
    function rowAt(rid) {
      for (var i = 0; i < rows.length; i++) { if (rows[i].id != null && String(rows[i].id) === String(rid)) return i; }
      return -1;
    }
    /* Show one row, for other elements on the page: its own tab with every keyword, the row opened and
       just under the header, at once (no animation). The table may sit in a section the page is only now
       showing, so the scroll waits until the table has a layout. */
    var placing = 0;   /* the latest openRow: one still waiting for the table's layout gives way to a later one */
    function openRow(rid) {
      var i = rowAt(rid);
      if (i < 0 || !expands) return false;
      var tr = ROWS[i], tries = 0, mine = ++placing;
      go(rows[i].tab, null, true);
      setOpen(tr, true);
      (function place() {
        if (mine !== placing) return;
        if (!box.getClientRects().length) { if (tries++ < 200) root.setTimeout(place, tries < 20 ? 0 : 30); return; }   /* a timer, not a frame: a tab in the background draws none */
        relock();   /* the columns as they will be at this width, so the row does not move after the scroll */
        var head = table.querySelector('thead'), b = box.getBoundingClientRect();
        if (box.scrollHeight > box.clientHeight + 1) {
          box.scrollTop = Math.max(0, box.scrollTop + tr.getBoundingClientRect().top - b.top - (head ? head.offsetHeight : 0) - 2);
        } else {
          var r = tr.getBoundingClientRect();
          if ((r.top < 0 || r.bottom > root.innerHeight) && tr.scrollIntoView) tr.scrollIntoView({ block: 'center' });
        }
        var k = tr.querySelector('.mc-kw-btn');
        if (k && k.focus) { try { k.focus({ preventScroll: true }); } catch (err) { /* old browser: no focus move */ } }
      })();
      return true;
    }
    /* opens: a Top 5 stack becomes a button for each row the other table holds. That table may mount later. */
    function there() { return d.opens ? instances[d.opens] : null; }
    function link() {
      var t = there();
      if (!t || !t.has) return;
      ROWS.forEach(function (tr) {
        var rid = tr.getAttribute('data-id'), st = tr.querySelector('td.mc-top span.mc-stack');
        if (rid == null || !st || !t.has(rid)) return;
        var b = doc.createElement('button');
        b.type = 'button'; b.className = 'mc-stack mc-stack-go'; b.setAttribute('data-go', rid);
        b.title = st.title;
        b.setAttribute('aria-label', st.getAttribute('aria-label') + '. ' + (d.opensLabel || 'Show this keyword in the full table'));
        while (st.firstChild) b.appendChild(st.firstChild);
        st.parentNode.classList.add('mc-go');   /* the whole cell takes the click */
        st.parentNode.replaceChild(b, st);
      });
    }
    function openThere(rid) {
      var t = there(), host = doc.getElementById(d.opens);
      if (!t || !t.open) return;
      /* a page that shows one section at a time opens the other table's section by its address */
      var sec = host && host.closest ? host.closest('section[id]') : null;
      if (sec && !host.getClientRects().length) { try { root.location.hash = '#' + sec.id; } catch (err) { /* no address to set */ } }
      t.open(rid);
    }
    table.addEventListener('click', function (ev) {
      var tp = ev.target.closest('.mc-kw-tip');
      if (tp) { if (tipFor === tp) hideTip(); else showTip(tp); return; }
      var cell = ev.target.closest('td.mc-go'), jump = cell ? cell.querySelector('button.mc-stack-go') : null;
      if (jump) { openThere(jump.getAttribute('data-go')); return; }
      if (!expands || ev.target.closest('a, tr.mc-det')) return;
      var tr = ev.target.closest('tr[data-w]');
      if (!tr) return;
      setOpen(tr, !tr.classList.contains('mc-open'));
    });
    if (d.hash) {
      var fromHash = function () {
        var h = root.location.hash.slice(1);
        if (h && h !== TABS[0] && TABS.indexOf(h) >= 0) { setTab(h, true); el.scrollIntoView({ block: 'start' }); }
      };
      root.addEventListener('hashchange', fromHash);
      fromHash();
    }
    apply();
    /* every tab shows the same columns: widths come from the full table */
    var lockedAt = -1;
    relock = function (force) {
      var w = box.clientWidth;
      if (!w || (!force && w === lockedAt)) return;
      if (lockColumns(table, ROWS)) lockedAt = w;
    };
    keepColumnsLocked(box, relock);
    if (d.opens) {
      link();
      root.setTimeout(link, 0);   /* once every component on the page is mounted */
      root.addEventListener('load', link);
    }
    return { setTab: setTab, filter: filter, view: function () { return { tab: curT, columns: colT, keywords: keys ? keys.slice() : null }; },
      open: openRow, has: function (rid) { return rowAt(rid) >= 0; } };
  };

  /* ---------------------------------------------------------------- spark-cards */
  mounts['spark-cards'] = function (el, d) {
    var target = d.opens || '';
    el.innerHTML = '<div class="mc-spark-cards">' + (d.cards || []).map(function (c) {
      var name = c.name || c.client, key = c.client || c.name, clickable = target && key;
      var label = c.seriesLabel ? name + ' ' + c.seriesLabel : '';
      return '<div class="mc-card mc-spark-card' + (clickable ? ' mc-click' : '') + '"' + (clickable ? ' data-client="' + esc(key) + '"' : '') + '>' +
        '<div class="mc-sc-top"><span class="mc-sc-name">' + logoImg(c.logo) +
        (clickable ? '<a href="#' + esc(target) + '" role="button" aria-pressed="false" aria-controls="' + esc(target) + '">' + esc(name) + '</a>' : '<span>' + esc(name) + '</span>') +
        '</span>' + (c.tag ? pillHtml(c.tag, c.tone) : '') + '</div>' +
        '<div class="mc-sc-val ' + ((c.valueTone ? c.valueTone === 'bad' : isDown(c.value)) ? 'mc-down' : 'mc-up') + '">' + esc(c.value) + '</div>' +
        '<div class="mc-sc-meta"><span>' + esc(c.caption || '') + '</span>' + sparkline(c.series, { w: 120, h: 28, pad: 2, r: 2.4, label: label }) + '</div></div>';
      }).join('') + '</div>';
    if (!target) return {};
    var host = el.firstChild;
    function chart() { return instances[target]; }
    function sync(open) {
      [].forEach.call(host.querySelectorAll('.mc-click'), function (card) {
        var on = card.getAttribute('data-client') === open, a = card.querySelector('a');
        card.classList.toggle('mc-on', on);
        if (a) a.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    doc.addEventListener('mc:client-open', function (ev) { if (ev.detail && ev.detail.id === target) sync(ev.detail.client); });
    host.addEventListener('click', function (ev) {
      var card = ev.target.closest('.mc-click'), c = chart();
      if (!card || !c || ev.defaultPrevented) return;
      if (ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var picked = root.getSelection && root.getSelection();
      if (picked && !picked.isCollapsed && card.contains(picked.anchorNode)) return;   /* text was being selected */
      ev.preventDefault();
      c.show(card.getAttribute('data-client'));
    });
    host.addEventListener('keydown', function (ev) {
      if (ev.key !== ' ' && ev.key !== 'Spacebar') return;
      var card = ev.target.closest('.mc-click'), c = chart();
      if (!card || !c || ev.target.tagName !== 'A') return;
      ev.preventDefault();
      c.show(card.getAttribute('data-client'));
    });
    return { sync: sync };
  };

  /* ---------------------------------------------------------------- client-bar-chart
     Overview: every client's change in %. Click a client to break its change down by article;
     the client moves to the top row and the other rows are replaced by its articles plus one
     remainder row, so the rows add up to the client's change. */
  function svgEl(name, attrs, text) {
    var n = doc.createElementNS(NS, name);
    for (var k in attrs) { if (has(attrs, k)) n.setAttribute(k, attrs[k]); }
    if (text != null) n.textContent = text;
    return n;
  }
  function detach(n) { if (n.parentNode) n.parentNode.removeChild(n); }
  function snap(n) { var a = {}; [].forEach.call(n.attributes, function (x) { a[x.name] = x.value; }); return a; }
  function unsnap(n, a) {
    [].slice.call(n.attributes).forEach(function (x) { if (!has(a, x.name)) n.removeAttribute(x.name); });
    for (var k in a) { if (has(a, k) && n.getAttribute(k) !== a[k]) n.setAttribute(k, a[k]); }
  }
  function textWidth(node, size, bold) {
    var w = 0;
    try { w = node.getComputedTextLength(); } catch (err) { w = 0; }
    if (!(w > 0)) w = (node.textContent || '').length * size * (bold ? .6 : .55);   /* not rendered: estimate */
    return w;
  }
  function fitText(node, full, max) {
    node.textContent = full;
    if (textWidth(node, 11.5) <= max) return;
    var lo = 1, hi = full.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      node.textContent = full.slice(0, mid) + ELL;
      if (textWidth(node, 11.5) <= max) lo = mid; else hi = mid - 1;
    }
    node.textContent = full.slice(0, lo).replace(/[-\s]+$/, '') + ELL;
  }
  function setParts(node, parts, fill) {
    while (node.firstChild) node.removeChild(node.firstChild);
    node.setAttribute('fill', fill);
    parts.forEach(function (p) {
      var ts = svgEl('tspan', {}, p.t);
      if (p.muted) { ts.setAttribute('fill', COLOR.ink3); ts.setAttribute('font-weight', '400'); }
      node.appendChild(ts);
    });
  }
  function pathOf(u) { var m = /^https?:\/\/[^\/]+(\/.*)?$/.exec(u); return m ? (m[1] || '/') : u; }

  /* ---------------------------------------------------------------- breakdown rows (shared)
     The rows of one breakdown: the total first, then its parts, then one remainder row, so the
     rows add up to the total. o: {shown, vtext, metric, unit, now, prev, rows, other, noun, fromTo}.
     fromTo: false leaves the "before → now" numbers to the row's tooltip. */
  function breakdownItems(o) {
    var plural = function (v) { return ' ' + o.unit + (Math.abs(v) === 1 ? '' : 's'); };
    var noun = o.noun || 'article', tot = o.now - o.prev, items = [];
    items.push({
      kind: 'client', v: tot, up: tot >= 0, label: o.shown,
      parts: [{ t: signed(tot) + plural(tot) }].concat(o.vtext ? [{ t: ' ' + DOT + ' ' + o.vtext, muted: true }] : []),
      title: o.shown + ': ' + o.metric + (o.vtext ? ' ' + o.vtext : '') + ' (' + num(o.now) + ', was ' + num(o.prev) + ')'
    });
    (o.rows || []).forEach(function (a) {
      var v = a.now - a.prev;
      items.push({
        kind: 'article', v: v, up: v >= 0, label: a.label, url: /^https?:\/\//.test(a.url || '') ? a.url : null,
        parts: [{ t: signed(v) }].concat(o.fromTo === false ? [] : [{ t: ' ' + DOT + ' ' + num(a.prev) + ' ' + ARROW + ' ' + num(a.now), muted: true }]),
        title: pathOf(a.url || a.label) + ': ' + num(a.now) + plural(a.now) + ', was ' + num(a.prev) + ' (' + signed(v) + ')'
      });
    });
    if (o.other) {
      var r = o.other, counted = r.count != null, moved = counted && ((r.up || 0) + (r.down || 0) > 0);
      var name = counted ? 'Other ' + num(r.count) + ' ' + noun + (r.count === 1 ? '' : 's') : 'Other ' + noun + 's';
      items.push({
        kind: 'rest', v: r.delta, up: r.delta >= 0, label: name,
        parts: [{ t: signed(r.delta) }].concat(moved ? [{ t: ' ' + DOT + ' ' + num(r.up) + ' up, ' + num(r.down) + ' down', muted: true }] : []),
        title: name + ': ' + signed(r.delta) + plural(r.delta) + ' in total' + (moved ? ' (' + num(r.up) + ' up, ' + num(r.down) + ' down)' : '')
      });
    }
    return items;
  }
  /* The label, bar and value of one row, unplaced. A part row with a URL links to it. */
  function breakdownNodes(it) {
    var ink = it.kind === 'rest' ? COLOR.ink2 : (it.up ? COLOR.good : COLOR.bad);
    it.labelNode = svgEl('text', { x: String(CB.LABEL_X), y: '0', 'font-size': '11.5', fill: it.kind === 'rest' ? COLOR.ink3 : COLOR.ink, 'text-anchor': 'start' });
    if (it.kind === 'client') it.labelNode.setAttribute('font-weight', '600');
    var first = it.labelNode;
    if (it.url) {
      first = svgEl('a', { href: it.url, target: '_blank', rel: 'noopener' });
      first.appendChild(svgEl('title', {}, it.title));
      first.appendChild(it.labelNode);
    }
    it.bar = svgEl('rect', { x: '0', y: '0', width: '0', height: String(CB.BAR), rx: '3', fill: it.kind === 'rest' ? REST : (it.up ? UP : DOWN) });
    it.bar.appendChild(svgEl('title', {}, it.title));
    it.val = svgEl('text', { x: '0', y: '0', 'font-size': '10.5', 'font-weight': '600', fill: ink, 'text-anchor': 'start' });
    setParts(it.val, it.parts, ink);
    it.nodes = [first, it.bar, it.val];
  }
  /* Which pages a breakdown names (pure): the largest movers, each with its own row, and the rest
     in one remainder row. pages: [{url, label, <key>: [now, before]}]; totals: [now, before] when
     the pages given are not all of them. Movers lead in the direction of the total. */
  function pageBreakdown(pages, key, slots, totals) {
    var SLOTS = slots > 1 ? slots : 18;
    var list = (pages || []).map(function (p) {
      var v = p[key] || [];
      return { url: p.url, label: p.label || p.url, now: Number(v[0]) || 0, prev: Number(v[1]) || 0, page: p };
    }).filter(function (p) { return p.now || p.prev; });
    var sum = function (rows, f) { return rows.reduce(function (t, r) { return t + f(r); }, 0); };
    var delta = function (r) { return r.now - r.prev; }, top = function (r) { return Math.max(r.now, r.prev); };
    var byUrl = function (a, b) { return a.url < b.url ? -1 : a.url > b.url ? 1 : 0; };
    var now = totals ? totals[0] : sum(list, function (r) { return r.now; });
    var prev = totals ? totals[1] : sum(list, function (r) { return r.prev; });
    var movers = list.filter(function (r) { return r.now !== r.prev; })
      .sort(function (a, b) { return Math.abs(delta(b)) - Math.abs(delta(a)) || top(b) - top(a) || byUrl(a, b); });
    var total = now - prev, named = movers.slice(0, SLOTS), rest = total - sum(named, delta);
    if (movers.length > SLOTS || rest !== 0) { named = movers.slice(0, SLOTS - 1); rest = total - sum(named, delta); }
    var others = list.filter(function (r) { return named.indexOf(r) < 0; });
    var rising = total >= 0;
    named.sort(function (a, b) { return (rising ? delta(b) - delta(a) : delta(a) - delta(b)) || top(b) - top(a) || byUrl(a, b); });
    return {
      now: now, prev: prev, rows: named, others: others.map(function (r) { return r.page; }),
      other: others.length || rest !== 0 ? {
        delta: rest, count: others.length,
        up: others.filter(function (r) { return r.now > r.prev; }).length,
        down: others.filter(function (r) { return r.now < r.prev; }).length
      } : null
    };
  }

  /* The pages behind a remainder row, for its list (pure): largest change in one metric first.
     filter: 'up' keeps the pages that grew in that metric, 'down' the ones that fell. */
  function sortPages(pages, key, filter) {
    var val = function (p, i) { return Number((p[key] || [])[i]) || 0; };
    var delta = function (p) { return val(p, 0) - val(p, 1); };
    return (pages || []).filter(function (p) {
      return filter === 'up' ? delta(p) > 0 : filter === 'down' ? delta(p) < 0 : true;
    }).sort(function (a, b) {
      return Math.abs(delta(b)) - Math.abs(delta(a)) || val(b, 0) - val(a, 0) || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
    });
  }

  function downloadPng(name, title, svg, btn) {
    var clone = svg.cloneNode(true);
    [].forEach.call(clone.querySelectorAll('foreignObject'), function (fo) { fo.remove(); });
    var parts = (clone.getAttribute('viewBox') || '0 0 640 220').split(/[\s,]+/).map(Number);
    var width = parts[2] || 640, H = parts[3] || 220, titleH = 36, totalH = titleH + H;
    var inner = new root.XMLSerializer().serializeToString(clone);
    var m = inner.match(/^<svg[^>]*>([\s\S]*)<\/svg>$/);
    var svgStr = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + width + '" height="' + totalH + '" viewBox="0 0 ' + width + ' ' + totalH +
      '" font-family="' + FONT + '"><rect width="100%" height="100%" fill="#fff"/><text x="16" y="24" font-size="14" fill="' + COLOR.ink + '" font-weight="600">' + esc(title) +
      '</text><g transform="translate(0,' + titleH + ')">' + (m ? m[1] : inner) + '</g></svg>';
    var img = new root.Image();
    img.onload = function () {
      var canvas = doc.createElement('canvas');
      canvas.width = width * 2; canvas.height = totalH * 2;
      var ctx = canvas.getContext('2d');
      ctx.scale(2, 2); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, totalH); ctx.drawImage(img, 0, 0);
      canvas.toBlob(function (blob) {
        var a = doc.createElement('a');
        a.href = root.URL.createObjectURL(blob); a.download = slug(name) + '.png'; a.click();
        root.setTimeout(function () { root.URL.revokeObjectURL(a.href); }, 1500);
        if (btn) { var prev = btn.textContent; btn.textContent = 'Saved'; root.setTimeout(function () { btn.textContent = prev; }, 1200); }
      });
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
  }

  mounts['client-bar-chart'] = function (el, d) {
    var clients = d.clients || [], data = {};
    clients.forEach(function (c) { data[c.name] = c; });
    if (!el.id) el.id = d.id || uid('mc-cbc');
    var id = el.id, unit = d.unit || 'click', metric = d.metric || 'change';
    var legend = d.legend || {};
    var period = d.period || [];
    var hintOrig = d.clickHint || 'Click a client to see its articles.';
    el.innerHTML = '<div class="mc-card mc-cbc"><div class="mc-card-head mc-cbc-head">' +
      '<button type="button" class="mc-btn mc-cbc-back" hidden>← ' + esc(d.backLabel || 'All clients') + '</button>' +
      '<h4>' + esc(d.title || '') + '</h4><div class="mc-cbc-actions">' +
      (d.deepDiveHref ? '<a class="mc-btn mc-cbc-deep" href="#" hidden>' + esc(d.deepDiveLabel || 'Deep dive ↓') + '</a>' : '') +
      (d.download === false ? '' : '<button type="button" class="mc-btn mc-cbc-dl">Download chart PNG</button>') + '</div></div>' +
      (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
      '<div class="mc-legend">' + (legend.up ? '<span class="mc-k"><i style="background:' + UP + '"></i>' + esc(legend.up) + '</span>' : '') +
      (legend.down ? '<span class="mc-k"><i style="background:' + DOWN + '"></i>' + esc(legend.down) + '</span>' : '') + '</div>' +
      clientBarsSvg(d) + '</div>' +
      '<p class="mc-cap">' + (d.source ? esc(d.source) + (period.length ? ', ' : '. ') : '') +
      (period.length ? '<span class="mc-dt">' + esc(period[0]) + '</span>' + (period[1] ? ' vs <span class="mc-dt">' + esc(period[1]) + '</span>' : '') + '. ' : '') +
      (d.footnote ? esc(d.footnote) + ' ' : '') + '<span class="mc-cbc-hint">' + esc(hintOrig) + '</span></p>';

    var chart = el.querySelector('.mc-cbc'), svg = chart.querySelector('svg');
    var back = chart.querySelector('.mc-cbc-back'), deep = chart.querySelector('.mc-cbc-deep'), dl = chart.querySelector('.mc-cbc-dl');
    var head = chart.querySelector('h4'), cardHint = chart.querySelector('.mc-card-hint'), hint = el.querySelector('.mc-cbc-hint');
    var titleOrig = head.textContent, ariaOrig = svg.getAttribute('aria-label') || '';

    /* ---- read the drawn chart ---- */
    var orig = [].slice.call(svg.children), rows = [], byName = {};
    [].forEach.call(svg.querySelectorAll('rect.mc-bw-bar'), function (bar) {
      var name = bar.getAttribute('data-client');
      var val = bar.nextElementSibling, label = bar.previousElementSibling, img = label.previousElementSibling;
      var y = Number(bar.getAttribute('y')), title = bar.querySelector('title');
      var r = {
        name: name, shown: label.textContent, img: img, label: label, bar: bar, val: val, title: title, nodes: [img, label, bar, val],
        dImg: Number(img.getAttribute('y')) - y, dLabel: Number(label.getAttribute('y')) - y, dVal: Number(val.getAttribute('y')) - y,
        o: {
          y: y, bx: Number(bar.getAttribute('x')), bw: Number(bar.getAttribute('width')), vx: Number(val.getAttribute('x')),
          vtext: val.textContent, title: title ? title.textContent : '', attrs: [img, label, bar, val].map(snap)
        }
      };
      rows.push(r); byName[name] = r;
    });
    var gridOrig = orig.slice(0, rows.length ? orig.indexOf(rows[0].img) : 0);
    var bottom = CB.TOP + CB.ROW * rows.length;
    var VB_W = CB.W;

    /* ---- the rows of one client's breakdown ---- */
    function buildItems(sel) {
      var c = data[sel.name];
      return breakdownItems({ shown: sel.shown, vtext: sel.o.vtext, metric: metric, unit: unit, now: c.now, prev: c.prev, rows: c.rows, other: c.other, noun: d.noun });
    }
    var makeNodes = breakdownNodes;
    /* Text must be attached to be measured. */
    function layout(sel, items) {
      var labelW = 0;
      items.forEach(function (it) {
        var node = it.kind === 'client' ? sel.label : it.labelNode;
        if (it.kind !== 'client') fitText(node, it.label, DR.LABEL_MAX);
        labelW = Math.max(labelW, textWidth(node, 11.5, it.kind === 'client'));
        it.lw = textWidth(it.kind === 'client' ? sel.val : it.val, 10.5, true);
      });
      var s = drillScale(items, labelW), grid = [];
      s.ticks.forEach(function (v) {
        var x = f1(s.zero + v * s.k);
        grid.push(svgEl('line', { x1: x, y1: '8', x2: x, y2: String(bottom), stroke: v === 0 ? COLOR.before : COLOR.hair }));
        grid.push(svgEl('text', { x: x, y: String(bottom + 14), 'font-size': '10', fill: COLOR.ink3, 'text-anchor': 'middle' }, signed(v)));
      });
      items.forEach(function (it, i) {
        it.y = CB.TOP + i * CB.ROW; it.bw = s.rows[i].bw; it.bx = s.rows[i].bx; it.vx = s.rows[i].vx;
      });
      return { grid: grid, zero: s.zero };
    }

    /* ---- drawing ---- */
    function placeClient(r, y, bx, bw, vx, done) {
      r.img.setAttribute('y', fy(y + r.dImg));
      r.label.setAttribute('y', fy(y + r.dLabel));
      r.bar.setAttribute('y', fy(y));
      r.val.setAttribute('y', fy(y + r.dVal));
      r.bar.setAttribute('x', done ? f1(bx) : bx.toFixed(2));
      r.bar.setAttribute('width', done ? f1(bw) : Math.max(0, bw).toFixed(2));
      r.val.setAttribute('x', done ? f1(vx) : vx.toFixed(2));
    }
    function placeArticle(it, zero, p) {
      var w = it.bw * p;
      it.labelNode.setAttribute('y', fy(it.y + rows[0].dLabel));
      it.bar.setAttribute('y', fy(it.y));
      it.val.setAttribute('y', fy(it.y + rows[0].dVal));
      it.bar.setAttribute('width', p >= 1 ? f1(it.bw) : w.toFixed(2));
      it.bar.setAttribute('x', p >= 1 ? f1(it.bx) : (it.v > 0 ? zero : zero - w).toFixed(2));
      it.val.setAttribute('x', f1(it.vx));
    }
    /* o: 0..1. A node at 1 carries no opacity attribute; at 0 it leaves the chart when gone is set. */
    function fade(nodes, o, gone) {
      nodes.forEach(function (n) {
        if (o >= 1) n.removeAttribute('opacity');
        else if (o <= 0 && gone) { detach(n); n.removeAttribute('opacity'); }
        else n.setAttribute('opacity', o <= 0 ? '0' : o.toFixed(3));
      });
    }
    /* steps: [{t0, t1, f(progress 0..1)}]. Every f is called with 1 before the run ends,
       also when it is cut short or the tab draws no frames. */
    var anim = null;
    function finish() { if (anim) anim(); }
    function run(steps, total) {
      finish();
      var raf = null, timer = null, t0 = null, ended = false;
      function end() {
        if (ended) return;
        ended = true; anim = null;
        if (raf) root.cancelAnimationFrame(raf);
        if (timer) root.clearTimeout(timer);
        steps.forEach(function (s) { s.f(1); });
      }
      if (stillMotion() || !root.requestAnimationFrame) { steps.forEach(function (s) { s.f(1); }); return; }
      function frame(now) {
        if (ended) return;
        if (t0 === null) t0 = now;
        var t = now - t0;
        if (t >= total) { end(); return; }
        steps.forEach(function (s) {
          var p = (t - s.t0) / (s.t1 - s.t0);
          p = p < 0 ? 0 : p > 1 ? 1 : p;
          s.f(p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
        });
        raf = root.requestAnimationFrame(frame);
      }
      steps.forEach(function (s) { s.f(0); });
      anim = end;
      raf = root.requestAnimationFrame(frame);
      timer = root.setTimeout(end, total + 150);
    }

    /* ---- the two views ---- */
    var mode = null, view = null;
    function enter(name) {
      finish();
      var sel = byName[name], c = data[name];
      if (mode || !sel || !c || c.now == null || c.prev == null) return;
      var items = buildItems(sel), top = items[0], arts = items.slice(1);
      mode = name;
      var drillTitle = sel.shown + ' ' + DOT + ' ' + (d.drillTitle || metric + ' change by article, week over week');
      head.textContent = drillTitle;
      svg.setAttribute('aria-label', drillTitle);
      chart.classList.add('mc-drill');
      back.hidden = false;
      if (cardHint) cardHint.hidden = true;
      if (deep) {
        deep.setAttribute('href', String(d.deepDiveHref).replace('{slug}', slug(name)).replace('{name}', encodeURIComponent(name)));
        deep.setAttribute('aria-label', sel.shown + ' deep dive');
        deep.hidden = false;
      }
      hint.textContent = d.drillHint || 'Click an article to open it.';
      emit('mc:client-open', { id: id, client: name });

      /* the client's own row says what its bar now measures */
      sel.label.setAttribute('font-weight', '600');
      setParts(sel.val, top.parts, top.up ? COLOR.good : COLOR.bad);
      if (sel.title) sel.title.textContent = top.title;
      arts.forEach(function (it) {
        makeNodes(it);
        it.nodes.forEach(function (n) { n.setAttribute('opacity', '0'); svg.appendChild(n); });
      });
      var L = layout(sel, items);
      gridOrig.forEach(detach);
      L.grid.forEach(function (n) { n.setAttribute('opacity', '0'); svg.insertBefore(n, svg.firstChild); });
      view = { sel: sel, arts: arts, grid: L.grid };

      var others = rows.filter(function (r) { return r !== sel; });
      var steps = [
        { t0: 0, t1: 140, f: function (p) { others.forEach(function (r) { fade(r.nodes, 1 - p, true); }); } },
        { t0: 0, t1: 380, f: function (p) { placeClient(sel, lerp(sel.o.y, top.y, p), lerp(sel.o.bx, top.bx, p), lerp(sel.o.bw, top.bw, p), lerp(sel.o.vx, top.vx, p), p >= 1); } },
        { t0: 120, t1: 380, f: function (p) { fade(L.grid, p); } }
      ];
      arts.forEach(function (it, i) {
        var t0 = 120 + i * 10;
        steps.push({ t0: t0, t1: t0 + 220, f: function (p) { fade(it.nodes, p); placeArticle(it, L.zero, p); } });
      });
      run(steps, Math.max(460, 120 + Math.max(0, arts.length - 1) * 10 + 220));
    }
    function exit() {
      finish();
      if (!mode) return;
      var v = view, sel = v.sel;
      mode = null; view = null;
      head.textContent = titleOrig;
      svg.setAttribute('aria-label', ariaOrig);
      chart.classList.remove('mc-drill');
      back.hidden = true;
      if (cardHint) cardHint.hidden = false;
      if (deep) { deep.hidden = true; deep.removeAttribute('aria-label'); deep.setAttribute('href', '#'); }
      hint.textContent = hintOrig;
      emit('mc:client-open', { id: id, client: null });

      var cur = { y: Number(sel.bar.getAttribute('y')), bx: Number(sel.bar.getAttribute('x')), bw: Number(sel.bar.getAttribute('width')), vx: Number(sel.val.getAttribute('x')) };
      sel.val.textContent = sel.o.vtext;
      if (sel.title) sel.title.textContent = sel.o.title;

      /* the overview's nodes return in their own order; the breakdown's nodes stay until they have faded */
      var others = rows.filter(function (r) { return r !== sel; });
      v.grid.forEach(detach);
      fade(gridOrig, 0);
      others.forEach(function (r) { fade(r.nodes, 0); });
      orig.forEach(function (n) { svg.appendChild(n); });
      run([
        { t0: 0, t1: 120, f: function (p) { v.arts.forEach(function (it) { fade(it.nodes, 1 - p, true); }); } },
        { t0: 0, t1: 380, f: function (p) {
          if (p >= 1) { sel.nodes.forEach(function (n, i) { unsnap(n, sel.o.attrs[i]); }); return; }
          placeClient(sel, lerp(cur.y, sel.o.y, p), lerp(cur.bx, sel.o.bx, p), lerp(cur.bw, sel.o.bw, p), lerp(cur.vx, sel.o.vx, p));
        } },
        { t0: 100, t1: 360, f: function (p) { fade(gridOrig, p); others.forEach(function (r) { fade(r.nodes, p); }); } }
      ], 380);
    }

    /* ---- pointer ---- */
    function rowAt(ev) {
      var m = svg.getScreenCTM && svg.getScreenCTM();
      if (!m) return null;
      var pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      pt = pt.matrixTransform(m.inverse());
      var i = Math.floor((pt.y - (CB.TOP - (CB.ROW - CB.BAR) / 2)) / CB.ROW);
      return (pt.x < 0 || pt.x > VB_W || i < 0) ? null : i;
    }
    function canOpen(r) { var c = r && data[r.name]; return !!(c && c.now != null && c.prev != null); }
    /* which row a click would act on: any client in the overview, the open client in its breakdown */
    function target(ev) {
      var i = rowAt(ev);
      if (i == null) return null;
      if (mode) return i === 0 ? 0 : null;
      return i < rows.length && canOpen(rows[i]) ? i : null;
    }
    var band = null;
    function hideBand() { if (band) detach(band); chart.classList.remove('mc-hit'); }
    svg.addEventListener('mousemove', function (ev) {
      var i = target(ev);
      if (i == null) { hideBand(); return; }
      chart.classList.add('mc-hit');
      if (!band) band = svgEl('rect', { x: '2', width: String(VB_W - 4), height: String(CB.ROW), rx: '5', fill: 'rgba(19,23,34,.045)', 'pointer-events': 'none' });
      band.setAttribute('y', fy(CB.TOP - (CB.ROW - CB.BAR) / 2 + i * CB.ROW));
      if (band.parentNode !== svg) svg.insertBefore(band, svg.firstChild);
    });
    svg.addEventListener('mouseleave', hideBand);
    chart.addEventListener('click', function (ev) {
      if (back.contains(ev.target)) { hideBand(); exit(); return; }
      if (dl && dl.contains(ev.target)) {
        hideBand();
        downloadPng(mode ? byName[mode].shown + ' ' + metric + ' by article' : (d.downloadName || d.title || 'chart'), head.textContent, svg, dl);
        return;
      }
      if (!svg.contains(ev.target)) return;
      if (mode && ev.target.closest && ev.target.closest('a')) return;   /* an article link opens the article */
      var i = target(ev);
      if (i == null) return;
      hideBand();
      if (mode) exit(); else enter(rows[i].name);
    });
    /* bring the chart into view when it is not */
    function reveal() {
      try { chart.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: stillMotion() ? 'instant' : 'smooth' }); }
      catch (err) { chart.scrollIntoView(false); }
    }
    /* open a client's breakdown from outside the chart; a second call for the same client closes it */
    function show(name) {
      if (!canOpen(byName[name])) return;
      if (mode === name) { exit(); return; }
      if (mode) exit();
      enter(name);
      reveal();
    }
    var inside = false;
    chart.addEventListener('mouseenter', function () { inside = true; });
    chart.addEventListener('mouseleave', function () { inside = false; });
    doc.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape' || !mode) return;
      var at = doc.activeElement;
      if (inside || chart.contains(at) || (at && at.closest && at.closest('.mc-spark-card.mc-click'))) exit();
    });
    return { enter: enter, exit: exit, show: show, open: function () { return mode; } };
  };

  /* ---------------------------------------------------------------- page-bar-chart
     One client's change, broken down by page: the total first, the largest movers, one remainder
     row. A switch picks the metric (impressions, clicks); every metric redraws the same pages data. */
  mounts['page-bar-chart'] = function (el, d) {
    var metrics = d.metrics && d.metrics.length ? d.metrics : [{ id: 'clicks', label: 'Clicks', unit: 'click' }];
    var client = d.client || {}, name = client.name || '', period = d.period || [];
    var cur = metrics[0], totalBar = d.totalBar === true, noun = d.noun || 'page', shown = null;
    metrics.forEach(function (m) { if (m.id === d.metric) cur = m; });
    el.innerHTML = '<div class="mc-card mc-cbc mc-pbc"><div class="mc-card-head mc-cbc-head"><h4></h4><div class="mc-cbc-actions">' +
      (metrics.length > 1 ? '<div class="mc-seg" role="group" aria-label="Metric">' + metrics.map(function (m) {
        return '<button type="button" data-m="' + esc(m.id) + '" aria-pressed="false">' + esc(m.label) + '</button>';
      }).join('') + '</div>' : '') +
      (d.download === false ? '' : '<button type="button" class="mc-btn mc-cbc-dl">Download chart PNG</button>') + '</div></div>' +
      '<div class="mc-legend"></div><svg width="100%" font-family="' + FONT + '" role="img"></svg></div>' +
      '<p class="mc-cap">' + (d.source ? esc(d.source) + (period.length ? ', ' : '. ') : '') +
      (period.length ? '<span class="mc-dt">' + esc(period[0]) + '</span>' + (period[1] ? ' vs <span class="mc-dt">' + esc(period[1]) + '</span>' : '') + '. ' : '') +
      (d.footnote ? esc(d.footnote) + ' ' : '') + esc(d.clickHint || 'Click a page to open it, or the Other row to list the rest.') + '</p>';
    var card = el.querySelector('.mc-pbc'), svg = card.querySelector('svg'), head = card.querySelector('h4');
    var legend = card.querySelector('.mc-legend'), seg = card.querySelector('.mc-seg'), dl = card.querySelector('.mc-cbc-dl');

    function draw() {
      var word = String(cur.label || cur.id).toLowerCase();
      var b = pageBreakdown(d.pages, cur.id, d.maxRows, d.totals && d.totals[cur.id]);
      var items = breakdownItems({
        shown: name, vtext: b.prev ? pctText((b.now - b.prev) / b.prev * 100) : '', metric: word,
        unit: cur.unit || word.replace(/s$/, ''), now: b.now, prev: b.prev, rows: b.rows, other: b.other, noun: noun, fromTo: false
      });
      shown = b;
      var title = String(d.title || '{client} ' + DOT + ' {metric} change by page').replace('{client}', name).replace('{metric}', word);
      var bottom = CB.TOP + CB.ROW * items.length;
      head.textContent = title;
      legend.innerHTML = '<span class="mc-k"><i style="background:' + UP + '"></i>' + esc(cur.up || cur.label + ' up') + '</span>' +
        '<span class="mc-k"><i style="background:' + DOWN + '"></i>' + esc(cur.down || cur.label + ' down') + '</span>';
      if (seg) [].forEach.call(seg.querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-m') === cur.id)); });
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      svg.setAttribute('viewBox', '0 0 ' + CB.W + ' ' + (bottom + 20));
      svg.setAttribute('aria-label', title);
      /* text must be attached to be measured */
      var labelW = 0;
      items.forEach(function (it, i) {
        breakdownNodes(it);
        if (i === 0 && client.logo) {
          it.img = svgEl('image', { href: client.logo, x: '10', width: '14', height: '14', preserveAspectRatio: 'xMidYMid meet' });
          svg.appendChild(it.img);
        }
        it.nodes.forEach(function (n) { if (n !== it.bar || i > 0 || totalBar) svg.appendChild(n); });
        fitText(it.labelNode, it.label, DR.LABEL_MAX);
        labelW = Math.max(labelW, textWidth(it.labelNode, 11.5, i === 0));
        it.lw = textWidth(it.val, 10.5, true);
      });
      /* The total is the sum of every page, so its bar would dwarf the pages: by default it is
         written out at the zero line and the pages share the scale among themselves. */
      var s = drillScale(items.map(function (it, i) { return i === 0 && !totalBar ? { v: 0, lw: it.lw } : it; }), labelW);
      s.ticks.slice().reverse().forEach(function (v) {
        var x = f1(s.zero + v * s.k);
        svg.insertBefore(svgEl('text', { x: x, y: String(bottom + 14), 'font-size': '10', fill: COLOR.ink3, 'text-anchor': 'middle' }, signed(v)), svg.firstChild);
        svg.insertBefore(svgEl('line', { x1: x, y1: '8', x2: x, y2: String(bottom), stroke: v === 0 ? COLOR.before : COLOR.hair }), svg.firstChild);
      });
      items.forEach(function (it, i) {
        var y = CB.TOP + i * CB.ROW, r = s.rows[i];
        if (it.img) it.img.setAttribute('y', String(y - 1));
        it.labelNode.setAttribute('y', String(y + 11));
        it.bar.setAttribute('y', String(y)); it.bar.setAttribute('x', f1(r.bx)); it.bar.setAttribute('width', f1(r.bw));
        it.val.setAttribute('y', String(y + 11)); it.val.setAttribute('x', f1(r.vx));
      });
      /* the remainder row opens the list of its pages */
      var last = items[items.length - 1];
      if (last.kind === 'rest' && b.others.length) {
        var hit = svgEl('rect', {
          'class': 'mc-pbc-other', x: '2', y: fy(CB.TOP - (CB.ROW - CB.BAR) / 2 + (items.length - 1) * CB.ROW), width: String(CB.W - 4), height: String(CB.ROW),
          rx: '5', fill: 'transparent', tabindex: '0', role: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'List: ' + last.label
        });
        hit.appendChild(svgEl('title', {}, 'Show these ' + num(b.others.length) + ' ' + noun + (b.others.length === 1 ? '' : 's')));
        svg.appendChild(hit);
      }
    }

    /* ---- the list behind the remainder row ---- */
    var dialog = null, listSort = null, listFilter = 'all';
    function cell(page, m) {
      var v = page[m.id] || [], now = Number(v[0]) || 0, delta = now - (Number(v[1]) || 0);
      return '<td class="mc-r"><span class="mc-num">' + num(now) + '</span><span class="mc-pct ' + (delta > 0 ? 'mc-up' : delta < 0 ? 'mc-down' : 'mc-flat') + '">' +
        (delta ? signed(delta) : '0') + '</span></td>';
    }
    function renderList() {
      var all = shown ? shown.others : [], rows = sortPages(all, listSort, listFilter);
      var n = function (f) { return sortPages(all, listSort, f).length; };
      var label = '';
      metrics.forEach(function (m) { if (m.id === listSort) label = String(m.label).toLowerCase(); });
      var tabs = [['all', 'All', all.length], ['up', 'Growing', n('up')], ['down', 'Decaying', n('down')]];
      dialog.innerHTML = '<div class="mc-dialog-head"><div class="mc-dialog-title"><h4 id="' + dialog.id + '-t">Other ' + num(all.length) + ' ' + esc(noun) + (all.length === 1 ? '' : 's') + '</h4>' +
        '<p>' + esc(name ? name + ' ' + DOT + ' ' : '') + 'largest change in ' + esc(label) + ' first</p></div>' +
        '<div class="mc-seg" role="group" aria-label="Filter">' + tabs.map(function (t) {
          return '<button type="button" data-f="' + t[0] + '" aria-pressed="' + (t[0] === listFilter) + '">' + t[1] + ' <b>' + t[2] + '</b></button>';
        }).join('') + '</div><button type="button" class="mc-dialog-x" aria-label="Close">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
        '<div class="mc-dialog-body"><table class="mc-table mc-pages"><thead><tr><th scope="col">' + esc(noun.charAt(0).toUpperCase() + noun.slice(1)) + '</th>' +
        metrics.map(function (m) {
          return '<th scope="col" class="mc-r"><button type="button" data-s="' + esc(m.id) + '" aria-pressed="' + (m.id === listSort) + '">' + esc(m.label) + '</button></th>';
        }).join('') + '</tr></thead><tbody>' +
        (rows.length ? rows.map(function (pg) {
          var text = esc(pg.label || pg.url);
          return '<tr><td class="mc-pg">' + (/^https?:\/\//.test(pg.url || '') ? '<a href="' + esc(pg.url) + '" target="_blank" rel="noopener" title="' + text + '">' + text + '</a>' : '<span title="' + text + '">' + text + '</span>') +
            '</td>' + metrics.map(function (m) { return cell(pg, m); }).join('') + '</tr>';
        }).join('') : '<tr><td colspan="' + (metrics.length + 1) + '" class="mc-empty">No ' + esc(noun) + 's here.</td></tr>') +
        '</tbody></table></div>';
    }
    function closeOthers() {
      if (!dialog) return;
      if (dialog.close && dialog.open) dialog.close(); else dialog.removeAttribute('open');
    }
    function openOthers() {
      if (!shown || !shown.others.length) return;
      if (!dialog) {
        dialog = doc.createElement('dialog');
        dialog.className = 'mc-dialog';
        dialog.id = uid('mc-dialog');
        dialog.setAttribute('aria-labelledby', dialog.id + '-t');
        el.appendChild(dialog);
        dialog.addEventListener('click', function (ev) {
          if (ev.target === dialog) { closeOthers(); return; }   /* the backdrop */
          var t = ev.target.closest ? ev.target.closest('button') : null;
          if (!t) return;
          if (t.classList.contains('mc-dialog-x')) closeOthers();
          else if (t.hasAttribute('data-f')) { listFilter = t.getAttribute('data-f'); renderList(); }
          else if (t.hasAttribute('data-s')) { listSort = t.getAttribute('data-s'); renderList(); }
        });
      }
      listSort = cur.id; listFilter = 'all';
      renderList();
      if (dialog.showModal) { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
    }
    function setMetric(id, quiet) {
      var next = null;
      metrics.forEach(function (m) { if (m.id === id) next = m; });
      if (!next || next === cur) return;
      cur = next; draw();
      if (!quiet) {
        try { el.dispatchEvent(new root.CustomEvent('mc:metric-change', { bubbles: true, detail: { metric: cur.id } })); } catch (err) { /* old browser: no event */ }
      }
    }
    card.addEventListener('click', function (ev) {
      var b = seg && ev.target.closest ? ev.target.closest('.mc-seg button') : null;
      if (b) { setMetric(b.getAttribute('data-m')); return; }
      if (dl && dl.contains(ev.target)) { downloadPng(head.textContent, head.textContent, svg, dl); return; }
      if (ev.target.closest && ev.target.closest('.mc-pbc-other')) openOthers();
    });
    svg.addEventListener('keydown', function (ev) {
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.closest && ev.target.closest('.mc-pbc-other')) { ev.preventDefault(); openOthers(); }
    });
    draw();
    /* label widths change once Geist has loaded */
    if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) doc.fonts.ready.then(draw);
    root.addEventListener('load', draw);
    return { draw: draw, setMetric: setMetric, metric: function () { return cur.id; }, openOthers: openOthers, closeOthers: closeOthers };
  };

  /* Fix a table's column widths at what they are with every row showing, so a tab that hides rows
     does not move the columns. rows: the rows tabs hide. Returns false while the table has no
     layout yet (a hidden section); call it again when the table's width changes. */
  function lockColumns(table, rows) {
    var ths = [].slice.call(table.querySelectorAll('thead th'));
    table.style.tableLayout = '';
    ths.forEach(function (th) { th.style.width = ''; });
    var hidden = rows.filter(function (tr) { return tr.hidden; });
    /* an open detail row or a "nothing here" row must not shape the columns either */
    var extra = [].filter.call(table.querySelectorAll('tbody tr'), function (tr) { return rows.indexOf(tr) < 0 && !tr.hidden; });
    hidden.forEach(function (tr) { tr.hidden = false; });
    extra.forEach(function (tr) { tr.hidden = true; });
    table.classList.add('mc-measuring');   /* every sort arrow takes its room, so sorting moves nothing */
    var widths = ths.map(function (th) { return th.getBoundingClientRect().width; });
    table.classList.remove('mc-measuring');
    hidden.forEach(function (tr) { tr.hidden = true; });
    extra.forEach(function (tr) { tr.hidden = false; });
    if (!widths.some(function (w) { return w > 0; })) return false;
    /* .mc-flex-first: the first column gets no width of its own, so it takes what the others leave */
    var flex = table.classList.contains('mc-flex-first');
    ths.forEach(function (th, i) { if (widths[i] > 0 && !(flex && i === 0)) th.style.width = widths[i] + 'px'; });
    table.style.tableLayout = 'fixed';
    return true;
  }
  /* Keep a table's columns locked: now, when its box changes width, and once the fonts are in. */
  function keepColumnsLocked(box, relock) {
    relock();
    if (root.ResizeObserver) new root.ResizeObserver(function () { relock(); }).observe(box);
    else root.addEventListener('resize', function () { relock(); });
    if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) doc.fonts.ready.then(function () { relock(true); });
    root.addEventListener('load', function () { relock(true); });
  }

  /* The box around a table: with a maximum height it scrolls inside and keeps its header in view. */
  function tableBox(max) {
    if (max == null || max === '' || max === false) return '<div class="mc-tw">';
    if (max === 'fill') return '<div class="mc-tw mc-scroll" tabindex="0">';   /* the height comes from the card (.mc-kw-fill) */
    return '<div class="mc-tw mc-scroll" tabindex="0" style="max-height:' + esc(/^\d+(\.\d+)?$/.test(String(max)) ? max + 'px' : max) + '">';
  }

  /* ---------------------------------------------------------------- trend-table */
  mounts['trend-table'] = function (el, d) {
    var cols = d.columns || {};
    function pct(v) {
      var t = String(v == null ? '' : v), cls = isDown(t) ? 'mc-down' : (/^[+\s]*0(\.0+)?%?$/.test(t) ? 'mc-flat' : 'mc-up');
      return '<span class="mc-pct ' + cls + '">' + esc(t) + '</span>';
    }
    el.innerHTML = '<div class="mc-card">' +
      (d.title ? '<div class="mc-card-head"><h4>' + esc(d.title) + '</h4></div>' : '') +
      (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
      tableBox(d.maxHeight) + '<table class="mc-table mc-trend"><thead><tr><th scope="col">' + esc(cols.client || 'Client') + '</th><th scope="col">' + esc(cols.bucket || 'Bucket') +
      '</th><th scope="col" class="mc-r">' + esc(cols.wow || 'WoW') + '</th><th scope="col" class="mc-r">' + esc(cols.trend || '8-wk') +
      '</th><th scope="col" class="mc-spark-c">' + esc(cols.spark || '8-wk trend') + '</th></tr></thead><tbody>' +
      (d.rows || []).map(function (r) {
        var name = r.name || r.client, b = r.bucket || {};
        var label = d.seriesLabel ? name + ' ' + d.seriesLabel : '';
        return '<tr><td><span class="mc-tt-name">' + logoImg(r.logo) + (r.href ? '<a href="' + esc(r.href) + '">' + esc(name) + '</a>' : esc(name)) + '</span></td>' +
          '<td>' + (b.label ? pillHtml(b.label + (r.wow ? ' ' + DOT + ' ' + r.wow : ''), b.tone, b.title) : '') + '</td>' +
          '<td class="mc-r">' + pct(r.wow) + '</td><td class="mc-r">' + pct(r.trend) + '</td>' +
          '<td class="mc-spark-c">' + trendSpark(r.series, label) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
  };

  /* ---------------------------------------------------------------- article-table
     One row per article: clicks this week, the change on last week, the 8-week average with its
     trend line, then impressions, CTR and average position. Clicks, change and average come from
     the weekly series; a click on a column header sorts by it. Tabs in the card's head show all
     articles, those whose clicks rose on last week, or those whose clicks fell. */
  function articleRows(d) {
    return (d.rows || []).map(function (r) {
      var s = (r.series || []).map(function (v) { return Number(v) || 0; }), n = s.length;
      var clicks = n ? s[n - 1] : Number(r.clicks) || 0, prev = n > 1 ? s[n - 2] : null;
      var avg = n ? s.reduce(function (t, v) { return t + v; }, 0) / n : clicks;
      var wow = prev == null ? null : prev > 0 ? (clicks - prev) / prev * 100 : (clicks > 0 ? Infinity : 0);
      var impressions = r.impressions != null ? Number(r.impressions) : null;
      var ctr = r.ctr != null ? Number(r.ctr) : (impressions > 0 ? clicks / impressions * 100 : null);
      var position = r.position != null ? Number(r.position) : null;
      return {
        url: r.url || '', label: r.label || r.url || '', tag: r.tag && r.tag.label ? r.tag : null, series: s, clicks: clicks, wow: wow, avg: avg,
        impressions: impressions, ctr: ctr, position: position,
        wowText: wow == null ? '–' : wow === Infinity ? 'New' : pctText(wow),
        avgText: avg >= 100 ? num(avg) : (Math.round(avg * 10) / 10).toFixed(1),
        ctrText: ctr == null ? '–' : ctr.toFixed(ctr < 10 ? 2 : 1) + '%',
        positionText: position == null ? '–' : position.toFixed(1)
      };
    });
  }
  /* A row's week-over-week change as a coloured figure (pure). Takes a row of articleRows. */
  function articleWow(r) {
    var cls = r.wow == null || r.wow === 0 ? 'mc-flat' : r.wow > 0 ? 'mc-up' : 'mc-down';
    return '<span class="mc-pct ' + cls + '">' + esc(r.wowText) + '</span>';
  }
  /* Sorted copy (pure). Position reads best-first when ascending; everything else largest-first. */
  function sortArticles(rows, key, asc) {
    var val = function (r) { var v = r[key]; return v == null ? (asc ? Infinity : -Infinity) : v; };
    return rows.slice().sort(function (a, b) {
      var x = val(a), y = val(b);
      return (x === y ? 0 : (x < y ? -1 : 1) * (asc ? 1 : -1)) || b.clicks - a.clicks || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
    });
  }
  /* The rows a tab shows (pure): up = clicks rose on last week (a first click, "New", counts),
     down = clicks fell. An article with no change, or no week to compare with, is in neither.
     tag: only the rows that carry a tag with this label. */
  function filterArticles(rows, key, tag) {
    var list = tag == null ? rows : rows.filter(function (r) { return r.tag && r.tag.label === tag; });
    if (key === 'up') return list.filter(function (r) { return r.wow != null && r.wow > 0; });
    if (key === 'down') return list.filter(function (r) { return r.wow != null && r.wow < 0; });
    return list;
  }
  mounts['article-table'] = function (el, d) {
    var cols = d.columns || {}, rows = articleRows(d), labels = d.labels || {};
    var tabsOn = d.tabs !== false, filter = 'all', tagOnly = null, tagNone = '';
    var TABS = [['all', labels.all || 'All'], ['up', labels.up || 'Up'], ['down', labels.down || 'Down']];
    /* trend: false leaves out the average and the trend line; a tag on any row adds its column */
    var trendOn = d.trend !== false, tagOn = rows.some(function (r) { return r.tag; });
    var COLS = [
      ['clicks', cols.clicks || 'Clicks'], ['wow', cols.wow || 'WoW'], ['avg', cols.avg || '8-wk avg'], ['spark', cols.spark || '8-wk trend'],
      ['impressions', cols.impressions || 'Impr.'], ['ctr', cols.ctr || 'CTR'], ['position', cols.position || 'Avg pos.']
    ].filter(function (c) { return trendOn || (c[0] !== 'avg' && c[0] !== 'spark'); });
    var sortKey = d.sort === false ? null : (typeof d.sort === 'string' ? d.sort : 'clicks'), asc = sortKey === 'position';
    function render() {
      var all = sortKey ? sortArticles(rows, sortKey, asc) : rows, shown = filterArticles(all, filter, tagOnly);
      var tabs = tabsOn ? '<div class="mc-seg" role="group" aria-label="' + esc(labels.show || 'Show') + '">' + TABS.map(function (t) {
        return '<button type="button" data-f="' + t[0] + '" aria-pressed="' + (t[0] === filter) + '">' + esc(t[1]) + ' <b>' + filterArticles(rows, t[0], tagOnly).length + '</b></button>';
      }).join('') + '</div>' : '';
      el.innerHTML = '<div class="mc-card">' +
        (d.title || tabs ? '<div class="mc-card-head' + (tabs ? ' mc-art-head' : '') + '"><h4>' + esc(d.title || '') + '</h4>' + tabs + '</div>' : '') +
        (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
        tableBox(d.maxHeight) + '<table class="mc-table mc-trend mc-articles"><thead><tr><th scope="col">' + esc(cols.article || 'Article') + '</th>' +
        (tagOn ? '<th scope="col">' + esc(cols.tag || 'Type') + '</th>' : '') +
        COLS.map(function (c) {
          if (c[0] === 'spark') return '<th scope="col" class="mc-spark-c">' + esc(c[1]) + '</th>';
          var on = c[0] === sortKey;
          return '<th scope="col" class="mc-r"' + (on ? ' aria-sort="' + (asc ? 'ascending' : 'descending') + '"' : '') + '><button type="button" data-sort="' + c[0] + '">' +
            esc(c[1]) + '<span class="mc-sort-i" aria-hidden="true">' + (on && asc ? '↑' : '↓') + '</span></button></th>';
        }).join('') + '</tr></thead><tbody>' +
        all.map(function (r) {
          var name = esc(r.label), label = d.seriesLabel ? r.label + ' ' + d.seriesLabel : '';
          return '<tr data-row' + (shown.indexOf(r) < 0 ? ' hidden' : '') + '><td class="mc-art">' + (/^https?:\/\//.test(r.url) ? '<a href="' + esc(r.url) + '" target="_blank" rel="noopener" title="' + name + '">' + name + '</a>' : '<span title="' + name + '">' + name + '</span>') + '</td>' +
            (tagOn ? '<td class="mc-art-tag">' + (r.tag ? pillHtml(r.tag.label, r.tag.tone, r.tag.title) : '') + '</td>' : '') +
            '<td class="mc-r mc-art-n">' + num(r.clicks) + '</td><td class="mc-r">' + articleWow(r) + '</td>' +
            (trendOn ? '<td class="mc-r">' + esc(r.avgText) + '</td>' +
              '<td class="mc-spark-c">' + trendSpark(r.series, label) + '</td>' : '') +
            '<td class="mc-r">' + (r.impressions == null ? '–' : num(r.impressions)) + '</td><td class="mc-r">' + esc(r.ctrText) + '</td><td class="mc-r">' + esc(r.positionText) + '</td></tr>';
        }).join('') + (shown.length ? '' : '<tr><td class="mc-empty" colspan="' + (COLS.length + 1 + (tagOn ? 1 : 0)) + '">' + esc(tagNone || labels.none || 'No articles here this week.') + '</td></tr>') +
        '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
      lock();
    }
    /* every tab and every sort order shows the same columns: widths come from the full table */
    function lock() {
      var table = el.querySelector('table');
      if (table) lockColumns(table, [].slice.call(table.querySelectorAll('tbody tr[data-row]')));
    }
    function setFilter(key) {
      if (!TABS.some(function (t) { return t[0] === key; })) return;
      filter = key;
      render();
    }
    el.addEventListener('click', function (ev) {
      var tab = ev.target.closest ? ev.target.closest('button[data-f]') : null;
      if (tab) {
        setFilter(tab.getAttribute('data-f'));
        var same = el.querySelector('button[data-f="' + filter + '"]');
        if (same) same.focus();
        return;
      }
      var b = ev.target.closest ? ev.target.closest('button[data-sort]') : null;
      if (!b) return;
      var key = b.getAttribute('data-sort');
      if (key === sortKey) asc = !asc; else { sortKey = key; asc = key === 'position'; }
      render();
      var again = el.querySelector('button[data-sort="' + key + '"]');
      if (again) again.focus();
    });
    render();
    var lockedAt = -1;
    keepColumnsLocked(el, function (force) {
      var w = el.clientWidth;
      if (!w || (!force && w === lockedAt)) return;
      lockedAt = w; lock();
    });
    return {
      sort: function (key, ascending) { sortKey = key; asc = ascending == null ? key === 'position' : !!ascending; render(); },
      filter: setFilter,
      /* only the rows with this tag (null: all of them); emptyText: what to say when no row carries it */
      tag: function (label, emptyText) { tagOnly = label == null || label === '' ? null : String(label); tagNone = emptyText || ''; render(); }
    };
  };

  /* ---------------------------------------------------------------- task-table
     Tasks in groups: a tick box, the task, a few columns, and a side panel with the whole
     description. flat: true lists every task in one table, with its group as a colour-coded
     chip in a column of its own (labels.group names the column; a group's color sets the chip's,
     else the group is coloured as a team). Otherwise each group is a card with its own table. A tick is the viewer's own: it is kept in this browser (localStorage) and
     announced as "mc:task-toggle" ({id, done}); it does not change the report for anyone else. */
  var TASK_ICON = {
    done: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="#12793a"/><path d="M6.2 10.3l2.5 2.5 5.1-5.4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    open: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3.2 2.6" stroke-linecap="round"/></svg>',
    go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  };
  /* A task description as HTML (pure): blank lines part paragraphs, "# " starts a heading,
     "- " a bullet, and links are made clickable. Everything else is shown as written. */
  function richText(text) {
    var link = function (t) {
      return esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>'; });
    };
    var out = '', para = [], list = [];
    var flush = function () {
      if (para.length) { out += '<p>' + para.join('<br>') + '</p>'; para = []; }
      if (list.length) { out += '<ul class="mc-pts">' + list.map(function (i) { return '<li>' + i + '</li>'; }).join('') + '</ul>'; list = []; }
    };
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) { flush(); return; }
      if (/^#+\s+/.test(line)) { flush(); out += '<p class="mc-rt-h">' + link(line.replace(/^#+\s+/, '')) + '</p>'; return; }
      if (/^[-*]\s+/.test(line)) { if (para.length) flush(); list.push(link(line.replace(/^[-*]\s+/, ''))); return; }
      if (list.length) flush();
      para.push(link(line));
    });
    flush();
    return out;
  }
  /* Done and open counts, overall and per group (pure). done: {task id: true/false} overrides the data. */
  function taskSummary(groups, done) {
    var all = { total: 0, done: 0 }, per = [];
    (groups || []).forEach(function (g, gi) {
      var c = { total: 0, done: 0 };
      (g.tasks || []).forEach(function (t, ti) {
        var id = String(t.id != null ? t.id : gi + '-' + ti), d = done && has(done, id) ? !!done[id] : !!t.done;
        c.total += 1; all.total += 1;
        if (d) { c.done += 1; all.done += 1; }
      });
      c.state = c.total && c.done === c.total ? 'done' : c.done ? 'started' : 'open';
      per.push(c);
    });
    return { total: all.total, done: all.done, open: all.total - all.done, groups: per };
  }
  /* How many of the three impact bars are filled (pure): a word or a number from 1 to 3. */
  function impactLevel(v) {
    if (typeof v === 'number') return Math.max(0, Math.min(3, Math.round(v)));
    var w = String(v == null ? '' : v).trim().toLowerCase();
    if (!w) return 0;
    if (/^(very |extremely )?high$|^critical$|^major$/.test(w)) return 3;
    if (/^medium$|^mid$|^moderate$|^normal$/.test(w)) return 2;
    return /^(very |extremely )?low$|^minor$/.test(w) ? 1 : 0;
  }
  /* The impact mark (pure): three bars, as many filled as the level, and its word. label names it in the tooltip. */
  function impactHtml(v, label) {
    var n = impactLevel(v), word = typeof v === 'number' ? ['', 'Low', 'Medium', 'High'][n] : String(v);
    return '<span class="mc-impact" title="' + esc((label || 'Impact') + ': ' + word) + '"><span class="mc-impact-bars" aria-hidden="true">' +
      [1, 2, 3].map(function (i) { return '<i' + (i <= n ? ' class="mc-on"' : '') + '></i>'; }).join('') + '</span><span>' + esc(word) + '</span></span>';
  }
  var TEAM_COLORS = { strategy: 'ctr', engineering: 'clicks', content: 'impr', client: 'pos' };
  /* A team's colour (pure): the report's own map, then the four standard teams, then the palette
     in order of first appearance. seen: the names met so far. */
  function teamColor(name, teams, seen) {
    var k = String(name == null ? '' : name).trim().toLowerCase(), own = null;
    for (var t in (teams || {})) { if (has(teams, t) && t.toLowerCase() === k) own = teams[t]; }
    if (own) return own;
    var std = k.replace(/\s+team$/, '');   /* "Content Team" is Content */
    if (has(TEAM_COLORS, std)) return TEAM_COLORS[std];
    if (seen.indexOf(k) < 0) seen.push(k);
    return SHARE_COLORS[seen.indexOf(k) % SHARE_COLORS.length];
  }
  /* A person's avatar when there is no picture (pure): up to two initials, and a colour that
     stays the same for the same name. */
  function personInitials(name) {
    var words = String(name == null ? '' : name).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    return (words[0].charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase();
  }
  var PERSON_COLORS = ['clicks', 'impr', 'visits', 'pos', 'ctr', 'demos', 'tip'];
  function personColor(name) {
    var k = String(name == null ? '' : name).trim().toLowerCase(), h = 0;
    for (var i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 9973;
    return PERSON_COLORS[h % PERSON_COLORS.length];
  }
  /* A task's group as a chip (pure): the group's own colour, else its colour as a team. */
  function taskTypeChip(g, teams, seen) {
    var title = g && g.title != null ? g.title : '';
    return '<span class="mc-task-type" style="--mc-c:' + esc(cssColor(g && g.color ? g.color : teamColor(title, teams, seen))) + '"><i></i>' + esc(title) + '</span>';
  }
  mounts['task-table'] = function (el, d) {
    /* groups: [{ title, tasks }]; or a plain list as d.tasks, which shows no Type column */
    var cols = d.columns || [], groups = d.groups || (d.tasks ? [{ tasks: d.tasks }] : []), labels = d.labels || {}, teamsSeen = [];
    var typed = d.groupColumn !== false && groups.some(function (g) { return g.title != null && g.title !== ''; });
    function groupChip(g) { return taskTypeChip(g, d.teams, teamsSeen); }
    /* One cell: a team (colour bar and name), an impact (three bars and a word) or plain text. */
    function cellHtml(col, t) {
      var v = t[col.key], type = col.type || (col.key === 'team' ? 'team' : col.key === 'impact' ? 'impact' : /^(owner|assignee|person)$/.test(col.key) ? 'person' : 'text');
      if (v == null || v === '') return '<span class="mc-task-none">\u2013</span>';
      if (type === 'person') {
        var pic = d.avatars && has(d.avatars, v) ? d.avatars[v] : '', c = cssColor(personColor(v));
        return '<span class="mc-person">' + (pic
          ? '<img class="mc-avatar" src="' + esc(pic) + '" alt="" width="20" height="20">'
          : '<span class="mc-avatar" aria-hidden="true" style="background:color-mix(in srgb,' + esc(c) + ' 16%,var(--mc-bg));color:' + esc(c) + '">' + esc(personInitials(v)) + '</span>') +
          '<span>' + esc(v) + '</span></span>';
      }
      if (type === 'team') return '<span class="mc-team"><i style="background:' + esc(cssColor(teamColor(v, d.teams, teamsSeen))) + '"></i><span>' + esc(v) + '</span></span>';
      if (type === 'impact') return impactHtml(v, col.label);
      return esc(v);
    }
    var L = function (k, fallback) { return labels[k] || fallback; };
    var key = 'mc-tasks:' + (root.location ? root.location.pathname : '') + ':' + (d.storageKey || el.id || 'tasks');
    var state = {};
    if (d.remember !== false) {
      try { state = JSON.parse(root.localStorage.getItem(key) || '{}') || {}; } catch (err) { state = {}; }
    }
    /* add: true lets a reader add tasks of their own: a title and a line of detail, which they can tick and remove.
       They are kept in this browser; with shared: true on the host (its _shared/tasks route), for everyone who can
       open the report. onHost turns true once the host has answered. A task added in a goal's side panel
       (goal-list with taskTable) is one of these, with that goal's id as its goal. */
    var canAdd = d.add === true, adding = false, own = [];
    var ownKey = 'mc-tasks-own:' + (root.location ? root.location.pathname : '') + ':' + (d.storageKey || el.id || 'tasks');
    if (canAdd) {
      try { own = JSON.parse(root.localStorage.getItem(ownKey) || '[]'); } catch (err) { own = []; }
      if (!Array.isArray(own)) own = [];
    }
    function saveOwn() {
      try { root.localStorage.setItem(ownKey, JSON.stringify(own)); } catch (err) { /* private mode: kept until the page reloads */ }
    }
    var sharedUrl = canAdd && d.shared === true && root.fetch ? (d.sharedUrl || '_shared/tasks') : null, onHost = false, failed = false;
    function whereNote() {
      return failed ? L('saveFailed', 'Could not save. Try again.')
        : onHost ? L('sharedNote', 'Saved for everyone who can open this report.') : L('local', 'Saved in this browser only.');
    }
    /* One change to the reader's tasks: { op: 'add', title, note, goal } | { op: 'done', id, done } | { op: 'remove', id }.
       after(ok) runs once it is kept, on the host or in this browser. */
    function change(c, after) {
      if (!onHost) {
        if (c.op === 'add') own.push({ id: 'own-' + Date.now().toString(36), title: c.title, note: c.note, done: false, goal: c.goal });
        else if (c.op === 'done') own.forEach(function (o) { if (o.id === c.id) o.done = c.done; });
        else if (c.op === 'remove') own = own.filter(function (o) { return o.id !== c.id; });
        saveOwn(); failed = false; after(true);
        return;
      }
      root.fetch(sharedUrl, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) })
        .then(function (r) { if (!r.ok) throw new Error('not saved'); return r.json(); })
        .then(function (j) { if (Array.isArray(j.tasks)) own = j.tasks; failed = false; after(true); })
        .catch(function () { failed = true; after(false); });
    }
    /* the reader's tasks changed (one added or removed, or the host's list came in): a goal-list redraws */
    function changed() {
      try { el.dispatchEvent(new root.CustomEvent('mc:tasks-change', { bubbles: true, detail: { id: el.id || '' } })); } catch (err) { /* old browser: no event */ }
    }
    /* "Add a task": the button, or the form once it is open. Under the table, and under a goal's tasks in its side panel. */
    function addHtml(open) {
      return open
        ? '<form class="mc-goal-form"><input type="text" name="title" maxlength="120" required placeholder="' + esc(L('addTitle', 'Task')) + '" aria-label="' + esc(L('addTitle', 'Task')) + '">' +
          '<input type="text" name="note" maxlength="300" placeholder="' + esc(L('addNote', 'Details (optional)')) + '" aria-label="' + esc(L('addNote', 'Details (optional)')) + '">' +
          '<div class="mc-goal-form-foot"><button type="submit" class="mc-btn">' + esc(L('addSave', 'Add')) + '</button><button type="button" class="mc-btn mc-goal-cancel">' + esc(L('cancel', 'Cancel')) + '</button>' +
          '<span class="mc-goal-local">' + esc(whereNote()) + '</span></div></form>'
        : '<button type="button" class="mc-goal-add-btn">' + GOAL_PLUS + '<span>' + esc(L('add', 'Add a task')) + '</span></button>';
    }
    var tasks = [], byId = {}, OWN_GROUP = { title: '' };
    /* every task as a row: the report's, then the reader's own */
    function index() {
      tasks = []; byId = {};
      groups.forEach(function (g, gi) {
        (g.tasks || []).forEach(function (t, ti) {
          var row = { id: String(t.id != null ? t.id : gi + '-' + ti), t: t, g: g, gi: gi };
          tasks.push(row); byId[row.id] = row;
        });
      });
      own.forEach(function (o) {
        var row = { id: String(o.id), t: { id: o.id, title: o.title, description: o.note || '', done: !!o.done }, g: OWN_GROUP, gi: -1, own: true };
        tasks.push(row); byId[row.id] = row;
      });
    }
    index();
    function isDone(row) { return row.own ? !!row.t.done : has(state, row.id) ? !!state[row.id] : !!row.t.done; }
    /* the counts, the reader's own tasks included */
    function summary() {
      return taskSummary(own.length ? groups.concat([{ tasks: own.map(function (o) { return { id: o.id, done: !!o.done }; }) }]) : groups, state);
    }
    function save() {
      if (d.remember === false) return;
      try { root.localStorage.setItem(key, JSON.stringify(state)); } catch (err) { /* private mode: the tick lasts until the page reloads */ }
    }
    /* opens on the open tasks; show: 'done' or 'all' starts on another tab */
    var filter = d.show === 'done' || d.show === 'all' ? d.show : 'open', drawer = null, openId = null;
    /* tabs: false leaves the Open / Done / All tabs and the head out and shows every task: for a card that brings its own tabs */
    if (d.tabs === false) filter = 'all';
    var wrap = doc.createElement('div');
    wrap.className = 'mc-tasks-wrap' + (d.tabs === false ? ' mc-tasks-bare' : '');
    el.innerHTML = '';
    el.appendChild(wrap);

    function check(row, done) {
      return '<button type="button" class="mc-check" role="checkbox" aria-checked="' + done + '" data-check="' + esc(row.id) + '" aria-label="' +
        esc((done ? L('done', 'Done') : L('open', 'Open')) + ': ' + row.t.title) + '">' + (done ? TASK_ICON.done : TASK_ICON.open) + '</button>';
    }
    /* One card, like the other tables: the title and the Open / Done / All tabs in its head, the
       hint under it, then one table with every task. A tab hides the rows it leaves out. */
    function render() {
      index();
      var sum = summary();
      var tabs = [['open', L('open', 'Open'), sum.open], ['done', L('done', 'Done'), sum.done], ['all', L('all', 'All'), sum.total]];
      var shown = 0;
      var rows = tasks.map(function (r) {
        var done = isDone(r), on = filter === 'all' || (filter === 'done') === done;
        if (on) shown += 1;
        return '<tr data-task="' + esc(r.id) + '"' + (done ? ' class="mc-task-done"' : '') + (on ? '' : ' hidden') + '><td class="mc-task-main"><span>' + check(r, done) +
          '<button type="button" class="mc-task-title" aria-haspopup="dialog">' + esc(r.t.title) + '</button></span></td>' +
          (typed ? '<td>' + (r.own ? '<span class="mc-task-none">\u2013</span>' : groupChip(r.g)) + '</td>' : '') +
          cols.map(function (col) { return '<td>' + cellHtml(col, r.t) + '</td>'; }).join('') +
          '<td class="mc-task-go">' + TASK_ICON.go + '</td></tr>';
      }).join('');
      wrap.innerHTML = '<div class="mc-card mc-task-card"><div class="mc-card-head mc-art-head"><h4>' + esc(d.title || '') + '</h4>' +
        '<div class="mc-seg" role="group" aria-label="' + esc(L('show', 'Show')) + '">' + tabs.map(function (t) {
          return '<button type="button" data-f="' + t[0] + '" aria-pressed="' + (t[0] === filter) + '">' + esc(t[1]) + ' <b>' + t[2] + '</b></button>';
        }).join('') + '</div></div>' +
        (d.sub || d.hint ? '<p class="mc-card-hint">' + esc(d.sub || d.hint) + '</p>' : '') +
        tableBox(d.maxHeight) + '<table class="mc-table mc-tasks"><thead><tr><th scope="col">' + esc(L('task', 'Task')) + '</th>' +
        (typed ? '<th scope="col">' + esc(L('group', 'Type')) + '</th>' : '') +
        cols.map(function (col) { return '<th scope="col">' + esc(col.label || col.key) + '</th>'; }).join('') +
        '<th scope="col" class="mc-task-go"><span class="mc-sr">Details</span></th></tr></thead><tbody>' + rows +
        (shown ? '' : '<tr><td class="mc-task-empty" colspan="' + (cols.length + (typed ? 3 : 2)) + '">' +
          esc(filter === 'done' ? L('noneDone', 'Nothing is done yet.') : filter === 'open' ? L('noneOpen', 'Everything is done.') : L('none', 'No tasks.')) + '</td></tr>') +
        '</tbody></table></div>' +
        (canAdd ? '<div class="mc-task-add">' + addHtml(adding) + '</div>' : '') +
        '</div>';
      lock();
      if (adding) { var first = wrap.querySelector('.mc-task-add input'); if (first) first.focus(); }
    }
    /* every tab shows the same columns: widths come from the full table */
    function lock() {
      var table = wrap.querySelector('table');
      /* wrap: false: a task stays on one line and its title fades out at the end of its column, which takes the room the others leave */
      if (table && d.wrap === false) { table.classList.add('mc-flex-first'); table.classList.add('mc-task-oneline'); }
      if (table) lockColumns(table, [].slice.call(table.querySelectorAll('tbody tr[data-task]')));
    }
    function renderDrawer() {
      var r = byId[openId];
      if (!drawer || !r) return;
      var done = isDone(r), t = r.t;
      var meta = [[L('status', 'Status'), pillHtml(done ? L('done', 'Done') : L('open', 'Open'), done ? 'ok' : 'neutral')]]
        .concat(typed && !r.own ? [[L('group', 'Type'), groupChip(r.g)]] : [])
        .concat(cols.filter(function (col) { return t[col.key] != null && t[col.key] !== ''; }).map(function (col) { return [col.label || col.key, cellHtml(col, t)]; }));
      drawer.innerHTML = '<div class="mc-drawer-head"><h4 class="mc-drawer-title" id="' + drawer.id + '-t">' + esc(t.title) + '</h4>' +
        '<button type="button" class="mc-dialog-x" aria-label="Close">' + TASK_ICON.close + '</button></div>' +
        '<div class="mc-drawer-body">' +
        '<dl class="mc-task-meta">' + meta.map(function (m) { return '<div><dt>' + esc(m[0]) + '</dt><dd>' + m[1] + '</dd></div>'; }).join('') + '</dl>' +
        '<button type="button" class="mc-btn mc-task-toggle" data-check="' + esc(r.id) + '">' + (done ? TASK_ICON.open : TASK_ICON.done) +
        '<span>' + esc(done ? L('markOpen', 'Mark as open') : L('markDone', 'Mark as done')) + '</span></button>' +
        (t.description ? '<div class="mc-rt">' + richText(t.description) + '</div>' : '<p class="mc-task-nodesc">' + esc(L('noDescription', 'No description.')) + '</p>') +
        (r.own ? '<div class="mc-goal-own"><button type="button" class="mc-btn mc-task-remove">' + esc(L('remove', 'Remove task')) + '</button></div>' +
          '<p class="mc-upd-note">' + esc(L('addedBy', 'Added by a reader.') + ' ' + whereNote()) + '</p>' : '') +
        ((t.links || []).length ? '<div class="mc-task-links">' + t.links.map(function (l) {
          return '<a class="mc-btn" href="' + esc(l.href) + '" target="_blank" rel="noopener">' + esc(l.label || l.href) + ' \u2197</a>';
        }).join('') + '</div>' : '') + '</div>';
    }
    function closeTask() {
      if (!drawer) return;
      if (drawer.close && drawer.open) drawer.close(); else drawer.removeAttribute('open');
    }
    function openTask(id) {
      if (!byId[id]) return;
      if (!drawer) {
        drawer = doc.createElement('dialog');
        drawer.className = 'mc-drawer';
        drawer.id = uid('mc-drawer');
        drawer.setAttribute('aria-labelledby', drawer.id + '-t');
        el.appendChild(drawer);
        drawer.addEventListener('click', function (ev) {
          if (ev.target === drawer) { closeTask(); return; }   /* the backdrop */
          var b = ev.target.closest ? ev.target.closest('button') : null;
          if (!b) return;
          if (b.classList.contains('mc-dialog-x')) closeTask();
          else if (b.hasAttribute('data-check')) toggle(b.getAttribute('data-check'));
          else if (b.classList.contains('mc-task-remove') && byId[openId] && byId[openId].own) {
            change({ op: 'remove', id: openId }, function (ok) {
              if (ok) { closeTask(); openId = null; render(); changed(); } else renderDrawer();
            });
          }
        });
      }
      openId = String(id);
      renderDrawer();
      if (drawer.showModal) { if (!drawer.open) drawer.showModal(); } else drawer.setAttribute('open', '');
    }
    function toggle(id, to) {
      var r = byId[id];
      if (!r) return;
      var next = to == null ? !isDone(r) : !!to;
      var focused = doc.activeElement && doc.activeElement.getAttribute ? doc.activeElement.getAttribute('data-check') : null;
      function shown(ok) {
        render();
        if (drawer && (drawer.open || drawer.hasAttribute('open'))) renderDrawer();
        if (focused) {
          var again = (drawer && drawer.open ? drawer : wrap).querySelector('[data-check="' + focused.replace(/["\\]/g, '\\$&') + '"]');
          if (again) again.focus();
        }
        if (ok === false) return;   /* the host did not keep it: nothing changed */
        try { el.dispatchEvent(new root.CustomEvent('mc:task-toggle', { bubbles: true, detail: { id: r.id, done: next } })); } catch (err) { /* old browser: no event */ }
      }
      if (r.own) { change({ op: 'done', id: r.id, done: next }, shown); return; }   /* a reader's own task: kept with the task */
      if (next === !!r.t.done) delete state[r.id]; else state[r.id] = next;
      save();
      shown();
    }
    wrap.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target : null;
      if (!t) return;
      var f = t.closest('.mc-seg button');
      if (f) {
        filter = f.getAttribute('data-f'); render();
        var same = wrap.querySelector('.mc-seg button[data-f="' + filter + '"]');
        if (same) same.focus();
        return;
      }
      var c = t.closest('[data-check]');
      if (c) { toggle(c.getAttribute('data-check')); return; }
      if (t.closest('.mc-task-add .mc-goal-add-btn')) { adding = true; render(); return; }
      if (t.closest('.mc-task-add .mc-goal-cancel')) { adding = false; render(); return; }
      var row = t.closest('tr[data-task]');
      if (row) openTask(row.getAttribute('data-task'));
    });
    /* goal: the id of the goal it pays toward, when it is added in that goal's side panel */
    function addTask(title, note, after, goal) {
      var name = String(title || '').trim();
      if (!canAdd || !name) return;
      var c = { op: 'add', title: name.slice(0, 120), note: String(note || '').trim().slice(0, 300) };
      if (goal != null && goal !== '') c.goal = String(goal).slice(0, 80);
      change(c, function (ok) {
        if (c.goal == null) adding = !ok;   /* the form under the table; a goal's panel keeps its own */
        if (ok && filter === 'done') filter = 'open';   /* show the new task */
        render();
        if (after) after(ok);
        if (ok) changed();
      });
    }
    wrap.addEventListener('submit', function (ev) {
      ev.preventDefault();
      addTask(ev.target.title.value, ev.target.note.value);
    });
    if (sharedUrl) {
      /* the host's list replaces the browser's. A host without the route, or one that takes no writes for this
         report (it has no password), leaves the table as it is: the reader's tasks stay in this browser. */
      root.fetch(sharedUrl, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error('no shared tasks here'); return r.json(); })
        .then(function (j) {
          if (!Array.isArray(j.tasks) || j.writable === false) return;
          own = j.tasks; onHost = true; render();
          if (drawer && (drawer.open || drawer.hasAttribute('open'))) renderDrawer();
          changed();
        })
        .catch(function () { /* stays in this browser */ });
    }
    render();
    var lockedAt = -1;
    keepColumnsLocked(wrap, function (force) {
      var w = wrap.clientWidth;
      if (!w || (!force && w === lockedAt)) return;
      lockedAt = w; lock();
    });
    return {
      toggle: toggle, open: openTask, close: closeTask,
      done: function (id) { return byId[id] ? isDone(byId[id]) : null; },
      summary: summary,
      add: addTask, canAdd: canAdd, addForm: addHtml,
      /* the reader's tasks that pay toward one goal */
      forGoal: function (goal) {
        return own.filter(function (o) { return o.goal != null && String(o.goal) === String(goal); })
          .map(function (o) { return { id: o.id, title: o.title, done: !!o.done }; });
      },
      reset: function () { state = {}; save(); render(); }
    };
  };

  /* ---------------------------------------------------------------- page performance (shared)
     The end of a side panel: how one page has done. A clicks sparkline with a dashed mark where
     an update went live, a few KPI tiles, and page 1 for the page's keyword. It is made of the
     library's own pieces: the sparkline, the KPI row's tiles, the chart legend's note mark and the
     keyword table's page 1 list. update-list items and goal-list goals take it as `perf`:
     { title, range, labels, clicks, marks: [{ at, label }], markLabel, note,
       stats: [KPI items], statsNote, serp: { title, note, results: [{ pos, title, url, slug, us }] } }
     Favicons come from the component's own `icons`: { host: data URI }. */
  /* The clicks sparkline with its marks (pure). A mark's `at` is an index into clicks; one outside it is left out. */
  function perfSpark(clicks, marks, label) {
    var o = { w: 420, h: 76, pad: 6, r: 3 };
    var svg = sparkline(clicks, { w: o.w, h: o.h, pad: o.pad, r: o.r, color: 'clicks', label: label || '' });
    if (!svg) return '';
    var pts = sparkPoints(clicks, o), tip = colorOf('tip', '#c27400');
    var lines = (marks || []).filter(function (m) { return m && m.at >= 0 && m.at < pts.length; }).map(function (m) {
      var p = pts[m.at];
      return '<g class="mc-perf-mark"><title>' + esc(m.label || '') + '</title>' +
        '<line x1="' + p[0] + '" x2="' + p[0] + '" y1="2" y2="' + (o.h - 2) + '" stroke="' + tip + '" stroke-width="1.4" stroke-dasharray="3 3"/>' +
        '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.2" fill="#fff" stroke="' + tip + '" stroke-width="1.6"/></g>';
    }).join('');
    return svg.replace('</svg>', lines + '</svg>');
  }
  /* The parts of a page's performance (HTML, each '' when there is nothing to show): the clicks chart, the note under it,
     the KPI tiles, their note, and page 1. perfHtml stacks them for a side panel; the update list's dialog places them itself. */
  function perfParts(perf, icons) {
    if (!perf) return null;
    var clicks = perf.clicks || [], labels = perf.labels || [], stats = perf.stats || [], serp = perf.serp;
    var marks = (perf.marks || []).filter(function (m) { return m && m.at >= 0 && m.at < clicks.length; });
    var head = function (text, side) { return '<p class="mc-rt-h">' + esc(text) + (side ? '<span class="mc-goal-count">' + esc(side) + '</span>' : '') + '</p>'; };
    var av = function (host) {
      return icons && has(icons, host) ? '<span class="mc-av" style="background-image:url(' + esc(icons[host]) + ')"></span>'
        : '<span class="mc-av mc-txt">' + esc((host || '?').charAt(0).toUpperCase()) + '</span>';
    };
    return {
      chart: clicks.length > 1 ? '<div class="mc-perf-chart">' + head(perf.title || 'Clicks', perf.range) +
          '<div class="mc-perf-spark">' + perfSpark(clicks, marks, perf.title || 'Clicks') + '</div>' +
          '<div class="mc-perf-axis"><span>' + esc(labels[0] || '') + '</span>' +
          (marks.length ? '<span class="mc-legend"><span class="mc-k"><i class="mc-note"></i>' + esc((perf.markLabel || 'Update published') + ': ' +
            marks.map(function (m) { return m.label; }).join(', ')) + '</span></span>' : '') +
          '<span>' + esc(labels[labels.length - 1] || '') + '</span></div></div>' : '',
      note: perf.note ? '<p class="mc-upd-note">' + esc(perf.note) + '</p>' : '',
      kpis: stats.length ? '<div class="mc-card mc-kpis mc-perf-kpis" style="--mc-n:' + Math.min(stats.length, 4) + '">' + stats.map(function (it) {
          var v = kpiView(it);
          return '<div class="mc-kpi"><span class="mc-kpi-label">' + esc(v.label) + '</span><span class="mc-kpi-value">' + esc(v.value) + '</span>' +
            (v.change || v.note ? '<span class="mc-kpi-sub">' + (v.change ? '<span class="mc-pct mc-' + v.tone + '">' + esc(v.change) + '</span>' : '') +
              (v.note ? '<span>' + esc(v.note) + '</span>' : '') + '</span>' : '') + '</div>';
      }).join('') + '</div>' : '',
      statsNote: stats.length && perf.statsNote ? '<p class="mc-upd-note">' + esc(perf.statsNote) + '</p>' : '',
      serp: serp && (serp.results || []).length ? '<div class="mc-perf-serp">' + head(serp.title || 'Page 1', serp.note) + '<ol class="mc-p1-list">' + serp.results.map(function (x, n) {
          var slug = String(x.slug || ''), url = /^https?:\/\//.test(x.url || '') ? x.url : '#';
          return '<li' + (x.us ? ' class="mc-us"' : '') + '><span class="mc-ps">' + (x.pos != null ? esc(x.pos) : n + 1) + '</span>' + av(slug.split('/')[0]) +
            '<span class="mc-tt"><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>' +
            '<span class="mc-slug" title="' + esc(slug) + '">' + esc(slug) + '</span></span></li>';
      }).join('') + '</ol></div>' : ''
    };
  }
  function perfHtml(perf, icons) {
    var part = perfParts(perf, icons);
    return part ? '<div class="mc-rt mc-perf">' + part.chart + part.note + part.kpis + part.statsNote + part.serp + '</div>' : '';
  }

  /* ---------------------------------------------------------------- update-list
     A narrow log of finished changes, for a side column: a line per day, then one line per change:
     the chip of its kind, then the page's title, which fades out where it runs out of room. A row
     opens a side panel with what changed and how the page has done since. The button in the head
     opens the whole list in a wide dialog (expand: false leaves it out): one line per change with
     its title and its first two kinds (a title too long for the line fades out), the page's numbers, and
     the day it was made, under column heads that stay in view. A row there opens in place: it
     moves to the top of the list, the other rows move away, and its detail (what the side panel
     shows) opens under it, with the other rows going on below; the arrow before the title, the row
     itself or Esc brings the list back as it was. The numbers are those of an article-table row and an item takes them under the
     same names: `series` gives clicks, week over week and the trend sparkline; `impressions`,
     `ctr` and `position` give their columns. They are worked out and drawn by the article
     table's own functions (articleRows, articleWow, trendSpark), and `columns` renames a head as
     it does there (seriesLabel names the sparkline for screen readers). A group with no data on
     any item is left out. A row there opens the same side panel. */
  var UPDATE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
  var UPDATE_KINDS = {
    rewrite: { label: 'Rewrite', color: 'impr' }, copy: { label: 'Copy edit', color: 'impr' },
    links: { label: 'Internal links', color: 'clicks' }, external: { label: 'External links', color: 'ctr' },
    images: { label: 'Images', color: 'tip' }, meta: { label: 'Title & meta', color: 'pos' },
    headings: { label: 'Headings', color: 'demos' }, format: { label: 'Formatting', color: 'ink-3' }
  };
  /* Items grouped by day, in the order given (pure): [{ day, items }]. */
  function updateDays(items) {
    var out = [];
    (items || []).forEach(function (it) {
      var last = out[out.length - 1];
      if (!last || last.day !== it.day) { last = { day: it.day, items: [] }; out.push(last); }
      last.items.push(it);
    });
    return out;
  }
  /* The chips of one change (pure): its first `max` kinds, then how many more there are.
     own: the report's { key: { label, color } }, which comes before the built-in kinds. */
  function updateChips(kinds, max, own) {
    var list = kinds || [], seen = [];
    var def = function (k) { return (own && has(own, k) ? own[k] : null) || (has(UPDATE_KINDS, k) ? UPDATE_KINDS[k] : null) || {}; };
    var name = function (k) { return def(k).label || k; };
    return list.slice(0, max).map(function (k) { return taskTypeChip({ title: name(k), color: def(k).color }, null, seen); }).join('') +
      (list.length > max ? '<span class="mc-upd-more" title="' + esc(list.slice(max).map(name).join(', ')) + '">+' + (list.length - max) + '</span>' : '');
  }
  mounts['update-list'] = function (el, d) {
    var items = d.items || [], labels = d.labels || {}, drawer = null, dialog = null;
    var L = function (k, fallback) { return labels[k] || fallback; };
    var count = function (n) { return n + ' ' + (n === 1 ? L('change', 'change') : L('changes', 'changes')); };
    var canExpand = d.expand !== false && items.length > 0;
    var ids = items.map(function (it, i) { return String(it.id != null ? it.id : i); });
    var max = d.maxKinds == null ? 1 : Number(d.maxKinds);
    var body = updateDays(items).map(function (g) {
      return '<div class="mc-upd-day"><span>' + esc(g.day) + '</span><span>' + g.items.length + ' ' + esc(g.items.length === 1 ? L('change', 'change') : L('changes', 'changes')) + '</span></div>' +
        '<ul class="mc-upd-list">' + g.items.map(function (it) {
          return '<li><button type="button" class="mc-upd-row" data-u="' + esc(ids[items.indexOf(it)]) + '" aria-haspopup="dialog">' +
            ((it.kinds || []).length ? '<span class="mc-upd-kinds">' + updateChips(it.kinds, max, d.kinds) + '</span>' : '') +
            '<span class="mc-upd-title" title="' + esc(it.title) + '">' + esc(it.title) + '</span>' +
            '<span class="mc-upd-go">' + TASK_ICON.go + '</span></button></li>';
        }).join('') + '</ul>';
    }).join('');
    var mh = d.maxHeight;
    el.innerHTML = '<div class="mc-card mc-updates"><div class="mc-card-head"><h4>' + esc(d.title || '') + '</h4>' +
      '<span class="mc-upd-tools">' + (d.total === false ? '' : '<span class="mc-upd-total">' + items.length + '</span>') +
      (canExpand ? '<button type="button" class="mc-upd-expand" aria-haspopup="dialog" aria-label="' + esc(L('expand', 'Show all changes')) + '" title="' + esc(L('expand', 'Show all changes')) + '">' + UPDATE_ICON + '</button>' : '') +
      '</span></div>' +
      (d.sub || d.hint ? '<p class="mc-card-hint">' + esc(d.sub || d.hint) + '</p>' : '') +
      (mh == null || mh === '' || mh === false ? '<div class="mc-upd-box mc-scroll" tabindex="0">'
        : '<div class="mc-upd-box mc-scroll" tabindex="0" style="max-height:' + esc(/^\d+(\.\d+)?$/.test(String(mh)) ? mh + 'px' : mh) + '">') +
      (items.length ? body : '<p class="mc-upd-none">' + esc(L('none', 'No changes in this period.')) + '</p>') + '</div></div>';

    function close() {
      if (!drawer) return;
      if (drawer.close && drawer.open) drawer.close(); else drawer.removeAttribute('open');
    }
    /* A change's detail in parts (HTML): when and what kind, what changed, how it went since, how the page has done
       (whole, and in its own parts), and the link to it. The side panel stacks them; the dialog sets them in two columns. */
    function detail(it) {
      var meta = [[L('when', 'When'), esc(it.day + (it.time ? ', ' + it.time : ''))]];
      if ((it.kinds || []).length) meta.push([L('kinds', 'Changed'), '<span class="mc-upd-kinds">' + updateChips(it.kinds, it.kinds.length, d.kinds) + '</span>']);
      var pts = function (list) { return '<ul class="mc-pts">' + list.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>'; };
      var res = it.results || [];
      return {
        meta: '<dl class="mc-task-meta">' + meta.map(function (m) { return '<div><dt>' + esc(m[0]) + '</dt><dd>' + m[1] + '</dd></div>'; }).join('') + '</dl>',
        changes: (it.changes || []).length ? '<div class="mc-rt"><p class="mc-rt-h">' + esc(L('what', 'What changed')) + '</p>' + pts(it.changes) +
          ((it.examples || []).length ? '<p class="mc-rt-h">' + esc(L('examples', 'Examples')) + '</p>' + pts(it.examples) : '') + '</div>' : '',
        since: '<div class="mc-rt"><p class="mc-rt-h">' + esc(L('since', 'Since the change')) + '</p>' +
          (res.length ? '<dl class="mc-task-meta mc-upd-res">' + res.map(function (r) {
            return '<div><dt>' + esc(r.label) + '</dt><dd>' + esc(r.before) + ' → <b>' + esc(r.after) + '</b></dd></div>';
          }).join('') + '</dl>' + (it.resultsNote ? '<p class="mc-upd-note">' + esc(it.resultsNote) + '</p>' : '')
            : '<p class="mc-upd-note">' + esc(it.resultsNote || L('tooEarly', 'Too early to compare.')) + '</p>') + '</div>',
        perf: perfHtml(it.perf, d.icons),
        parts: perfParts(it.perf, d.icons) || {},
        link: /^https?:\/\//.test(it.url || '') ? '<div class="mc-task-links"><a class="mc-btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">' + esc(L('openPage', 'Open the page')) + ' ↗</a></div>' : ''
      };
    }
    function open(id) {
      var it = items[ids.indexOf(String(id))];
      if (!it) return;
      if (!drawer) {
        drawer = doc.createElement('dialog');
        drawer.className = 'mc-drawer';
        drawer.id = uid('mc-drawer');
        drawer.setAttribute('aria-labelledby', drawer.id + '-t');
        el.appendChild(drawer);
        drawer.addEventListener('click', function (ev) {
          if (ev.target === drawer || (ev.target.closest && ev.target.closest('.mc-dialog-x'))) close();   /* the backdrop or the cross */
        });
      }
      var part = detail(it);
      drawer.innerHTML = '<div class="mc-drawer-head"><h4 class="mc-drawer-title" id="' + drawer.id + '-t">' + esc(it.title) + '</h4>' +
        '<button type="button" class="mc-dialog-x" aria-label="Close">' + TASK_ICON.close + '</button></div>' +
        '<div class="mc-drawer-body">' + part.meta + part.changes + part.since + part.perf + part.link + '</div>';
      if (drawer.showModal) { if (!drawer.open) drawer.showModal(); } else drawer.setAttribute('open', '');
    }
    /* The whole list, wide. One row per change: the title in full and its kinds, the page's numbers, then when. */
    var cols = d.columns || {};
    var hasTrend = items.some(function (it) { return (it.series || []).length > 1; });
    var hasStats = items.some(function (it) { return it.impressions != null || it.ctr != null || it.position != null; });
    var stats = articleRows({ rows: items.map(function (it) {
      return { url: it.url, label: it.title, series: it.series, impressions: it.impressions, ctr: it.ctr, position: it.position };
    }) });
    /* [key, head, width in px]: the article table's columns, in its order */
    var FULL = (hasTrend ? [['clicks', cols.clicks || 'Clicks', 46], ['wow', cols.wow || 'WoW', 64], ['spark', cols.spark || '8-wk trend', 108]] : [])
      .concat(hasStats ? [['impressions', cols.impressions || 'Impr.', 56], ['ctr', cols.ctr || 'CTR', 54], ['position', cols.position || 'Avg pos.', 58]] : []);
    function fullCell(key, it, r) {
      var on = (it.series || []).length > 1;
      if (key === 'spark') return '<span class="mc-upd-trend">' + (on ? trendSpark(r.series, d.seriesLabel ? it.title + ' ' + d.seriesLabel : '') : '') + '</span>';
      var text = key === 'clicks' ? (on ? num(r.clicks) : '–') : key === 'wow' ? (on ? articleWow(r) : '–')
        : key === 'impressions' ? (r.impressions == null ? '–' : num(r.impressions)) : key === 'ctr' ? (it.ctr == null && !on ? '–' : esc(r.ctrText)) : esc(r.positionText);   /* no CTR given and no clicks to work it out from: none shown */
      return '<span class="mc-upd-num' + (key === 'clicks' ? ' mc-upd-n' : '') + '">' + text + '</span>';
    }
    function fullRows() {
      return items.map(function (it, i) {
        return '<li><button type="button" class="mc-upd-row" data-u="' + esc(ids[i]) + '" aria-expanded="false">' +
          '<span class="mc-upd-main"><span class="mc-upd-title" title="' + esc(it.title) + '">' + esc(it.title) + '</span>' +
          ((it.kinds || []).length ? '<span class="mc-upd-kinds">' + updateChips(it.kinds, 2, d.kinds) + '</span>' : '') + '</span>' +   /* two kinds, then how many more: the title keeps the room */
          FULL.map(function (c) { return fullCell(c[0], it, stats[i]); }).join('') +
          '<span class="mc-upd-when">' + esc(it.day || '') + '</span></button></li>';   /* the day; the side panel has the time */
      }).join('');
    }
    /* A change opened inside the dialog. The dialog keeps its size and its title its place.
       Opening: the row travels to the top of the list (the lead) and its detail opens under it, part by part from the
       top, the gaps between the parts shrinking. The other rows stay: they move down to make room, the lowest first and
       each a touch after the one under it, and go on under the detail, so another change is one click away. An arrow comes in before the title,
       pushing it aside (a transition in the stylesheet), to bring the list back as it was.
       Closing is shorter and all at once: the detail fades upward and every row travels back to its place.
       `shown` is the open row's <li>; `order`, the rows as the list has them; `scrolled`, how far it was scrolled. */
    var shown = null, order = [], scrolled = 0, EASE = 'cubic-bezier(.2,.8,.2,1)';
    var STEPS = [0, 45, 80, 110, 135, 155], WAVE = [0, 14, 26, 36, 44, 50, 54, 57, 59, 60];
    function moves(node) { return typeof node.animate === 'function'; }
    function calm() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    /* An interrupted run ends at once: what is in flight stops and the still copies go. */
    function stopMotion() {
      if (dialog.getAnimations) dialog.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); });
      Array.prototype.forEach.call(dialog.querySelectorAll('.mc-upd-ghost'), function (g) { g.parentNode.removeChild(g); });
    }
    /* A still copy of what is leaving, laid over the list where it stood. It fades, then goes. */
    function ghost(nodes, scroller, frames, ms) {
      var view = scroller.getBoundingClientRect(), g = doc.createElement('div');
      g.className = 'mc-upd-ghost';
      g.setAttribute('aria-hidden', 'true');
      nodes.forEach(function (n) {
        var r = n.getBoundingClientRect(), c = n.cloneNode(true);
        c.removeAttribute('id');
        c.style.cssText = 'position:absolute;left:' + (r.left - view.left) + 'px;top:' + (r.top - view.top) + 'px;width:' + r.width + 'px;margin:0';
        g.appendChild(c);
      });
      return function () {   /* call once the list has its new layout and scroll position */
        g.style.top = scroller.scrollTop + 'px';
        g.style.height = scroller.clientHeight + 'px';
        scroller.appendChild(g);
        var gone = function () { if (g.parentNode) g.parentNode.removeChild(g); };
        g.animate(frames, { duration: ms, easing: 'ease-out', fill: 'forwards' }).onfinish = gone;
        root.setTimeout(gone, ms + 250);   /* a page that is not being drawn never finishes an animation */
      };
    }
    /* Where every row stands, and whether it is in view: taken before the list changes, to move each from there. */
    function stand(scroller) {
      var view = scroller.getBoundingClientRect();
      return order.map(function (o) {
        var r = o.getBoundingClientRect();
        return { node: o, top: r.top, seen: r.bottom > view.top && r.top < view.bottom };
      });
    }
    function travel(row, from) {   /* the row, from where it stood to where it stands now; a longer way takes a little longer */
      var dy = from - row.getBoundingClientRect().top, ms = Math.round(Math.min(280, 170 + Math.abs(dy) * 0.3));
      if (dy) row.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: ms, easing: EASE });
      return dy ? ms : 0;
    }
    function detailBox() { return dialog.querySelector('.mc-upd-list > .mc-upd-detail'); }
    /* The list with a change open: its row first, its detail under it, every other row after them in its order. */
    function setOpen(row, it) {
      var list = row.parentNode, box = doc.createElement('li'), part = detail(it);
      box.className = 'mc-upd-detail';
      box.innerHTML = '<div class="mc-upd-detail-a">' + part.meta + part.changes + (part.parts.kpis || '') + '</div>' +
        '<div class="mc-upd-detail-b mc-rt mc-perf">' + (part.parts.chart || '') + (part.parts.serp || '') +
        '<div class="mc-upd-since">' + part.since + part.link + '</div></div>';
      list.insertBefore(row, list.firstChild);
      list.insertBefore(box, row.nextSibling);
      shown = row;
      row.classList.add('mc-upd-on');
      row.firstChild.setAttribute('aria-expanded', 'true');
      dialog.classList.add('mc-upd-open');
      var back = dialog.querySelector('.mc-upd-back');
      back.tabIndex = 0;
      back.setAttribute('aria-hidden', 'false');
      return box;
    }
    /* And back: the detail goes and the row returns to its place among the others. */
    function setClosed() {
      var row = shown, list = row.parentNode, box = detailBox();
      if (box) list.removeChild(box);
      list.insertBefore(row, order[order.indexOf(row) + 1] || null);
      shown = null;
      row.classList.remove('mc-upd-on');
      row.firstChild.setAttribute('aria-expanded', 'false');
      dialog.classList.remove('mc-upd-open');
      var back = dialog.querySelector('.mc-upd-back');
      back.tabIndex = -1;
      back.setAttribute('aria-hidden', 'true');
    }
    function showDetail(id) {
      var at = ids.indexOf(String(id)), it = items[at], row = order[at];
      if (!dialog || !it || !row) return;
      if (shown === row) { hideDetail(); return; }
      var scroller = dialog.querySelector('.mc-upd-full');
      stopMotion();
      var live = moves(row) && !calm(), was = live ? stand(scroller) : [], view = scroller.getBoundingClientRect();
      /* another change was open: its detail fades as this one opens, and the list's own scroll position is kept for the way back */
      var leave = live && shown ? ghost([detailBox()], scroller, [{ opacity: 1 }, { opacity: 0 }], 110) : null;
      if (shown) setClosed(); else scrolled = scroller.scrollTop;
      var box = setOpen(row, it);
      /* a detail longer than the room there is scrolls inside itself, so the next two rows always show under it */
      var room = scroller.clientHeight - dialog.querySelector('.mc-upd-full-head').offsetHeight - 3 * (row.offsetHeight + 2) - 24;
      if (room > 240) box.style.maxHeight = room + 'px';
      scroller.scrollTop = 0;
      if (!moves(row)) return;
      if (!live) { box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' }); return; }   /* no movement asked for: the detail fades in, whole */
      if (leave) leave();
      var lead = 0, k = 0;
      was.slice().reverse().forEach(function (w) {   /* from the lowest row up: the lowest goes first, so no row runs into the one under it */
        if (w.node === row) { lead = travel(row, w.top); return; }
        var r = w.node.getBoundingClientRect(), dy = w.top - r.top;
        if (w.seen && dy) {   /* a row that was in view moves down from where it stood, a touch after the one under it */
          w.node.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }],
            { duration: 260, delay: WAVE[Math.min(k++, WAVE.length - 1)], easing: EASE, fill: 'backwards' });
        } else if (r.bottom > view.top && r.top < view.bottom) {   /* one that comes into view under the detail fades in */
          w.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 120, easing: 'ease-out', fill: 'backwards' });
        }
      });
      var base = Math.round(lead * 0.2);   /* the detail starts while the row is still on its way, into the room the others are leaving */
      /* the two columns come down side by side, part by part; the first parts travel the furthest */
      [box.querySelector('.mc-upd-detail-a'), box.querySelector('.mc-upd-detail-b')].forEach(function (col) {
        Array.prototype.filter.call(col ? col.children : [], function (node) { return node.offsetParent !== null; }).forEach(function (node, n) {
          node.animate([{ opacity: 0, transform: 'translateY(-' + (n < 2 ? 10 : 6) + 'px)' }, { opacity: 1, transform: 'none' }],
            { duration: 220, delay: base + STEPS[Math.min(n, STEPS.length - 1)], easing: EASE, fill: 'backwards' });
        });
      });
    }
    function hideDetail(quick) {
      if (!dialog || !shown) return;
      var row = shown, scroller = dialog.querySelector('.mc-upd-full');
      stopMotion();
      var live = !quick && moves(row) && !calm(), was = live ? stand(scroller) : [];
      var leave = live ? ghost([detailBox()], scroller, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], 110) : null;
      setClosed();
      scroller.scrollTop = scrolled;
      if (!live) return;
      leave();
      var view = scroller.getBoundingClientRect();
      was.forEach(function (w) {   /* every row goes back at once: the one that was open, and the others with it */
        if (w.node === row) { travel(row, w.top); return; }
        var r = w.node.getBoundingClientRect(), dy = w.top - r.top, seen = r.bottom > view.top && r.top < view.bottom;
        if (seen && w.seen && dy) w.node.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 240, easing: EASE });
        else if (seen && !w.seen) w.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, delay: 90, easing: 'ease-out', fill: 'backwards' });
      });
      if (row.firstChild.focus) row.firstChild.focus({ preventScroll: true });
    }
    function collapse() {
      if (!dialog) return;
      hideDetail(true);
      if (dialog.close && dialog.open) dialog.close(); else dialog.removeAttribute('open');
    }
    function expand() {
      if (!canExpand) return;
      if (!dialog) {
        dialog = doc.createElement('dialog');
        dialog.className = 'mc-dialog mc-upd-dialog' + (FULL.length ? ' mc-upd-wide' : '');
        if (FULL.length) dialog.style.setProperty('--mc-upd-cols', 'minmax(0,1fr) ' + FULL.map(function (c) { return c[2] + 'px'; }).join(' ') + ' 4.5rem');
        dialog.id = uid('mc-dialog');
        dialog.setAttribute('aria-labelledby', dialog.id + '-t');
        el.appendChild(dialog);
        /* The title heads the dialog, on a line with the cross; the columns' heads start under it and stay in view. */
        dialog.innerHTML = '<div class="mc-upd-full-top"><button type="button" class="mc-upd-back" tabindex="-1" aria-hidden="true" aria-label="' + esc(L('back', 'All changes')) + '" title="' + esc(L('back', 'All changes')) + '">' + TASK_ICON.go + '</button>' +
          '<h4 id="' + dialog.id + '-t">' + esc(d.title || L('expand', 'Show all changes')) + '</h4>' +
          '<button type="button" class="mc-dialog-x" aria-label="Close">' + TASK_ICON.close + '</button></div>' +
          '<div class="mc-upd-full"><div class="mc-upd-full-head"><div class="mc-upd-full-col">' + esc(cols.page || 'Page') + '</div>' +
          FULL.map(function (c) { return '<div class="mc-upd-full-col mc-upd-x' + (c[0] === 'spark' ? '' : ' mc-upd-xr') + '">' + esc(c[1]) + '</div>'; }).join('') +
          '<div class="mc-upd-full-col">' + esc(cols.updated || 'Updated') + '</div></div>' +
          '<ul class="mc-upd-list">' + fullRows() + '</ul></div>';
        order = Array.prototype.slice.call(dialog.querySelectorAll('.mc-upd-list > li'));
        dialog.addEventListener('cancel', function (ev) {   /* Esc leaves an opened change first, then the dialog */
          if (shown) { ev.preventDefault(); hideDetail(); }
        });
        dialog.addEventListener('click', function (ev) {
          if (ev.target.closest && ev.target.closest('.mc-upd-back')) { hideDetail(); return; }
          /* The dialog has padding of its own, so a click on the dialog itself is the backdrop only when it lands outside its box. */
          var box = dialog.getBoundingClientRect();
          var out = ev.target === dialog && (ev.clientX < box.left || ev.clientX > box.right || ev.clientY < box.top || ev.clientY > box.bottom);
          if (out || (ev.target.closest && ev.target.closest('.mc-dialog-x'))) collapse();   /* the backdrop or the cross */
        });
      }
      if (dialog.showModal) { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
      /* It keeps the size it opened with, so a change opened in it does not resize it (its max-height still holds). */
      var tall = dialog.getBoundingClientRect ? dialog.getBoundingClientRect().height : 0;
      if (tall > 0 && !dialog.style.height) dialog.style.height = Math.ceil(tall) + 'px';
    }
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.mc-upd-row') : null;
      if (b) {
        if (dialog && dialog.contains(b)) showDetail(b.getAttribute('data-u')); else open(b.getAttribute('data-u'));
        return;
      }
      if (ev.target.closest && ev.target.closest('.mc-upd-expand')) expand();
    });
    return { open: open, close: close, expand: expand, collapse: collapse };
  };

  /* ---------------------------------------------------------------- goal-list
     A narrow card of goals with their progress, for a side column: an overall bar in the head, then
     a row per goal with a ring that fills as the goal gets closer. A row opens a side panel with
     the goal's detail and the tasks that pay toward it. Progress comes from value and target
     (start: where it began, which also covers goals where lower is better), else from the share
     of its tasks that are done. taskTable: the id of a task-table on the page that holds the same
     tasks; a tick made there counts here, and a task clicked here opens there. A task's note is a
     line under its title in the side panel. When that table has add: true, a goal with an id has
     "Add a task" under its tasks: the new task is one of the table's reader tasks, kept with this
     goal's id, and counts toward the goal. impact (High, Medium, Low or 1 to 3) on a goal adds an
     Impact column with the task table's mark, and a line in the side panel. rows: "detail" draws
     each goal as a taller item (tag, context, title, summary, progress chip). add: true lets the
     reader add goals of their own. With shared: true they are kept on the report host
     (_shared/goals beside the report), so everyone who can open the report sees them; without
     it, or on a host that has no such route, they stay in this browser only (localStorage). */
  var GOAL_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  /* One goal's progress (pure): { pct 0..1, label, reached, done, total }. isDone(task) overrides task.done. */
  function goalProgress(g, isDone) {
    var tasks = g.tasks || [], done = 0, pct, label;
    tasks.forEach(function (t) { if (isDone ? isDone(t) : !!t.done) done += 1; });
    if (g.progress != null) {
      pct = Number(g.progress); label = Math.round(pct * 100) + '%';
    } else if (g.value != null && g.target != null) {
      var v = Number(g.value), tg = Number(g.target), s = g.start != null ? Number(g.start) : 0;
      pct = tg === s ? (v === tg ? 1 : 0) : (v - s) / (tg - s);
      label = g.value + ' of ' + g.target + (g.unit ? ' ' + g.unit : '');
    } else {
      pct = tasks.length ? done / tasks.length : 0;
      label = done + ' of ' + tasks.length + (tasks.length === 1 ? ' task done' : ' tasks done');
    }
    pct = !(pct > 0) ? 0 : pct > 1 ? 1 : pct;
    return { pct: pct, label: g.label || label, reached: g.reached != null ? !!g.reached : pct >= 1, done: done, total: tasks.length };
  }
  /* A goal with the reader's tasks for it after its own (pure); the goal itself when there are none. */
  function goalWithTasks(g, extra) {
    if (!extra || !extra.length) return g;
    var o = {}, k;
    for (k in g) if (has(g, k)) o[k] = g[k];
    o.tasks = (g.tasks || []).concat(extra);
    return o;
  }
  /* The property rows of a goal's side panel after Status and Progress (pure): one property, one value each.
     The goal's own facts when it has them; else its metric as "Now"; else its numbers, or its tasks. */
  function goalFacts(g, p) {
    if (g.facts && g.facts.length) {
      return g.facts.filter(function (f) { return f && f.label && f.value != null && f.value !== ''; })
        .map(function (f) { return { label: String(f.label), value: String(f.value) }; });
    }
    if (g.own) return [];
    if (g.metric) return [{ label: 'Now', value: String(g.metric) }];
    var unit = g.unit ? ' ' + g.unit : '';
    if (g.progress == null && g.value != null && g.target != null) {
      return [{ label: 'Now', value: g.value + unit }, { label: 'Target', value: g.target + unit }];
    }
    return p && p.total ? [{ label: 'Tasks', value: p.done + ' of ' + p.total + ' done' }] : [];
  }
  /* The ring in front of a goal: a tick once it is reached, else an arc as long as its progress. */
  function goalRing(p) {
    if (p.reached) return TASK_ICON.done;
    var c = 2 * Math.PI * 8;
    return '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="var(--mc-line)" stroke-width="2.4"/>' +
      (p.pct > 0 ? '<circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="' +
        (c * p.pct).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 10 10)"/>' : '') + '</svg>';
  }
  mounts['goal-list'] = function (el, d) {
    var given = d.goals || [], labels = d.labels || {}, drawer = null, openId = null, adding = false, addingTask = false;
    var L = function (k, fallback) { return labels[k] || fallback; };
    var canAdd = d.add === true;
    var storeKey = 'mc-goals:' + (root.location ? root.location.pathname : '') + ':' + (d.storageKey || el.id || 'goals');
    var own = [];
    if (canAdd) {
      try { own = JSON.parse(root.localStorage.getItem(storeKey) || '[]'); } catch (err) { own = []; }
      if (!Array.isArray(own)) own = [];
    }
    function saveOwn() {
      try { root.localStorage.setItem(storeKey, JSON.stringify(own)); } catch (err) { /* private mode: kept until the page reloads */ }
    }
    /* shared: the reader's goals live on the host. onHost turns true once the host has answered. */
    var sharedUrl = canAdd && d.shared === true && root.fetch ? (d.sharedUrl || '_shared/goals') : null, onHost = false, failed = false;
    /* sharedKey: what the host calls the list in its answer when that is not "goals" (monthly-priorities: "priorities") */
    function listOf(j) { if (j && d.sharedKey && Array.isArray(j[d.sharedKey])) j.goals = j[d.sharedKey]; return j; }
    function whereNote() {
      return failed ? L('saveFailed', 'Could not save. Try again.')
        : onHost ? L('sharedNote', 'Saved for everyone who can open this report.') : L('local', 'Saved in this browser only.');
    }
    /* One change to the reader's goals: { op: 'add', title, note } | { op: 'reach', id, reached } | { op: 'remove', id }.
       after(ok) runs once it is kept, on the host or in this browser. */
    function change(c, after) {
      if (!onHost) {
        if (c.op === 'add') own.push({ id: 'own-' + Date.now().toString(36), title: c.title, note: c.note, reached: false });
        else if (c.op === 'reach') own.forEach(function (o) { if (o.id === c.id) o.reached = c.reached; });
        else if (c.op === 'remove') own = own.filter(function (o) { return o.id !== c.id; });
        saveOwn(); failed = false; after(true);
        return;
      }
      root.fetch(sharedUrl, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) })
        .then(function (r) { if (!r.ok) throw new Error('not saved'); return r.json(); })
        .then(listOf)
        .then(function (j) { if (Array.isArray(j.goals)) own = j.goals; failed = false; after(true); })
        .catch(function () { failed = true; after(false); });
    }
    /* A reader's own goal: reached or not, with their note in place of the progress words. */
    function ownGoal(o) { return { id: o.id, title: o.title, label: o.note || L('yours', 'Added by you'), progress: o.reached ? 1 : 0, own: true }; }
    var goals = [], ids = [];
    function table() { return d.taskTable && has(instances, d.taskTable) ? instances[d.taskTable] : null; }
    /* A reader can add tasks to a goal when the linked task table takes reader tasks and the goal has an id to keep them by. */
    function canTask(g) { var tb = table(); return !!(g.id != null && tb && tb.canAdd && tb.add && tb.forGoal && tb.addForm); }
    function load() {
      var tb = table();
      goals = given.concat(own.map(ownGoal)).map(function (g) {
        return goalWithTasks(g, g.id != null && tb && tb.forGoal ? tb.forGoal(g.id) : null);
      });
      ids = goals.map(function (g, i) { return String(g.id != null ? g.id : i); });
    }
    load();
    function isDone(t) {
      var tb = table(), v = tb && tb.done && t.id != null ? tb.done(String(t.id)) : null;
      return v == null ? !!t.done : v;
    }
    function bar(pct) { return '<span class="mc-goal-bar"><i style="width:' + Math.round(pct * 100) + '%"></i></span>'; }
    /* rows: "detail" draws a goal as a taller item instead of a line: a tag (its own, else its impact) and a
       line of context, the title, a summary cut after two lines, and a chip with its progress. numbered: true
       starts the context with the goal's place in the list ("Priority 1"). */
    var detail = d.rows === 'detail';
    function detailRow(g, p, i) {
      var tag = g.tag ? esc(g.tag)
        : g.impact != null && g.impact !== '' ? impactHtml(g.impact, L('impact', 'Impact')) + '<span>' + esc(L('impactWord', 'impact')) + '</span>' : '';
      var ctx = [];
      if (d.numbered) ctx.push(L('name', 'Goal') + ' ' + (i + 1));
      if (g.context != null && g.context !== '') ctx.push(g.context); else if (g.own && p.label) ctx.push(p.label);
      var said = p.reached ? L('reachedOne', 'Reached') : g.chip ? g.chip : Math.round(p.pct * 100) + '%';
      return '<button type="button" class="mc-goal-row mc-goal-rich" data-g="' + esc(ids[i]) + '" aria-haspopup="dialog" style="--mc-c:' + esc(cssColor(g.color || 'clicks')) + '">' +
        '<span class="mc-goal-main">' +
        (tag || ctx.length ? '<span class="mc-goal-top">' + (tag ? '<span class="mc-goal-tag">' + tag + '</span>' : '') +
          (ctx.length ? '<span class="mc-goal-ctx">' + esc(ctx.join(' ' + DOT + ' ')) + '</span>' : '') + '</span>' : '') +
        '<span class="mc-goal-title">' + esc(g.title) + '</span>' +
        (g.summary ? '<span class="mc-goal-sum">' + esc(g.summary) + '</span>' : '') +
        '<span class="mc-goal-chip"><b>' + esc(L('progress', 'Progress')) + ':</b>' + bar(p.pct) + '<span>' + esc(said) + '</span></span>' +
        '</span><span class="mc-goal-go">' + TASK_ICON.go + '</span></button>';
    }
    el.innerHTML = '<div class="mc-card mc-goals"></div>';
    var card = el.firstChild;
    function render() {
      load();
      var ps = goals.map(function (g) { return goalProgress(g, isDone); });
      var mean = ps.length ? ps.reduce(function (a, p) { return a + p.pct; }, 0) / ps.length : 0;
      var reached = ps.filter(function (p) { return p.reached; }).length;
      /* impact: a column of the task table's impact marks, with a line of column names above the rows */
      var showImpact = !detail && goals.some(function (g) { return g.impact != null && g.impact !== ''; });
      card.classList.toggle('mc-goals-impact', showImpact);
      card.classList.toggle('mc-goals-detail', detail);
      card.innerHTML = '<div class="mc-goals-head"><h4>' + esc(d.title || '') + '</h4>' + (d.sub ? '<p class="mc-goals-sub">' + esc(d.sub) + '</p>' : '') +
        bar(mean) + '<p class="mc-goals-sum"><span>' + reached + ' ' + esc(L('of', 'of')) + ' ' + goals.length + ' ' + esc(L('reached', 'reached')) + '</span><b>' + Math.round(mean * 100) + '%</b></p></div>' +
        (goals.length && showImpact ? '<div class="mc-goal-cols" aria-hidden="true"><span></span><span>' + esc(L('name', 'Goal')) + '</span><span>' + esc(L('impact', 'Impact')) + '</span><span></span></div>' : '') +
        (goals.length ? '<ul class="mc-goal-list">' + goals.map(function (g, i) {
          var p = ps[i];
          if (detail) return '<li>' + detailRow(g, p, i) + '</li>';
          return '<li><button type="button" class="mc-goal-row" data-g="' + esc(ids[i]) + '" aria-haspopup="dialog" style="--mc-c:' + esc(cssColor(g.color || 'clicks')) + '">' +
            '<span class="mc-goal-ring">' + goalRing(p) + '</span>' +
            '<span class="mc-goal-main"><span class="mc-goal-title">' + esc(g.title) + '</span><span class="mc-goal-sub">' + esc(p.label) + '</span></span>' +
            (showImpact ? '<span class="mc-goal-impact">' + (g.impact != null && g.impact !== '' ? impactHtml(g.impact, L('impact', 'Impact')) : '<span class="mc-goal-dash">\u2013</span>') + '</span>' : '') +
            '<span class="mc-goal-go">' + TASK_ICON.go + '</span></button></li>';
        }).join('') + '</ul>' : '<p class="mc-goal-none">' + esc(L('none', 'No goals yet.')) + '</p>') +
        (canAdd ? '<div class="mc-goal-add">' + (adding
          ? '<form class="mc-goal-form"><input type="text" name="title" maxlength="80" required placeholder="' + esc(L('addTitle', 'Goal')) + '" aria-label="' + esc(L('addTitle', 'Goal')) + '">' +
            '<input type="text" name="note" maxlength="80" placeholder="' + esc(L('addNote', 'How we measure it (optional)')) + '" aria-label="' + esc(L('addNote', 'How we measure it (optional)')) + '">' +
            '<div class="mc-goal-form-foot"><button type="submit" class="mc-btn">' + esc(L('addSave', 'Add')) + '</button><button type="button" class="mc-btn mc-goal-cancel">' + esc(L('cancel', 'Cancel')) + '</button>' +
            '<span class="mc-goal-local">' + esc(whereNote()) + '</span></div></form>'
          : '<button type="button" class="mc-goal-add-btn">' + GOAL_PLUS + '<span>' + esc(L('add', 'Add a goal')) + '</span></button>') + '</div>' : '');
      if (adding) { var first = card.querySelector('.mc-goal-form input'); if (first) first.focus(); }
    }
    function renderDrawer() {
      var g = goals[ids.indexOf(openId)];
      if (!drawer || !g) return;
      var p = goalProgress(g, isDone), tasks = g.tasks || [], addable = canTask(g);
      var taskList = '<div class="mc-rt"><p class="mc-rt-h">' + esc(L('tasks', 'Tasks toward this goal')) + '<span class="mc-goal-count">' + p.done + ' / ' + p.total + '</span></p>' +
        (tasks.length ? '<ul class="mc-goal-tasks">' + tasks.map(function (t) {
          var dn = isDone(t);
          return '<li><button type="button" class="mc-goal-task" data-t="' + esc(t.id) + '">' + (dn ? TASK_ICON.done : TASK_ICON.open) +
            '<span class="mc-goal-task-t">' + esc(t.title) + (t.note ? '<small>' + esc(t.note) + '</small>' : '') + '</span>' + (t.when ? '<span class="mc-goal-task-d">' + esc(t.when) + '</span>' : '') + '</button></li>';
        }).join('') + '</ul>' : '<p class="mc-goal-none">' + esc(L('noTasks', 'No tasks attached yet.')) + '</p>') +
        (addable ? '<div class="mc-task-add">' + table().addForm(addingTask) + '</div>' : '') + '</div>';
      var meta = [
        [L('status', 'Status'), pillHtml(p.reached ? L('reachedOne', 'Reached') : p.pct > 0 ? L('going', 'In progress') : L('notStarted', 'Not started'), p.reached ? 'ok' : p.pct > 0 ? 'info' : 'neutral')],
        [L('progress', 'Progress'), '<span class="mc-goal-prog">' + bar(p.pct) + '<span>' + Math.round(p.pct * 100) + '%</span></span>']
      ];
      if (g.impact != null && g.impact !== '') meta.push([L('impact', 'Impact'), impactHtml(g.impact, L('impact', 'Impact'))]);
      goalFacts(g, p).forEach(function (f) { meta.push([f.label, esc(f.value)]); });
      if (g.due) meta.push([L('due', 'Target date'), esc(g.due)]);
      drawer.innerHTML = '<div class="mc-drawer-head"><h4 class="mc-drawer-title" id="' + drawer.id + '-t">' + esc(g.title) + '</h4>' +
        '<button type="button" class="mc-dialog-x" aria-label="Close">' + TASK_ICON.close + '</button></div>' +
        '<div class="mc-drawer-body" style="--mc-c:' + esc(cssColor(g.color || 'clicks')) + '">' +
        '<dl class="mc-task-meta mc-goal-meta">' + meta.map(function (m) { return '<div><dt>' + esc(m[0]) + '</dt><dd>' + m[1] + '</dd></div>'; }).join('') + '</dl>' +
        (g.own ? '<div class="mc-goal-own"><button type="button" class="mc-btn mc-goal-toggle">' + esc(p.reached ? L('markOpen', 'Mark as not reached') : L('markReached', 'Mark as reached')) + '</button>' +
          '<button type="button" class="mc-btn mc-goal-remove">' + esc(L('remove', 'Remove goal')) + '</button></div><p class="mc-upd-note">' + esc(whereNote()) + '</p>' +
          (addable ? taskList : '')   /* a reader's own goal lists tasks only where they can add some */
        : (g.description ? '<div class="mc-callout">' + ICON.info + '<div>' + richText(g.description) + '</div></div>' : '') + taskList) +
        perfHtml(g.perf, d.icons) + '</div>';
      if (addable && addingTask) { var first = drawer.querySelector('.mc-task-add input'); if (first) first.focus(); }
    }
    function close() {
      if (!drawer) return;
      if (drawer.close && drawer.open) drawer.close(); else drawer.removeAttribute('open');
    }
    function open(id) {
      if (ids.indexOf(String(id)) < 0) return;
      if (!drawer) {
        drawer = doc.createElement('dialog');
        drawer.className = 'mc-drawer';
        drawer.id = uid('mc-drawer');
        drawer.setAttribute('aria-labelledby', drawer.id + '-t');
        el.appendChild(drawer);
        drawer.addEventListener('click', function (ev) {
          if (ev.target === drawer || (ev.target.closest && ev.target.closest('.mc-dialog-x'))) { close(); return; }   /* the backdrop or the cross */
          var t = ev.target.closest ? ev.target.closest('.mc-goal-task') : null, tb = table();
          if (t && tb && tb.open && tb.done(t.getAttribute('data-t')) != null) { close(); tb.open(t.getAttribute('data-t')); }   /* the task's own panel, in its table, when it is there */
          var adds = ev.target.closest ? ev.target.closest('.mc-task-add .mc-goal-add-btn, .mc-task-add .mc-goal-cancel') : null;
          if (adds) { addingTask = adds.classList.contains('mc-goal-add-btn'); renderDrawer(); return; }
          var o = own.filter(function (x) { return x.id === openId; })[0];              /* a goal the reader added */
          if (o && ev.target.closest && ev.target.closest('.mc-goal-toggle')) change({ op: 'reach', id: o.id, reached: !o.reached }, refresh);
          if (o && ev.target.closest && ev.target.closest('.mc-goal-remove')) {
            change({ op: 'remove', id: o.id }, function (ok) { if (ok) { close(); openId = null; render(); } else refresh(); });
          }
        });
        /* "Add a task" under the goal's tasks: one of the task table's reader tasks, kept with this goal's id */
        drawer.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var g = goals[ids.indexOf(openId)], f = ev.target;
          if (!g || !canTask(g)) return;
          table().add(f.title.value, f.note.value, function (ok) { addingTask = !ok; refresh(); }, g.id);
        });
      }
      openId = String(id); addingTask = false;
      renderDrawer();
      if (drawer.showModal) { if (!drawer.open) drawer.showModal(); } else drawer.setAttribute('open', '');
    }
    card.addEventListener('click', function (ev) {
      if (!ev.target.closest) return;
      var b = ev.target.closest('.mc-goal-row');
      if (b) { open(b.getAttribute('data-g')); return; }
      if (ev.target.closest('.mc-goal-add-btn')) { adding = true; render(); }
      else if (ev.target.closest('.mc-goal-cancel')) { adding = false; render(); }
    });
    card.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.target, title = String(f.title.value || '').trim();
      if (!title) return;
      change({ op: 'add', title: title.slice(0, 80), note: String(f.note.value || '').trim().slice(0, 80) }, function (ok) { adding = !ok; render(); });
    });
    if (sharedUrl) {
      /* the host's list replaces the browser's. A host without the route, or one that takes no writes for this
         report (it has no password), leaves the card as it is: the reader's goals stay in this browser. */
      root.fetch(sharedUrl, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error('no shared goals here'); return r.json(); })
        .then(listOf)
        .then(function (j) { if (Array.isArray(j.goals) && j.writable !== false) { own = j.goals; onHost = true; refresh(); } })
        .catch(function () { /* stays in this browser */ });
    }
    /* a tick in the task table moves the goals; the table may also mount after this card */
    function refresh() { render(); if (drawer && (drawer.open || drawer.hasAttribute('open'))) renderDrawer(); }
    doc.addEventListener('mc:task-toggle', refresh);
    doc.addEventListener('mc:tasks-change', refresh);
    root.addEventListener('load', refresh);
    render();
    return {
      open: open, close: close, refresh: refresh,
      progress: function () { return goals.map(function (g, i) { var p = goalProgress(g, isDone); p.id = ids[i]; return p; }); }
    };
  };

  /* ---------------------------------------------------------------- share-bars
     How one total splits across groups (clicks by content cluster): a row per group with a bar
     as long as its value against the largest one, and its share of the total at the right. */
  var SHARE_COLORS = ['visits', 'impr', 'clicks', 'ctr', 'tip', 'pos', 'demos', 'ink-3'];
  /* The rows as drawn (pure): largest first unless sort is false; share is of the sum of all items. */
  function shareRows(d) {
    var items = (d.items || []).map(function (it, i) {
      return {
        label: it.label, value: Number(it.value) || 0, color: it.color || SHARE_COLORS[i % SHARE_COLORS.length], title: it.title || '',
        text: it.text != null ? String(it.text) : null, change: it.change != null ? String(it.change) : '', note: it.note || '',
        href: it.href || '', strong: !!it.strong, lowerIsBetter: !!it.lowerIsBetter
      };
    });
    var total = items.reduce(function (t, it) { return t + it.value; }, 0);
    var max = items.reduce(function (m, it) { return Math.max(m, it.value); }, 0);
    if (d.sort !== false) items = items.slice().sort(function (a, b) { return b.value - a.value; });
    return {
      total: total,
      rows: items.map(function (it) {
        var share = total > 0 ? it.value / total * 100 : 0, pct = Math.round(share);
        return {
          label: it.label, value: it.value, color: it.color, title: it.title,
          text: it.text, change: it.change, note: it.note, href: it.href, strong: it.strong, lowerIsBetter: it.lowerIsBetter,
          pct: it.value > 0 && pct === 0 ? '<1%' : pct + '%',
          /* a group with any value keeps a visible stub */
          width: it.value > 0 && max > 0 ? Math.max(2.5, Math.round(it.value / max * 1000) / 10) : 0
        };
      })
    };
  }
  mounts['share-bars'] = function (el, d) {
    var views = d.views && d.views.length ? d.views : null, at = 0;
    var picked = null;   /* select: true: the label of the row the reader picked */
    /* The card's data with the open view's fields over it. */
    function current() {
      if (!views) return d;
      var c = {}, k;
      for (k in d) { if (has(d, k) && k !== 'views') c[k] = d[k]; }
      for (k in views[at]) { if (has(views[at], k) && k !== 'label') c[k] = views[at][k]; }
      return c;
    }
    function draw() {
      var c = current(), s = shareRows(c), show = c.show || 'both', unit = c.unit || '';
      var total = c.total != null ? c.total : s.total;
      el.innerHTML = '<div class="mc-card mc-share">' +
        '<div class="mc-card-head">' + (c.title ? '<h4>' + esc(c.title) + '</h4>' : '<span></span>') +
        (c.totalLabel === false ? '' : '<span class="mc-share-total">' + esc(c.totalLabel || 'Total') + ': <b>' + esc(typeof total === 'number' ? num(total) : total) + '</b></span>') + '</div>' +
        (views ? '<div class="mc-seg mc-share-tabs" role="group"' + (c.title ? ' aria-label="' + esc(c.title) + '"' : '') + '>' + views.map(function (v, i) {
          return '<button type="button" data-v="' + i + '" aria-pressed="' + (i === at ? 'true' : 'false') + '">' + esc(v.label || '') + '</button>';
        }).join('') + '</div>' : '') +
        (c.hint ? '<p class="mc-card-hint">' + esc(c.hint) + '</p>' : '') +
        '<ol class="mc-share-list' + (c.select && picked != null ? ' mc-share-picked' : '') + '">' + s.rows.map(function (r) {
          var shown = r.text != null ? r.text : num(r.value) + (unit ? ' ' + unit + (r.value === 1 ? '' : 's') : '') + ', ' + r.pct;
          var tip = r.title || (r.label + ': ' + shown + (r.change ? ' (' + r.change + ')' : ''));
          var label = r.href ? '<a href="' + esc(r.href) + '" target="_blank" rel="noopener">' + esc(r.label) + '</a>' : esc(r.label);
          var cls = (r.strong ? 'mc-share-strong' : '') + (c.select ? ' mc-share-pick' : '');
          return '<li' + (cls ? ' class="' + cls.trim() + '" style="--c:' + esc(cssColor(r.color)) + '"' : '') +
            (c.select ? ' role="button" tabindex="0" data-pick="' + esc(r.label) + '" aria-pressed="' + (picked === r.label ? 'true' : 'false') + '"' : '') + ' title="' + esc(tip) + '"><span class="mc-share-track"><span class="mc-share-bar" style="width:' + r.width + '%"></span>' +
            '<span class="mc-share-label"><i style="background:' + esc(cssColor(r.color)) + '"></i><span>' + label + '</span>' + (r.note ? '<em>' + esc(r.note) + '</em>' : '') + '</span></span>' +
            '<span class="mc-share-val">' + (r.change ? '<span class="mc-pct mc-share-chg mc-' + kpiView({ change: r.change, lowerIsBetter: r.lowerIsBetter }).tone + '">' + esc(r.change) + '</span>' : '') +
            (r.text != null ? '<b>' + esc(r.text) + '</b>'
              : (show !== 'percent' ? '<span class="mc-share-n">' + num(r.value) + '</span>' : '') + (show !== 'value' ? '<b>' + esc(r.pct) + '</b>' : '')) + '</span></li>';
        }).join('') + '</ol></div>';
    }
    el.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.mc-share-tabs button') : null;
      if (!b) return;
      at = Number(b.getAttribute('data-v')) || 0;
      draw();
      var again = el.querySelector('.mc-share-tabs button[data-v="' + at + '"]');
      if (again) again.focus();
      picked = null;
      emit('mc:share-view', { id: el.id || '', view: at });
    });
    /* select: true: a click on a row picks it, a click on the picked row lets go of it */
    function pick(label, quiet) {
      picked = label == null || label === picked ? null : String(label);
      draw();
      if (picked != null) {
        [].some.call(el.querySelectorAll('[data-pick]'), function (li) { if (li.getAttribute('data-pick') === picked) { li.focus(); return true; } return false; });
      }
      if (!quiet) emit('mc:share-select', { id: el.id || '', label: picked, selected: picked != null });
    }
    function pickFrom(ev) {
      var li = ev.target && ev.target.closest ? ev.target.closest('li[data-pick]') : null;
      if (!li || (ev.target.closest('a') && ev.type === 'click')) return false;
      pick(li.getAttribute('data-pick'));
      return true;
    }
    el.addEventListener('click', pickFrom);
    el.addEventListener('keydown', function (ev) {
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches && ev.target.matches('li[data-pick]')) { ev.preventDefault(); pickFrom(ev); }
    });
    draw();
    return {
      view: function (i) { if (views && i >= 0 && i < views.length) { at = i; picked = null; draw(); } },
      current: function () { return at; },
      select: function (label) { if (label !== picked) pick(label, true); },
      selected: function () { return picked; }
    };
  };

  /* ---------------------------------------------------------------- milestones
     Achievements worth marking: a badge, what was reached, and a line of context. The common
     ones are predefined by type, so a report only gives the number or the keyword. */
  var MS_ICON = {
    trophy: ICON.trophy,
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/></svg>',
    medal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="15" r="5"/><path d="M9 3 7.5 10.5M15 3l1.5 7.500"/></svg>',
    trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.5 3 4.500 5 4.500 9.500a4.500 4.500 0 0 1-9 0c0-1.500.6-2.700 1.500-3.500.3 1.100.9 1.800 1.800 2C10.400 8.500 11 5.500 12 3Z"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 20 4-1L19 8l-3-3L5 16l-1 4Z"/><path d="m14 7 3 3"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.700 5.600 6.100.900-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100-4.400-4.300 6.100-.900L12 3Z"/></svg>'
  };
  function countOf(v, noun) { return num(v) + ' ' + noun + (Number(v) === 1 ? '' : 's'); }
  function compact(v) {
    var n = Number(v);
    if (!(n >= 1000)) return num(n);
    return n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : (n / 1000).toFixed(n % 1000 && n < 1e5 ? 1 : 0) + 'k';
  }
  var MILESTONES = {
    'page-one': { color: 'impr', icon: 'flag', title: function (it) { return countOf(it.value, 'keyword') + ' on page 1'; } },
    'top-three': { color: 'ctr', icon: 'medal', title: function (it) { return countOf(it.value, 'keyword') + ' in the top 3'; } },
    'position-one': {
      color: 'tip', icon: 'trophy',
      title: function (it) { return it.keyword ? '#1 for “' + it.keyword + '”' : countOf(it.value, 'keyword') + ' at position 1'; },
      badge: function (it) { return it.keyword ? '#1' : compact(it.value); }
    },
    clicks: { color: 'clicks', icon: 'trend', title: function (it) { return num(it.value) + ' ' + (Number(it.value) === 1 ? 'click' : 'clicks') + ' in ' + (it.period || 'a week'); } },
    streak: { color: 'pos', icon: 'flame', title: function (it) { return num(it.value) + ' week growth streak'; } },
    articles: { color: 'visits', icon: 'pen', title: function (it) { return countOf(it.value, 'article') + ' published'; } },
    custom: { color: 'ink-3', icon: 'star', title: function (it) { return it.title || ''; } }
  };
  /* What one milestone shows (pure): its own title, badge, colour and icon win over its type's. */
  function milestoneView(it) {
    var m = has(MILESTONES, it.type) ? MILESTONES[it.type] : MILESTONES.custom;
    var badge = it.badge != null ? String(it.badge) : m.badge ? m.badge(it) : it.value != null ? compact(it.value) : '';
    return {
      title: it.title || m.title(it), badge: badge, note: it.note || '',
      color: it.color || m.color, icon: has(MS_ICON, it.icon) ? it.icon : m.icon
    };
  }
  mounts['milestones'] = function (el, d) {
    el.innerHTML = (d.title || d.sub ? '<div class="mc-bar"><div>' + (d.title ? '<h2>' + esc(d.title) + '</h2>' : '') + (d.sub ? '<p class="mc-sub">' + esc(d.sub) + '</p>' : '') + '</div></div>' : '') +
      '<div class="mc-milestones">' + (d.items || []).map(function (it) {
        var v = milestoneView(it);
        return '<div class="mc-milestone" style="--c:' + esc(cssColor(v.color)) + '"><span class="mc-ms-badge" aria-hidden="true">' +
          '<svg viewBox="0 0 48 52"><polygon points="24,3 43,14 43,38 24,49 5,38 5,14"/></svg>' +
          (v.badge ? '<b' + (v.badge.length > 2 ? ' class="mc-sm"' : '') + '>' + esc(v.badge) + '</b>' : MS_ICON[v.icon]) + '</span>' +
          '<span class="mc-ms-text"><span class="mc-ms-title">' + (v.badge ? MS_ICON[v.icon] : '') + '<span>' + esc(v.title) + '</span></span>' +
          (v.note ? '<span class="mc-ms-note">' + esc(v.note) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
  };

  /* ---------------------------------------------------------------- kpi-row
     The few numbers that sum up a period, side by side: a label, the value, its change, and
     under it a trend line or an icon. */
  var KPI_ICON = {
    podium: '<svg viewBox="0 0 44 26" fill="none" aria-hidden="true"><path d="M1.500 13.500h13v11h-13zM15.500 5.500h13v19h-13zM29.500 10.500h13v14h-13z" fill="#f4f5f8" stroke="#c4c9d2" stroke-linejoin="round"/></svg>'
  };
  /* What one tile shows (pure). A change reads good when it rises, unless lowerIsBetter. */
  function kpiView(it) {
    var change = it.change == null ? '' : String(it.change);
    var down = isDown(change), flat = !change || /^[+−\s-]*0(\.0+)?\s*%?$/.test(change);
    return {
      label: it.label || '',
      value: typeof it.value === 'number' ? num(it.value) : String(it.value == null ? '' : it.value),
      change: change, note: it.note || '',
      tone: flat ? 'flat' : (down !== !!it.lowerIsBetter ? 'down' : 'up')
    };
  }
  mounts['kpi-row'] = function (el, d) {
    var items = d.items || [];
    el.innerHTML = (d.title || d.sub ? '<div class="mc-bar"><div>' + (d.title ? '<h2>' + esc(d.title) + '</h2>' : '') + (d.sub ? '<p class="mc-sub">' + esc(d.sub) + '</p>' : '') + '</div></div>' : '') +
      '<div class="mc-card mc-kpis" style="--mc-n:' + Math.max(1, Math.min(Number(d.columns) || items.length, 6)) + '">' + items.map(function (it) {
        var v = kpiView(it), art = '';
        if (it.series && it.series.length > 1) {
          art = sparkline(it.series, { w: 120, h: 28, pad: 2, r: 2.4, color: it.color || '', invert: !!it.lowerIsBetter, label: it.seriesLabel ? v.label + ' ' + it.seriesLabel : '' });
        } else if (it.icon) {
          art = has(KPI_ICON, it.icon) ? KPI_ICON[it.icon] : (has(MS_ICON, it.icon) ? MS_ICON[it.icon] : '');
        }
        /* logo: an icon before the label (an AI engine's); tag: a pill at the label's right (the north star) */
        var label = it.logo || it.tag
          ? '<span class="mc-kpi-label mc-kpi-label-x">' + logoImg(it.logo) + '<span>' + esc(v.label) + '</span>' + (it.tag ? pillHtml(it.tag, 'info') : '') + '</span>'
          : '<span class="mc-kpi-label">' + esc(v.label) + '</span>';
        return '<div class="mc-kpi">' + label + '<span class="mc-kpi-value">' + esc(v.value) + '</span>' +
          (v.change || v.note ? '<span class="mc-kpi-sub">' + (v.change ? '<span class="mc-pct mc-' + v.tone + '">' + esc(v.change) + '</span>' : '') +
            (v.note ? '<span>' + esc(v.note) + '</span>' : '') + '</span>' : '') +
          (art ? '<span class="mc-kpi-art">' + art + '</span>' : '') + '</div>';
      }).join('') + '</div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
  };

  /* ---------------------------------------------------------------- callout
     A short written note: a headline and a few points on a tinted panel with an icon. For the
     words a chart cannot say (a holiday week, an update that is rolling out). */
  var CALLOUT_TONE = { info: 'link', warn: 'tip', good: 'good', bad: 'bad' };
  /* The panel's HTML (pure). text takes the same marks as a task's description; items are its points.
     edit: a label for an Edit button at the right of the headline (the shared note, for the team). */
  function calloutHtml(d, edit) {
    var tone = has(CALLOUT_TONE, d.tone) ? d.tone : 'info';
    var points = (d.items || []).map(function (i) { return '- ' + String(i).replace(/\s*\n\s*/g, ' '); }).join('\n');
    var btn = edit ? '<button type="button" class="mc-btn mc-callout-edit">' + esc(edit) + '</button>' : '';
    return '<div class="mc-callout mc-callout-card" style="--mc-c:var(--mc-' + CALLOUT_TONE[tone] + ')">' + ICON.info + '<div>' +
      (d.title || btn ? '<p class="mc-callout-title">' + esc(d.title || '') + (d.by || btn ? '<span>' + esc(d.by || '') + btn + '</span>' : '') + '</p>' : '') +
      richText((d.text ? d.text + '\n\n' : '') + points) + '</div></div>';
  }
  /* The points typed in the note's box (pure): one per line, a leading "- ", "* " or "• " dropped, empty lines skipped. */
  function notePoints(text) {
    return String(text == null ? '' : text).split(/\r?\n/).map(function (l) { return l.replace(/^\s*(?:[-*\u2022]\s+)?/, '').trim(); })
      .filter(function (l) { return l; });
  }
  /* shared: true keeps the note on the host (its _shared/note route): when the team saved one, every reader sees it
     instead of the note the report was built with. A teammate signed in to the uploader (the host says writable)
     gets an Edit button; nobody else does. Off the host, or on a host without the route, the built note stays. */
  mounts['callout'] = function (el, d) {
    var labels = d.labels || {};
    var L = function (k, fallback) { return labels[k] || fallback; };
    var sharedUrl = d.shared === true && root.fetch ? (d.sharedUrl || '_shared/note') : null;
    /* draft: what the teammate typed, kept while it is saved, so a failed save leaves it in the box */
    var saved = null, writable = false, editing = false, busy = false, failed = false, draft = null;
    function shown() {
      return saved ? { title: saved.title, items: saved.items, by: d.by, tone: d.tone } : d;
    }
    function render() {
      var note = shown();
      if (!editing) {
        el.innerHTML = calloutHtml(note, writable ? L('edit', 'Edit') : '');
        return;
      }
      if (draft) note = draft;
      /* each point starts with "- ", so a long one that wraps still reads as one point */
      var text = (note.items && note.items.length ? note.items : notePoints(note.text)).map(function (i) { return '- ' + i; }).join('\n');
      var tone = has(CALLOUT_TONE, d.tone) ? d.tone : 'info';
      el.innerHTML = '<div class="mc-callout mc-callout-card" style="--mc-c:var(--mc-' + CALLOUT_TONE[tone] + ')">' + ICON.info + '<div>' +
        '<form class="mc-goal-form mc-note-form"><input type="text" name="title" maxlength="120" value="' + esc(note.title || '') + '" placeholder="' + esc(L('titleLabel', 'Headline')) + '" aria-label="' + esc(L('titleLabel', 'Headline')) + '">' +
        '<textarea name="items" rows="4" placeholder="' + esc(L('itemsHint', 'One point per line')) + '" aria-label="' + esc(L('itemsLabel', 'Points, one per line')) + '"></textarea>' +
        '<div class="mc-goal-form-foot"><button type="submit" class="mc-btn"' + (busy ? ' disabled' : '') + '>' + esc(busy ? L('saving', 'Saving' + ELL) : L('save', 'Save')) + '</button>' +
        '<button type="button" class="mc-btn mc-note-cancel">' + esc(L('cancel', 'Cancel')) + '</button>' +
        (saved ? '<button type="button" class="mc-btn mc-note-reset">' + esc(L('reset', 'Use the built note')) + '</button>' : '') +
        '<span class="mc-goal-local">' + esc(failed ? L('saveFailed', 'Could not save. Try again.') : L('sharedNote', 'Saved for everyone who can open this report.')) + '</span></div></form></div></div>';
      var box = el.querySelector('textarea');
      box.value = text; fit(box);
    }
    /* the box grows with its points, so the whole note is in view while it is edited */
    function fit(box) { box.style.height = 'auto'; box.style.height = (box.scrollHeight + 2) + 'px'; }
    /* One change on the host: { op: 'save', title, items } | { op: 'clear' }. The note shows again once it is kept. */
    function change(c) {
      busy = true; failed = false; render();
      root.fetch(sharedUrl, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) })
        .then(function (r) { if (!r.ok) throw new Error('not saved'); return r.json(); })
        .then(function (j) { saved = j.note && typeof j.note === 'object' ? j.note : null; busy = false; editing = false; draft = null; render(); })
        .catch(function () { busy = false; failed = true; render(); });
    }
    function typed() {
      var f = el.querySelector('.mc-note-form').elements;
      return { title: f.title.value, items: notePoints(f.items.value) };
    }
    el.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('button') : null;
      if (!t || busy) return;
      if (t.classList.contains('mc-callout-edit')) {
        editing = true; failed = false; draft = null; render();
        var first = el.querySelector('.mc-note-form textarea');
        if (first) { first.focus(); first.setSelectionRange(first.value.length, first.value.length); }
      } else if (t.classList.contains('mc-note-cancel')) {
        editing = false; failed = false; draft = null; render();
      } else if (t.classList.contains('mc-note-reset')) {
        change({ op: 'clear' });
      }
    });
    el.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (busy) return;
      var n = typed();
      if (!n.title.trim() && !n.items.length) { el.querySelector('.mc-note-form textarea').focus(); return; }
      draft = n;
      change({ op: 'save', title: n.title, items: n.items });
    });
    el.addEventListener('input', function (ev) { if (ev.target.tagName === 'TEXTAREA') fit(ev.target); });
    el.addEventListener('keydown', function (ev) {
      if (!editing) return;
      if (ev.key === 'Escape' && !busy) { ev.preventDefault(); editing = false; failed = false; draft = null; render(); }
      else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        var form = el.querySelector('.mc-note-form');
        if (form && form.requestSubmit) form.requestSubmit(); else if (form) form.dispatchEvent(new root.Event('submit', { cancelable: true }));
      }
    });
    if (sharedUrl) {
      /* the panel keeps its place but stays blank until the host answers (a second at most), so a reader never
         sees the built note turn into the saved one */
      var reveal = function () { root.clearTimeout(wait); el.style.visibility = ''; };
      var wait = root.setTimeout(reveal, 1000);
      el.style.visibility = 'hidden';
      root.fetch(sharedUrl, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error('no shared note here'); return r.json(); })
        .then(function (j) {
          saved = j.note && typeof j.note === 'object' && Array.isArray(j.note.items) ? j.note : null;
          writable = j.writable === true;
          if (!editing) render();
          reveal();
        })
        .catch(function () { reveal(); /* the built note stays */ });
    }
    render();
    return { note: shown };
  };

  /* ---------------------------------------------------------------- shared by the tables below (pure) */
  /* A change as written, in its tone: plus reads good and minus bad, unless lowerIsBetter. */
  function changeHtml(text, lowerIsBetter) {
    if (text == null || text === '') return '';
    var v = kpiView({ change: text, lowerIsBetter: lowerIsBetter });
    return '<span class="mc-pct mc-' + v.tone + '">' + esc(v.change) + '</span>';
  }
  /* A table card's head: the title with room for buttons at its right, a summary line and a hint. */
  function tableHead(d, extra) {
    return (d.title || extra ? '<div class="mc-card-head' + (extra ? ' mc-card-head-x' : '') + '"><h4>' + esc(d.title || '') + '</h4>' + (extra || '') + '</div>' : '') +
      (d.summary ? '<p class="mc-card-sum">' + pillHtml(d.summary, 'info') + '</p>' : '') +
      (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '');
  }
  /* A header cell's label, with an optional icon before it and a smaller line under it. */
  function colHead(c) {
    return (c.logo ? '<img class="mc-logo" src="' + esc(c.logo) + '" width="14" height="14" alt="">' : '') + esc(c.label || '') +
      (c.sub ? '<small>' + esc(c.sub) + '</small>' : '');
  }

  /* ---------------------------------------------------------------- competitor-table
     The client next to its competitors: one row per site in the order given, a few numbers
     each with its change, and a trend line. me: true marks the client's own row. */
  mounts['competitor-table'] = function (el, d) {
    var cols = d.columns || [], labels = d.labels || {};
    el.innerHTML = '<div class="mc-card">' + tableHead(d) + tableBox(d.maxHeight) +
      '<table class="mc-table mc-trend mc-cmp"><thead><tr><th scope="col" class="mc-cmp-n">' + esc(labels.rank || '#') + '</th><th scope="col">' + esc(labels.name || 'Site') + '</th>' +
      cols.map(function (c) { return '<th scope="col" class="mc-r">' + esc(c.label || '') + '</th>'; }).join('') +
      (d.trend === false ? '' : '<th scope="col" class="mc-spark-c">' + esc(labels.trend || 'Trend') + '</th>') + '</tr></thead><tbody>' +
      (d.rows || []).map(function (r, i) {
        var label = d.seriesLabel ? r.name + ' ' + d.seriesLabel : '';
        var site = '<span class="mc-cmp-site">' + (r.logo ? '<img class="mc-cmp-logo" src="' + esc(r.logo) + '" width="24" height="24" alt="">' : '') +
          '<span><b>' + esc(r.name || '') + '</b>' + (r.domain ? '<small>' + esc(r.domain) + '</small>' : '') + '</span>' +
          (r.me && labels.me !== false ? pillHtml(labels.me || 'You', 'info') : '') + '</span>';
        return '<tr' + (r.me ? ' class="mc-cmp-me"' : '') + '><td class="mc-cmp-n">' + esc(r.rank != null ? r.rank : i + 1) + '</td><td>' +
          (r.href ? '<a class="mc-cmp-link" href="' + esc(r.href) + '" target="_blank" rel="noopener">' + site + '</a>' : site) + '</td>' +
          cols.map(function (c, k) {
            var v = (r.values || [])[k];
            if (v == null || typeof v !== 'object') v = { value: v };
            return '<td class="mc-r"><span class="mc-cmp-v">' + esc(typeof v.value === 'number' ? num(v.value) : v.value == null ? '–' : v.value) + '</span>' +
              (v.change != null ? changeHtml(v.change, c.lowerIsBetter) : '') + '</td>';
          }).join('') +
          (d.trend === false ? '' : '<td class="mc-spark-c">' + (r.series && r.series.length > 1 ? trendSpark(r.series, label) : '') + '</td>') + '</tr>';
      }).join('') + '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
  };

  /* ---------------------------------------------------------------- ranking-table
     One row per tracked keyword: where the client ranks, the move from the position before,
     the search volume, and the page that ranks first. Lower positions are better.
     The keyword column takes about a third of the table and the other columns share the rest evenly. */
  /* What a row shows (pure). tone: ok on page 1, warn on page 2, neutral below, mute unranked.
     move: up, down, flat, new (no position before) or none (not ranking). */
  function rankView(r) {
    var at = function (v) { return v == null || v === '' || !isFinite(Number(v)) ? null : Number(v); };
    var show = function (v) { return Math.round(v) === v ? String(v) : f1(v); };
    var pos = at(r.position), prev = at(r.previous);
    var move = pos == null ? 'none' : prev == null ? 'new' : pos < prev ? 'up' : pos > prev ? 'down' : 'flat';
    var text = move === 'up' ? '↑ from ' + show(prev) : move === 'down' ? '↓ from ' + show(prev) : move === 'flat' ? 'No change' : move === 'new' ? 'New' : prev != null ? 'Was ' + show(prev) : '';
    return {
      position: pos == null ? '–' : show(pos),
      tone: pos == null ? 'mute' : pos <= 10 ? 'ok' : pos <= 20 ? 'warn' : 'neutral',
      move: move, change: r.change != null ? String(r.change) : text
    };
  }
  mounts['ranking-table'] = function (el, d) {
    var labels = d.labels || {}, rows = d.rows || [];
    var showTop = rows.some(function (r) { return r.top; }), showVolume = rows.some(function (r) { return r.volume != null; });
    el.innerHTML = '<div class="mc-card">' + tableHead(d) + tableBox(d.maxHeight) +
      '<table class="mc-table mc-rank"><thead><tr><th scope="col">' + esc(labels.keyword || 'Keyword') + '</th><th scope="col" class="mc-rank-c">' + esc(labels.position || 'Position') +
      '</th><th scope="col" class="mc-rank-c">' + esc(labels.change || 'Change') + '</th>' +
      (showVolume ? '<th scope="col" class="mc-rank-c">' + esc(labels.volume || 'Search volume') + '</th>' : '') +
      (showTop ? '<th scope="col">' + esc(labels.top || 'Top result') + '</th>' : '') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var v = rankView(r), t = r.top || null;
        var top = t ? (t.icon ? '<img class="mc-logo" src="' + esc(t.icon) + '" width="16" height="16" alt="">' : '') +
          '<span><b>' + esc(t.domain || '') + '</b>' + (t.title ? '<small>' + esc(t.title) + '</small>' : '') + '</span>' : '';
        /* the column is narrow, so a long page title is cut: the whole of it is the tooltip */
        var tip = t && t.title ? ' title="' + esc(t.title) + '"' : '';
        return '<tr><td>' + (r.href ? '<a class="mc-kw" href="' + esc(r.href) + '" target="_blank" rel="noopener">' + esc(r.keyword) + '</a>' : '<span class="mc-kw">' + esc(r.keyword) + '</span>') + '</td>' +
          '<td class="mc-rank-c"><span class="mc-rank-pos mc-' + v.tone + '">' + esc(v.position) + '</span></td>' +
          '<td class="mc-rank-c"><span class="mc-pct mc-' + (v.move === 'up' ? 'up' : v.move === 'down' ? 'down' : 'flat') + '">' + esc(v.change) + '</span></td>' +
          (showVolume ? '<td class="mc-rank-c">' + esc(typeof r.volume === 'number' ? num(r.volume) : r.volume == null ? '' : r.volume) + '</td>' : '') +
          (showTop ? '<td>' + (t ? (t.href ? '<a class="mc-rank-top" href="' + esc(t.href) + '" target="_blank" rel="noopener"' + tip + '>' + top + '</a>' : '<span class="mc-rank-top"' + tip + '>' + top + '</span>') : '') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
  };

  /* ---------------------------------------------------------------- lift-table
     Before and after, per column: one row per topic with its result as a pill and a
     "30% → 43%" cell for each engine. A row with details opens them under it (the citations
     behind a lift); benchmark: true sets a row apart as the comparison. */
  /* One cell (pure): the value before, the value now, and whether it rose (up), fell (down) or held (flat). */
  function liftCell(c) {
    if (c == null) return { from: '', to: '', tone: 'flat' };
    if (typeof c !== 'object') return { from: '', to: String(c), tone: 'flat' };
    var a = parseFloat(c.from), b = parseFloat(c.to);
    var tone = c.tone === 'up' || c.tone === 'down' || c.tone === 'flat' ? c.tone : isFinite(a) && isFinite(b) ? (b > a ? 'up' : b < a ? 'down' : 'flat') : 'flat';
    return { from: c.from == null ? '' : String(c.from), to: c.to == null ? '' : String(c.to), tone: tone };
  }
  mounts['lift-table'] = function (el, d) {
    var cols = d.columns || [], rows = d.rows || [], labels = d.labels || {}, open = {};
    var canOpen = rows.some(function (r) { return r.details && r.details.length; });
    rows.forEach(function (r, i) { if (r.open && r.details && r.details.length) open[i] = true; });
    function render() {
      var buttons = canOpen ? '<span class="mc-lift-actions"><button type="button" class="mc-btn" data-all="1">' + esc(labels.expand || 'Expand all') + '</button>' +
        '<button type="button" class="mc-btn" data-all="0">' + esc(labels.collapse || 'Collapse all') + '</button></span>' : '';
      el.innerHTML = '<div class="mc-card">' + tableHead(d, buttons) + tableBox(d.maxHeight) +
        '<table class="mc-table mc-lift"><thead><tr><th scope="col">' + esc(labels.row || 'Topic') + '</th><th scope="col">' + esc(labels.result || 'Result') + '</th>' +
        cols.map(function (c) { return '<th scope="col" class="mc-lift-c' + (c.strong ? ' mc-lift-strong' : '') + '">' + colHead(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        rows.map(function (r, i) {
          var det = r.details && r.details.length ? r.details : null, res = r.result || {};
          var name = det
            ? '<button type="button" class="mc-lift-tog" data-row="' + i + '" aria-expanded="' + (open[i] ? 'true' : 'false') + '">' + TASK_ICON.go + '<span>' + esc(r.label) + '</span></button>'
            : '<span class="mc-lift-name' + (canOpen ? ' mc-lift-in' : '') + '">' + esc(r.label) + '</span>';
          var out = '<tr' + (r.benchmark ? ' class="mc-lift-bench"' : '') + '><td>' + name + '</td><td>' + (res.label ? pillHtml(res.label, res.tone, res.title) : '') + '</td>' +
            cols.map(function (c, k) {
              var v = liftCell((r.cells || [])[k]);
              return '<td class="mc-lift-c' + (c.strong ? ' mc-lift-strong' : '') + '">' + (v.from ? '<span class="mc-lift-from">' + esc(v.from) + '</span> ' + ARROW + ' ' : '') +
                '<b class="mc-lift-to mc-' + v.tone + '">' + esc(v.to) + '</b></td>';
            }).join('') + '</tr>';
          if (det && open[i]) {
            out += '<tr class="mc-lift-det"><td colspan="' + (cols.length + 2) + '"><h5>' + esc((r.detailsLabel || labels.details || 'Details') + ' (' + det.length + ')') + '</h5><ul>' +
              det.map(function (x) {
                if (typeof x !== 'object') x = { title: x };
                return '<li>' + (x.href ? '<a href="' + esc(x.href) + '" target="_blank" rel="noopener">' + esc(x.title || x.href) + '</a>' : esc(x.title || '')) +
                  (x.note ? ' <span>' + DOT + ' ' + esc(x.note) + '</span>' : '') + '</li>';
              }).join('') + '</ul></td></tr>';
          }
          return out;
        }).join('') + '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
    }
    el.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!t) return;
      if (t.hasAttribute('data-row')) {
        var i = Number(t.getAttribute('data-row'));
        open[i] = !open[i]; render();
        var again = el.querySelector('.mc-lift-tog[data-row="' + i + '"]');
        if (again) again.focus();
      } else if (t.hasAttribute('data-all')) {
        var on = t.getAttribute('data-all') === '1';
        rows.forEach(function (r, k) { open[k] = on && !!(r.details && r.details.length); });
        render();
        var same = el.querySelector('button[data-all="' + (on ? '1' : '0') + '"]');
        if (same) same.focus();
      }
    });
    render();
    return {
      open: function (i, on) { if (rows[i] && rows[i].details && rows[i].details.length) { open[i] = on !== false; render(); } },
      opened: function () { return rows.map(function (_, i) { return !!open[i]; }); }
    };
  };

  /* ---------------------------------------------------------------- heatmap-table
     Rows against columns as shaded cells: the darker the cell, the higher its value (how often
     each brand is named for a topic). lead: a few columns of plain values before the cells
     (the change on last month); me: true marks the client's own column. */
  /* How far a value sits between the scale's ends, 0 to 100 (pure); null when there is no value. */
  function heatLevel(v, scale) {
    if (v == null || v === '' || !isFinite(Number(v))) return null;
    var lo = scale && scale.min != null ? Number(scale.min) : 0, hi = scale && scale.max != null ? Number(scale.max) : 100;
    if (!(hi > lo)) return 0;
    return Math.max(0, Math.min(100, (Number(v) - lo) / (hi - lo) * 100));
  }
  mounts['heatmap-table'] = function (el, d) {
    var cols = d.columns || [], lead = d.lead || [], rows = d.rows || [], scale = d.scale || {}, labels = d.labels || {};
    var suffix = scale.suffix == null ? '' : String(scale.suffix), dec = Number(scale.decimals) || 0;
    var legend = scale.low || scale.high
      ? '<span class="mc-heat-legend">' + esc(scale.low || '') + '<i></i>' + esc(scale.high || '') + '</span>' : '';
    el.style.setProperty('--mc-heat', cssColor(d.color || 'visits'));
    el.innerHTML = '<div class="mc-card">' + tableHead(d, legend) + tableBox(d.maxHeight) +
      '<table class="mc-table mc-heat"><thead><tr><th scope="col">' + esc(labels.row || 'Topic') + '</th>' +
      lead.map(function (c) { return '<th scope="col" class="mc-heat-lead">' + colHead(c) + '</th>'; }).join('') +
      cols.map(function (c) {
        return '<th scope="col" class="mc-heat-c' + (c.me ? ' mc-heat-me' : '') + '"><span class="mc-heat-col">' +
          (c.logo ? '<img class="mc-logo" src="' + esc(c.logo) + '" width="18" height="18" alt="">' : '') + '<span>' + esc(c.label || '') + '</span>' +
          (c.sub || c.me ? '<small>' + esc(c.sub || '') + (c.me && labels.me !== false ? ' ' + esc(labels.me || 'You') : '') + '</small>' : '') + '</span></th>';
      }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><th scope="row">' + esc(r.label) + (r.note ? '<small>' + esc(r.note) + '</small>' : '') + '</th>' +
          lead.map(function (c, k) {
            var t = (r.lead || [])[k], text = t == null ? '' : String(t);
            return '<td class="mc-heat-lead">' + (/^\s*[+−-]?\d/.test(text) ? changeHtml(text, c.lowerIsBetter) : text ? pillHtml(text, 'neutral') : '') + '</td>';
          }).join('') +
          cols.map(function (c, k) {
            var v = (r.values || [])[k], lv = heatLevel(v, scale);
            var shown = lv == null ? '–' : (dec ? Number(v).toFixed(dec) : num(Number(v))) + suffix;
            return '<td class="mc-heat-c' + (c.me ? ' mc-heat-me' : '') + '"><span class="mc-heat-cell' + (lv == null ? ' mc-none' : '') + '"' +
              (lv == null ? '' : ' style="--mc-heat-p:' + f1(6 + lv * .54) + '%"') + ' title="' + esc(r.label + ', ' + (c.label || '') + ': ' + shown) + '">' + esc(shown) + '</span></td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
  };

  /* ---------------------------------------------------------------- client-title
     The client's mark and name with the kind of report, for the top of a page: "Tidepool monthly reports".
     href makes it a link; level (1 to 6) makes it a heading; dock: true puts it in the report host's top bar. */
  mounts['client-title'] = function (el, d) {
    var level = Math.round(Number(d.level)), tag = level >= 1 && level <= 6 ? 'h' + level : 'div';
    var inner = (d.logo ? '<img class="mc-ct-logo" src="' + esc(d.logo) + '" width="28" height="28" alt="">' : '') +
      '<span class="mc-ct-text"><b>' + esc(d.name) + '</b>' + (d.report ? ' <span>' + esc(d.report) + '</span>' : '') + '</span>';
    el.innerHTML = '<' + tag + ' class="mc-ct">' + (d.href ? '<a href="' + esc(d.href) + '">' + inner + '</a>' : inner) + '</' + tag + '>';
    /* dock: true: on the report host the title moves into the top bar, beside the logo; the element it
       came from takes no room. Anywhere else, and on a phone where the bar has no room, it stays in place.
       It follows the window: narrowed to a phone's width it comes back, widened again it returns to the bar. */
    var slot = d.dock === true && doc.querySelector ? doc.querySelector('[data-host-title]') : null;
    var title = el.firstChild;
    function place() {
      // The layout width, not innerWidth: a phone that zooms out on a wide page reports a larger innerWidth.
      var page = (doc.documentElement && doc.documentElement.clientWidth) || root.innerWidth;
      var dock = !(page <= 720);
      if (dock === el.classList.contains('mc-ct-docked')) return;
      if (dock) { slot.innerHTML = ''; slot.classList.add('mc'); slot.appendChild(title); }
      else el.appendChild(title);
      el.classList.toggle('mc-ct-docked', dock);
    }
    if (slot) {
      place();
      if (root.addEventListener) root.addEventListener('resize', place);
    }
    return { docked: function () { return el.classList.contains('mc-ct-docked'); } };
  };

  /* ---------------------------------------------------------------- month-tabs
     One tab per month, to move between a client's monthly reports. */
  var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /* The groups to draw (pure): one per year that has a report, newest first, each Jan to Dec.
     A month is "current", "on" (it has a report) or "off" (none yet). The year of the current month
     starts open; without one, the newest year does. An entry is an id (YYYY-MM) or { id, href, title }. */
  function monthTabsView(d) {
    var by = {}, years = [], cur = String(d.current || '');
    (d.months || []).forEach(function (m) {
      var o = m && typeof m === 'object' ? m : { id: m }, k = /^(\d{4})-(\d{2})$/.exec(String(o.id == null ? '' : o.id));
      if (!k || +k[2] < 1 || +k[2] > 12) return;
      if (!has(by, k[1])) { by[k[1]] = {}; years.push(k[1]); }
      by[k[1]][+k[2]] = o;
    });
    years.sort().reverse();
    var openYear = has(by, cur.slice(0, 4)) ? cur.slice(0, 4) : years[0];
    var names = d.monthNames && d.monthNames.length === 12 ? d.monthNames : MONTH_NAMES;
    return years.map(function (y) {
      var months = [];
      for (var i = 1; i <= 12; i++) {
        var id = y + '-' + (i < 10 ? '0' : '') + i, o = by[y][i];
        months.push({ id: id, label: names[i - 1], state: !o ? 'off' : id === cur ? 'current' : 'on', href: (o && o.href) || '', title: (o && o.title) || '' });
      }
      return { year: y, open: y === openYear, months: months };
    });
  }
  /* A month with an href is a link to that report. Without one it is a button: it becomes the current
     month and the element sends mc:month-select { id }, for a page that holds every month itself. */
  mounts['month-tabs'] = function (el, d) {
    var labels = d.labels || {}, scope = uid('mc-mt'), cur = String(d.current || '');
    el.innerHTML = '<nav class="mc-mt" aria-label="' + esc(d.label || 'Monthly reports') + '">' + monthTabsView(d).map(function (g) {
      var box = scope + '-' + g.year;
      return '<div class="mc-mt-year"><button type="button" class="mc-mt-tog" aria-expanded="' + (g.open ? 'true' : 'false') + '" aria-controls="' + box + '"' +
        ' title="' + esc((labels.toggle || 'Show or hide') + ' ' + g.year) + '">' + esc(g.year) + TASK_ICON.go + '</button>' +
        '<div class="mc-mt-months" id="' + box + '"' + (g.open ? '' : ' hidden') + '>' + g.months.map(function (m) {
          var name = m.label + ' ' + g.year;
          if (m.state === 'off') return '<button type="button" class="mc-mt-m" disabled title="' + esc(name + ': ' + (labels.none || 'no report yet')) + '">' + esc(m.label) + '</button>';
          var attrs = ' class="mc-mt-m" data-month="' + m.id + '"' + (m.state === 'current' ? ' aria-current="page"' : '') + ' title="' + esc(m.title || name) + '"';
          return m.href ? '<a' + attrs + ' href="' + esc(m.href) + '">' + esc(m.label) + '</a>' : '<button type="button"' + attrs + '>' + esc(m.label) + '</button>';
        }).join('') + '</div></div>';
    }).join('') + '</nav>';
    function mark(id) {
      cur = id;
      [].forEach.call(el.querySelectorAll('[data-month]'), function (b) {
        if (b.getAttribute('data-month') === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
    }
    function tabOf(id) { return el.querySelector('[data-month="' + String(id).replace(/[^0-9-]/g, '') + '"]'); }
    el.addEventListener('click', function (e) {
      var tog = e.target.closest ? e.target.closest('.mc-mt-tog') : null;
      if (tog) {
        var on = tog.getAttribute('aria-expanded') !== 'true';
        tog.setAttribute('aria-expanded', on ? 'true' : 'false');
        doc.getElementById(tog.getAttribute('aria-controls')).hidden = !on;
        return;
      }
      var b = e.target.closest ? e.target.closest('button[data-month]') : null;
      if (!b || b.getAttribute('data-month') === cur) return;
      mark(b.getAttribute('data-month'));
      try { el.dispatchEvent(new root.CustomEvent('mc:month-select', { bubbles: true, detail: { id: cur } })); } catch (err) { /* old browser: no event */ }
    });
    return {
      current: function () { return cur; },
      /* marks a month as current and opens its year; false when that month has no report */
      select: function (id) {
        var b = tabOf(id);
        if (!b) return false;
        var box = b.parentNode, tog = el.querySelector('[aria-controls="' + box.id + '"]');
        box.hidden = false;
        if (tog) tog.setAttribute('aria-expanded', 'true');
        mark(b.getAttribute('data-month'));
        return true;
      }
    };
  };

  /* ---------------------------------------------------------------- monthly-priorities
     The month's priorities, drawn by the goals card itself: the overall bar, a row per priority with
     its ring, a side panel on a click, and "Add a priority" with add: true. Only the words and the
     data differ: a priority has an eta and steps ({ title, text, done }) where a goal has a target
     date and tasks. With shared: true the priorities a reader adds are kept on the report host
     (_shared/priorities), one list per report, since each month has its own. */
  var PRIORITY_LABELS = {
    reached: 'done', none: 'No priorities yet.', add: 'Add a priority', addTitle: 'Priority', addNote: 'ETA or a note (optional)',
    reachedOne: 'Done', markReached: 'Mark as done', markOpen: 'Mark as not done', remove: 'Remove priority',
    name: 'Priority', due: 'ETA', tasks: 'Steps in this priority', noTasks: 'No steps listed yet.', eta: 'ETA', steps: 'Steps', step: 'step'
  };
  /* The goals card's data for a list of priorities (pure), drawn as detailed rows: the impact as the
     tag, "Priority 1 · ETA: EoY" beside it, the steps' text as the summary and the steps done in the
     chip. Its progress is its own, else the share of its steps that are done. */
  function prioritiesAsGoals(d) {
    var labels = {}, given = d.labels || {}, k;
    for (k in PRIORITY_LABELS) { if (has(PRIORITY_LABELS, k)) labels[k] = PRIORITY_LABELS[k]; }
    for (k in given) { if (has(given, k)) labels[k] = given[k]; }
    var out = {
      title: d.title || 'Monthly priorities', labels: labels, add: d.add === true, shared: d.shared === true, rows: 'detail', numbered: true,
      sharedUrl: d.sharedUrl || '_shared/priorities', sharedKey: 'priorities', storageKey: d.storageKey || 'priorities',
      goals: (d.priorities || []).map(function (p, i) {
        var steps = (p.steps || []).map(function (x, j) {
          var o = x && typeof x === 'object' ? x : { title: x };
          var t = { id: o.id != null ? o.id : 'p' + i + '-s' + j, title: o.title || o.text || '', done: o.done === true };
          if (o.title && o.text) t.note = o.text;
          if (o.when) t.when = o.when;
          return t;
        });
        var done = steps.filter(function (t) { return t.done; }).length, words = done + ' of ' + steps.length + ' ' + labels.step + (steps.length === 1 ? '' : 's') + ' done';
        var sub = [];
        if (p.eta) sub.push(labels.eta + ': ' + p.eta);
        if (p.note) sub.push(p.note);
        var g = { id: p.id != null ? p.id : 'p' + i, title: p.title, tasks: steps, label: sub.length ? sub.join(' ' + DOT + ' ') : words };
        /* the item: its eta and note beside the tag, what its steps say under the title, and the steps done in the chip */
        if (sub.length) g.context = sub.join(' ' + DOT + ' ');
        var summary = p.summary || (p.steps || []).map(function (x) {
          var o = x && typeof x === 'object' ? x : { title: x };
          return o.title && o.text ? o.title + ': ' + o.text : (o.title || o.text || '');
        }).filter(Boolean).join(' ');
        if (summary) g.summary = summary;
        if (p.tag) g.tag = p.tag;
        if (steps.length && p.progress == null) g.chip = words;
        if (p.color) g.color = p.color;
        if (p.impact != null) g.impact = p.impact;
        if (p.eta) g.due = p.eta;
        if (p.description) g.description = p.description;
        if (p.progress != null) g.progress = p.progress;
        if (p.reached != null) g.reached = p.reached;
        if (p.facts) g.facts = p.facts; else if (steps.length) g.facts = [{ label: labels.steps, value: done + ' of ' + steps.length + ' done' }];
        return g;
      })
    };
    if (d.sub) out.sub = d.sub;
    return out;
  }
  mounts['monthly-priorities'] = function (el, d) { return mounts['goal-list'](el, prioritiesAsGoals(d)); };

  /* ---------------------------------------------------------------- news-card
     The month's news as one wide card. Left: what happened, in words (a headline, a few
     paragraphs, who wrote it). Right: the number that shows it, with a chart. views gives several
     numbers to switch between, each { label, kpi, chart }; without views the card takes one kpi and
     one chart. A chart is a line over time (points, notes, gaps where a series starts later) or, where a
     few values side by side say it better, bars (each with its own colour and logo). Both are drawn in the
     same frame, so a switch of tab changes the numbers and not the layout. In the words, a percentage
     that fell or rose carries a small red or green graph before it. */
  ICON.bars = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="12" width="4" height="8" rx="1"/><rect x="10" y="7" width="4" height="13" rx="1"/><rect x="16" y="3" width="4" height="17" rx="1"/></svg>';
  ICON.trend = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>';
  ICON.trendDown = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 7 6 6 4-4 8 8"/><path d="M15 17h6v-6"/></svg>';
  var TREND_DOWN = /^(fell|falls?|fallen|falling|down|drop(s|ped|ping)?|declin(e|es|ed|ing)|decreas(e|es|ed|ing)|lost|lose|loses|lower|dip(s|ped)?|slipped|shrank|shrinks?)$/i;
  var TREND_UP = /^(rose|rises?|risen|rising|up|grew|grows?|grown|growing|gain(s|ed|ing)?|increas(e|es|ed|ing)|higher|climb(s|ed|ing)?|jump(s|ed)?|improv(e|es|ed|ing))$/i;
  var TREND_DOWN_AFTER = /^(drop|fall|decline|decrease|loss|dip|cut)$/i, TREND_UP_AFTER = /^(increase|rise|gain|growth|lift|jump|improvement)$/i;
  /* The percentages in a text that say which way they went (pure): the text in order, as { text } and
     { pct, dir } parts. A sign decides (−30%, +8%). Without one, a word of direction does: up to three
     words before the number in the same sentence ("fell 30%", "was down 40%"), or the noun right after
     it ("a 12% increase"). A percentage that says neither stays plain text. */
  function trendParts(text) {
    var s = String(text == null ? '' : text), out = [], re = /([+\u2212-]?)(\d+(?:[.,]\d+)?)\s?%/g, m, at = 0;
    while ((m = re.exec(s))) {
      if (m[1] && /\d/.test(s.charAt(m.index - 1))) continue;   /* a range, as in 10-30% */
      var dir = m[1] === '+' ? 'up' : m[1] ? 'down' : null, i;
      if (!dir) {
        var before = s.slice(0, m.index).split(/[.!?;]\s/).pop().trim().split(/\s+/).slice(-3);
        for (i = before.length - 1; i >= 0 && !dir; i--) {
          var w = before[i].replace(/[^A-Za-z]/g, '');
          dir = TREND_DOWN.test(w) ? 'down' : TREND_UP.test(w) ? 'up' : null;
        }
      }
      if (!dir) {
        var next = (/^\s*([A-Za-z]+)/.exec(s.slice(re.lastIndex)) || [])[1] || '';
        dir = TREND_DOWN_AFTER.test(next) ? 'down' : TREND_UP_AFTER.test(next) ? 'up' : null;
      }
      if (!dir) continue;
      if (m.index > at) out.push({ text: s.slice(at, m.index) });
      out.push({ pct: m[0], dir: dir });
      at = re.lastIndex;
    }
    if (at < s.length || !out.length) out.push({ text: s.slice(at) });
    return out;
  }
  /* The text as HTML, with a small falling (red) or rising (green) graph before each such percentage. */
  function trendHtml(text) {
    return trendParts(text).map(function (p) {
      return p.pct ? '<span class="mc-trend mc-' + p.dir + '">' + (p.dir === 'up' ? ICON.trend : ICON.trendDown) + esc(p.pct) + '</span>' : esc(p.text);
    }).join('');
  }
  /* A number in a few characters (pure): 14200 is 14.2k, 1250000 is 1.3M. */
  function shortNumber(v) {
    var a = Math.abs(v);
    return a >= 1e6 ? String(Math.round(v / 1e5) / 10) + 'M' : a >= 1e3 ? String(Math.round(v / 100) / 10) + 'k' : String(Math.round(v * 100) / 100);
  }
  /* Whether a KPI's change reads as good or bad (pure): up, down or flat. Its own tone wins; else the
     sign of its text, turned round when lower is better. */
  function newsKpiTone(k) {
    if (!k || k.change == null || k.change === '') return 'flat';
    if (k.tone === 'up' || k.tone === 'down' || k.tone === 'flat') return k.tone;
    var dir = isDown(k.change) ? 'down' : /^\s*\+/.test(String(k.change)) ? 'up' : 'flat';
    return k.lowerIsBetter && dir !== 'flat' ? (dir === 'up' ? 'down' : 'up') : dir;
  }
  /* Bars side by side (pure): one per value, its text above it and its label (and logo) under the axis. */
  function newsBarsSvg(c, W, H) {
    var bars = (c && c.bars) || [], n = bars.length;
    if (!n) return '';
    var suf = c.suffix || '', hi = 0, logos = bars.some(function (b) { return b.logo; });
    bars.forEach(function (b) { if (Number(b.value) > hi) hi = Number(b.value); });
    var sc = c.max > 0 ? { max: c.max, ticks: c.ticks || 4 } : niceScale(hi);
    var L = 46, R = 12, T = 24, B = logos ? 52 : 28, iw = W - L - R, ih = H - T - B;
    var y = function (v) { return T + (1 - v / sc.max) * ih; };
    var colW = iw / n, bw = Math.min(72, colW * 0.46);
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT + '" role="img" aria-label="' +
      esc((c.label || 'Chart') + ': ' + bars.map(function (b) { return b.label + ' ' + (b.text != null ? b.text : shortNumber(Number(b.value) || 0) + suf); }).join(', ')) + '">';
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    for (var k = 0; k <= sc.ticks; k++) {
      var v = sc.max * k / sc.ticks, yy = f1(y(v));
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="' + (k ? COLOR.hair : COLOR.line) + '"' + (k ? ' stroke-dasharray="3 4"' : '') + '/>' +
        '<text x="' + (L - 8) + '" y="' + f1(y(v) + 4) + '" text-anchor="end">' + esc(shortNumber(v) + suf) + '</text>';
    }
    s += '</g>';
    bars.forEach(function (b, i) {
      var val = Number(b.value) || 0, cx = L + colW * (i + 0.5), col = colorOf(b.color || c.color, COLOR.clicks);
      var text = b.text != null ? String(b.text) : shortNumber(val) + suf, top = y(val);
      s += '<g class="mc-news-bar"><rect x="' + f1(cx - bw / 2) + '" y="' + f1(top) + '" width="' + f1(bw) + '" height="' + f1(Math.max(0, y(0) - top)) + '" rx="3" fill="' + col + '"><title>' +
        esc(b.label + ': ' + text) + '</title></rect>' +
        '<text x="' + f1(cx) + '" y="' + f1(top - 7) + '" text-anchor="middle" font-size="12" font-weight="600" fill="' + COLOR.ink + '">' + esc(text) + '</text>' +
        (b.logo ? '<image href="' + esc(b.logo) + '" x="' + f1(cx - 9) + '" y="' + f1(y(0) + 9) + '" width="18" height="18" preserveAspectRatio="xMidYMid meet"/>' : '') +
        '<text x="' + f1(cx) + '" y="' + f1(y(0) + (logos ? 44 : 18)) + '" text-anchor="middle" font-size="11" fill="' + COLOR.ink3 + '">' + esc(b.label || '') + '</text></g>';
    });
    return s + '</svg>';
  }
  /* A line over time (pure), in the same frame as the bars so that switching views moves nothing: points
     { label, short, value, note, text }, null where there is no value yet (the line starts later). The
     number itself is the card's KPI, above the plot; a point says its value as a tooltip (text, else the
     number). suffix follows the numbers. */
  function newsLineSvg(c, W, H) {
    var pts = (c && c.points) || [], n = pts.length;
    if (!n) return '';
    var suf = c.suffix || '', hi = 0, last = -1, narrow = W < 420;
    pts.forEach(function (p, i) { if (p && p.value != null) { last = i; if (Number(p.value) > hi) hi = Number(p.value); } });
    if (last < 0) return '';
    var sc = c.max > 0 ? { max: c.max, ticks: c.ticks || 4 } : niceScale(hi);
    var L = 46, R = 12, T = 24, B = 28, iw = W - L - R, ih = H - T - B, pad = 10;
    var x = function (i) { return n > 1 ? L + pad + i * (iw - 2 * pad) / (n - 1) : L + iw / 2; };
    var y = function (v) { return T + (1 - v / sc.max) * ih; };
    var col = colorOf(c.color, COLOR.clicks), colW = n > 1 ? (iw - 2 * pad) / (n - 1) : iw;
    var said = function (v) { return (v >= 100000 ? shortNumber(v) : num(v)) + suf; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" font-family="' + FONT + '" role="img" aria-label="' +
      esc((c.label || 'Chart') + ', ' + (pts[0].label || '') + ' to ' + (pts[n - 1].label || '')) + '">';
    s += '<g font-size="11" fill="' + COLOR.ink3 + '">';
    for (var k = 0; k <= sc.ticks; k++) {
      var v = sc.max * k / sc.ticks;
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + f1(y(v)) + '" y2="' + f1(y(v)) + '" stroke="' + (k ? COLOR.hair : COLOR.line) + '"' + (k ? ' stroke-dasharray="3 4"' : '') + '/>' +
        '<text x="' + (L - 8) + '" y="' + f1(y(v) + 4) + '" text-anchor="end">' + esc(shortNumber(v) + suf) + '</text>';
    }
    var every = Math.max(1, Math.ceil((narrow ? 34 : 40) / colW));
    pts.forEach(function (p, i) {
      if ((n - 1 - i) % every) return;
      s += '<text x="' + f1(x(i)) + '" y="' + f1(y(0) + 18) + '" text-anchor="middle">' + esc(p.short || p.label || '') + '</text>';
    });
    s += '</g>';
    pts.forEach(function (p, i) {
      if (!p.note) return;
      var anchor = i > n - 3 ? 'end' : i < 2 ? 'start' : 'middle', text = narrow && p.noteShort ? p.noteShort : p.note;
      s += '<g><line x1="' + f1(x(i)) + '" x2="' + f1(x(i)) + '" y1="' + (T - 8) + '" y2="' + f1(y(0)) + '" stroke="' + COLOR.tip + '" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="' + f1(x(i) + (anchor === 'end' ? 4 : anchor === 'start' ? -4 : 0)) + '" y="' + (T - 12) + '" text-anchor="' + anchor + '" font-size="10.5" font-weight="600" fill="#6f5200">' + esc(text) + '</text></g>';
    });
    multiLineRuns(pts.map(function (p) { return p ? p.value : null; })).forEach(function (run) {
      var line = run.map(function (q, j) { return (j ? 'L' : 'M') + f1(x(q[0])) + ',' + f1(y(q[1])); }).join('');
      if (run.length > 1) {
        s += '<path d="' + line + 'L' + f1(x(run[run.length - 1][0])) + ',' + f1(y(0)) + 'L' + f1(x(run[0][0])) + ',' + f1(y(0)) + 'Z" fill="' + hexAlpha(col, .12) + '"/>' +
          '<path d="' + line + '" fill="none" stroke="' + col + '" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>';
      }
      run.forEach(function (q) {
        var p = pts[q[0]], end = q[0] === last;
        s += '<circle class="mc-news-pt" cx="' + f1(x(q[0])) + '" cy="' + f1(y(q[1])) + '" r="' + (end ? 5 : 3.5) + '" fill="' + (end ? col : '#ffffff') + '" stroke="' + (end ? '#ffffff' : col) + '" stroke-width="2"><title>' +
          esc((p.label || '') + ': ' + (p.text != null ? p.text : said(q[1]))) + '</title></circle>';
      });
    });
    return s + '</svg>';
  }
  mounts['news-card'] = function (el, d) {
    var views = d.views && d.views.length ? d.views : [{ kpi: d.kpi, chart: d.chart, caption: d.caption }], view = 0;
    var side = views.some(function (v) { return v && (v.kpi || v.chart); });
    el.classList.add('mc-news-box');   /* the element measures itself, so the card can stack in a narrow column */
    /* trends: false leaves the percentages in the text unmarked */
    function words(t) { return d.trends === false ? esc(t) : trendHtml(t); }
    function para(i) {
      var o = i && typeof i === 'object' ? i : { text: i };
      var text = o.text == null ? '' : String(o.text);
      /* a lead is followed by a space, unless the text goes on with a comma or a full stop */
      return '<p>' + (o.lead ? '<b>' + words(o.lead) + '</b>' + (text && !/^[,.;:!?)]/.test(text) ? ' ' : '') : '') + words(text) + '</p>';
    }
    function typeOf(v) { return v && v.chart && v.chart.type === 'bar' ? 'bar' : 'line'; }
    function frame() {
      var v = views[view] || {}, k = v.kpi || null, tone = newsKpiTone(k);
      var tabs = views.length > 1 ? '<div class="mc-seg mc-news-views" role="group" aria-label="' + esc((d.labels && d.labels.views) || 'Chart') + '">' + views.map(function (x, i) {
        var name = x.label || (x.kpi && x.kpi.label) || 'Chart ' + (i + 1);
        /* a tab says what it shows; viewTabs: "icons" draws a bar or a line mark instead, with the name as its tooltip */
        if (d.viewTabs !== 'icons') return '<button type="button" data-v="' + i + '" aria-pressed="' + (i === view ? 'true' : 'false') + '">' + esc(name) + '</button>';
        return '<button type="button" class="mc-news-ico" data-v="' + i + '" aria-pressed="' + (i === view ? 'true' : 'false') + '" aria-label="' + esc(name) + '" title="' + esc(name) + '">' +
          (typeOf(x) === 'bar' ? ICON.bars : ICON.trend) + '</button>';
      }).join('') + '</div>' : '';
      el.innerHTML = '<div class="mc-card mc-news' + (side ? '' : ' mc-news-solo') + '">' +
        '<div class="mc-news-text"><div class="mc-news-head"><h4>' + esc(d.label || 'News') + '</h4>' + (d.tag ? pillHtml(d.tag, d.tone || 'warn') : '') + '</div>' +
        '<div class="mc-news-body">' + (d.title ? '<p class="mc-news-title">' + words(d.title) + '</p>' : '') +
        '<div class="mc-news-copy">' + (d.text ? richText(d.text) : '') + (d.items || []).map(para).join('') + '</div></div>' +
        (d.footer ? '<p class="mc-news-foot">' + esc(d.footer) + '</p>' : '<span></span>') + '</div>' +
        (side ? '<div class="mc-news-side">' + tabs + '<div class="mc-news-top"><div class="mc-news-kpi">' + (k
          ? '<p class="mc-news-kpi-l">' + esc(k.label || '') + '</p><p class="mc-news-kpi-v"><b>' + esc(k.value == null ? '' : k.value) + '</b>' +
            (k.change != null && k.change !== '' ? '<span class="mc-pct mc-' + tone + '">' + esc(k.change) + '</span>' : '') + (k.note ? '<small>' + esc(k.note) + '</small>' : '') + '</p>'
          : '') + '</div></div>' +
          '<div class="mc-news-chart"></div>' + (v.caption ? '<p class="mc-cap">' + esc(v.caption) + '</p>' : '') + '</div>' : '') + '</div>';
    }
    function draw() {
      var box = el.querySelector('.mc-news-chart');
      if (!box) return;
      var W = box.clientWidth, H = box.clientHeight, v = views[view] || {};
      if (W < 120) return;   /* not laid out yet (hidden section): the observer redraws */
      box.innerHTML = !v.chart ? '' : typeOf(v) === 'bar' ? newsBarsSvg(v.chart, W, H) : newsLineSvg(v.chart, W, H);
    }
    function setView(i, quiet) {
      if (!(i >= 0 && i < views.length) || i === view) return;
      view = i; frame(); draw();
      if (!quiet) emit('mc:chart-view', { id: el.id || '', view: view });
    }
    el.addEventListener('click', function (ev) {
      var tab = ev.target && ev.target.closest ? ev.target.closest('.mc-news-views button') : null;
      if (!tab) return;
      setView(Number(tab.getAttribute('data-v')) || 0);
      var again = el.querySelector('.mc-news-views button[data-v="' + view + '"]');
      if (again) again.focus();
    });
    frame(); draw();
    root.addEventListener('resize', draw);
    root.addEventListener('load', draw);
    if (root.ResizeObserver) new root.ResizeObserver(draw).observe(el);
    return { draw: draw, view: function (i) { setView(i, true); }, currentView: function () { return view; } };
  };

  /* ---------------------------------------------------------------- activity-calendar
     What was done in a month. Counts on top, one per kind of work; under them the task table with every
     item as a finished task, one line each. The Calendar view puts the month at the table's left: square
     days, shaded by how much was done on them, with the table as tall as the month. A click on a day shows
     that day in the table (again: the whole month). The Tasks view gives the table the whole width. The card is as
     tall in one view as in the other.
     Work without a day on record (totals) is counted and is one task, but has no day in the calendar. */
  var WEEKDAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  var ACT_GREENS = ['#12793a', '#1f9d55', '#00937a', '#4aa86f', '#7dbb8f'];
  /* The month is 300px wide in the Calendar view: seven square days with 4px between them, under a row of
     weekday names. The body, and the list beside the month, are as tall as the month's weeks. */
  var ACT_CELL = (300 - 6 * 4) / 7, ACT_WEEKDAYS = 18;
  function activityBodyHeight(weeks) { return Math.round(ACT_WEEKDAYS + (weeks || 0) * (ACT_CELL + 4)); }
  /* The weeks of a month (pure): rows of seven, a day number or null for the days of other months.
     month is YYYY-MM; weekStart "monday" starts the rows on Monday, else on Sunday. */
  function calendarWeeks(month, weekStart) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m || +m[2] < 1 || +m[2] > 12) return [];
    var y = +m[1], mo = +m[2] - 1, first = new Date(Date.UTC(y, mo, 1)).getUTCDay(), days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    var lead = (first - (weekStart === 'monday' ? 1 : 0) + 7) % 7, cells = [], weeks = [], i;
    for (i = 0; i < lead; i++) cells.push(null);
    for (i = 1; i <= days; i++) cells.push(i);
    while (cells.length % 7) cells.push(null);
    for (i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }
  /* A month's items by day (pure): { day: [item, ...] }, in the order given. Items of other months are left out. */
  function activityByDay(items, month) {
    var by = {};
    (items || []).forEach(function (it) {
      var d = String((it && it.date) || ''), day = Number(d.slice(8, 10));
      if (d.slice(0, 7) !== String(month) || !(day >= 1 && day <= 31)) return;
      (by[day] = by[day] || []).push(it);
    });
    return by;
  }
  /* The kinds of work of a card (pure), in order: the types (work with a day) and then the totals (work
     without one). count is how much of it was done; a kind without a colour takes the next shade of green. */
  function activityKinds(d) {
    var month = String(d.month || ''), kinds = [];
    (d.types || []).forEach(function (t) {
      if (!t || t.id == null) return;
      var n = (d.items || []).filter(function (it) { return it && String(it.type) === String(t.id) && String(it.date || '').slice(0, 7) === month; }).length;
      kinds.push({ key: 'type:' + t.id, id: String(t.id), dated: true, count: n, label: t.title || t.plural || t.label || '',
        chip: t.chip || t.label || '', one: t.label || 'item', many: t.plural || (t.label || 'item') + 's', note: t.note || '', color: t.color || '' });
    });
    (d.totals || []).forEach(function (t, i) {
      if (!t) return;
      kinds.push({ key: 'total:' + i, dated: false, count: Number(t.value) || 0, value: t.value, label: t.label || '', chip: t.chip || t.label || '',
        note: t.note || '', color: t.color || '' });
    });
    kinds.forEach(function (k, i) { if (!k.color) k.color = ACT_GREENS[i % ACT_GREENS.length]; });
    return kinds;
  }
  /* The task table's groups for a tab and a day (pure): a kind's dated items as finished tasks, and one finished
     task per total. tab is "all" or a kind's key; day, when set, keeps that day only (so no totals). */
  function activityTasks(d, tab, day, openLabel) {
    var month = String(d.month || ''), short = (MONTH_NAMES[Number(month.slice(5, 7)) - 1] || '').slice(0, 3), groups = [];
    activityKinds(d).forEach(function (k) {
      if (tab && tab !== 'all' && tab !== k.key) return;
      var g = { title: k.chip, color: k.color, tasks: [] };
      if (k.dated) {
        (d.items || []).forEach(function (it, i) {
          if (!it || String(it.type) !== k.id || String(it.date || '').slice(0, 7) !== month) return;
          var n = Number(String(it.date).slice(8, 10));
          if (day != null && n !== Number(day)) return;
          var task = { id: 'act-' + i, title: it.title, done: true, date: short + ' ' + n };
          if (it.note) task.description = it.note;
          if (it.href) task.links = [{ label: openLabel || 'Open', href: it.href }];
          g.tasks.push(task);
        });
      } else if (day == null) {
        /* "135 articles updated", but "16 AI citations live": only a plain first word loses its capital */
        var name = k.label, said = /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
        var one = { id: 'act-' + k.key.replace(':', '-'), title: (typeof k.value === 'number' ? num(k.value) : k.value) + ' ' + said, done: true };
        if (k.note) one.description = k.note;
        g.tasks.push(one);
      }
      if (g.tasks.length) groups.push(g);
    });
    return groups;
  }
  mounts['activity-calendar'] = function (el, d) {
    var month = String(d.month || ''), labels = d.labels || {}, kinds = activityKinds(d), weeks = calendarWeeks(month, d.weekStart);
    var L = function (k, fallback) { return labels[k] || fallback; };
    var names = d.weekStart === 'monday' ? WEEKDAY_NAMES.slice(1).concat(WEEKDAY_NAMES.slice(0, 1)) : WEEKDAY_NAMES;
    var monthName = MONTH_NAMES[Number(month.slice(5, 7)) - 1] || '';
    var view = d.view === 'tasks' ? 'tasks' : 'calendar', day = null, typeById = {}, bodyH = activityBodyHeight(weeks.length);
    kinds.forEach(function (k) { if (k.dated) typeById[k.id] = k; });
    var by = activityByDay((d.items || []).filter(function (it) { return it && has(typeById, String(it.type)); }), month), max = 0, n;
    for (n in by) { if (has(by, n) && by[n].length > max) max = by[n].length; }
    el.classList.add('mc-act-box');
    /* "10 new articles, 2 backlinks": a day's work in words */
    function words(list) {
      var c = {}, keys = [];
      list.forEach(function (it) { var id = String(it.type); if (!has(c, id)) { c[id] = 0; keys.push(id); } c[id] += 1; });
      return keys.map(function (id) { var k = typeById[id] || {}; return c[id] + ' ' + (c[id] === 1 ? k.one || 'item' : k.many || 'items'); }).join(', ');
    }
    function drawCal() {
      el.querySelector('.mc-act-grid').innerHTML = names.map(function (w) { return '<span class="mc-act-wd">' + esc(w) + '</span>'; }).join('') + weeks.map(function (w) {
        return w.map(function (c) {
          if (c == null) return '<span class="mc-act-cell mc-act-out"></span>';
          var list = by[String(c)] || [];
          if (!list.length) return '<span class="mc-act-cell"><i>' + c + '</i></span>';
          return '<button type="button" class="mc-act-cell mc-act-on" data-day="' + c + '" aria-pressed="' + (c === day ? 'true' : 'false') + '" style="--mc-heat-p:' + Math.round(18 + 52 * list.length / max) + '%" title="' +
            esc(monthName + ' ' + c + ': ' + words(list)) + '"><i>' + c + '</i><b>' + list.length + '</b></button>';
        }).join('');
      }).join('');
    }
    /* a day narrows the table only while the calendar is there to show which day it is */
    function shownDay() { return view === 'calendar' ? day : null; }
    function tableData() {
      return {
        title: '', tabs: false, wrap: false, remember: false, storageKey: 'activity-' + month, maxHeight: bodyH - 2, groupColumn: view === 'tasks',
        columns: [{ key: 'date', label: L('date', 'Date') }],
        labels: { group: L('type', 'Type'), none: shownDay() == null ? L('none', 'Nothing here.') : L('noneDay', 'Nothing on this day.') },
        groups: activityTasks(d, 'all', shownDay(), L('open', 'Open'))
      };
    }
    /* the table is the task table itself, drawn again for the day and for the room it has */
    function drawTable() {
      var box = el.querySelector('.mc-act-table');
      box.innerHTML = '<div></div>';
      mounts['task-table'](box.firstChild, tableData());
    }
    function frame() {
      var stats = kinds.map(function (k) {
        return '<span class="mc-act-stat"><i style="background:' + esc(cssColor(k.color)) + '"></i><b>' + esc(k.dated || typeof k.value === 'number' ? num(k.count) : k.value) + '</b><span>' + esc(k.label) + '</span>' +
          (k.note ? pillHtml(k.note, 'info') : '') + '</span>';
      }).join('');
      el.innerHTML = '<div class="mc-card mc-act" data-view="' + view + '" style="--mc-act-h:' + bodyH + 'px"><div class="mc-card-head mc-act-head"><h4>' + esc(d.title || '') + '</h4>' +
        '<div class="mc-seg mc-act-views" role="group" aria-label="' + esc(L('view', 'View')) + '">' +
        '<button type="button" data-view="calendar" aria-pressed="' + (view === 'calendar' ? 'true' : 'false') + '">' + esc(L('calendar', 'Calendar')) + '</button>' +
        '<button type="button" data-view="tasks" aria-pressed="' + (view === 'tasks' ? 'true' : 'false') + '">' + esc(L('tasks', 'Tasks')) + '</button></div></div>' +
        (stats ? '<div class="mc-act-stats">' + stats + '</div>' : '') +
        '<div class="mc-act-body"><div class="mc-act-month" style="--mc-heat:' + esc(cssColor(d.color || 'visits')) + '"><div class="mc-act-grid"></div></div>' +
        '<div class="mc-act-table"></div></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '') + '</div>';
      drawCal(); drawTable();
    }
    function setView(v) {
      if ((v !== 'calendar' && v !== 'tasks') || v === view) return;
      view = v;
      el.querySelector('.mc-act').setAttribute('data-view', v);
      [].forEach.call(el.querySelectorAll('.mc-act-views button'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-view') === v ? 'true' : 'false'); });
      drawTable();   /* the Type column shows only where the table has the whole width */
    }
    /* a day shows that day in the table; the same day again, or null, shows the whole month */
    function select(c) {
      var next = c == null || Number(c) === day ? null : Number(c);
      if (next != null && !has(by, String(next))) return false;
      day = next;
      drawCal(); drawTable();
      return true;
    }
    el.addEventListener('click', function (ev) {
      if (!ev.target.closest) return;
      var v = ev.target.closest('.mc-act-views button'), c = ev.target.closest('.mc-act-on');
      if (v) setView(v.getAttribute('data-view'));
      else if (c) { var at = Number(c.getAttribute('data-day')); select(at); var cell = el.querySelector('.mc-act-on[data-day="' + at + '"]'); if (cell) cell.focus(); }
    });
    frame();
    return { view: setView, currentView: function () { return view; }, select: select, selected: function () { return day; }, tasks: function () { return tableData(); } };
  };

  /* ---------------------------------------------------------------- copy-block
     A prompt, a snippet or any text to copy: a label, a Copy button, and the text in a box
     that scrolls inside a maximum height. The text is JSON ("text") or a child
     <script type="text/plain">, which needs no escaping. */
  function copyToClipboard(text, done) {
    function fallback() {
      try {
        var ta = doc.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        doc.body.appendChild(ta); ta.select();
        var ok = doc.execCommand('copy');
        doc.body.removeChild(ta);
        done(!!ok);
      } catch (err) { done(false); }
    }
    var clip = root.navigator && root.navigator.clipboard;
    if (clip && clip.writeText) clip.writeText(text).then(function () { done(true); }, fallback); else fallback();
  }
  mounts['copy-block'] = function (el, d) {
    var plain = plainText(el);
    var text = d.text != null ? String(d.text) : (plain || '');
    var label = d.label || el.getAttribute('data-label') || '';
    var max = d.maxHeight != null ? d.maxHeight : el.getAttribute('data-max-height');
    var wrap = d.wrap != null ? d.wrap !== false : el.getAttribute('data-wrap') !== 'false';
    el.innerHTML = '<div class="mc-copy"><div class="mc-copy-head">' + (label ? '<span class="mc-copy-label">' + esc(label) + '</span>' : '<span></span>') +
      '<button type="button" class="mc-btn mc-copy-btn">' + ICON.copy + '<span>' + esc(d.copyLabel || 'Copy') + '</span></button></div>' +
      '<pre tabindex="0"' + (wrap ? ' class="mc-wrap"' : '') + (label ? ' aria-label="' + esc(label) + '"' : '') + '></pre></div>';
    var pre = el.querySelector('pre'), btn = el.querySelector('.mc-copy-btn'), word = btn.querySelector('span'), timer = null;
    pre.textContent = text;
    if (max != null && max !== '') pre.style.maxHeight = /^\d+(\.\d+)?$/.test(String(max)) ? max + 'px' : String(max);
    btn.addEventListener('click', function () {
      copyToClipboard(text, function (ok) {
        word.textContent = ok ? 'Copied' : 'Copy failed';
        root.clearTimeout(timer);
        timer = root.setTimeout(function () { word.textContent = d.copyLabel || 'Copy'; }, 1200);
      });
    });
    return { text: function () { return text; } };
  };

  /* ---------------------------------------------------------------- handover-chart (pure + mount)
     Two daily series stacked, one handing over to the other: the pages of a directory that moved, a
     site that switched to www, a template rolled out page by page. "from" is drawn first, "to" on top,
     so the whole stays readable while the share moves. Markers are dated lines with a label. */
  function handoverTotals(d) {
    var S = d.series || [], last = S.length ? S[S.length - 1] : { from: 0, to: 0 };
    var sum = function (k) { return S.reduce(function (a, p) { return a + (Number(p[k]) || 0); }, 0); };
    return { from: Number(last.from) || 0, to: Number(last.to) || 0, fromSum: sum('from'), toSum: sum('to'), days: S.length };
  }
  function handoverSvg(d, W) {
    var H = d.height || 220, S = d.series || [], m = { l: 36, r: 14, t: 18, b: 26 }, n = S.length;
    if (!n) return '';
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var tops = S.map(function (p) { return (Number(p.from) || 0) + (Number(p.to) || 0); });
    var max = Math.max.apply(null, tops);
    var step = niceStep(max || 1, 4), ymax = (Math.floor(max / step) + 1) * step;
    var x = function (i) { return n > 1 ? m.l + i * iw / (n - 1) : m.l + iw / 2; };
    var y = function (v) { return m.t + ih - v / ymax * ih; };
    var fromCol = colorOf((d.from || {}).color, COLOR.before), toCol = colorOf((d.to || {}).color, COLOR.clicks);
    var pt = function (i, v) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); };
    var fromTop = S.map(function (p, i) { return pt(i, Number(p.from) || 0); });
    var bothTop = S.map(function (p, i) { return pt(i, tops[i]); });
    var base = S.map(function (p, i) { return pt(i, 0); });
    var area = function (top, bottom) { return top.join(' ') + ' ' + bottom.slice().reverse().join(' '); };
    var g = '';
    for (var t = 0; t <= ymax + 1e-9; t += step) {
      g += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" stroke="' + COLOR.hair + '"/>' +
        '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end" font-family="' + FONT + '" font-size="11" fill="' + COLOR.ink3 + '">' + fy(t) + '</text>';
    }
    var every = n > 20 ? 4 : n > 10 ? 2 : 1, xs = '';
    for (var i = 0; i < n; i += every) {
      xs += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-family="' + FONT + '" font-size="11" fill="' + COLOR.ink3 + '">' + esc(dayLabel(S[i].date)) + '</text>';
    }
    var marks = '';
    (d.markers || []).forEach(function (mk, k) {
      var at = -1;
      for (var j = 0; j < n; j++) { if (S[j].date >= mk.date) { at = j; break; } }
      if (at < 0) return;
      var right = x(at) > W * 0.6, lx = right ? x(at) - 5 : x(at) + 5;
      marks += '<line x1="' + x(at).toFixed(1) + '" x2="' + x(at).toFixed(1) + '" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="' + COLOR.pos + '" stroke-dasharray="3 3"/>' +
        '<text x="' + lx.toFixed(1) + '" y="' + (m.t + 10 + k * 0) + '" text-anchor="' + (right ? 'end' : 'start') + '" font-family="' + FONT + '" font-size="11" fill="' + COLOR.ink2 + '">' + esc(mk.label || '') + '</text>';
    });
    var label = esc((d.title || 'Handover') + ': ' + S.length + ' days');
    return '<svg class="mc-hand-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + label + '">' + g +
      '<polygon class="mc-hand-from" points="' + area(fromTop, base) + '" fill="' + fromCol + '" fill-opacity=".28"/>' +
      '<polygon class="mc-hand-to" points="' + area(bothTop, fromTop) + '" fill="' + toCol + '" fill-opacity=".18"/>' +
      '<polyline points="' + fromTop.join(' ') + '" fill="none" stroke="' + fromCol + '" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<polyline points="' + bothTop.join(' ') + '" fill="none" stroke="' + toCol + '" stroke-width="1.5" stroke-linejoin="round"/>' +
      marks + xs + '<circle cx="' + x(n - 1).toFixed(1) + '" cy="' + y(tops[n - 1]).toFixed(1) + '" r="3.5" fill="' + toCol + '"/></svg>';
  }
  function dayLabel(iso) {
    var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || '');
    if (!m) return iso || '';
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + Number(m[3]);
  }
  mounts['handover-chart'] = function (el, d) {
    var tot = handoverTotals(d), unit = d.unit || '';
    var fromCol = colorOf((d.from || {}).color, COLOR.before), toCol = colorOf((d.to || {}).color, COLOR.clicks);
    var sw = function (col) { return '<i style="background:' + hexAlpha(col, .25) + ';box-shadow:inset 0 0 0 1px ' + col + '"></i>'; };
    var legend = '<span class="mc-k">' + sw(fromCol) + esc((d.from || {}).label || 'From') + '</span><span class="mc-k">' + sw(toCol) + esc((d.to || {}).label || 'To') + '</span>' +
      (d.series && d.series.length ? '<span class="mc-k mc-hand-last">' + esc(dayLabel(d.series[d.series.length - 1].date)) + ': ' + num(tot.from) + ' ' + esc((d.from || {}).short || 'from') + ', ' + num(tot.to) + ' ' + esc((d.to || {}).short || 'to') + (unit ? ' ' + esc(unit) : '') + '</span>' : '');
    el.classList.add('mc-card', 'mc-hand');
    el.innerHTML = (d.title ? '<div class="mc-card-head"><h4>' + esc(d.title) + '</h4></div>' : '') +
      (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
      '<div class="mc-chart-wrap"><div class="mc-chart mc-hand-chart"></div></div>' +
      '<div class="mc-legend">' + legend + '</div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
    var box = el.querySelector('.mc-hand-chart');
    function draw() {
      var W = box.clientWidth;
      if (!W) return;
      box.innerHTML = handoverSvg(d, W);
    }
    draw();
    root.addEventListener('resize', draw);
    root.addEventListener('load', draw);
    if (root.ResizeObserver) new root.ResizeObserver(draw).observe(box);
    return { draw: draw, totals: function () { return handoverTotals(d); } };
  };

  /* ---------------------------------------------------------------- pair-table (pure + mount)
     One row per thing that exists in two states, side by side: its "from" state and its "to" state,
     each with a value, the value a period earlier and an optional position; then both together
     against a baseline, a paired bar, a stacked trend and status pills. For a page that moved
     address, a post that was rewritten, anything with a before and an after that both still count. */
  function stackSpark(from, to, opt) {
    var o = { w: 96, h: 22, fromColor: COLOR.before, toColor: COLOR.clicks };
    for (var k in (opt || {})) { if (has(opt, k)) o[k] = opt[k]; }
    var n = Math.max((from || []).length, (to || []).length);
    if (!n) return '';
    var f = function (i) { return Number((from || [])[i]) || 0; }, t = function (i) { return Number((to || [])[i]) || 0; };
    var max = 0;
    for (var i = 0; i < n; i++) max = Math.max(max, f(i) + t(i));
    if (!max) max = 1;
    var x = function (i) { return (n > 1 ? i * o.w / (n - 1) : o.w / 2).toFixed(1); };
    var y = function (v) { return (o.h - 1 - (o.h - 3) * v / max).toFixed(1); };
    var fromTop = [], bothTop = [], base = [];
    for (var j = 0; j < n; j++) { fromTop.push(x(j) + ',' + y(f(j))); bothTop.push(x(j) + ',' + y(f(j) + t(j))); base.push(x(j) + ',' + (o.h - 1)); }
    var area = function (top, bottom) { return top.join(' ') + ' ' + bottom.slice().reverse().join(' '); };
    return '<svg class="mc-pair-spark" viewBox="0 0 ' + o.w + ' ' + o.h + '" width="' + o.w + '" height="' + o.h + '" aria-hidden="true">' +
      '<polygon points="' + area(fromTop, base) + '" fill="' + o.fromColor + '" fill-opacity=".45"/>' +
      '<polygon points="' + area(bothTop, fromTop) + '" fill="' + o.toColor + '" fill-opacity=".35"/></svg>';
  }
  /* What each row shows (pure): the two values, their sum, the change on the baseline, and the bar widths. */
  function pairRows(d) {
    var rows = (d.rows || []).map(function (r) {
      var from = r.from || {}, to = r.to || {};
      var fv = Number(from.value) || 0, tv = Number(to.value) || 0, both = fv + tv;
      var before = r.before == null ? null : Number(r.before);
      var v = before > 0 ? (both - before) / before * 100 : 0;
      var change = before == null ? '' : before > 0 ? (v >= 0 ? '+' : MINUS) + Math.abs(Math.round(v)) + '%' : both > 0 ? 'new' : '';
      return { row: r, label: r.label || '', from: fv, to: tv, both: both, before: before, change: change,
        tone: !change || change === 'new' ? (change === 'new' ? 'up' : 'flat') : isDown(change) ? 'down' : 'up' };
    });
    var key = d.sort === false ? null : (d.sortBy || 'both');
    if (key) rows.sort(function (a, b) { return (b[key] - a[key]) || a.label.localeCompare(b.label); });
    var top = Math.max.apply(null, rows.map(function (r) { return r.both; }).concat([1]));
    rows.forEach(function (r) { r.fromW = r.from / top * 100; r.toW = r.to / top * 100; });
    return rows;
  }
  mounts['pair-table'] = function (el, d) {
    var C = d.columns || {}, L = d.labels || {}, unit = d.unit || '';
    var fromL = (d.from || {}).label || 'From', toL = (d.to || {}).label || 'To';
    var fromCol = colorOf((d.from || {}).color, COLOR.before), toCol = colorOf((d.to || {}).color, COLOR.clicks);
    var beforeL = (d.before || {}).label || 'before';
    var pos = function (v) { return v == null || v === '' ? '—' : f1(Number(v)); };
    var side = function (s, cls) {
      s = s || {};
      var was = s.was == null ? '' : '<span class="mc-pair-was">' + num(Number(s.was) || 0) + ' ' + esc(L.was || 'before') + '</span>';
      return '<td class="mc-r mc-pair-v ' + cls + '"><b>' + num(Number(s.value) || 0) + '</b>' + was + '</td>' +
        (d.position === false ? '' : '<td class="mc-r mc-pair-pos ' + cls + '">' + pos(s.position) + '</td>');
    };
    function render() {
      var rows = pairRows(d);
      el.classList.add('mc-card', 'mc-pair');
      var posH = d.position === false ? '' : '<th class="mc-r mc-pair-h-from">' + esc(C.position || 'Pos.') + '</th>';
      var posH2 = d.position === false ? '' : '<th class="mc-r mc-pair-h-to">' + esc(C.position || 'Pos.') + '</th>';
      el.innerHTML = (d.title || d.hint ? '<div class="mc-card-head"><h4>' + esc(d.title || '') + (rows.length ? ' <span class="mc-pair-n">' + rows.length + '</span>' : '') + '</h4></div>' : '') +
        (d.hint ? '<p class="mc-card-hint">' + esc(d.hint) + '</p>' : '') +
        '<div class="mc-tw mc-pair-wrap"' + (d.maxHeight ? ' style="max-height:' + esc(d.maxHeight) + '"' : '') + '><table class="mc-table mc-pair-table"><thead><tr>' +
        '<th>' + esc(C.item || 'Item') + '</th>' +
        '<th class="mc-r mc-pair-h-from" style="--mc-c:' + esc(fromCol) + '">' + esc(fromL) + '</th>' + posH +
        '<th class="mc-pair-arrow"></th>' +
        '<th class="mc-r mc-pair-h-to" style="--mc-c:' + esc(toCol) + '">' + esc(toL) + '</th>' + posH2 +
        '<th>' + esc(C.bars || fromL + ' vs ' + toL) + '</th>' +
        '<th class="mc-r">' + esc(C.both || 'Both') + '</th>' +
        (d.trend === false ? '' : '<th>' + esc(C.trend || 'Trend') + '</th>') +
        (rows.some(function (r) { return (r.row.tags || []).length; }) ? '<th>' + esc(C.status || 'Status') + '</th>' : '') +
        '</tr></thead><tbody>' + (rows.length ? rows.map(function (r) {
          var x = r.row, name = x.href ? '<a href="' + esc(x.href) + '" target="_blank" rel="noopener">' + esc(r.label) + '</a>' : esc(r.label);
          var tags = (x.tags || []).map(function (t) { return pillHtml(t.label, t.tone || 'neutral', t.title); }).join(' ');
          return '<tr>' +
            '<td class="mc-pair-item">' + name + (x.sub ? '<div class="mc-pair-sub">' + esc(x.sub) + '</div>' : '') + '</td>' +
            side(x.from, 'mc-pair-from') + '<td class="mc-pair-arrow">' + ARROW + '</td>' + side(x.to, 'mc-pair-to') +
            '<td class="mc-pair-bars"><div style="width:' + r.fromW.toFixed(1) + '%;background:' + esc(fromCol) + '"></div><div style="width:' + r.toW.toFixed(1) + '%;background:' + esc(toCol) + '"></div></td>' +
            '<td class="mc-r mc-pair-both"><b>' + num(r.both) + '</b>' + (r.change ? '<span class="mc-pair-was"><span class="mc-pct mc-' + r.tone + '">' + esc(r.change) + '</span> vs ' + (r.before == null ? '' : num(r.before) + ' ') + esc(beforeL) + '</span>' : '') + '</td>' +
            (d.trend === false ? '' : '<td class="mc-pair-trend">' + stackSpark((x.from || {}).series, (x.to || {}).series, { fromColor: fromCol, toColor: toCol }) + '</td>') +
            (tags || rows.some(function (q) { return (q.row.tags || []).length; }) ? '<td class="mc-pair-tags">' + tags + '</td>' : '') +
            '</tr>';
        }).join('') : '<tr><td colspan="9" class="mc-pair-none">' + esc(L.none || 'Nothing to compare yet.') + '</td></tr>') +
        '</tbody></table></div>' + (d.caption ? '<p class="mc-cap">' + esc(d.caption) + '</p>' : '');
    }
    render();
    return { render: render, rows: function () { return pairRows(d); } };
  };

  /* ---------------------------------------------------------------- public */
  root.HostComponents = {
    version: VERSION,
    mount: mount,
    mountAll: mountAll,
    get: function (id) { return instances[id] || null; },
    names: Object.keys(mounts),
    render: {
      sparkline: sparkline, sparkArea: sparkArea, barChartSvg: barChartSvg, lineChartSvg: lineChartSvg, multiLineSvg: multiLineSvg, calloutHtml: calloutHtml, notePoints: notePoints, multiLineRuns: multiLineRuns, niceScale: niceScale,
      clientBarsSvg: clientBarsSvg,
      clientBarsScale: clientBarsScale, drillScale: drillScale, pageBreakdown: pageBreakdown, sortPages: sortPages, filterArticles: filterArticles, shareRows: shareRows, richText: richText, taskSummary: taskSummary, impactLevel: impactLevel, impactHtml: impactHtml, teamColor: teamColor, taskTypeChip: taskTypeChip, keywordShows: keywordShows, keywordMetric: keywordMetric, updateDays: updateDays, updateChips: updateChips, trendSpark: trendSpark, articleWow: articleWow, goalProgress: goalProgress, goalWithTasks: goalWithTasks, goalFacts: goalFacts, perfSpark: perfSpark, personInitials: personInitials, personColor: personColor, milestoneView: milestoneView, articleRows: articleRows, sortArticles: sortArticles, kpiView: kpiView, niceStep: niceStep,
      lineChartLanes: lineChartLanes, withView: withView, rankView: rankView, liftCell: liftCell, heatLevel: heatLevel, monthTabsView: monthTabsView, prioritiesAsGoals: prioritiesAsGoals, newsBarsSvg: newsBarsSvg, newsLineSvg: newsLineSvg, calendarWeeks: calendarWeeks, activityByDay: activityByDay, activityKinds: activityKinds, activityBodyHeight: activityBodyHeight, activityTasks: activityTasks, newsKpiTone: newsKpiTone, trendParts: trendParts, trendHtml: trendHtml, shortNumber: shortNumber, spreadLabels: spreadLabels, multiLineGeometry: multiLineGeometry,
      handoverSvg: handoverSvg, handoverTotals: handoverTotals, pairRows: pairRows, stackSpark: stackSpark
    }
  };
  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { mountAll(); });
    else mountAll();
  }
})(typeof window !== 'undefined' ? window : globalThis);
