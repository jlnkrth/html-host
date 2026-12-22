import { readFileSync } from 'node:fs';

import {
  ensureDocumentShell,
  injectAfterOpeningTag,
  injectBeforeClosingTag,
} from './report-tools.mjs';

// ---------------------------------------------------------------------------
// Client report shell: the navigation every client report shares.
//
// Injected by servePackageFile for reports that belong to a client and carry a
// reportType (so they appear in the client's archive). The browser script
// (client-shell.browser.js, served as /html/client-shell.js) builds the sidebar
// (table of contents + the client's latest reports), shows one section at a
// time and adds previous / next buttons that continue into the neighbouring
// report. On small screens, where the page stacks its sidebar above the content,
// the sidebar becomes a row of section tabs on the right of the open section's heading. The archive comes from GET /reports/_clients/<client>/index.json,
// which the client unlock cookie (path /reports/) opens.
// ---------------------------------------------------------------------------

export const CLIENT_SHELL_SCRIPT = readFileSync(
  new URL('./client-shell.browser.js', import.meta.url),
  'utf8',
);

const SHELL_STYLE_MARKER = /\sdata-host-client-shell-style(?:\s|=|>)/i;
const SHELL_SCRIPT_MARKER = /\sdata-host-client-shell(?:\s|=|>)/i;
const VIEWPORT_META_PATTERN = /<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i;

export function clientArchivePath(clientSlug) {
  return `/reports/_clients/${encodeURIComponent(clientSlug)}/index.json`;
}

export function clientLatestPath(clientSlug) {
  return `/reports/_clients/${encodeURIComponent(clientSlug)}/latest`;
}

// Pager cards (component library: /html/components#pager-cards): the previous / next cards
// after the open section of a client report.
//   section card   .mcs-pager-card.mcs-prev / .mcs-next: the neighbouring section
//   report card    + .mcs-jump: the neighbouring report, with its title and date
//   single         one card; Next keeps the right-hand column
//   stacked        .mcs-pager.mcs-stack, and every pager on phones: one column
export const PAGER_CARDS_CSS = `
.mcs-pager{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;margin:0 0 12px;padding-top:44px;font-family:inherit}
.mcs-pager[hidden]{display:none}
.mcs-pager-card{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:76px;padding:16px 22px;box-sizing:border-box;
  border:1px solid #e3e6eb;border-radius:10px;background:#fff;color:#131722;text-decoration:none;box-shadow:0 1px 2px rgba(19,23,34,.04);
  transition:border-color .15s,background-color .15s}
.mcs-pager-card:hover{border-color:#667085;background:#f4f5f8}
.mcs-pager-card:focus-visible{outline:2px solid #1d5fd6;outline-offset:2px}
.mcs-pager-card.mcs-next{grid-column:2}
.mcs-k{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:500;color:#667085;white-space:nowrap}
.mcs-k svg{width:14px;height:14px;flex:none}
.mcs-bt{display:inline-flex;flex-direction:column;align-items:flex-end;min-width:0;font-size:15px;font-weight:600;color:#131722;text-align:right}
.mcs-pager-card.mcs-next .mcs-bt{align-items:flex-start;text-align:left}
.mcs-bd{font-size:12px;font-weight:500;color:#667085}
.mcs-pager.mcs-stack{grid-template-columns:minmax(0,1fr);gap:10px}
.mcs-pager.mcs-stack .mcs-pager-card.mcs-next{grid-column:auto}
.mcs-pager.mcs-stack .mcs-pager-card{min-height:68px;padding:14px 16px}
@media (max-width:700px){
  .mcs-pager{grid-template-columns:minmax(0,1fr);gap:10px}
  .mcs-pager-card.mcs-next{grid-column:auto}
  .mcs-pager-card{min-height:68px;padding:14px 16px}
}
`;

// Tokens match the report component styles (ink, line, hair, sunk, link) so the shell
// reads as part of the page; everything is scoped to .host-client-shell / .mcs-*.
export const CLIENT_SHELL_CSS = `
.mcs-off{display:none!important}
.host-client-shell{--mcs-ink:#131722;--mcs-ink2:#434a59;--mcs-ink3:#667085;--mcs-line:#e3e6eb;--mcs-hair:#eef0f3;--mcs-sunk:#f4f5f8;
  font-family:inherit;font-size:13px;line-height:1.45;color:var(--mcs-ink);box-sizing:border-box;min-width:0}
.host-client-shell *{box-sizing:border-box}
.host-client-shell.mcs-slot{position:sticky;top:104px;align-self:start;max-height:calc(100vh - 120px);overflow:auto;padding:0 0 20px}
/* Side column: from its sticky top to 24px above the window's bottom (the gap above the host menu),
   the client's reports at its bottom, level with the pager cards. svh is the screen with the browser
   toolbar showing (vh the fallback). It overrides a page's own inline height (the weekly's alignNav);
   the script sets --mcs-slot-top from whatever top the page sticks it at. */
.host-client-shell.mcs-slot:not(.mcs-stacked){display:flex;flex-direction:column;padding-bottom:0;
  height:calc(100vh - var(--mcs-slot-top, 104px) - 24px)!important;height:calc(100svh - var(--mcs-slot-top, 104px) - 24px)!important;
  max-height:calc(100svh - var(--mcs-slot-top, 104px) - 24px)!important}
.host-client-shell.mcs-slot:not(.mcs-stacked) > .mcs-body{flex:1 0 auto;display:flex;flex-direction:column}
.host-client-shell.mcs-slot:not(.mcs-stacked) .mcs-toc{margin-bottom:22px}
.host-client-shell.mcs-slot:not(.mcs-stacked) .mcs-archive{margin-top:auto}
.mcs-toggle{display:none;width:100%;align-items:center;justify-content:space-between;gap:8px;border:0;background:none;padding:2px 0;
  font:inherit;font-weight:600;color:var(--mcs-ink);cursor:pointer;text-align:left}
.mcs-toggle::after{content:'+';color:var(--mcs-ink3);font-size:15px;line-height:1}
.host-client-shell.mcs-open .mcs-toggle::after{content:'\\2013'}
.mcs-head{display:flex;flex-direction:column;gap:2px;margin:0 0 14px}
.mcs-client{font-weight:600;font-size:14px;color:var(--mcs-ink)}
.mcs-client:empty{display:none}
.mcs-report{font-size:12px;color:var(--mcs-ink3)}
.mcs-toc,.mcs-reports{list-style:none;margin:0;padding:0}
.mcs-toc a{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-left:2px solid var(--mcs-hair);
  border-radius:0 6px 6px 0;color:var(--mcs-ink2);text-decoration:none;font-weight:500}
.mcs-toc a:hover{background:var(--mcs-sunk);color:var(--mcs-ink)}
.mcs-toc a[aria-current="true"]{background:var(--mcs-sunk);border-left-color:var(--mcs-ink);color:var(--mcs-ink);font-weight:600}
.mcs-t{min-width:0}
.mcs-ct{flex:none;font-size:11.5px;font-weight:500;color:var(--mcs-ink3);font-variant-numeric:tabular-nums}
.mcs-archive{margin:22px 0 0;padding:14px 0 0;border-top:1px solid var(--mcs-hair)}
.mcs-h{margin:0 0 6px;padding:0 10px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--mcs-ink3)}
.mcs-reports a{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:5px 10px;border-radius:6px;color:var(--mcs-ink2);text-decoration:none}
.mcs-reports a:hover{background:var(--mcs-sunk);color:var(--mcs-ink)}
.mcs-reports a[aria-current="page"]{background:var(--mcs-sunk);color:var(--mcs-ink);font-weight:600}
.mcs-rt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcs-rd{flex:none;font-size:11.5px;font-weight:500;color:var(--mcs-ink3);font-variant-numeric:tabular-nums}
.host-client-shell.mcs-inline{margin:0 0 18px;padding:10px 12px;border:1px solid var(--mcs-line);border-radius:10px;background:#fff}
.host-client-shell.mcs-inline .mcs-toggle{display:flex}
.host-client-shell.mcs-inline:not(.mcs-open) .mcs-body{display:none}
.host-client-shell.mcs-inline.mcs-open .mcs-body{margin-top:10px}
/* The column the sections sit in (the script finds it): at least a screen tall, so the
   pager cards after the open section sit at the bottom of the screen, or below a long section. */
html.mcs-ready .mcs-col{display:flex;flex-direction:column;
  min-height:calc(100vh - var(--mcs-col-offset,0px));min-height:calc(100svh - var(--mcs-col-offset,0px))}
.mcs-col > .mcs-pager{margin-top:auto;margin-bottom:0}
.mcs-stage > .mcs-gen > h2:first-child{margin-top:0}
${PAGER_CARDS_CSS}
/* Tabs: on small screens the page puts the sidebar slot above its content (the script measures this).
   The sidebar then leaves the slot and becomes a row of section tabs: on the right of the open section's
   heading row (.bar, which wraps them under the heading on phones), or right-aligned above a section
   without one. The client's other reports stay one tap away in the pager cards.
   !important: the tabs keep the sidebar's id, so what a page gave its #toc as a sidebar (a sticky top, a
   height, a width, a scroll box, padding; in its stylesheet or inline, e.g. alignNav) must not shape the row. */
.host-client-shell.mcs-tabs{position:static!important;top:auto!important;width:auto!important;height:auto!important;max-height:none!important;
  overflow:visible!important;flex:0 1 auto;max-width:100%;margin:0 0 0 auto!important;padding:0!important;font-size:13px}
.host-client-shell.mcs-tabs:not(.mcs-in-bar){display:flex;justify-content:flex-end;margin:0 0 14px!important}
.mcs-tabs .mcs-head,.mcs-tabs .mcs-archive{display:none}
.mcs-tabs .mcs-toc{display:flex;align-items:center;gap:2px;max-width:100%;min-height:34px;padding:2px;border:1px solid var(--mcs-sunk);border-radius:8px;
  background:var(--mcs-sunk);overflow-x:auto;scrollbar-width:none}
.mcs-tabs .mcs-toc::-webkit-scrollbar{display:none}
.mcs-tabs .mcs-toc li{flex:none}
.mcs-tabs .mcs-toc a{height:28px;padding:0 10px;border-left:0;border-radius:6px;color:var(--mcs-ink3);white-space:nowrap}
.mcs-tabs .mcs-toc a:hover{background:none;color:var(--mcs-ink)}
.mcs-tabs .mcs-toc a[aria-current="true"]{background:#fff;color:var(--mcs-ink);font-weight:600;box-shadow:0 1px 2px rgba(19,23,34,.14)}
.mcs-tabs .mcs-toc a:focus-visible{outline:2px solid #1d5fd6;outline-offset:-2px}
.mcs-stage > .mcs-gen > .host-client-shell + h2{margin-top:0}
@media (max-width:560px){.mcs-tabs .mcs-toc a{padding:0 8px}}
/* Stacked: a sidebar folded into a collapsed box. The component library's own menu uses it on small screens. */
/* !important: pages that size their old #toc inline (e.g. alignNav's height/top) must not stretch the box */
.host-client-shell.mcs-slot.mcs-stacked{position:static!important;top:auto!important;height:auto!important;max-height:none!important;overflow:visible;
  margin:0 0 18px;padding:10px 12px;border:1px solid var(--mcs-line);border-radius:10px;background:#fff}
.host-client-shell.mcs-slot.mcs-stacked .mcs-toggle{display:flex}
.host-client-shell.mcs-slot.mcs-stacked:not(.mcs-open) .mcs-body{display:none}
.host-client-shell.mcs-slot.mcs-stacked.mcs-open .mcs-body{margin-top:10px}
@media print{.host-client-shell,.mcs-pager{display:none!important}.mcs-off{display:block!important}html.mcs-ready .mcs-col{display:block;min-height:0}}
`;

function escapeAttribute(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Add the shell's style and deferred script once. Idempotent. Uploaded fragments
 * (a page that starts at <title>) carry no viewport meta, so phones would lay
 * them out at desktop width; client reports get one when they lack it.
 */
export function injectClientShell(input, { clientSlug, slug, title = '', reportDate = '', createdAt = '', url = '' }) {
  let html = ensureDocumentShell(input);
  if (!VIEWPORT_META_PATTERN.test(html)) {
    html = injectAfterOpeningTag(html, 'head', '<meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  if (!SHELL_STYLE_MARKER.test(html)) {
    html = injectAfterOpeningTag(html, 'head', `<style data-host-client-shell-style>${CLIENT_SHELL_CSS}</style>`);
  }
  if (!SHELL_SCRIPT_MARKER.test(html)) {
    html = injectBeforeClosingTag(
      html,
      'body',
      `<script src="/html/client-shell.js?v=1" defer data-host-client-shell data-client="${escapeAttribute(clientSlug)}" `
        + `data-slug="${escapeAttribute(slug)}" data-archive="${escapeAttribute(clientArchivePath(clientSlug))}" `
        // The open report's own entry, for a viewer whose archive cannot list it (see the browser script).
        + `data-title="${escapeAttribute(title)}" data-date="${escapeAttribute(reportDate)}" data-url="${escapeAttribute(url)}" `
        // Ties on one date go by upload time, as in the archive.
        + `data-created="${escapeAttribute(createdAt)}"></script>`,
    );
  }
  return html;
}
