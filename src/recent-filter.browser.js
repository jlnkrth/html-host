/* Search and filter for the "Recent uploads" list on /upload. Inlined into the page's script.
 *
 * Every upload is already in the page, one `li.recent-item` each, carrying what the server knows about
 * it: data-type, data-client, data-audience and data-search (lowercase text to search in). Filtering
 * hides rows; nothing is fetched. The matching functions are plain, so the tests can call them.
 */
var RECENT_NO_CLIENT = '__none__';

function recentQueryWords(query) {
  return String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
}

/** A row matches when it carries every chosen filter value and every word of the query. */
function recentMatches(row, state) {
  if (state.type && row.type !== state.type) return false;
  if (state.client === RECENT_NO_CLIENT) {
    if (row.client) return false;
  } else if (state.client && row.client !== state.client) {
    return false;
  }
  if (state.audience && row.audience !== state.audience) return false;
  var words = recentQueryWords(state.query);
  for (var index = 0; index < words.length; index += 1) {
    if (row.search.indexOf(words[index]) === -1) return false;
  }
  return true;
}

function recentCountLabel(shown, total, narrowed) {
  if (!narrowed) return total === 1 ? '1 upload' : total + ' uploads';
  return shown + ' of ' + total;
}

(function initRecentFilter() {
  if (typeof document === 'undefined') return;
  var list = document.querySelector('.recent-list');
  var search = document.getElementById('recent-search');
  var filter = document.getElementById('recent-filter');
  if (!list || !search || !filter) return;

  var STORE_KEY = 'html-host-recent-filter';
  var section = list.closest('.recent-uploads');
  var wrap = list.parentNode;
  var count = document.getElementById('recent-count');
  var headerClear = document.getElementById('recent-clear');
  var empty = document.getElementById('recent-empty');
  var searchToggle = document.getElementById('recent-search-toggle');
  var input = document.getElementById('recent-search-input');
  var filterToggle = document.getElementById('recent-filter-toggle');
  var panel = document.getElementById('recent-filter-panel');
  var badge = document.getElementById('recent-filter-badge');
  var selects = {
    type: document.getElementById('recent-filter-type'),
    client: document.getElementById('recent-filter-client'),
    audience: document.getElementById('recent-filter-audience'),
  };
  var filterKeys = ['type', 'client', 'audience'];
  var state = { query: '', type: '', client: '', audience: '' };
  var items = Array.prototype.map.call(list.querySelectorAll('.recent-item'), function (element) {
    return {
      element: element,
      row: {
        type: element.getAttribute('data-type') || '',
        client: element.getAttribute('data-client') || '',
        audience: element.getAttribute('data-audience') || '',
        search: element.getAttribute('data-search') || '',
      },
    };
  });

  function activeFilters() {
    return filterKeys.filter(function (key) { return state[key]; }).length;
  }

  function save() {
    try {
      window.sessionStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (error) {
      // Private windows can refuse storage: the filter then lasts until the page reloads.
    }
  }

  function measureFullHeight() {
    wrap.style.setProperty('--recent-full', list.scrollHeight + 'px');
  }

  function apply() {
    var shown = 0;
    items.forEach(function (item) {
      var visible = recentMatches(item.row, state);
      item.element.hidden = !visible;
      if (visible) shown += 1;
    });
    var filters = activeFilters();
    var narrowed = filters > 0 || recentQueryWords(state.query).length > 0;
    // Narrowed, the list keeps the height it has in full (CSS reads --recent-full).
    if (!narrowed) measureFullHeight();
    section.classList.toggle('is-narrowed', narrowed);
    count.textContent = recentCountLabel(shown, items.length, narrowed);
    headerClear.hidden = !narrowed;
    empty.hidden = shown > 0;
    badge.hidden = filters === 0;
    badge.textContent = filters ? String(filters) : '';
    filterToggle.classList.toggle('is-active', filters > 0);
    filterToggle.setAttribute(
      'aria-label',
      filters ? 'Filter uploads, ' + filters + (filters === 1 ? ' filter on' : ' filters on') : 'Filter uploads'
    );
    save();
    // The page's own bottom fade follows the list's new height.
    if (typeof syncRecentOverflow === 'function') syncRecentOverflow();
  }

  // ── Search: the icon opens the field, like the lock opens a report's password ──
  var keepOpenOnBlur = false;

  function searchIsOpen() {
    return search.classList.contains('is-open');
  }

  function setSearchOpen(open, focus) {
    search.classList.toggle('is-open', open);
    searchToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    // Closed, the field is out of sight: keep it out of the tab order too.
    input.tabIndex = open ? 0 : -1;
    if (open && focus) input.focus();
  }

  function clearQuery() {
    input.value = '';
    state.query = '';
  }

  searchToggle.addEventListener('pointerdown', function () {
    keepOpenOnBlur = true;
  });
  searchToggle.addEventListener('click', function () {
    keepOpenOnBlur = false;
    if (!searchIsOpen() || input.value) {
      setSearchOpen(true, true);
      return;
    }
    setSearchOpen(false, false);
  });
  input.addEventListener('input', function () {
    state.query = input.value;
    apply();
  });
  search.addEventListener('focusout', function (event) {
    if (keepOpenOnBlur || search.contains(event.relatedTarget)) return;
    if (!input.value) setSearchOpen(false, false);
  });
  search.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !searchIsOpen()) return;
    event.stopPropagation();
    clearQuery();
    apply();
    setSearchOpen(false, false);
    searchToggle.focus();
  });

  // ── Filter: type, client, internal or external ──
  function setPanelOpen(open, focus) {
    panel.hidden = !open;
    filterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && focus) selects.type.focus();
  }

  filterToggle.addEventListener('click', function () {
    setPanelOpen(panel.hidden, true);
  });
  filter.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.stopPropagation();
    setPanelOpen(false, false);
    filterToggle.focus();
  });
  document.addEventListener('pointerdown', function (event) {
    if (!panel.hidden && !filter.contains(event.target)) setPanelOpen(false, false);
  });
  filter.addEventListener('focusout', function (event) {
    if (event.relatedTarget && !filter.contains(event.relatedTarget)) setPanelOpen(false, false);
  });
  filterKeys.forEach(function (key) {
    selects[key].addEventListener('change', function () {
      state[key] = selects[key].value;
      apply();
    });
  });

  function clearFilters() {
    filterKeys.forEach(function (key) {
      selects[key].value = '';
      state[key] = '';
    });
  }

  document.getElementById('recent-filter-reset').addEventListener('click', function () {
    clearFilters();
    apply();
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-recent-clear]'), function (button) {
    button.addEventListener('click', function () {
      clearFilters();
      clearQuery();
      setSearchOpen(false, false);
      setPanelOpen(false, false);
      apply();
      searchToggle.focus();
    });
  });

  // Every row is still showing here: the height to keep while the list is narrowed.
  measureFullHeight();
  window.addEventListener('resize', function () {
    if (!section.classList.contains('is-narrowed')) measureFullHeight();
  });

  // Deleting a report or saving a password reloads the page: pick the filter up again.
  try {
    var saved = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      filterKeys.forEach(function (key) {
        var value = typeof saved[key] === 'string' ? saved[key] : '';
        selects[key].value = value;
        // A value the list no longer has (its last upload was deleted) is dropped.
        state[key] = selects[key].value === value ? value : '';
        if (!state[key]) selects[key].value = '';
      });
      if (typeof saved.query === 'string' && saved.query) {
        input.value = saved.query;
        state.query = saved.query;
        setSearchOpen(true, false);
      }
    }
  } catch (error) {
    // Nothing saved, or storage is off.
  }
  apply();
})();
