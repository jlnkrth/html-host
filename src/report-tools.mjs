import { BRAND_MARK, BRAND_NAME } from './brand.mjs';

const TOOLBAR_MARKER_PATTERN = /(?:\sdata-host-report-toolbar(?:\s|=|>)|id=["']report-actions["']|class=["'][^"']*\breport-actions\b)/i;
const TOOLBAR_STYLE_MARKER_PATTERN = /\sdata-host-report-tools-style(?:\s|=|>)/i;
const TOOLBAR_SCRIPT_MARKER_PATTERN = /\sdata-host-report-tools-script(?:\s|=|>)/i;

const COPY_ICON_16 = `<svg fill="none" height="12" stroke="currentColor" stroke-width="1.5" viewBox="0 0 16 16" width="12" aria-hidden="true"><rect height="9" rx="1.5" width="9" x="5" y="5"></rect><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"></path></svg>`;
const COPY_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><rect height="13" rx="2" width="13" x="8" y="8"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path></svg>`;
const DOWNLOAD_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"></path><path d="M5 21h14"></path></svg>`;
const PRINT_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v7H6z"></path></svg>`;
const CHEVRON_ICON = `<svg aria-hidden="true" fill="none" height="14" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" viewBox="0 0 24 24" width="14"><path d="m6 9 6 6 6-6"></path></svg>`;

export const REPORT_TOOLS_SCRIPT = `(()=>{
  // The host wordmark is the one piece of chrome painted straight on the
  // uploaded page, so pick its color from what is actually behind it: stack
  // every background-color under the label, bottom up, on a 1px canvas (which
  // also resolves alpha and any color syntax the browser understands).
  const header=document.querySelector('[data-host-header]');
  const label=header&&header.querySelector('.host-brand span');
  if(!label)return;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)return;
  let queued=0;

  function update(){
    queued=0;
    const box=label.getBoundingClientRect();
    const root=document.documentElement;
    const under=document.elementsFromPoint(box.left+box.width/2,box.top+box.height/2)
      .filter(el=>!header.contains(el)&&el!==root&&el!==document.body)
      .reverse();
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,1,1);
    for(const el of [root,document.body,...under]){
      ctx.fillStyle='rgba(0,0,0,0)';
      ctx.fillStyle=getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
    }
    const [r,g,b]=ctx.getImageData(0,0,1,1).data;
    header.toggleAttribute('data-host-on-dark',r*.299+g*.587+b*.114<128);
  }

  function queue(){
    if(!queued)queued=requestAnimationFrame(update);
  }

  update();
  addEventListener('load',queue);
  addEventListener('resize',queue);
  addEventListener('scroll',queue,{passive:true,capture:true});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',queue);
  const themes=new MutationObserver(queue);
  for(const el of [document.documentElement,document.body]){
    themes.observe(el,{attributes:true,attributeFilter:['class','style','data-theme']});
  }
})();
(()=>{
  const actions=document.querySelector('[data-host-report-toolbar]');
  if(!actions)return;
  const toggle=actions.querySelector('[data-host-menu-toggle]');
  const menu=actions.querySelector('[data-host-menu]');
  const main=actions.querySelector('.host-report-copy-main');
  if(!toggle||!menu||!main)return;
  let closeTimer=0;

  function setOpen(open){
    clearTimeout(closeTimer);
    closeTimer=0;
    actions.classList.toggle('open',open);
    if(open)menu.removeAttribute('hidden');
    else menu.setAttribute('hidden','');
    toggle.setAttribute('aria-expanded',String(open));
  }

  function scheduleClose(){
    clearTimeout(closeTimer);
    closeTimer=setTimeout(()=>setOpen(false),180);
  }

  function cancelClose(){
    clearTimeout(closeTimer);
    closeTimer=0;
  }

  function flash(button){
    if(!button)return;
    button.classList.add('copied');
    const label=button.querySelector('[data-host-label]');
    const previous=label?label.textContent:'';
    if(label)label.textContent='Copied';
    setTimeout(()=>{
      button.classList.remove('copied');
      if(label)label.textContent=previous||'Copy link';
    },1200);
  }

  async function copyLink(button){
    try{
      await navigator.clipboard.writeText(window.location.href);
      flash(button||main);
    }catch{
      const input=document.createElement('textarea');
      input.value=window.location.href;
      input.setAttribute('readonly','');
      input.style.position='fixed';
      input.style.opacity='0';
      document.body.append(input);
      input.select();
      document.execCommand('copy');
      input.remove();
      flash(button||main);
    }
  }

  function downloadPage(){
    const clone=document.documentElement.cloneNode(true);
    for(const node of clone.querySelectorAll('[data-host-report-toolbar],[data-host-report-tools-style],[data-host-report-tools-script],[data-host-header],[data-host-header-style]')){
      node.remove();
    }
    const open=clone.querySelector('.host-report-actions.open');
    if(open)open.classList.remove('open');
    const source='<!DOCTYPE html>\\n'+clone.outerHTML;
    const blob=new Blob([source],{type:'text/html;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const title=(document.title||'report').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'report';
    link.href=url;
    link.download=title+'.html';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),0);
  }

  toggle.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    setOpen(actions.classList.contains('open')?false:true);
  });

  main.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    copyLink(main);
  });

  menu.addEventListener('click',event=>{
    const item=event.target.closest('[role="menuitem"]');
    if(!item||!menu.contains(item))return;
    event.preventDefault();
    event.stopPropagation();
    const action=item.getAttribute('data-host-action');
    if(action==='copy-link')copyLink(item);
    if(action==='download-html')downloadPage();
    if(action==='print')window.print();
    setOpen(false);
  });

  actions.addEventListener('pointerenter',cancelClose);
  actions.addEventListener('pointerleave',event=>{
    if(event.pointerType==='touch')return;
    if(!actions.classList.contains('open'))return;
    if(event.relatedTarget&&actions.contains(event.relatedTarget))return;
    scheduleClose();
  });

  document.addEventListener('pointerdown',event=>{
    if(!actions.classList.contains('open'))return;
    if(actions.contains(event.target))return;
    setOpen(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&actions.classList.contains('open')){
      setOpen(false);
      toggle.focus();
    }
  });
})();`;

const TOOLBAR_CSS = `
.host-report-actions{
  position:fixed;inset-block-start:16px;inset-inline-end:16px;z-index:2147483647;
  display:block;width:max-content;max-width:calc(100vw - 32px);
  font:13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;
  color:#202020;
}
.host-report-split{
  display:inline-flex;margin-inline-start:auto;
  box-shadow:0 12px 34px rgba(0,0,0,.12),0 2px 8px rgba(0,0,0,.05);
}
.host-report-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:8px;
  height:32px;margin:0;padding:0 14px;border:0;background:#202020;color:#fff;
  font:inherit;font-weight:500;white-space:nowrap;cursor:pointer;user-select:none;
  transition:background-color 120ms ease,color 120ms ease,transform 120ms ease;
  -webkit-appearance:none;appearance:none;
}
.host-report-btn:hover{background:#343434}
.host-report-btn:active{transform:scale(.98)}
.host-report-btn:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.host-report-btn.copied{background:rgba(82,184,150,.14);color:#1f7258}
/* Icon sizes are pinned here, not left to the width/height attributes: an
   uploaded page's own "svg{width:100%}" would otherwise stretch them. */
.host-report-btn svg{flex:none;width:12px;height:12px}
.host-report-copy-main{border-radius:8px 0 0 8px}
.host-report-menu-toggle{
  width:32px;min-width:32px;padding:0;border-radius:0 8px 8px 0;
  border-left:1px solid rgba(255,255,255,.24);
}
.host-report-menu-toggle svg{display:block;width:14px;height:14px;transition:transform 160ms cubic-bezier(.2,0,0,1)}
.host-report-actions.open .host-report-menu-toggle svg{transform:rotate(180deg)}
.host-report-menu{
  position:absolute;top:calc(100% + 8px);right:0;z-index:1;
  display:none!important;flex-direction:column;gap:2px;
  width:420px;max-width:calc(100vw - 32px);min-width:min(420px,calc(100vw - 32px));padding:8px;
  border:1px solid rgba(0,0,0,.12);border-radius:12px;background:#fff;
  color:#202020;
  box-shadow:0 16px 40px rgba(0,0,0,.18),0 2px 8px rgba(0,0,0,.08);
  pointer-events:auto;
}
.host-report-actions.open>.host-report-menu{display:flex!important}
.host-report-menu::before{
  content:"";position:absolute;left:0;right:0;top:-8px;height:8px;
}
.host-report-menu-item{
  width:100%;display:grid;grid-template-columns:24px minmax(0,1fr);gap:12px;
  align-items:start;padding:12px 14px;border:0;border-radius:8px;
  background:transparent;color:#202020;font:inherit;text-align:left;cursor:pointer;
  transition:background-color 120ms ease;
  -webkit-appearance:none;appearance:none;pointer-events:auto;
}
.host-report-menu-item:hover,
.host-report-menu-item:focus-visible{
  background:#ebebe6!important;outline:none;
}
.host-report-menu-item:active{background:#e0e0da!important}
.host-report-menu-item>svg{width:20px;height:20px;margin-top:2px;flex:none;pointer-events:none}
.host-report-menu-item span{pointer-events:none}
.host-report-menu-title{display:block;font-size:14px;line-height:20px;font-weight:500;color:#202020;white-space:nowrap}
.host-report-menu-description{display:block;margin-top:1px;font-size:12px;line-height:18px;color:#717171}
/* In-header variant: same chip language as Health / Admin / Component library */
.host-nav .host-report-actions{
  position:relative;inset:auto;z-index:auto;
  width:auto;max-width:none;margin:0;
}
.host-nav .host-report-split{
  margin:0;height:44px;
  border:1px solid rgba(0,0,0,.11);border-radius:8px;background:#fff;
  box-shadow:0 1px 2px rgba(0,0,0,.035);overflow:hidden;
}
.host-nav .host-report-btn{
  height:44px;padding:0 16px;border:0;border-radius:0;
  background:transparent;color:#202020;
  font-size:13px;font-weight:570;letter-spacing:.012em;gap:8px;
}
.host-nav .host-report-btn:hover{background:#f5f5f2}
.host-nav .host-report-btn:active{transform:none}
.host-nav .host-report-btn.copied{background:rgba(82,184,150,.14);color:#1f7258}
.host-nav .host-report-copy-main{border-radius:0}
.host-nav .host-report-menu-toggle{
  width:40px;min-width:40px;padding:0;
  border-left:1px solid rgba(0,0,0,.11);border-radius:0;
}
.host-nav .host-report-menu{
  top:calc(100% + 8px);right:0;z-index:2147483647;
  width:min(420px,calc(100vw - 48px));
}
@media(max-width:600px){
  .host-report-actions{inset-block-start:10px;inset-inline-end:10px;max-width:calc(100vw - 20px)}
  .host-report-copy-main [data-host-label]{display:none}
  .host-report-copy-main{width:40px;padding:0}
  .host-report-menu{width:min(360px,calc(100vw - 20px));min-width:0}
  .host-nav .host-report-actions{max-width:none}
  .host-nav .host-report-copy-main{width:44px;padding:0}
  .host-nav .host-report-menu{width:min(360px,calc(100vw - 48px))}
}
@media print{.host-report-actions{display:none!important}}
`;

const DEFAULT_TOOLBAR = `<div class="host-report-actions" id="host-report-actions" data-host-report-toolbar data-host-default-toolbar>
  <div class="host-report-split">
    <button class="host-report-btn host-report-copy-main" type="button" data-host-action="copy-link">
      ${COPY_ICON_16}<span data-host-label>Copy link</span>
    </button>
    <button class="host-report-btn host-report-menu-toggle" type="button" data-host-menu-toggle aria-controls="host-report-menu" aria-expanded="false" aria-haspopup="menu" aria-label="Open report actions" title="More report actions">
      ${CHEVRON_ICON}
    </button>
  </div>
  <div class="host-report-menu" id="host-report-menu" data-host-menu role="menu" aria-label="Report actions" hidden>
    <button class="host-report-menu-item" type="button" role="menuitem" data-host-action="copy-link">
      ${COPY_ICON_20}
      <span><span class="host-report-menu-title">Copy link</span><span class="host-report-menu-description">Copy this page's hosted URL</span></span>
    </button>
    <button class="host-report-menu-item" type="button" role="menuitem" data-host-action="download-html">
      ${DOWNLOAD_ICON_20}
      <span><span class="host-report-menu-title">Download HTML</span><span class="host-report-menu-description">Save the self-contained interactive report</span></span>
    </button>
    <button class="host-report-menu-item" type="button" role="menuitem" data-host-action="print">
      ${PRINT_ICON_20}
      <span><span class="host-report-menu-title">Print or save PDF</span><span class="host-report-menu-description">Open the browser print dialog</span></span>
    </button>
  </div>
</div>`;

export function injectAfterOpeningTag(html, tagName, addition) {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, 'i');
  if (!pattern.test(html)) return `${addition}${html}`;
  return html.replace(pattern, (openingTag) => `${openingTag}${addition}`);
}

export function injectBeforeClosingTag(html, tagName, addition) {
  const pattern = new RegExp(`</${tagName}\\s*>`, 'i');
  if (!pattern.test(html)) return `${html}${addition}`;
  return html.replace(pattern, `${addition}</${tagName}>`);
}

export function ensureDocumentShell(input) {
  let html = String(input);
  if (/<html\b/i.test(html)) return html;
  html = html.replace(/^\s*<!doctype\s+html>\s*/i, '');
  return `<!doctype html><html><head></head><body>${html}</body></html>`;
}

/**
 * Inject report action CSS/JS. Markup is optional: reports put the toolbar
 * inside the host nav via injectHostHeader; guides keep the floating
 * default toolbar (`includeMarkup: true`).
 */
function replaceOrInjectToolbarStyle(html) {
  const styleTag = `<style data-host-report-tools-style>${TOOLBAR_CSS}</style>`;
  // Uploaded HTML often already carries a stale copy of this style (saved from a
  // previously served page). Always refresh to the current TOOLBAR_CSS.
  if (TOOLBAR_STYLE_MARKER_PATTERN.test(html)) {
    return html.replace(
      /<style\b[^>]*\bdata-host-report-tools-style\b[^>]*>[\s\S]*?<\/style>/i,
      styleTag,
    );
  }
  return injectAfterOpeningTag(html, 'head', styleTag);
}

export function injectReportToolbar(input, { includeMarkup = true } = {}) {
  let html = ensureDocumentShell(input);
  const hasToolbar = TOOLBAR_MARKER_PATTERN.test(html);
  html = replaceOrInjectToolbarStyle(html);
  if (includeMarkup && !hasToolbar) {
    html = injectAfterOpeningTag(html, 'body', DEFAULT_TOOLBAR);
  }
  if (!TOOLBAR_SCRIPT_MARKER_PATTERN.test(html) && !/\sdata-report-menu(?:\s|=|>)/i.test(html)) {
    html = injectBeforeClosingTag(
      html,
      'body',
      '<script src="/html/report-tools.js?v=6" defer data-host-report-tools-script></script>',
    );
  }
  return html;
}

// ---------------------------------------------------------------------------
// Host header — the app shell (logo + top-nav) on served report pages.
//
// Injected for kind=report only: guides are designed against the docs layout,
// which owns its top space, and changing 180+ existing guides in one deploy is
// not this feature's call. The chrome is the /upload shell verbatim
// (templates.mjs: fixed .brand at 24/64 with the 44px mark, fixed .top-nav at
// 24/64 holding the bordered .nav-group pill and the .nav-state chip, same
// fonts, weights, borders, dot and breakpoint), with host- class
// prefixes so uploaded pages' own .brand/.top-nav rules cannot collide, and
// every font/color declared on the fixed elements themselves so the page's
// stylesheet cannot bleed in. Because the chrome is fixed, an in-flow spacer
// (88px, 146px under 600px — /upload's .shell top padding) keeps uploaded
// content from starting underneath it. The .nav-state chip shows the
// viewer's real uploader session (the caller passes loggedIn), so it never
// lies the way a hardcoded "Logged in" would.
// Report actions (Copy link + menu) live inside .host-nav so they share
// the Health / Admin / Component library chip. Guides have no host header and
// keep the floating toolbar from injectReportToolbar({ includeMarkup: true }).

const HOST_HEADER_MARKER_PATTERN = /\sdata-host-header(?:\s|=|>)/i;
const HOST_HEADER_STYLE_MARKER_PATTERN = /\sdata-host-header-style(?:\s|=|>)/i;


// Font + smoothing exactly as /upload's body sets them, repeated on each
// fixed element because there is no body-level cascade we control here.
const HOST_FONT = `font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;font-synthesis:none;color:#202020;`;

const HOST_HEADER_CSS = `
.host-header{display:contents}
.host-spacer{height:88px}
/* The client shell sets --host-inset-left/right so the logo and Copy link line up
   with the report's sidebar and content column; other pages keep 64px (24px on phones). */
.host-brand{
  position:fixed;top:24px;left:var(--host-inset-left,64px);z-index:2147483645;
  display:flex;align-items:center;gap:11px;
  ${HOST_FONT}
  font-size:17px;font-weight:650;letter-spacing:-.02em;text-decoration:none;
}
.host-brand svg{width:44px;height:44px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.08))}
/* The report's own title, right of the logo behind a hairline: the client-title component moves in
   here (dock: true). 121px is the logo and its wordmark with the gap after them. It sits at the top
   of the page and scrolls away with it: fixed like the logo, it would lie over the report's content.
   A report that keeps its own background under the top bar while it scrolls (a pinned title row) sets
   --host-title-position:fixed, and the title stays beside the logo. */
.host-title{
  position:var(--host-title-position,absolute);top:24px;left:calc(var(--host-inset-left,64px) + 121px);z-index:2147483645;
  display:flex;align-items:center;height:44px;padding-left:16px;
  max-width:calc(100vw - var(--host-inset-left,64px) - var(--host-inset-right,64px) - 330px);
  overflow:hidden;white-space:nowrap;
}
.host-title::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:1px;background:rgba(0,0,0,.11)}
.host-title:empty{display:none}
/* Set by report-tools.js when the page behind the wordmark is dark. */
.host-header[data-host-on-dark] .host-brand{color:#fff}
.host-nav{
  position:fixed;top:24px;right:var(--host-inset-right,64px);z-index:2147483646;
  display:flex;align-items:center;gap:10px;
  ${HOST_FONT}
}
/* Keep Copy link in the chip row even when uploaded HTML ships a stale
   floating .host-report-actions stylesheet (common on re-uploaded pages). */
.host-nav .host-report-actions{
  position:relative !important;inset:auto !important;top:auto !important;right:auto !important;
  left:auto !important;bottom:auto !important;z-index:auto;
  width:auto;max-width:none;margin:0;
}
.host-nav .host-report-split{
  margin:0;height:44px;
  border:1px solid rgba(0,0,0,.11);border-radius:8px;background:#fff;
  box-shadow:0 1px 2px rgba(0,0,0,.035);overflow:hidden;
}
.host-nav .host-report-btn{
  height:44px;padding:0 16px;border:0;border-radius:0;
  background:transparent;color:#202020;
  font-size:13px;font-weight:570;letter-spacing:.012em;gap:8px;
}
.host-nav .host-report-btn:hover{background:#f5f5f2}
.host-nav .host-report-btn:active{transform:none}
.host-nav .host-report-btn.copied{background:rgba(82,184,150,.14);color:#1f7258}
.host-nav .host-report-copy-main{border-radius:0}
.host-nav .host-report-menu-toggle{
  width:40px;min-width:40px;padding:0;
  border-left:1px solid rgba(0,0,0,.11);border-radius:0;
}
.host-nav .host-report-menu{
  top:calc(100% + 8px);right:0;z-index:2147483647;
  width:min(420px,calc(100vw - 48px));
}
.host-nav-group,.host-nav-state{
  display:flex;align-items:center;height:44px;border:1px solid rgba(0,0,0,.11);
  border-radius:8px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.035);
  overflow:hidden;
}
.host-nav-group a{
  display:flex;align-items:center;height:100%;padding:0 16px;color:#202020;
  font-size:13px;font-weight:570;letter-spacing:.012em;text-decoration:none;border-left:1px solid rgba(0,0,0,.11);
}
.host-nav-group a:first-child{border-left:0}
.host-nav-group a:hover{background:#f5f5f2}
.host-nav-state{gap:8px;padding:0 14px;font-size:13px;font-weight:570;letter-spacing:.012em}
.host-status-dot{width:8px;height:8px;border-radius:50%;background:#1f7258;box-shadow:0 0 0 3px rgba(31,114,88,.12)}
.host-sign-out{display:flex;align-items:center;height:100%;margin-left:6px;padding-left:12px;border-left:1px solid rgba(0,0,0,.11);color:#717171;font-weight:500;text-decoration:none}
.host-sign-out:hover{color:#202020}
.host-status-dot.off{background:#c8c8c8;box-shadow:0 0 0 3px rgba(0,0,0,.05)}
@media(max-width:600px){
  .host-brand{left:var(--host-inset-left,24px)}
  .host-nav{top:78px;left:var(--host-inset-left,24px);right:var(--host-inset-right,24px);flex-wrap:wrap;justify-content:flex-end}
  .host-nav-group{flex:1;min-width:0}
  .host-nav-group a{flex:1;justify-content:center;padding:0 8px}
  .host-nav-state{padding:0 10px}
  .host-spacer{height:146px}
  /* Client view: only Copy link, so it stays on the logo row. */
  .host-header-client .host-nav{top:24px;left:auto;right:var(--host-inset-right,24px);flex-wrap:nowrap}
  .host-header-client .host-spacer{height:88px}
}
/* Print: the bar goes, but a title docked in it is the report's own name and logo: it heads the page. */
@media print{
  .host-brand,.host-nav,.host-spacer{display:none!important}
  .host-title{position:static;height:auto;max-width:none;padding:0;margin:0 0 12px}
  .host-title::before{display:none}
}
`;

// A report page carries the host's logo, a place for the report's own title beside it, and the
// Copy link split: nothing else, for clients and teammates alike. The app nav (Health, Admin, SOPs,
// Component library) and the session chip belong to the uploader's own pages, not to a report.
// A teammate's logo leads back to the uploader; a client's goes to `brandHref` (the client's newest
// report) or is not a link at all, so a client is never sent to the uploader login.
function hostHeaderMarkup({ loggedIn = false, brandHref = null } = {}) {
  const href = loggedIn ? '/upload' : brandHref;
  const brand = href
    ? `<a class="host-brand" href="${href}" aria-label="${BRAND_NAME}">${BRAND_MARK}<span>${BRAND_NAME}</span></a>`
    : `<span class="host-brand" aria-label="${BRAND_NAME}">${BRAND_MARK}<span>${BRAND_NAME}</span></span>`;
  // data-host-title: empty until the page's client-title component (dock: true) moves in.
  return `<header class="host-header host-header-client" data-host-header>
  ${brand}
  <div class="host-title" data-host-title></div>
  <nav class="host-nav" aria-label="Site navigation">
    ${DEFAULT_TOOLBAR}
  </nav>
  <div class="host-spacer" aria-hidden="true"></div>
</header>`;
}

export function injectHostHeader(input, { loggedIn = false, brandHref = null } = {}) {
  let html = ensureDocumentShell(input);
  if (!HOST_HEADER_STYLE_MARKER_PATTERN.test(html)) {
    html = injectAfterOpeningTag(
      html,
      'head',
      `<style data-host-header-style>${HOST_HEADER_CSS}</style>`,
    );
  }
  if (!HOST_HEADER_MARKER_PATTERN.test(html)) {
    html = injectAfterOpeningTag(html, 'body', hostHeaderMarkup({ loggedIn, brandHref }));
  }
  return html;
}
