const TOOLBAR_MARKER_PATTERN = /(?:\sdata-host-page-toolbar(?:\s|=|>)|id=["']page-actions["']|class=["'][^"']*\\bpage-actions\\b)/i;
const TOOLBAR_STYLE_MARKER_PATTERN = /\sdata-host-page-tools-style(?:\s|=|>)/i;
const TOOLBAR_SCRIPT_MARKER_PATTERN = /\sdata-host-page-tools-script(?:\s|=|>)/i;

const COPY_ICON_16 = `<svg fill="none" height="12" stroke="currentColor" stroke-width="1.5" viewBox="0 0 16 16" width="12" aria-hidden="true"><rect height="9" rx="1.5" width="9" x="5" y="5"></rect><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"></path></svg>`;
const COPY_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><rect height="13" rx="2" width="13" x="8" y="8"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path></svg>`;
const DOWNLOAD_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"></path><path d="M5 21h14"></path></svg>`;
const PRINT_ICON_20 = `<svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v7H6z"></path></svg>`;
const CHEVRON_ICON = `<svg aria-hidden="true" fill="none" height="14" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" viewBox="0 0 24 24" width="14"><path d="m6 9 6 6 6-6"></path></svg>`;

export const PAGE_TOOLS_SCRIPT = `(()=>{
  const actions=document.querySelector('[data-host-page-toolbar]');
  if(!actions)return;
  const toggle=actions.querySelector('[data-host-menu-toggle]');
  const menu=actions.querySelector('[data-host-menu]');
  const main=actions.querySelector('.host-page-copy-main');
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
    for(const node of clone.querySelectorAll('[data-host-page-toolbar],[data-host-page-tools-style],[data-host-page-tools-script]')){
      node.remove();
    }
    const open=clone.querySelector('.host-page-actions.open');
    if(open)open.classList.remove('open');
    const source='<!DOCTYPE html>\\n'+clone.outerHTML;
    const blob=new Blob([source],{type:'text/html;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const title=(document.title||'page').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'page';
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
.host-page-actions{
  position:fixed;inset-block-start:16px;inset-inline-end:16px;z-index:2147483647;
  display:block;width:max-content;max-width:calc(100vw - 32px);
  font:13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;
  color:#202020;
}
.host-page-split{
  display:inline-flex;margin-inline-start:auto;
  box-shadow:0 12px 34px rgba(0,0,0,.12),0 2px 8px rgba(0,0,0,.05);
}
.host-page-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:8px;
  height:32px;margin:0;padding:0 14px;border:0;background:#202020;color:#fff;
  font:inherit;font-weight:500;white-space:nowrap;cursor:pointer;user-select:none;
  transition:background-color 120ms ease,color 120ms ease,transform 120ms ease;
  -webkit-appearance:none;appearance:none;
}
.host-page-btn:hover{background:#343434}
.host-page-btn:active{transform:scale(.98)}
.host-page-btn:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
.host-page-btn.copied{background:rgba(82,184,150,.14);color:#1f7258}
.host-page-copy-main{border-radius:8px 0 0 8px}
.host-page-menu-toggle{
  width:32px;min-width:32px;padding:0;border-radius:0 8px 8px 0;
  border-left:1px solid rgba(255,255,255,.24);
}
.host-page-menu-toggle svg{display:block;transition:transform 160ms cubic-bezier(.2,0,0,1)}
.host-page-actions.open .host-page-menu-toggle svg{transform:rotate(180deg)}
.host-page-menu{
  position:absolute;top:calc(100% + 8px);right:0;z-index:1;
  display:none!important;flex-direction:column;gap:2px;
  width:420px;max-width:calc(100vw - 32px);min-width:min(420px,calc(100vw - 32px));padding:8px;
  border:1px solid rgba(0,0,0,.12);border-radius:12px;background:#fff;
  color:#202020;
  box-shadow:0 16px 40px rgba(0,0,0,.18),0 2px 8px rgba(0,0,0,.08);
  pointer-events:auto;
}
.host-page-actions.open>.host-page-menu{display:flex!important}
.host-page-menu::before{
  content:"";position:absolute;left:0;right:0;top:-8px;height:8px;
}
.host-page-menu-item{
  width:100%;display:grid;grid-template-columns:24px minmax(0,1fr);gap:12px;
  align-items:start;padding:12px 14px;border:0;border-radius:8px;
  background:transparent;color:#202020;font:inherit;text-align:left;cursor:pointer;
  transition:background-color 120ms ease;
  -webkit-appearance:none;appearance:none;pointer-events:auto;
}
.host-page-menu-item:hover,
.host-page-menu-item:focus-visible{
  background:#ebebe6!important;outline:none;
}
.host-page-menu-item:active{background:#e0e0da!important}
.host-page-menu-item>svg{margin-top:2px;flex:none;pointer-events:none}
.host-page-menu-item span{pointer-events:none}
.host-page-menu-title{display:block;font-size:14px;line-height:20px;font-weight:500;color:#202020;white-space:nowrap}
.host-page-menu-description{display:block;margin-top:1px;font-size:12px;line-height:18px;color:#717171}
@media(max-width:600px){
  .host-page-actions{inset-block-start:10px;inset-inline-end:10px;max-width:calc(100vw - 20px)}
  .host-page-copy-main [data-host-label]{display:none}
  .host-page-copy-main{width:40px;padding:0}
  .host-page-menu{width:min(360px,calc(100vw - 20px));min-width:0}
}
@media print{.host-page-actions{display:none!important}}
`;

const DEFAULT_TOOLBAR = `<div class="host-page-actions" id="host-page-actions" data-host-page-toolbar data-host-default-toolbar>
  <div class="host-page-split">
    <button class="host-page-btn host-page-copy-main" type="button" data-host-action="copy-link">
      ${COPY_ICON_16}<span data-host-label>Copy link</span>
    </button>
    <button class="host-page-btn host-page-menu-toggle" type="button" data-host-menu-toggle aria-controls="host-page-menu" aria-expanded="false" aria-haspopup="menu" aria-label="Open page actions" title="More page actions">
      ${CHEVRON_ICON}
    </button>
  </div>
  <div class="host-page-menu" id="host-page-menu" data-host-menu role="menu" aria-label="Page actions" hidden>
    <button class="host-page-menu-item" type="button" role="menuitem" data-host-action="copy-link">
      ${COPY_ICON_20}
      <span><span class="host-page-menu-title">Copy link</span><span class="host-page-menu-description">Copy the hosted page URL</span></span>
    </button>
    <button class="host-page-menu-item" type="button" role="menuitem" data-host-action="download-html">
      ${DOWNLOAD_ICON_20}
      <span><span class="host-page-menu-title">Download HTML</span><span class="host-page-menu-description">Save the self-contained HTML page</span></span>
    </button>
    <button class="host-page-menu-item" type="button" role="menuitem" data-host-action="print">
      ${PRINT_ICON_20}
      <span><span class="host-page-menu-title">Print or save PDF</span><span class="host-page-menu-description">Open the browser print dialog</span></span>
    </button>
  </div>
</div>`;

function injectAfterOpeningTag(html, tagName, addition) {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, 'i');
  if (!pattern.test(html)) return `${addition}${html}`;
  return html.replace(pattern, (openingTag) => `${openingTag}${addition}`);
}

function injectBeforeClosingTag(html, tagName, addition) {
  const pattern = new RegExp(`</${tagName}\\s*>`, 'i');
  if (!pattern.test(html)) return `${html}${addition}`;
  return html.replace(pattern, `${addition}</${tagName}>`);
}

function ensureDocumentShell(input) {
  let html = String(input);
  if (/<html\b/i.test(html)) return html;
  html = html.replace(/^\s*<!doctype\s+html>\s*/i, '');
  return `<!doctype html><html><head></head><body>${html}</body></html>`;
}

export function injectPageToolbar(input) {
  let html = ensureDocumentShell(input);
  const hasToolbar = TOOLBAR_MARKER_PATTERN.test(html);
  if (!TOOLBAR_STYLE_MARKER_PATTERN.test(html)) {
    html = injectAfterOpeningTag(
      html,
      'head',
      `<style data-host-page-tools-style>${TOOLBAR_CSS}</style>`,
    );
  }
  if (!hasToolbar) {
    html = injectAfterOpeningTag(html, 'body', DEFAULT_TOOLBAR);
  }
  if (!TOOLBAR_SCRIPT_MARKER_PATTERN.test(html) && !/\sdata-host-custom-tools(?:\s|=|>)/i.test(html)) {
    html = injectBeforeClosingTag(
      html,
      'body',
      '<script src="/page-tools.js?v=1" defer data-host-page-tools-script></script>',
    );
  }
  return html;
}
