import { readFileSync } from 'node:fs';

import {
  ensureDocumentShell,
  injectAfterOpeningTag,
  injectBeforeClosingTag,
} from '../report-tools.mjs';

// ---------------------------------------------------------------------------
// Report component library: one stylesheet and one script every report shares.
//
//   /html/components.css   components.css (tokens, Geist, one block per component)
//   /html/components.js    components.browser.js (renders every [data-mc] element)
//   /html/fonts/<file>     Geist and Geist Mono (OFL), the files Google Fonts serves
//   /html/components       the gallery (gallery.mjs), for signed-in uploaders
//
// A report places a component as <div data-mc="name"> with its data as JSON in a
// child <script type="application/json">. Uploads cannot carry .js files, so
// servePackageFile adds the stylesheet and the script (injectComponents) to any
// page that uses a component.
// ---------------------------------------------------------------------------

/** Bump when components.css or components.browser.js change in a way browsers must refetch. */
export const COMPONENTS_VERSION = '2';

const read = (name) => readFileSync(new URL(name, import.meta.url));

export const COMPONENTS_CSS = read('./components.css').toString('utf8');
export const COMPONENTS_SCRIPT = read('./components.browser.js').toString('utf8');

/** File name -> bytes; the only files /html/fonts/ serves. */
export const COMPONENT_FONTS = new Map(
  ['geist-latin.woff2', 'geist-latin-ext.woff2', 'geist-mono-latin.woff2', 'geist-mono-latin-ext.woff2']
    .map((name) => [name, read(`./fonts/${name}`)]),
);

export const COMPONENT_NAMES = [
  'bar-chart-card',
  'line-chart-card',
  'multi-line-chart',
  'section-nav',
  'keyword-table',
  'spark-cards',
  'client-bar-chart',
  'page-bar-chart',
  'trend-table',
  'article-table',
  'share-bars',
  'task-table',
  'update-list',
  'goal-list',
  'milestones',
  'kpi-row',
  'callout',
  'competitor-table',
  'ranking-table',
  'lift-table',
  'heatmap-table',
  'client-title',
  'month-tabs',
  'monthly-priorities',
  'news-card',
  'activity-calendar',
  'copy-block',
  'handover-chart',
  'pair-table',
];

/** Demo data for the gallery: made-up sample values for each component. */
export function componentFixture(name) {
  return JSON.parse(read(`./fixtures/${name}.json`).toString('utf8'));
}

export const COMPONENTS_CSS_HREF = `/html/components.css?v=${COMPONENTS_VERSION}`;
export const COMPONENTS_SCRIPT_SRC = `/html/components.js?v=${COMPONENTS_VERSION}`;

const USES_COMPONENT = /\sdata-mc\s*=\s*["']?[a-z]/i;
const HAS_STYLE = /\sdata-host-components-style(?:\s|=|>)|\/html\/components\.css/i;
const HAS_SCRIPT = /\sdata-host-components(?:\s|=|>)|\/html\/components\.js/i;

/**
 * Add the component stylesheet and script to a page that uses a component.
 * Idempotent, and a page that already links either file keeps its own tag. The
 * stylesheet goes first in <head>, so the page's own styles still win.
 */
export function injectComponents(input) {
  if (!USES_COMPONENT.test(input)) return input;
  let html = ensureDocumentShell(input);
  if (!HAS_STYLE.test(html)) {
    html = injectAfterOpeningTag(
      html,
      'head',
      `<link rel="stylesheet" href="${COMPONENTS_CSS_HREF}" data-host-components-style>`,
    );
  }
  if (!HAS_SCRIPT.test(html)) {
    html = injectBeforeClosingTag(
      html,
      'body',
      `<script src="${COMPONENTS_SCRIPT_SRC}" defer data-host-components></script>`,
    );
  }
  return html;
}
