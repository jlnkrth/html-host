import { CLIENT_SHELL_CSS } from '../client-shell.mjs';
import {
  COMPONENTS_CSS_HREF,
  COMPONENTS_SCRIPT_SRC,
  componentFixture,
} from './index.mjs';

// ---------------------------------------------------------------------------
// The component library page (/html/components). It loads components.css and
// components.js exactly as a report does and renders each component from its
// demo data (fixtures/, all of it invented), so what shows here is what a report gets.
//
// The sidebar is the client shell's (client-shell.mjs, .mcs-*): the same markup
// and stylesheet the client reports get, so the two cannot drift apart. Here it
// lists the components, marks the one in view and links the shared files.
//
// Each component is one card: its name and a Copy button in the head, the live
// component inside. The page shows nothing else about it; Copy puts the rest on
// the clipboard (what it is, its markup with sample data, what each field sets).
// ---------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** JSON for a <script type="application/json"> block: "<" never appears, so the block cannot end early. */
function jsonBlock(data) {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}

/** id: for a demo another one points at (the goal list's taskTable). */
function demo(name, data, id) {
  return `<div data-mc="${name}"${id ? ` id="${id}"` : ''}><script type="application/json">${jsonBlock(data)}</script></div>`;
}

const ICON_PLACEHOLDER = 'data:image/svg+xml,…';

const ITEMS = [
  {
    id: 'bar-chart-card',
    title: 'Bar chart card',
    lede: 'One value a day, with a marker and the average before and after it.',
    source: 'A relaunch audit',
    stage: () => demo('bar-chart-card', componentFixture('bar-chart-card')),
    sample: {
      title: 'Homepage impressions a day',
      hint: 'Google recrawled the new homepage on December 8.',
      legend: 'Impressions a day',
      averageLegend: 'Average a day',
      unit: 'impressions',
      color: 'impr',
      series: [{ date: '2026-12-03', value: 92 }, { date: '2026-12-04', value: 34 }],
      periods: [{ from: '2026-11-20', opacity: 0.8 }, { from: '2026-12-04', opacity: 1 }],
      marker: { date: '2026-12-04', label: 'Relaunch', legend: 'Relaunch, Dec 4' },
      averages: [
        { from: '2026-11-20', to: '2026-12-04', value: 70.9 },
        { from: '2026-12-04', value: 30.7, suffix: ' a day', tone: 'bad' },
      ],
    },
    fields: [
      ['series', 'One { date, value } per day, oldest first.'],
      ['color', 'impr, clicks, visits, ctr, pos or demos.'],
      ['periods', 'Bars from this date on get this opacity. Earlier bars are 0.4.'],
      ['marker', 'Dotted line at a date, with a label.'],
      ['averages', 'Dashed line from a date to a date. tone: ink, bad or good.'],
      ['yTicks', 'Optional axis values, for example [0, 25, 50, 75, 100].'],
    ],
  },
  {
    id: 'line-chart-card',
    title: 'Line chart card',
    lede: 'One value a week as a line, with the selected week marked and a count of posts under it.',
    source: 'Weekly SEO report',
    stage: () => demo('line-chart-card', componentFixture('line-chart-card')),
    sample: {
      title: 'Organic clicks',
      hint: 'Weekly Google organic clicks, whole site · Search Console',
      color: 'clicks',
      lane: { label: 'Posts', shortLabel: 'New', legend: 'New articles published', unit: 'new article', suffix: ' published' },
      noteLegend: 'Google algorithm update',
      caption: 'Hover to see each week. Click a week to select it.',
      points: [
        { label: 'Nov 16 – 22', short: 'Nov 16', value: 596, count: 1 },
        { label: 'Nov 23 – 29', short: 'Nov 23', value: 489, count: 5, note: 'Google spam update' },
        { label: 'Nov 30 – Dec 6', short: 'Nov 30', value: 553, count: 2 },
      ],
    },
    fields: [
      ['points', 'One { label, short, value } per week, oldest first.'],
      ['count', 'On a point: how many posts went live. Shows a pill in the lane.'],
      ['note', 'On a point: a dashed line with this label, for example an algorithm update.'],
      ['compare', 'On a point: the same period last year, drawn as a dashed grey line. compareLegend names it.'],
      ['Weeks to come', 'A point with compare and value: null. Last year’s line runs on; the selected week stays the last with a value.'],
      ['focus', 'Index of the selected week. Default is the last one.'],
      ['color', 'clicks, impr, visits, ctr, pos or demos.'],
      ['lane', 'label, legend and the words for the tooltip (unit, suffix).'],
      ['lanes', 'Several rows of counts instead of one: a list of lanes, each with label, legend, color and unit. A point then takes counts: [n, n], in the same order.'],
      ['views', 'One { label, ...fields } per metric: a switch under the head swaps points, title or anything else, and keeps the selected period.'],
      ['legend', 'false leaves the legend out. Leave hint and caption out to drop those lines too.'],
      ['compact', 'true for a card in a tight spot: smaller pills in a lower lane, less air above the plot. The plot gets the height.'],
      ['corner', '{ width, height } in px: the room a page’s own control takes in the card’s top right corner. The head and the note labels keep clear of it.'],
      ['Events', 'A click selects a week and fires mc:point-select with { index, point }.'],
      ['Switching metric', 'HostComponents.get(id).update(data) redraws with other values.'],
    ],
  },
  {
    id: 'multi-line-chart',
    title: 'Multi-line chart',
    lede: 'Several series over the same days or weeks, one line each: for example visibility per AI engine.',
    source: 'New in the library; the demo is a brand’s visibility per AI engine',
    stage: () => demo('multi-line-chart', componentFixture('multi-line-chart')),
    sample: {
      title: 'Visibility by AI engine',
      hint: 'Share of AI answers that mention the brand, per day',
      suffix: '%',
      labels: [{ label: 'Monday, Dec 1', short: 'Dec 1' }, { label: 'Tuesday, Dec 2', short: 'Dec 2' }, { label: 'Wednesday, Dec 3', short: 'Dec 3' }],
      series: [
        { label: 'ChatGPT', color: 'visits', values: [24, 25, 26] },
        { label: 'Gemini', color: 'clicks', values: [null, 29, 36] },
        { label: 'Bing AI Mode', muted: true, values: [48, null, null] },
      ],
      band: { from: 1, to: 2, label: 'Report week' },
      notes: [{ index: 1, label: 'Engines changed' }],
    },
    fields: [
      ['labels', 'One { label, short } per period, oldest first. short is printed under the axis.'],
      ['series', 'One { label, values } per line. values has one number per label; null where there is none.'],
      ['color', 'Per series: clicks, visits, impr, pos, demos, ctr, tip or a CSS colour.'],
      ['value', 'Per series: the text after its name in the legend. Default is its last value.'],
      ['logo', 'Per series: a 14px icon before its name in the legend, as a data URI, for example an AI engine’s.'],
      ['endValues', 'true prints each line’s value at its end, in the line’s colour: the same text as in the legend. Values that would overlap are moved apart.'],
      ['muted', 'Per series: thin, grey and dashed, for something no longer tracked. mutedLegend names them together.'],
      ['suffix, decimals', 'How values are written, for example "%" and 0.'],
      ['band', '{ from, to, label }: the periods to shade, for example the report week.'],
      ['notes', '{ index, label, text } per note: a dashed line at that period.'],
      ['Legend', 'Hover brings a line forward. A click hides or shows it.'],
      ['views', 'One { label, ...fields } per measure, for example visibility and share of voice: a switch under the title swaps series, hint or decimals, and the hint moves to the right of the title.'],
      ['Switching data', 'HostComponents.get(id).update(data) redraws with other values.'],
    ],
  },
  {
    id: 'section-nav',
    title: 'Footer button',
    lede: 'Links to the previous and next section at the end of a section.',
    source: 'A relaunch audit and a keyword plan',
    stage: () => demo('section-nav', componentFixture('section-nav')),
    sample: {
      prev: { href: '#overview', title: 'Overview', icon: ICON_PLACEHOLDER },
      next: { href: '#fixes', title: 'Fixes', icon: ICON_PLACEHOLDER },
    },
    fields: [
      ['prev, next', 'Leave one out on the first or last section.'],
      ['href', 'The section to open, for example #fixes.'],
      ['title', 'The section name.'],
      ['icon', 'Optional 18px image, as a data URI.'],
    ],
  },
  {
    id: 'keyword-table',
    title: 'Keyword table with tabs',
    lede: 'One row per keyword; tabs filter by type of work and a click shows page 1.',
    source: 'A keyword plan',
    stage: () => demo('keyword-table', componentFixture('keyword-table')),
    sample: {
      title: 'Keywords',
      sub: 'One row per Google results page.',
      tabs: [{ id: 'all', label: 'All' }, { id: 'new', label: 'New keywords' }],
      columns: { today: 'Northwind today', plan: 'What we do' },
      notesLabel: 'Cluster notes',
      clusters: { okr: { label: 'OKRs', color: 'ctr', notes: [{ type: 'points', items: ['Two posts compete and sit near <b>#22</b>.'] }] } },
      icons: { 'example.com': ICON_PLACEHOLDER },
      rows: [{
        keyword: 'okr examples',
        tip: 'Google shows the same results for okr example.',
        tab: 'new',
        action: { label: 'New article', tone: 'ok', title: 'No page yet.' },
        searches: '1,300',
        top: ['example.com', { host: 'northwind.example', us: true }],
        cluster: 'okr',
        today: 'No page',
        plan: '40 OKR Examples by Team',
        results: [{ title: 'OKR Examples for Every Team', url: 'https://example.com/okr-examples', slug: 'example.com/okr-examples' }],
      }],
    },
    fields: [
      ['tabs', 'First tab shows every row. The others match a row’s tab.'],
      ['rows', 'keyword, tab, action, searches, top, cluster, today, plan, results.'],
      ['action', 'A pill. tone: ok, info, warn, watch, neutral, mute or bad.'],
      ['top', 'Up to 5 hosts. { host, us: true } marks the client’s own page.'],
      ['metrics', 'Extra number columns after Searches: { key, label, title }.'],
      ['row.metrics', 'Per key: text, or { value, change, dir: up, down or flat, title } for a week-on-week marker.'],
      ['tabs[].hide', 'Column keys a tab leaves out: action, searches, top, cluster, today, plan, or a metric’s key.'],
      ['badge', 'Optional { label, title, icon }, or a list of them. icon: trophy (default), star or info.'],
      ['highlight', 'true on a row: a gold row, for a win or a new keyword. With a badge, a little confetti beside it.'],
      ['maxHeight', 'Pixels or a CSS length before the rows scroll. Default 560. "fill": as tall as the box the page gives the element, for a side column.'],
      ['Narrow box', 'Under 560px of width the cells tighten and every column stays. Nothing to set.'],
      ['expand', 'false makes the table read-only: rows do not open, show no details and do not light up.'],
      ['wrap', 'false keeps a row on one line: the keyword is cut with an ellipsis, badges stay beside it, and the table is never wider than its box.'],
      ['row.id', 'Optional name of a row, the same in two tables that show the same keyword.'],
      ['opens', 'The id of another keyword table on the page. A row’s Top 5 cell is then a button that shows the row with the same id there, at once. opensLabel names it for screen readers.'],
      ['Open a row', 'HostComponents.get(id).open(rowId) shows a row: its tab, no filter, opened, under the header. has(rowId) says whether the table holds it.'],
      ['notes', 'Blocks beside the results: points, heading, facts { items: [{ label, value, href }] }, chips, text.'],
      ['resultsNote', 'Optional line above the results, for example where and when page 1 was read.'],
      ['Filter', 'HostComponents.get(id).filter(keywords, tab) keeps only those keywords; filter(null) shows all.'],
      ['Filter columns', 'filter(keywords, tab, like) shows them with the columns of the tab like, for example live.'],
      ['Events', 'Each change fires mc:keyword-view with { id, tab, filtered }. A tab click drops the filter.'],
      ['motion', 'Rows fade out, glide and fade in when the view changes. false switches at once.'],
      ['tip', 'Optional text behind the info icon.'],
      ['results', 'Page 1: title, url, slug. us, win and pill are optional.'],
      ['clusters', 'label, color and notes shown beside the results.'],
      ['icons', 'Favicon per host, as data URIs. Hosts without one show a letter.'],
      ['hash', 'true writes the open tab to the address, so a link can open it.'],
      ['title, sub', 'Shown inside the card: the title beside the tabs, sub under it.'],
      ['maxHeight', 'Pixels before the table scrolls inside, header kept in view. Default 560; false shows every row.'],
    ],
  },
  {
    id: 'spark-cards',
    title: 'Client sparkchart card',
    lede: 'A client, its change and an 8-week trend line.',
    source: 'Weekly client review',
    stage: () => demo('spark-cards', componentFixture('spark-cards')),
    sample: {
      opens: 'blog-wow-chart',
      cards: [{
        client: 'Kindred',
        name: 'Kindred',
        logo: ICON_PLACEHOLDER,
        tag: 'Win',
        tone: 'ok',
        value: '+48.6%',
        caption: 'blog · 8-wk trend',
        series: [268, 254, 281, 290, 277, 301, 214, 318],
        seriesLabel: 'blog clicks, 8 weeks',
      }],
    },
    fields: [
      ['cards', 'name, logo, tag, tone, value, caption and series.'],
      ['tone', 'Tag colour: ok, warn, bad or neutral.'],
      ['value', 'Shown as written. A leading minus turns it red.'],
      ['series', 'The line is green when it ends at or above its start.'],
      ['opens', 'Optional id of a client bar chart. A click opens that client there.'],
    ],
  },
  {
    id: 'client-bar-chart',
    title: 'Client portfolio chart',
    lede: 'Every client’s change in one chart; click a client to see its articles.',
    source: 'Weekly client review',
    stage: () => demo('client-bar-chart', componentFixture('client-bar-chart')),
    sample: {
      id: 'blog-wow-chart',
      title: 'Blog clicks change, week over week',
      hint: '8 clients with a blog group',
      metric: 'blog clicks',
      legend: { up: 'Blog clicks up', down: 'Blog clicks down' },
      source: 'Search Console clicks on blog pages',
      period: ['Nov 29 to Dec 5', 'Nov 22 to 28'],
      clients: [{
        name: 'Brightside',
        logo: ICON_PLACEHOLDER,
        pct: 22,
        now: 294,
        prev: 241,
        rows: [{ url: 'https://www.brightside.example/blog/abandoned-cart-email-templates', label: 'abandoned-cart-email-templates', now: 27, prev: 6 }],
        other: { delta: 4, count: 13, up: 5, down: 4 },
      }],
    },
    fields: [
      ['clients', 'One row each, in the order given. Sort by pct yourself.'],
      ['pct', 'The bar. Positive goes right, negative goes left.'],
      ['now, prev', 'Totals for the breakdown. Without them the row does not open.'],
      ['rows', 'Articles in the breakdown: url, label, now, prev.'],
      ['other', 'The remainder row, so the rows add up: delta, count, up, down.'],
      ['period', 'Two date ranges, shown as chips under the chart.'],
      ['deepDiveHref', 'Optional link in the breakdown. {slug} becomes the client.'],
    ],
  },
  {
    id: 'page-bar-chart',
    title: 'Page breakdown chart',
    lede: 'One client’s change by page, with a switch between impressions and clicks.',
    source: 'Weekly client review (the client breakdown)',
    stage: () => demo('page-bar-chart', componentFixture('page-bar-chart')),
    sample: {
      client: { name: 'Brightside', logo: ICON_PLACEHOLDER },
      title: '{client} · blog {metric} change by page, week over week',
      metrics: [
        { id: 'impressions', label: 'Impressions', unit: 'impression' },
        { id: 'clicks', label: 'Clicks', unit: 'click' },
      ],
      noun: 'article',
      source: 'Search Console clicks on blog pages',
      period: ['Nov 29 to Dec 5', 'Nov 22 to 28'],
      pages: [
        { url: 'https://www.brightside.example/blog/abandoned-cart-email-templates', label: 'abandoned-cart-email-templates', clicks: [27, 6], impressions: [959, 1070] },
        { url: 'https://www.brightside.example/blog/email-list-cleaning-guide', label: 'email-list-cleaning-guide', clicks: [15, 27], impressions: [305, 333] },
      ],
    },
    fields: [
      ['client', 'name and logo for the total row.'],
      ['totalBar', 'true draws a bar for the total too. Default: the total is text only.'],
      ['metrics', 'One switch button each, in this order. The first is shown first.'],
      ['pages', 'Every page once: url, label, and [now, before] per metric id.'],
      ['Rows', 'The 17 largest movers get a row; the rest become one “Other” row.'],
      ['Other row', 'A click opens a scrollable list of those pages, with every metric.'],
      ['maxRows', 'Optional. Rows before the rest is grouped. Default 18.'],
      ['totals', 'Optional { metric id: [now, before] } when pages is not the full list.'],
      ['title', '{client} and {metric} are filled in.'],
      ['noun', 'What a page is called in the “Other” row. Default page.'],
      ['period', 'Two date ranges, shown as chips under the chart.'],
    ],
  },
  {
    id: 'trend-table',
    title: 'Client trend table',
    lede: 'One row per client: bucket, week over week, 8 weeks and a trend line.',
    source: 'Weekly client review',
    stage: () => demo('trend-table', componentFixture('trend-table')),
    sample: {
      title: 'Site clicks history',
      seriesLabel: 'site clicks, 8 weeks',
      rows: [{
        name: 'Brightside',
        logo: ICON_PLACEHOLDER,
        bucket: { label: 'Positive', tone: 'ok' },
        wow: '+2.1%',
        trend: '+11.3%',
        series: [3120, 3040, 3390, 3310, 3560, 3720, 3480, 3554],
      }],
    },
    fields: [
      ['rows', 'name, logo, bucket, wow, trend and series.'],
      ['bucket', 'A pill with the row’s wow value. tone: bad, ok, warn or neutral.'],
      ['wow, trend', 'Shown as written. Minus is red, plus is green, zero is grey.'],
      ['href', 'Optional link on the client name.'],
      ['caption', 'Optional line under the table.'],
      ['maxHeight', 'Optional. Pixels before the table scrolls inside, header kept in view.'],
    ],
  },
  {
    id: 'article-table',
    title: 'Article trend table',
    lede: 'One row per article: clicks, change, 8-week trend, impressions, CTR and position.',
    source: 'New in the library, after the client trend table',
    stage: () => demo('article-table', componentFixture('article-table')),
    sample: {
      title: 'Blog articles',
      hint: 'Search Console, week of Nov 29 to Dec 5',
      seriesLabel: 'clicks, 8 weeks',
      maxHeight: 380,
      rows: [{
        url: 'https://www.brightside.example/blog/abandoned-cart-email-templates',
        label: 'abandoned-cart-email-templates',
        series: [2, 2, 2, 3, 5, 2, 6, 27],
        impressions: 959,
        ctr: 2.82,
        position: 6.5,
      }],
    },
    fields: [
      ['rows', 'One per article: url, label, series, impressions, ctr, position.'],
      ['series', 'Weekly clicks, oldest first. The last value is this week.'],
      ['Clicks, WoW, 8-wk avg', 'Worked out from series. A week after zero clicks reads “New”.'],
      ['ctr', 'In percent, for example 2.82. Left out, it is clicks over impressions.'],
      ['position', 'Average position for the week, for example 6.5.'],
      ['Sorting', 'A click on a column header sorts by it; again reverses.'],
      ['sort', 'Starting order: clicks (default), wow, avg, impressions, ctr, position, or false.'],
      ['Tabs', 'All, Up and Down in the card’s head: every article, those whose clicks rose on last week (a first click counts), those whose clicks fell.'],
      ['tabs', 'false leaves the tabs out.'],
      ['trend', 'false leaves out the 8-week average and trend line, for rows with two weeks only.'],
      ['Filter by tag', 'HostComponents.get(id).tag(label) shows only the rows with that tag; tag(null) shows all.'],
      ['tag', 'Optional per row: { label, tone }, a pill in its own column. columns.tag names the column, columns.article the first one.'],
      ['maxHeight', 'Optional. Pixels before the table scrolls inside, header kept in view.'],
    ],
  },
  {
    id: 'share-bars',
    title: 'Share bars card',
    lede: 'How one total splits across groups, for example clicks by content cluster.',
    source: 'New in the library; the demo is clicks by content group',
    stage: () => demo('share-bars', componentFixture('share-bars')),
    sample: {
      title: 'Clicks by content cluster',
      hint: 'Search Console, Nov 8 to Dec 5',
      totalLabel: 'Clicks in all clusters',
      unit: 'click',
      items: [
        { label: 'Blog', value: 208 },
        { label: 'Guides', value: 84 },
        { label: 'Pricing', value: 12, color: 'pos' },
      ],
    },
    fields: [
      ['items', 'One { label, value } per group. Largest is listed first.'],
      ['Bars', 'Length is the value against the largest group.'],
      ['Share', 'Each value as a percentage of all items together.'],
      ['color', 'Optional per item: visits, impr, clicks, ctr, tip, pos, demos or a CSS colour.'],
      ['show', 'both (default), percent or value: what stands at the right.'],
      ['text', 'Optional per item: what stands at the right instead, for example "37%".'],
      ['change, note', 'Optional per item: a change beside the value (green up, red down) and a few words after the label.'],
      ['strong, href', 'Optional per item: the reader’s own row, tinted in its colour; a link on the label.'],
      ['views', 'Optional. One { label, items, hint, ... } per tab; the tabs sit under the title.'],
      ['select', 'true makes each row a button. A click picks it and fires mc:share-select with { id, label, selected }; a second click lets go.'],
      ['totalLabel', 'Words before the total in the header. false hides it.'],
      ['total', 'Optional. A total to print instead of the sum of the items.'],
      ['sort', 'false keeps the order given.'],
      ['unit', 'Singular word for the tooltip, for example click.'],
    ],
  },
  {
    id: 'task-table',
    title: 'Task table',
    lede: 'One table of tasks with a tick box each; a row opens a side panel with the whole description.',
    source: 'New in the library; the demo is nine tasks from a project tracker',
    // add: true, and an id, so the goal list's demo can add tasks to it from a goal's side panel
    stage: () => demo('task-table', { ...componentFixture('task-table'), add: true }, 'lib-tasks'),
    sample: {
      title: 'Tasks',
      sub: 'Open and finished work for this client.',
      columns: [{ key: 'team', label: 'Team' }, { key: 'impact', label: 'Impact' }, { key: 'owner', label: 'Owner' }, { key: 'due', label: 'Due' }],
      groups: [{
        title: 'Website',
        tasks: [{
          id: 'ad-tracking',
          title: 'Add ad tracking to the website',
          done: false,
          team: 'Engineering',
          impact: 'Medium',
          owner: 'Mara Ellison',
          due: 'Dec 11',
          description: 'We are testing paid social ads.\n\n# To do\n- Add the tracking pixel to every page.\n- Confirm it fires: https://www.example.com/',
          links: [{ label: 'Open task', href: 'https://tasks.example/123' }],
        }],
      }],
    },
    fields: [
      ['title, sub', 'Shown inside the card: the title beside the Open / Done / All tabs, sub under it.'],
      ['tabs', 'false leaves the Open / Done / All tabs and the head out and shows every task, for a card that brings its own tabs.'],
      ['wrap', 'false keeps a task on one line: a long title fades out at the end of its column instead of wrapping.'],
      ['show', 'The tab it opens on: open (default), done or all.'],
      ['groups', 'Each { title, tasks }. All tasks share one table; the title shows as a chip in the Type column.'],
      ['Chip colour', 'A group’s color, else its colour as a team. “Content Team” counts as Content.'],
      ['labels.group', 'The chip column’s heading. Default: Type.'],
      ['No groups', 'Pass tasks at the top level instead of groups. The Type column is left out.'],
      ['tasks', 'id, title, done, plus a value per column.'],
      ['maxHeight', 'Pixels before the table scrolls inside, header kept in view. Default: every row shows.'],
      ['columns', 'Extra columns: { key, label }. The key names the field on a task.'],
      ['team', 'A colour bar and the name. Strategy, Engineering, Content and Client have set colours.'],
      ['impact', 'Three bars and a word: Very low or Low, Medium, High or Very high. Or a number, 1 to 3.'],
      ['teams', 'Optional { name: colour } for other teams or other colours.'],
      ['owner', 'A name with an avatar in front: initials on a colour that stays the same per person.'],
      ['avatars', 'Optional { name: image } to show a picture instead of initials.'],
      ['type', 'On a column: team, impact or person, when its key is named differently.'],
      ['description', 'Shown in the side panel. Blank line: new paragraph. “# ”: heading. “- ”: bullet. Links become clickable.'],
      ['links', 'Buttons at the end of the side panel: { label, href }.'],
      ['Ticks', 'A tick is saved in the viewer’s browser only. It does not change the report for others.'],
      ['storageKey', 'Names where ticks are kept. Change it to start a report with fresh ticks.'],
      ['remember', 'false forgets ticks when the page reloads.'],
      ['add', 'true puts “Add a task” under the table: a title and a line of detail. A reader can tick and remove what they added.'],
      ['shared', 'With add: true keeps added tasks on the host, for everyone who can open the report. Without it they stay in the reader’s browser.'],
      ['Events', 'A tick fires mc:task-toggle with { id, done }. A task added or removed fires mc:tasks-change.'],
    ],
  },
  {
    id: 'update-list',
    title: 'Update list',
    lede: 'A narrow log of finished changes by day, for a side column; a row opens what changed and how the page has done since.',
    source: 'New in the library; the demo is five tracked updates to blog pages',
    stage: () => demo('update-list', componentFixture('update-list')),
    sample: {
      title: 'Changes we made',
      sub: 'Saved changes to blog pages.',
      maxHeight: 420,
      items: [{
        id: 'u1',
        day: 'Dec 4',
        time: '17:12 UTC',
        title: '11 Best Invoice Templates for Small Teams in 2026',
        url: 'https://www.example.com/blog/invoice-templates',
        kinds: ['rewrite', 'links'],
        changes: ['Article copy revised (96 edits)', 'Internal links added (2)'],
        results: [{ label: 'Clicks', before: '2', after: '1' }, { label: 'Impressions', before: '934', after: '1,208' }],
        resultsNote: '3 complete days vs the same weekdays last week',
      }],
    },
    fields: [
      ['items', 'One row each, newest first: day, title, kinds. Rows with the same day share a day line.'],
      ['kinds', 'On an item: rewrite, copy, links, external, images, meta, headings, format, or your own key.'],
      ['kinds (top level)', 'Optional { key: { label, color } } for your own kinds or other words.'],
      ['maxKinds', 'Chips shown in a row before “+N”. Default 1. The side panel shows them all.'],
      ['Rows', 'One line each: the chip, then the title, which fades out where it runs out of room.'],
      ['changes, examples', 'Lines for the side panel: what changed, and a few examples.'],
      ['results', 'Side panel: { label, before, after } per metric, with resultsNote under them.'],
      ['perf', 'Side panel, at the end: the page’s clicks as a sparkline with marks where updates went live, KPI tiles and page 1.'],
      ['perf fields', 'title, range, labels, clicks, marks [{ at, label }], stats [KPI items], statsNote, serp { title, note, results }.'],
      ['icons', 'Favicons for page 1, as { host: data URI }. Hosts without one show a letter.'],
      ['url', 'Adds “Open the page” to the side panel.'],
      ['title, sub', 'Shown in the card’s head; the number of changes stands beside the title. total: false hides it.'],
      ['maxHeight', 'Pixels before the list scrolls inside, day lines kept in view. Default: every row shows.'],
      ['expand', 'The button in the head opens every change in a wide dialog, one line each: title, its first two kinds, the page’s numbers and the day. false leaves it out.'],
      ['A row in the dialog', 'Opens in place: it moves to the top, its detail opens under it in two columns, and the other rows go on below. The arrow before the title, the row or Esc brings the list back.'],
      ['series', 'On an item: the page’s clicks by week, as an article-table row has them. The dialog shows clicks, week over week and the same trend sparkline.'],
      ['impressions, ctr, position', 'On an item, as on an article-table row: three more columns in the dialog. ctr is worked out when left out.'],
      ['columns, seriesLabel', 'columns renames a head of the dialog (page, clicks, wow, spark, impressions, ctr, position, updated); seriesLabel names the sparkline for screen readers.'],
    ],
  },
  {
    id: 'goal-list',
    title: 'Goal list',
    lede: 'A narrow card of goals with their progress, for a side column; a goal opens its detail and the tasks that pay toward it.',
    source: 'New in the library; the demo is four goals with their tasks',
    // linked to the task table's demo: "Add a task" shows under a goal's tasks
    stage: () => demo('goal-list', { ...componentFixture('goal-list'), taskTable: 'lib-tasks', add: true }),
    sample: {
      title: 'Goals',
      sub: 'Where each goal stands.',
      taskTable: 'tasks',
      goals: [{
        id: 'map',
        title: 'Publish the topical map',
        color: 'impr',
        value: 22,
        target: 60,
        unit: 'articles live',
        due: 'Mar 31',
        description: 'Every article in the topical map, live on the blog.',
        tasks: [{ id: 't1', title: 'Published 4 articles', done: true, when: 'Dec 2' }],
      }],
    },
    fields: [
      ['goals', 'One row each: id, title, optional color, and how its progress is measured.'],
      ['value, target', 'Progress is value out of target; unit follows the numbers. start: where it began, for “lower is better”.'],
      ['No value', 'Progress is the share of the goal’s tasks that are done.'],
      ['progress', 'Optional 0 to 1, to set the progress yourself. reached: true marks the goal as reached.'],
      ['label, metric', 'label replaces the progress words in the row; metric is a “Now” line in the side panel.'],
      ['impact', 'Optional, per goal: High, Medium or Low (or 1 to 3). Adds an Impact column with the task table’s three bars.'],
      ['rows', '"detail" draws each goal as a taller item: a tag (tag, else its impact), context, the title, a summary and a progress chip.'],
      ['facts', 'Optional [{ label, value }]: the side panel’s property rows after Status and Progress, one value each. They replace metric.'],
      ['tasks', 'Per goal: id, title, done, when. They show in the goal’s side panel. note adds a line under a task’s title.'],
      ['taskTable', 'The id of a task-table with the same task ids: ticks there count here, and a task opens there.'],
      ['Add a task', 'Shows under a goal’s tasks when that task-table has add: true and the goal has an id. The task joins the table’s added tasks and counts toward the goal.'],
      ['due, description', 'Shown in the side panel. description is a callout at the top, with the same marks as a task’s.'],
      ['perf, icons', 'As in the update list: the goal’s page at the end of its side panel.'],
      ['title, sub', 'Shown in the head, above the overall bar: the mean of all goals’ progress.'],
      ['add', 'true adds “Add a goal”: the reader’s own goals, kept in their browser only. They can mark one reached or remove it, and add tasks to it as to any goal.'],
      ['shared', 'With add: true keeps those goals on the report host, for everyone who can open the report. Needs a password-protected report.'],
      ['storageKey', 'Names where the reader’s own goals are kept. Change it to start a report without them.'],
    ],
  },
  {
    id: 'milestones',
    title: 'Milestone cards',
    lede: 'Achievements worth marking, such as a first place or keywords on page 1.',
    source: 'New in the library; the demo milestones are from a keyword plan',
    stage: () => demo('milestones', componentFixture('milestones')),
    sample: {
      title: 'Milestones',
      items: [
        { type: 'position-one', keyword: 'product launch checklist', note: 'The checklist page ranks first.' },
        { type: 'page-one', value: 12, note: 'Up from 9 in November.' },
        { type: 'streak', value: 3, note: 'Clicks grew three weeks in a row.' },
        { type: 'custom', title: 'First demo request from search', badge: '1', color: 'demos' },
      ],
    },
    fields: [
      ['items', 'One card each: type, then value or keyword, and an optional note.'],
      ['page-one', '“N keywords on page 1”. Give value.'],
      ['top-three', '“N keywords in the top 3”. Give value.'],
      ['position-one', 'With keyword: “#1 for …”. With value: “N keywords at position 1”.'],
      ['clicks', '“N clicks in a week”. Give value; period changes “a week”.'],
      ['streak', '“N week growth streak”. Give value.'],
      ['articles', '“N articles published”. Give value.'],
      ['custom', 'Your own title; badge, color and icon are optional.'],
      ['Overrides', 'title, badge, color and icon work on every type.'],
    ],
  },
  {
    id: 'kpi-row',
    title: 'KPI row',
    lede: 'The few numbers that sum up a period, each with its change and a trend line.',
    source: 'New in the library; the demo is one week of a site',
    stage: () => demo('kpi-row', componentFixture('kpi-row')),
    sample: {
      caption: 'Search Console, Nov 29 to Dec 5.',
      items: [
        { label: 'Clicks', value: 3554, change: '+2.1%', note: 'vs last week', series: [3120, 3040, 3390, 3310, 3560, 3720, 3480, 3554] },
        { label: 'Impressions', value: 121440, change: '+23.0%', note: 'vs last week', series: [84210, 91560, 118340, 131870, 140620, 109790, 98730, 121440] },
        { label: 'Average position', value: '9.4', change: '−0.6', note: '“welcome email sequence”', lowerIsBetter: true, series: [14.8, 13.9, 12.6, 11.2, 12.4, 10.7, 10, 9.4] },
        { label: 'Key conversions', value: 214, change: '−18.3%', note: 'vs last week', series: [142, 151, 168, 197, 240, 288, 262, 214] },
      ],
    },
    fields: [
      ['Standard set', 'Clicks, Impressions, Average position for the head keyword, Key conversions.'],
      ['items', 'One tile each: label and value, then whatever else applies.'],
      ['value', 'A number gets thousands separators. Text is shown as written.'],
      ['change', 'Shown as written. Plus is green, minus red, zero grey.'],
      ['lowerIsBetter', 'true for position: a minus reads green and the trend line is drawn upside down.'],
      ['note', 'Grey text after the change: vs last week, or the head keyword.'],
      ['series', 'Draws a trend line under the tile, oldest first.'],
      ['color', 'Optional fixed colour for the trend line, for example clicks.'],
      ['icon', 'Instead of a trend line: podium, trophy, flag, medal, trend, flame, pen or star.'],
      ['logo', 'Optional. A small image before the label, as a data URI: an AI engine, a channel.'],
      ['tag', 'Optional. A pill at the label’s right, for example North star.'],
      ['columns', 'Optional. Tiles per row on wide screens. Default: all in one row.'],
    ],
  },
  {
    id: 'callout',
    title: 'Callout',
    lede: 'A short written note: a headline and a few points, for what the numbers cannot say.',
    source: 'New in the library; the demo is a holiday note from a weekly update',
    stage: () => demo('callout', componentFixture('callout')),
    sample: {
      title: 'A note on the holidays',
      items: ['Expect clicks to dip from around Dec 18 through the holidays.', 'A Google core update is expected in December, with no date yet.'],
    },
    fields: [
      ['title', 'The headline. by: a few words at its right, for example who wrote it.'],
      ['items', 'One short point each.'],
      ['text', 'Optional. Running text above the points; a line starting with "- " is a point, one starting with "# " a small heading, a URL becomes a link.'],
      ['tone', 'info (default), warn, good or bad: the colour of the icon.'],
      ['shared', 'true keeps the note on the report host. The team edits it on the page; every reader sees the saved note instead of the built one.'],
    ],
  },
  {
    id: 'competitor-table',
    title: 'Competitor table',
    lede: 'The client next to its competitors: one row per site with its numbers, their change and a trend line.',
    source: 'Monthly report (SEO tool estimates)',
    stage: () => demo('competitor-table', componentFixture('competitor-table')),
    sample: {
      title: 'Competitor comparison',
      columns: [{ label: 'Organic traffic' }, { label: 'Organic keywords' }],
      labels: { trend: 'Traffic trend' },
      rows: [
        { name: 'Harborline', domain: 'harborline.example', logo: ICON_PLACEHOLDER, values: [{ value: 37900, change: '+9%' }, { value: 5120, change: '−3%' }], series: [40300, 34700, 37900] },
        { name: 'Tidepool', domain: 'tidepool.example', logo: ICON_PLACEHOLDER, me: true, values: [{ value: 27500, change: '−15%' }, { value: 3760, change: '−2%' }], series: [31900, 32400, 27500] },
      ],
      caption: 'SEO tool estimates for November, against October.',
    },
    fields: [
      ['rows', 'One site each, in the order to show. The row number is its rank; rank overrides it.'],
      ['name, domain, logo', 'What the site cell shows. logo is a data URI. href links the site.'],
      ['me', 'true on the client’s own row: tinted, with a You pill. labels.me renames the pill; false drops it.'],
      ['columns', 'One { label } per number column. lowerIsBetter: true turns a minus green.'],
      ['values', 'Per row, one { value, change } per column. A number gets thousands separators; change is shown as written.'],
      ['series', 'Per row: the trend line, oldest first. trend: false leaves the column out.'],
      ['labels', 'rank, name, trend and me rename the column heads and the pill.'],
      ['title, hint, summary, caption', 'Optional lines around the table. summary is one sentence in a pill.'],
    ],
  },
  {
    id: 'ranking-table',
    title: 'Ranking table',
    lede: 'One row per tracked keyword: its position, the move since last time, search volume and the page that ranks first.',
    source: 'Monthly report (Search Console)',
    stage: () => demo('ranking-table', componentFixture('ranking-table')),
    sample: {
      title: 'Top priority keywords',
      rows: [
        { keyword: 'free appointment scheduling app', position: 8, previous: 5, volume: 2400, top: { domain: 'pinecrest.example', title: 'Pinecrest: Free Scheduling for Small Teams', href: 'https://www.pinecrest.example/', icon: ICON_PLACEHOLDER } },
        { keyword: 'class booking software', position: 4, previous: 7, volume: 1900 },
        { keyword: 'booking page examples', position: 6, volume: 320 },
      ],
      caption: 'Google Search Console, average position.',
    },
    fields: [
      ['rows', 'One keyword each, in the order to show.'],
      ['position', 'Green on page 1 (1 to 10), amber on page 2, grey below. Leave it out for a keyword that does not rank.'],
      ['previous', 'The position before: the change reads “↑ from 7” in green or “↓ from 5” in red. Without it the keyword is New.'],
      ['change', 'Optional. Your own words instead of the worked-out change.'],
      ['volume', 'Searches a month. The column is left out when no row has one.'],
      ['top', '{ domain, title, href, icon }: the page that ranks first. The column is left out when no row has one.'],
      ['labels', 'keyword, position, change, volume and top rename the column heads.'],
      ['Columns', 'The keyword takes a third of the table; the other columns share the rest evenly. A long page title is cut, with all of it in its tooltip.'],
      ['title, hint, summary, caption', 'Optional lines around the table.'],
    ],
  },
  {
    id: 'lift-table',
    title: 'Lift table',
    lede: 'Before and after per engine: one row per topic with its result, and the citations behind it on a click.',
    source: 'Monthly report (AI visibility tracker)',
    stage: () => demo('lift-table', componentFixture('lift-table')),
    sample: {
      title: 'Targeted prompts visibility',
      summary: '11 of our 30 targeted prompts increased visibility by 50% or more in at least one engine',
      columns: [{ label: 'All engines', sub: 'Oct → Nov', strong: true }, { label: 'ChatGPT', sub: 'Oct → Nov', logo: ICON_PLACEHOLDER }],
      labels: { details: 'Citations' },
      rows: [
        {
          label: 'Class Booking Software',
          result: { label: 'Lift', tone: 'ok' },
          cells: [{ from: '31%', to: '42%' }, { from: '43%', to: '63%' }],
          details: [{ title: 'Best Class Booking Apps for Small Studios', href: 'https://example.com/class-booking-apps', note: 'Listicle · Oct 29' }],
        },
        { label: 'Untargeted topics (average)', benchmark: true, result: { label: 'Benchmark', tone: 'mute' }, cells: [{ from: '52%', to: '53%' }, { from: '55%', to: '68%' }] },
      ],
    },
    fields: [
      ['columns', 'One { label, sub, logo } per before-and-after column. strong: true shades the column that sums up the others.'],
      ['rows', 'One topic each: label, result and one cell per column.'],
      ['cells', '{ from, to } per column, shown as “31% → 42%”. The new value is green when it rose and red when it fell; tone (up, down, flat) overrides.'],
      ['result', '{ label, tone }: a pill. tone is ok, warn, bad, info, neutral, watch, mute or gold.'],
      ['details', 'Per row: { title, href, note } lines that open under it. With any, the head gets Expand all and Collapse all. open: true starts a row open.'],
      ['benchmark', 'true sets a row apart with a line above it: the average to compare with.'],
      ['labels', 'row, result, details, expand and collapse rename the heads and buttons.'],
      ['title, hint, summary, caption', 'Optional lines around the table. summary is one sentence in a pill.'],
    ],
  },
  {
    id: 'heatmap-table',
    title: 'Heatmap table',
    lede: 'Rows against columns as shaded cells: the darker the cell, the higher its value.',
    source: 'Monthly report (AI visibility tracker)',
    stage: () => demo('heatmap-table', componentFixture('heatmap-table')),
    sample: {
      title: 'Topic monthly performance',
      scale: { min: 0, max: 100, suffix: '%', low: '0%', high: '100% of answers name the brand' },
      lead: [{ label: 'Visibility', sub: 'vs October' }],
      columns: [{ label: 'Harborline', sub: '#1', logo: ICON_PLACEHOLDER }, { label: 'Tidepool', sub: '#4', logo: ICON_PLACEHOLDER, me: true }],
      rows: [
        { label: 'Class Booking Software', lead: ['+26%'], values: [97, 72] },
        { label: 'Waitlist Tools', lead: ['New'], values: [22, 44] },
      ],
    },
    fields: [
      ['columns', 'One { label, sub, logo } per brand. me: true tints the client’s own column.'],
      ['rows', 'One { label, values } each, with one value per column; null for none.'],
      ['scale', 'min and max set the lightest and darkest cell. suffix and decimals format the values; low and high label the legend.'],
      ['lead', 'Optional columns of plain values before the cells, one { label, sub } each. A row gives their text in lead: a change is coloured, any other word is a pill.'],
      ['color', 'The cell colour: visits (default), clicks, impr, ctr, pos, demos or a CSS colour.'],
      ['labels', 'row names the first column; me the word under the client’s column.'],
      ['title, hint, caption', 'Optional lines around the table.'],
    ],
  },
  {
    id: 'client-title',
    title: 'Client title',
    lede: 'The client’s mark and name with the kind of report, for the top of a page.',
    source: 'Monthly report (its top bar)',
    stage: () => demo('client-title', componentFixture('client-title')),
    sample: { name: 'Tidepool', report: 'monthly reports', logo: ICON_PLACEHOLDER },
    fields: [
      ['name', 'The client’s name.'],
      ['report', 'Optional. The words after the name, for example monthly reports.'],
      ['logo', 'Optional 28px image, as a data URI.'],
      ['href', 'Optional. Makes the title a link, for example to the client’s latest report.'],
      ['level', 'Optional. 1 to 6 makes the title a heading of that level.'],
      ['dock', 'true puts the title in the report host’s top bar, beside the logo. On a phone, and off the host, it stays where it is placed.'],
    ],
  },
  {
    id: 'month-tabs',
    title: 'Month tabs',
    lede: 'One tab per month of a year, to move between a client’s monthly reports.',
    source: 'Monthly report (its month switcher)',
    stage: () => demo('month-tabs', componentFixture('month-tabs')),
    sample: {
      label: 'Tidepool monthly reports',
      current: '2026-11',
      months: [
        { id: '2026-10', href: '/reports/tidepool-monthly-2026-10/' },
        { id: '2026-11', href: '/reports/tidepool-monthly-2026-11/' },
      ],
    },
    fields: [
      ['months', 'One { id, href } per report, id as YYYY-MM. A year shows Jan to Dec; a month without a report is greyed out.'],
      ['current', 'The month of this report. It is the selected tab, and its year starts open.'],
      ['href', 'The report a tab opens. Without it the tab is a button: it selects the month and sends mc:month-select with its id.'],
      ['Years', 'One group per year, newest first. The year button shows or hides its months.'],
      ['label', 'Names the tabs for screen readers. Default: Monthly reports.'],
      ['monthNames', 'Optional. Twelve names in place of Jan to Dec.'],
    ],
  },
  {
    id: 'monthly-priorities',
    title: 'Monthly priorities',
    lede: 'The priorities of the month as a goals card: a row each, a side panel behind it, and “Add a priority”.',
    source: 'Monthly report (its Monthly priorities note)',
    stage: () => demo('monthly-priorities', componentFixture('monthly-priorities')),
    sample: {
      title: 'Monthly priorities',
      add: true,
      priorities: [
        { title: 'Website redesign', eta: 'EoY', impact: 'High', steps: [{ title: 'Website launch', text: 'Has gone live.', done: true }, { title: 'Blog redesign', text: 'Next: readability and click-through rate.' }] },
        { title: 'Technical fixes', eta: 'EoY', steps: [{ title: 'Internal links', text: 'Commercial pages get links from other posts.' }] },
      ],
    },
    fields: [
      ['priorities', 'One item each, in order of importance: id, title, optional eta, note and color. An item says “Priority 1” by its place.'],
      ['eta', 'When it is due, for example EoY. The item reads “ETA: EoY” beside its tag, and the side panel lists it.'],
      ['impact', 'Optional, per priority: High, Medium or Low (or 1 to 3). It is the item’s tag, with the task table’s three bars. tag sets other words.'],
      ['steps', 'Per priority: { title, text, done } each. Their text is the item’s summary, cut after two lines; the chip counts the ones done. They show in full in the side panel.'],
      ['summary', 'Optional, per priority: your own text under the title, in place of the steps’ text.'],
      ['progress', 'Optional, per priority: 0 to 1, to set its progress yourself. reached: true marks it as done.'],
      ['description', 'Optional, per priority: a callout at the top of its side panel.'],
      ['add', 'true adds “Add a priority”: the reader’s own priorities, kept in their browser only. They can mark one done or remove it.'],
      ['shared', 'With add: true keeps those priorities on the report host, for everyone who can open that month’s report. Needs a password-protected report.'],
      ['title, sub', 'Shown in the head, above the overall bar. The title defaults to Monthly priorities.'],
      ['labels', 'Replace the card’s words, for example add, addTitle, addNote, eta, steps or reached.'],
      ['Same card', 'It is the goal list with other words: the look and the side panel are shared.'],
    ],
  },
  {
    id: 'news-card',
    title: 'News card',
    lede: 'The news of the month in words, beside the number that shows it and a chart.',
    source: 'Monthly report (its news note)',
    stage: () => demo('news-card', componentFixture('news-card')),
    sample: {
      label: 'November news',
      tag: 'Important update',
      title: 'Google rolled out a core update, the biggest we have seen.',
      items: [{ lead: 'Google clicks fell 28% week on week', text: '(14.2k to 10.2k).' }],
      footer: 'Prepared by the SEO team · updated Dec 2',
      views: [
        {
          label: 'Google clicks, week on week',
          kpi: { label: 'Google clicks, week on week', value: '10.2k', change: '−28%', note: 'from 14.2k' },
          chart: { type: 'bar', bars: [{ label: 'Week before', value: 14200, color: 'before' }, { label: 'Week after', value: 10200 }] },
        },
        {
          label: 'Organic sessions by month',
          kpi: { label: 'Organic sessions', value: '71,260', change: '−19%', note: 'vs 88,410 in October' },
          chart: { type: 'line', points: [{ label: 'October 2026', short: 'Oct', value: 88410 }, { label: 'November 2026', short: 'Nov', value: 71260, note: 'Core update' }] },
        },
      ],
    },
    fields: [
      ['label, tag', 'The card’s name and an optional pill beside it. tone colours the pill: warn (default), info, ok or neutral.'],
      ['title', 'The headline.'],
      ['items', 'The paragraphs under it: text, or { lead, text } with the lead in bold. text takes one written block instead.'],
      ['Percentages', 'A percentage that fell or rose gets a small red or green graph before it: by its sign (−28%, +8%), else by the words around it (“fell 28%”, “a 12% increase”). trends: false turns that off.'],
      ['footer', 'One line at the bottom: who wrote it and when.'],
      ['kpi', '{ label, value, change, note }: the number on the right. A change starting with − is red, with + green; tone or lowerIsBetter sets it yourself.'],
      ['chart, type "line"', 'points: one { label, short, value } per period; null where a series has no value yet. note marks a period; text replaces the number in a point’s tooltip. suffix follows the numbers.'],
      ['chart, type "bar"', 'For a few values side by side: bars, one { label, value } each, with optional color, logo and text.'],
      ['views', 'Several { label, kpi, chart } as tabs above the number, each named by its label. Give them the same periods and the plot stays put when the tab changes. viewTabs: "icons" draws marks instead of names.'],
      ['caption', 'Optional line under the chart, per view: the source.'],
    ],
  },
  {
    id: 'activity-calendar',
    title: 'Activity calendar',
    lede: 'What was done in a month: counts, a tab per kind of work, and every item as a finished task, with the month’s calendar beside them.',
    source: 'Monthly report (its “What we did” tiles)',
    stage: () => demo('activity-calendar', componentFixture('activity-calendar')),
    sample: {
      title: 'What we did in November',
      month: '2026-11',
      types: [{ id: 'article', label: 'new article', plural: 'new articles', title: 'New articles published', chip: 'New article' }],
      items: [
        { date: '2026-11-06', type: 'article', title: 'How to price a drop-in class', href: 'https://example.com/post' },
        { date: '2026-11-06', type: 'article', title: 'Waitlists explained' },
      ],
      totals: [{ label: 'Backlinks built', value: 11 }],
    },
    fields: [
      ['month', 'The month to draw, as YYYY-MM. weekStart: "monday" starts the weeks on Monday; the default is Sunday.'],
      ['items', 'One { date, title, type } per thing done, date as YYYY-MM-DD. href links it; note is its detail in its side panel.'],
      ['types', 'One { id, label, plural, title, chip } per kind of work with dates: the words for “1 new article” and “3 new articles”, its name in the counts and on its chip.'],
      ['totals', 'Work without a day on record: { label, value, note }. It is counted and is one finished task, and has no day in the calendar.'],
      ['Counts', 'One per kind, on top, in both views. note is a pill beside it.'],
      ['Calendar view', 'The month at the table’s left, with square days; the table is as tall as the month. A day is darker the more was done on it; a click shows that day in the table, and again the whole month.'],
      ['Tasks view', 'The table alone, with a Type column. The card keeps its height between the two views. view: "tasks" opens on it.'],
      ['Rows', 'A task takes one line; a long title fades out at the end of its column.'],
      ['color', 'The shade of the days: visits (default), or another colour. Kinds take shades of green unless they give a color.'],
      ['title, caption', 'The card’s name, and an optional line under it.'],
      ['labels', 'calendar, tasks, date, type, open, none and noneDay replace those words.'],
    ],
  },
  {
    id: 'copy-block',
    title: 'Copy block',
    lede: 'A prompt, a snippet or any text to copy, in a box that scrolls inside a fixed height.',
    source: 'A schema guide (its json block)',
    stage: () => demo('copy-block', componentFixture('copy-block')),
    sample: {
      label: 'json',
      text: '"publisher": { "@id": "https://www.northwind.example/#organization" }',
    },
    fields: [
      ['label', 'The chip on the left, for example json or prompt.'],
      ['text', 'What is shown and what Copy copies, line breaks included.'],
      ['maxHeight', 'Optional. Pixels before the text scrolls. Default 320.'],
      ['wrap', 'false keeps long lines on one line and scrolls sideways. Default wraps.'],
      ['Plain text', 'Instead of JSON: a child <script type="text/plain"> with the text, and data-label on the div.'],
    ],
  },
  {
    id: 'handover-chart',
    title: 'Handover chart',
    lede: 'Two daily series stacked, one handing over to the other: how much of the total has moved from the old state to the new, day by day.',
    source: 'Weekly report (pages moved from one directory to another)',
    stage: () => demo('handover-chart', componentFixture('handover-chart')),
    sample: {
      title: 'Handover: daily clicks on the moved pages',
      hint: 'Search Console, the four weeks to Dec 19.',
      unit: 'clicks',
      from: { label: 'Old address /tools/', short: 'old', color: 'before' },
      to: { label: 'New address /writing-tools/', short: 'new', color: 'clicks' },
      series: [{ date: '2026-12-08', from: 131, to: 0 }, { date: '2026-12-09', from: 118, to: 2 }, { date: '2026-12-16', from: 24, to: 318 }],
      markers: [{ date: '2026-12-09', label: 'Move started' }],
    },
    fields: [
      ['Use it for', 'Any change where the same pages exist in two states and both still count: a directory move, a switch to www or https, a template or design rolled out page by page, a domain migration. Not for two unrelated series side by side (multi-line-chart does that).'],
      ['series', 'One { date, from, to } per day, oldest first. from is drawn first, to on top, so the height is the whole and the split is the handover.'],
      ['from, to', 'Each { label, short, color }: the legend label, a short word for the end-of-series line ("Dec 19: 9 old, 307 new"), and a colour token (before and clicks by default).'],
      ['markers', 'Dated lines with a label: the day the move started, the day an update finished.'],
      ['unit', 'The word after the end-of-series numbers.'],
      ['title, hint, caption', 'The card\u2019s name, a line under it, and a line under the chart.'],
      ['height', 'The chart\u2019s height in pixels; 220 by default. The width follows the card.'],
    ],
  },
  {
    id: 'pair-table',
    title: 'Pair table',
    lede: 'One row per page in two states, side by side: the old state and the new state, each with its value, the value a period earlier and its position; then both together against a baseline, a paired bar, a stacked trend and status pills.',
    source: 'Weekly report (each moved page under its old and its new address)',
    stage: () => demo('pair-table', componentFixture('pair-table')),
    sample: {
      title: 'Moved pages',
      hint: 'Clicks, Dec 13 to 19, with the week before in small type.',
      unit: 'clicks',
      from: { label: 'Old address', color: 'before' },
      to: { label: 'New address', color: 'clicks' },
      before: { label: 'a week before the move' },
      columns: { item: 'Tool', bars: 'Old vs new this week', both: 'Both addresses', trend: '28 days', status: 'Status', position: 'Pos.' },
      labels: { was: 'last week' },
      rows: [{
        label: 'Headline Generator', sub: '/headline-generator', href: 'https://www.inkwell.example/writing-tools/headline-generator',
        from: { value: 72, was: 319, position: 8.4, series: [60, 54, 30, 12, 2] },
        to: { value: 649, was: 36, position: 5.9, series: [1, 4, 44, 108, 151] },
        before: 423,
        tags: [{ label: '301 \u2192 new', tone: 'ok' }, { label: 'Indexed', tone: 'ok' }],
      }],
    },
    fields: [
      ['Use it for', 'The page-by-page view of any handover: pages that moved address, posts that were rewritten under a new title, a product line renamed. Each row is one thing; from and to are its two states and both still earn. For one state only, use article-table.'],
      ['rows', 'One { label, sub, href, from, to, before, tags } per thing. sub is a second line under the label (the path); href links the label.'],
      ['from, to (row)', 'Each { value, was, position, series }: this period\u2019s value, the value a period earlier, an average position, and the daily values for the trend strip.'],
      ['before (row)', 'The baseline the sum is measured against (an average week before the change). The change on it is shown under "Both".'],
      ['tags', 'Pills on the row: { label, tone, title }. tone: ok, warn, bad, info, neutral.'],
      ['from, to (table)', 'Each { label, color }: the column headers and the two colours (before and clicks by default); before: { label } names the baseline.'],
      ['columns', 'item, position, bars, both, trend and status replace the column headers.'],
      ['sort, sortBy', 'Rows sort by both (default), from or to, largest first; sort: false keeps the order given.'],
      ['position, trend', 'false leaves that column out.'],
      ['labels', 'was: the word after the earlier value; none: the line shown with no rows.'],
      ['title, hint, caption, maxHeight', 'The card\u2019s name, a line under it, a line under the table, and a scroll box height.'],
    ],
  },
];

function snippet(item) {
  return `<div data-mc="${item.id}"><script type="application/json">\n${JSON.stringify(item.sample, null, 2)}\n</script></div>`;
}

/**
 * What Copy puts on the clipboard: everything needed to place the component in a
 * report (what it is, its markup with sample data, and what each field sets).
 */
export function copyText(item) {
  return [
    `${item.title} (data-mc="${item.id}")`,
    item.lede,
    '',
    'Markup:',
    snippet(item),
    '',
    'Fields:',
    ...item.fields.map(([name, what]) => `- ${name}: ${what}`),
    '',
    'The report host adds /html/components.css and /html/components.js to any page that uses data-mc.',
    `First used in: ${item.source}.`,
  ].join('\n');
}

/** One card per component: its name and Copy in the head, the live component inside. */
function section(item) {
  return `<section class="lib-item" id="${item.id}">
  <div class="lib-item-head"><h2>${escapeHtml(item.title)}</h2><button type="button" class="lib-copy" data-lib-copy>Copy</button></div>
  <div class="lib-stage">${item.stage()}</div>
  <textarea class="lib-copy-text" hidden readonly>${escapeHtml(copyText(item))}</textarea>
</section>`;
}

export const GALLERY_ITEMS = ITEMS;

export const GALLERY_HEAD = `<link rel="stylesheet" href="${COMPONENTS_CSS_HREF}">`;

export const GALLERY_CSS = `
.nav-group a[href="/html/components"]{background:#f1f1ee}
${CLIENT_SHELL_CSS}
body{background:var(--bg)}
/* Bottom padding equals the gap the sidebar keeps above the window's bottom (24px, client-shell.mjs).
   More than that and the sticky sidebar runs out of room at the end of the page and slides up. */
.lib{display:grid;grid-template-columns:210px minmax(0,1148px);gap:44px;align-items:start;padding:104px 64px 24px}
.lib-nav{font-family:var(--mc-f-ui)}
.host-client-shell.mcs-slot.mcs-stacked.lib-nav{position:sticky!important;top:132px!important;z-index:2;box-shadow:0 1px 2px rgba(0,0,0,.035)}
.lib-main{min-width:0}
.lib-head h1{margin:0;font-size:28px;font-weight:680;letter-spacing:-.03em}
.lib-head p{margin:6px 0 0;color:var(--muted);max-width:70ch}
.lib-how{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:22px 0 0;padding:0;list-style:none;counter-reset:how}
.lib-how li{counter-increment:how;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:#fff;font-size:13px;line-height:1.4}
.lib-how li::before{content:counter(how);display:inline-grid;place-items:center;width:18px;height:18px;margin-right:8px;border-radius:50%;background:var(--accent);color:#fff;font-size:11px;font-weight:650}
.lib-how code{font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
/* One card per component: a head (name, Copy) over the live component. */
.lib-item{margin-top:28px;scroll-margin-top:104px;border:1px solid var(--line);border-radius:10px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.035);overflow:hidden;min-width:0}
.lib-head + .lib-item{margin-top:36px}
.lib-item-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 8px 7px 14px;border-bottom:1px solid var(--line);background:#fbfbf9}
.lib-item-head h2{margin:0;min-width:0;font-size:13px;font-weight:650;letter-spacing:0;color:var(--text)}
.lib-copy{flex:none;height:26px;padding:0 10px;border:1px solid var(--line);border-radius:7px;background:#fff;font-size:12px;font-weight:600}
.lib-copy:hover{background:#f1f1ee}
.lib-stage{padding:24px;min-width:0}
.lib-stage .mc-secnav{margin:0}
@media(max-width:1180px){.lib{grid-template-columns:190px minmax(0,1fr);gap:28px}}
@media(max-width:900px){.lib{display:block;padding:140px 16px 72px}.lib-item{scroll-margin-top:196px}.lib-how{grid-template-columns:minmax(0,1fr)}.lib-stage{padding:14px}}
`;

const SHARED_FILES = [
  ['Stylesheet', 'CSS', COMPONENTS_CSS_HREF],
  ['Script', 'JS', COMPONENTS_SCRIPT_SRC],
];

/** The client shell's sidebar markup: head, contents, and a block pinned to the bottom. */
function sidebar() {
  const contents = ITEMS.map((item, i) => `<li><a href="#${item.id}" data-lib-sec="${item.id}"${i === 0 ? ' aria-current="true"' : ''}>`
    + `<span class="mcs-t">${escapeHtml(item.title)}</span></a></li>`).join('');
  const files = SHARED_FILES.map(([label, kind, href]) => `<li><a href="${href}" target="_blank" rel="noopener">`
    + `<span class="mcs-rt">${label}</span><span class="mcs-rd">${kind}</span></a></li>`).join('');
  return `<nav class="host-client-shell mcs-slot lib-nav" id="lib-nav" aria-label="Components">
  <button class="mcs-toggle" type="button" aria-expanded="false" aria-controls="lib-nav-body">Components</button>
  <div class="mcs-body" id="lib-nav-body">
    <div class="mcs-head"><span class="mcs-client">Component library</span><span class="mcs-report">${ITEMS.length} components</span></div>
    <ol class="mcs-toc">${contents}</ol>
    <div class="mcs-archive">
      <p class="mcs-h">Shared files</p>
      <ol class="mcs-reports">${files}</ol>
    </div>
  </div>
</nav>`;
}

export function galleryBody() {
  return `<div class="lib">
${sidebar()}
<main class="lib-main">
  <header class="lib-head">
    <h1>Component library</h1>
    <p>Every report loads these components from this host, so a fix reaches all reports.</p>
    <ol class="lib-how">
      <li>Place <code>&lt;div data-mc="name"&gt;</code> where the component goes.</li>
      <li>Put its data inside, as <code>&lt;script type="application/json"&gt;</code>.</li>
      <li>Upload. The host adds the stylesheet and the script.</li>
    </ol>
  </header>
  ${ITEMS.map(section).join('\n')}
</main>
</div>
<script src="${COMPONENTS_SCRIPT_SRC}" defer></script>`;
}

export const GALLERY_SCRIPT = `
(function(){
  document.addEventListener('click',function(ev){
    var button=ev.target.closest('[data-lib-copy]');
    if(!button)return;
    var code=button.closest('.lib-item').querySelector('.lib-copy-text');
    var done=function(text){button.textContent=text;setTimeout(function(){button.textContent='Copy'},1200)};
    if(!navigator.clipboard){done('Copy failed');return}
    navigator.clipboard.writeText(code.value).then(function(){done('Copied')},function(){done('Copy failed')});
  });

  /* Sidebar: mark the component in view; on narrow screens it folds into a bar with a toggle. */
  var nav=document.getElementById('lib-nav');
  if(!nav)return;
  var links=[].slice.call(nav.querySelectorAll('a[data-lib-sec]'));
  var toggle=nav.querySelector('.mcs-toggle');
  var narrow=window.matchMedia('(max-width:900px)');
  function setOpen(open){nav.classList.toggle('mcs-open',open);toggle.setAttribute('aria-expanded',String(open))}
  function fold(){nav.classList.toggle('mcs-stacked',narrow.matches);if(!narrow.matches)setOpen(false)}
  function mark(){
    var line=nav.classList.contains('mcs-stacked')?200:140,current=links[0];
    links.forEach(function(a){
      var sec=document.getElementById(a.getAttribute('data-lib-sec'));
      if(sec&&sec.getBoundingClientRect().top<=line)current=a;
    });
    if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2)current=links[links.length-1];
    links.forEach(function(a){if(a===current)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')});
    toggle.textContent=current.textContent;
  }
  var queued=false;
  function onScroll(){if(queued)return;queued=true;requestAnimationFrame(function(){queued=false;mark()})}
  toggle.addEventListener('click',function(){setOpen(!nav.classList.contains('mcs-open'))});
  nav.addEventListener('click',function(ev){if(ev.target.closest('a[data-lib-sec]'))setOpen(false)});
  if(narrow.addEventListener)narrow.addEventListener('change',fold);else narrow.addListener(fold);
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',onScroll);
  window.addEventListener('load',mark);
  fold();mark();
})();
`;
