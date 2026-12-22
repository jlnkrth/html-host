/* Client report shell, served as /html/client-shell.js.
 *
 * The host injects it into reports that belong to a client (metadata.clientSlug + reportType). It gives
 * every client report the same navigation:
 *   - a sidebar with the report's table of contents and, under it, the client's latest reports;
 *     on small screens, where the page stacks the sidebar above its content, a row of section tabs
 *     on the right of the open section's heading instead;
 *   - one section shown at a time;
 *   - large previous / next buttons at the end of each section that continue into the neighbouring report
 *     (by report date) on the first and last section.
 *
 * Sections come from the page: `section[data-nav-title]` (the contract for new reports), else `section.sec`,
 * else `main section[id]`, else (flat documents such as the Q4 plan) each `h2` directly in `main` with the
 * content under it, wrapped into a generated section; links keep using the heading's own anchor. A page's own sidebar (`nav#toc` / `nav.toc`) is replaced in place, keeping its id
 * and grid slot, and its own `nav.secnav` pagers are removed. Plain ES5 + fetch, no dependencies.
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var cfg = {
    client: (script && script.getAttribute('data-client')) || '',
    slug: (script && script.getAttribute('data-slug')) || '',
    archive: (script && script.getAttribute('data-archive')) || '',
    title: (script && script.getAttribute('data-title')) || '',
    date: (script && script.getAttribute('data-date')) || '',
    url: (script && script.getAttribute('data-url')) || '',
    created: (script && script.getAttribute('data-created')) || '',
  };
  var MAX_ARCHIVE = 6;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ARROW_L = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
    + 'stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';
  var ARROW_R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
    + 'stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

  var secs = [];
  var current = null;
  var pager = null;
  var column = null;
  var layoutQueued = false;
  // The gap under the pager cards and the sidebar: the same as the host header's gap above its menu.
  var BOTTOM_GAP = 24;
  var nav = null;
  var slotMark = null;    // keeps the sidebar's place in the page while it sits in a section as tabs
  var measuredAt = -1;    // the window width the sidebar's slot was last measured at
  var older = null;   // the previous report by date
  var newer = null;   // the next report by date

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function textOf(el) {
    return ((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    var label = MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]);
    return Number(m[1]) === new Date().getFullYear() ? label : label + ', ' + m[1];
  }

  /** Flat documents: wrap each h2 in main (or article) and what follows it, up to the next h2. */
  function wrapByHeadings() {
    var root = document.querySelector('main') || document.querySelector('article');
    if (!root) return [];
    var heads = [].slice.call(root.children).filter(function (el) { return el.tagName === 'H2'; });
    if (heads.length < 2) return [];
    // The sections get a stage of their own: it becomes the flex column (see findColumn),
    // so what comes before them (title, meta line) keeps its normal flow. The first h2's
    // top margin moves onto the stage, where it still collapses with the margin above.
    var stage = document.createElement('div');
    stage.className = 'mcs-stage';
    stage.style.marginTop = (parseFloat(window.getComputedStyle(heads[0]).marginTop) || 0) + 'px';
    root.insertBefore(stage, heads[0]);
    return heads.map(function (head, i) {
      var sec = document.createElement('section');
      sec.className = 'mcs-gen';
      sec.id = 'mcs-' + (head.id || 'section-' + (i + 1));
      sec.setAttribute('data-nav-title', textOf(head));
      if (head.id) sec.setAttribute('data-mcs-anchor', head.id);
      stage.appendChild(sec);
      var node = head;
      while (node && !(node !== head && node.nodeType === 1 && node.tagName === 'H2')) {
        var next = node.nextSibling;
        sec.appendChild(node);
        node = next;
      }
      return sec;
    });
  }

  function findSections() {
    var list = [].slice.call(document.querySelectorAll('section[data-nav-title]'));
    if (!list.length) list = [].slice.call(document.querySelectorAll('section.sec'));
    if (!list.length) list = [].slice.call(document.querySelectorAll('main section[id], body > section[id]'));
    if (!list.length) list = wrapByHeadings();
    // Top-level sections only: a section inside another one is part of its parent.
    list = list.filter(function (sec) {
      return !list.some(function (other) { return other !== sec && other.contains(sec); });
    });
    return list.map(function (el, i) {
      if (!el.id) el.id = 'section-' + (i + 1);
      var heading = el.querySelector('h2') || el.querySelector('h1, h3');
      return {
        el: el,
        id: el.id,
        anchor: el.getAttribute('data-mcs-anchor') || el.id,
        title: el.getAttribute('data-nav-title') || textOf(heading) || el.id,
        count: el.getAttribute('data-nav-count') || '',
      };
    });
  }

  function sectionById(id) {
    for (var i = 0; i < secs.length; i += 1) if (secs[i].id === id) return secs[i];
    return null;
  }

  function buildNav() {
    var el = document.createElement('nav');
    el.className = 'host-client-shell';
    el.setAttribute('aria-label', 'Report navigation');
    el.innerHTML = '<button type="button" class="mcs-toggle" aria-expanded="false">Contents and reports</button>'
      + '<div class="mcs-body">'
      + '<div class="mcs-head"><span class="mcs-client"></span><span class="mcs-report">' + esc(document.title) + '</span></div>'
      + '<ol class="mcs-toc">' + secs.map(function (s) {
        return '<li><a href="#' + esc(s.anchor) + '" data-mcs-sec="' + esc(s.id) + '"><span class="mcs-t">' + esc(s.title) + '</span>'
          + (s.count ? '<span class="mcs-ct">' + esc(s.count) + '</span>' : '') + '</a></li>';
      }).join('') + '</ol>'
      + '<div class="mcs-archive" hidden><p class="mcs-h">Reports</p><ol class="mcs-reports"></ol></div>'
      + '</div>';
    return el;
  }

  function placeNav() {
    var old = document.querySelector('nav#toc') || document.querySelector('nav.toc');
    if (old) {
      // Same slot and id, so the page's own layout code (e.g. alignNav on #toc) keeps working.
      if (old.id) nav.id = old.id;
      old.parentNode.replaceChild(nav, old);
      nav.classList.add('mcs-slot');
      slotMark = document.createComment('mcs-slot');
      nav.parentNode.insertBefore(slotMark, nav);
      return;
    }
    var first = secs[0].el;
    first.parentNode.insertBefore(nav, first);
    nav.classList.add('mcs-inline');
  }

  /**
   * Pages stack their sidebar above the content at their own breakpoints (the
   * weekly at 860px, the Q4 plan at 1180px). When the shell's slot spans the
   * page instead of sitting in a side column, the sidebar turns into tabs and
   * moves into the open section (placeTabs). The slot is measured with the
   * sidebar back in it, once per window width.
   */
  function updateStacked() {
    if (!nav || !slotMark) return;
    // The layout width, not innerWidth: a phone that zooms out on a wide page reports a larger innerWidth.
    var page = document.documentElement.clientWidth;
    if (page === measuredAt) return;
    measuredAt = page;
    var focused = nav.contains(document.activeElement) ? document.activeElement : null;
    if (nav.previousSibling !== slotMark) slotMark.parentNode.insertBefore(nav, slotMark.nextSibling);
    nav.classList.remove('mcs-tabs');
    nav.classList.remove('mcs-in-bar');
    nav.classList.add('mcs-slot');
    if (nav.getBoundingClientRect().width > Math.min(420, page * 0.5)) {
      nav.classList.remove('mcs-slot');
      nav.classList.add('mcs-tabs');
      placeTabs();
    }
    // Moving the sidebar drops the keyboard focus from the link the reader is on.
    if (focused && document.activeElement !== focused) { try { focused.focus({ preventScroll: true }); } catch (err) { /* old browsers */ } }
  }

  /**
   * The tabs sit in the open section: at the end of its heading row (.bar, where
   * a report keeps its controls), so they are right-aligned beside the title and
   * wrap under it on phones; a section without one gets them above its content.
   */
  function placeTabs() {
    if (!nav || !current || !nav.classList.contains('mcs-tabs')) return;
    var sec = current.el;
    var bar = null;
    for (var i = 0; i < sec.children.length; i += 1) {
      if (sec.children[i].classList.contains('bar')) { bar = sec.children[i]; break; }
    }
    nav.classList.toggle('mcs-in-bar', !!bar);
    if (bar) { if (nav.parentNode !== bar || bar.lastElementChild !== nav) bar.appendChild(nav); }
    else if (sec.firstElementChild !== nav) sec.insertBefore(nav, sec.firstChild);
    revealTab();
  }

  /** A row of tabs wider than a phone scrolls sideways: keep the open section's tab in view. */
  function revealTab() {
    var row = nav.querySelector('.mcs-toc');
    var link = nav.querySelector('.mcs-toc a[aria-current="true"]');
    if (!row || !link || row.scrollWidth <= row.clientWidth) return;
    var box = row.getBoundingClientRect();
    var tab = link.getBoundingClientRect();
    if (tab.left < box.left) row.scrollLeft -= box.left - tab.left + 2;
    else if (tab.right > box.right) row.scrollLeft += tab.right - box.right + 2;
  }

  function updateToc() {
    var links = nav.querySelectorAll('.mcs-toc a');
    for (var i = 0; i < links.length; i += 1) {
      var on = current && links[i].getAttribute('data-mcs-sec') === current.id;
      if (on) links[i].setAttribute('aria-current', 'true'); else links[i].removeAttribute('aria-current');
    }
  }

  function show(id, toTop) {
    var target = sectionById(id) || secs[0];
    secs.forEach(function (s) {
      var off = s !== target;
      s.el.hidden = off;
      s.el.classList.toggle('mcs-off', off);
    });
    current = target;
    updateToc();
    placeTabs();
    placePager();
    renderPager();
    if (toTop) window.scrollTo(0, 0);
    // Pages may size things on resize (e.g. a table that fills the window).
    try { window.dispatchEvent(new Event('resize')); } catch (err) { /* old browsers */ }
  }

  function go(id) {
    show(id, true);
    var target = sectionById(id);
    try { history.replaceState(null, '', '#' + encodeURIComponent(target ? target.anchor : id)); } catch (err) { /* sandboxed frames */ }
    if (nav) {
      nav.classList.remove('mcs-open');
      var toggle = nav.querySelector('.mcs-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
  }

  function route(fromLoad) {
    var hash = '';
    try { hash = decodeURIComponent(location.hash.slice(1)); } catch (err) { hash = location.hash.slice(1); }
    if (hash === 'mcs-last') { show(secs[secs.length - 1].id, true); return; }
    if (!hash || hash === 'mcs-first') { if (!current || !fromLoad) show(secs[0].id, !fromLoad); return; }
    var sec = sectionById(hash);
    if (!sec) {
      for (var a = 0; a < secs.length; a += 1) if (secs[a].anchor === hash) sec = secs[a];
    }
    // A link to a section opens it from the top, as the sidebar does: the browser's own jump to the
    // anchor would scroll past the cards (into the footer below the fold).
    if (sec) {
      show(sec.id, true);
      if (fromLoad) window.addEventListener('load', function () { if (current === sec) window.scrollTo(0, 0); });
      return;
    }
    var el = document.getElementById(hash);
    if (el) {
      for (var i = 0; i < secs.length; i += 1) {
        if (secs[i].el.contains(el)) {
          show(secs[i].id, false);
          el.scrollIntoView({ block: 'start' });
          return;
        }
      }
    }
    if (!current) show(secs[0].id, false);
  }

  /** Pager cards (component library: pager-cards). A section card moves within the report. */
  function sectionCard(s, dir) {
    var kicker = dir === 'prev'
      ? '<span class="mcs-k">' + ARROW_L + 'Previous section</span>'
      : '<span class="mcs-k">Next section' + ARROW_R + '</span>';
    var title = '<span class="mcs-bt">' + esc(s.title) + '</span>';
    return '<a class="mcs-pager-card mcs-' + dir + '" href="#' + esc(s.anchor) + '" data-mcs-sec="' + esc(s.id) + '">'
      + (dir === 'prev' ? kicker + title : title + kicker) + '</a>';
  }

  /** A report card (mcs-jump) continues into the neighbouring report, with its title and date. */
  function reportCard(r, dir) {
    var kicker = dir === 'prev'
      ? '<span class="mcs-k">' + ARROW_L + 'Previous report</span>'
      : '<span class="mcs-k">Next report' + ARROW_R + '</span>';
    var date = formatDate(r.reportDate);
    var title = '<span class="mcs-bt">' + esc(r.title || r.slug) + (date ? '<span class="mcs-bd">' + esc(date) + '</span>' : '') + '</span>';
    // Going back lands on the older report's last section; going forward on the newer report's first.
    var href = r.url + (dir === 'prev' ? '#mcs-last' : '#mcs-first');
    return '<a class="mcs-pager-card mcs-' + dir + ' mcs-jump" href="' + esc(href) + '">' + (dir === 'prev' ? kicker + title : title + kicker) + '</a>';
  }

  /** The open section's pager cards: the next section, or the neighbouring report at either end. */
  function renderPager() {
    if (!pager || !current) return;
    var i = secs.indexOf(current);
    var prev = i > 0 ? sectionCard(secs[i - 1], 'prev') : (older ? reportCard(older, 'prev') : '');
    var next = i < secs.length - 1 ? sectionCard(secs[i + 1], 'next') : (newer ? reportCard(newer, 'next') : '');
    pager.innerHTML = prev + next;
    pager.hidden = !prev && !next;
  }

  /**
   * In the column, the cards follow the open section and take margin-top:auto,
   * so they sit at the bottom of the screen, or below the content when the
   * section is longer than the screen. Without a column they end the section.
   */
  function placePager() {
    if (!pager || !current) return;
    if (column) column.insertBefore(pager, current.el.nextSibling);
    else current.el.appendChild(pager);
  }

  /**
   * The element the sections sit in, one after another. The shell makes it a
   * flex column at least a screen tall (see placePager). Null when the sections
   * do not share one parent, or that parent is the body.
   */
  function findColumn() {
    var parent = secs[0].el.parentNode;
    for (var i = 1; i < secs.length; i += 1) if (secs[i].el.parentNode !== parent) return null;
    if (!parent || parent === document.body || parent === document.documentElement) return null;
    return parent;
  }

  /**
   * The host header is fixed to the window (logo left, Copy link right); the
   * page places its own sidebar and content column. Line them up at every
   * width: the logo with the sidebar's left edge, Copy link with the column's
   * right edge.
   */
  function alignHeader() {
    var box = column || (current && current.el);
    if (!nav || !box) return;
    var root = document.documentElement;
    // Measure against the box the header is fixed to (wider than the page when a phone zooms out).
    var brand = document.querySelector('.host-brand');
    if (brand) {
      var edgeLeft = brand.getBoundingClientRect().left - (parseFloat(window.getComputedStyle(brand).left) || 0);
      // As tabs the sidebar sits on the right of the section: the content's left edge is the line then.
      var lead = nav.classList.contains('mcs-tabs') ? box : nav;
      var left = Math.round(lead.getBoundingClientRect().left - edgeLeft);
      if (left >= 0) root.style.setProperty('--host-inset-left', left + 'px');
    }
    var tools = document.querySelector('.host-nav');
    if (tools) {
      var edgeRight = tools.getBoundingClientRect().right + (parseFloat(window.getComputedStyle(tools).right) || 0);
      var right = Math.round(edgeRight - box.getBoundingClientRect().right);
      if (right >= 0) root.style.setProperty('--host-inset-right', right + 'px');
    }
  }

  /** After anything that moves the page: resize, load, fonts, a section switch, the stacked box opening. */
  function updateLayout() {
    layoutQueued = false;
    updateStacked();
    if (column) {
      // BOTTOM_GAP under the cards: the page's own spacing below the column counts toward it,
      // the column's bottom padding makes up the rest.
      column.style.paddingBottom = Math.max(0, BOTTOM_GAP - spaceBelow(column)) + 'px';
      // min-height puts the cards' bottom BOTTOM_GAP above the window's: the column's top and
      // what follows the cards (a footer, below the fold then) set how much of the window it gets.
      var cs = window.getComputedStyle(column);
      var top = column.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop || 0);
      var offset = cs.boxSizing === 'border-box'
        ? top - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth)
        : top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
      offset += BOTTOM_GAP - afterPager();
      column.style.setProperty('--mcs-col-offset', Math.round(offset) + 'px');
    }
    if (nav) {
      // The sidebar ends BOTTOM_GAP above the window's bottom, whatever top the page sticks it at.
      nav.style.setProperty('--mcs-slot-top', (parseFloat(window.getComputedStyle(nav).top) || 0) + 'px');
    }
    alignHeader();
  }

  /** What follows the cards in the column (a page footer): its height with margins. */
  function afterPager() {
    var total = 0;
    for (var el = pager && pager.parentNode === column ? pager.nextElementSibling : null; el; el = el.nextElementSibling) {
      if (!el.getClientRects().length) continue;
      var st = window.getComputedStyle(el);
      total += el.getBoundingClientRect().height + (parseFloat(st.marginTop) || 0) + (parseFloat(st.marginBottom) || 0);
    }
    return total;
  }

  /** The page's bottom spacing around the column: its margin, its ancestors' padding, border and margin. */
  function spaceBelow(el) {
    var total = parseFloat(window.getComputedStyle(el).marginBottom) || 0;
    for (var a = el.parentElement; a; a = a.parentElement) {
      var st = window.getComputedStyle(a);
      total += (parseFloat(st.paddingBottom) || 0) + (parseFloat(st.borderBottomWidth) || 0);
      if (a !== document.documentElement) total += parseFloat(st.marginBottom) || 0;
    }
    return total;
  }

  function scheduleLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    (window.requestAnimationFrame || window.setTimeout)(updateLayout);
  }

  function onNavClick(event) {
    var link = event.target.closest ? event.target.closest('a[data-mcs-sec]') : null;
    if (!link) return;
    event.preventDefault();
    // Keep the page's own link handlers out of it: the shell owns section switching.
    event.stopPropagation();
    go(link.getAttribute('data-mcs-sec'));
  }

  /**
   * A report opened with its own password is missing from the archive: its
   * unlock cookie belongs to the report's own path and never reaches the
   * archive. The viewer is on it, so put it where its date belongs (the list is
   * newest first, undated last) and the buttons and the marker still work.
   */
  function withOpenReport(list) {
    if (!cfg.slug) return list;
    for (var i = 0; i < list.length; i += 1) if (list[i].slug === cfg.slug) return list;
    var own = { slug: cfg.slug, title: cfg.title || cfg.slug, reportDate: cfg.date || null, createdAt: cfg.created || null, url: cfg.url || window.location.pathname };
    var at = 0;
    // The archive's order: newest date first, then the newest upload on that date.
    while (at < list.length && (String(list[at].reportDate || '') > String(own.reportDate || '')
      || (String(list[at].reportDate || '') === String(own.reportDate || '')
        && String(list[at].createdAt || '') > String(own.createdAt || '')))) at += 1;
    return list.slice(0, at).concat([own], list.slice(at));
  }

  function applyArchive(data) {
    var list = withOpenReport(Array.isArray(data.reports) ? data.reports : []);
    var index = -1;
    for (var i = 0; i < list.length; i += 1) if (list[i].slug === cfg.slug) index = i;
    newer = index > 0 ? list[index - 1] : null;
    older = index >= 0 && index < list.length - 1 ? list[index + 1] : null;

    var me = index >= 0 ? list[index] : null;
    var clientName = data.client && data.client.name;
    if (clientName) nav.querySelector('.mcs-client').textContent = clientName;
    if (me) {
      var date = formatDate(me.reportDate);
      nav.querySelector('.mcs-report').textContent = (me.title || me.slug) + (date ? ' · ' + date : '');
    }

    var shown = list.slice(0, MAX_ARCHIVE);
    if (me && shown.indexOf(me) < 0) shown.push(me);
    var box = nav.querySelector('.mcs-archive');
    box.querySelector('.mcs-reports').innerHTML = shown.map(function (r) {
      return '<li><a href="' + esc(r.url) + '"' + (r.slug === cfg.slug ? ' aria-current="page"' : '') + '>'
        + '<span class="mcs-rt">' + esc(r.title || r.slug) + '</span>'
        + '<span class="mcs-rd">' + esc(formatDate(r.reportDate)) + '</span></a></li>';
    }).join('');
    box.hidden = shown.length === 0;
    renderPager();
    scheduleLayout();
  }

  function loadArchive() {
    if (!cfg.archive || !window.fetch) return;
    window.fetch(cfg.archive, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (data) { if (data) applyArchive(data); })
      .catch(function () { /* the shell works without the archive */ });
  }

  function init() {
    secs = findSections();
    if (!secs.length) return;
    document.documentElement.classList.add('mcs-ready');
    [].forEach.call(document.querySelectorAll('nav.secnav'), function (old) { old.parentNode.removeChild(old); });
    nav = buildNav();
    placeNav();
    nav.addEventListener('click', onNavClick);
    nav.querySelector('.mcs-toggle').addEventListener('click', function () {
      var open = !nav.classList.contains('mcs-open');
      nav.classList.toggle('mcs-open', open);
      this.setAttribute('aria-expanded', String(open));
      scheduleLayout();
    });
    column = findColumn();
    if (column) column.classList.add('mcs-col');
    pager = document.createElement('nav');
    pager.className = 'mcs-pager';
    pager.setAttribute('aria-label', 'Previous and next');
    pager.addEventListener('click', onNavClick);
    updateLayout();
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('load', scheduleLayout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleLayout);
    route(true);
    window.addEventListener('hashchange', function () { route(false); });
    loadArchive();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}());
