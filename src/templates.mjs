function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const STYLES = `
:root{color-scheme:light;--ink:#18201c;--muted:#65716b;--line:#dce3df;--paper:#fff;--wash:#f3f7f4;--accent:#136f52;--accent-dark:#0d543e;--danger:#b42318;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 12% 8%,#dff3e9 0,transparent 31rem),var(--wash);color:var(--ink)}button,input{font:inherit}button,a{transition:background-color .15s ease,border-color .15s ease,transform .15s ease}.topbar{display:flex;align-items:center;justify-content:space-between;width:min(960px,calc(100% - 36px));margin:0 auto;padding:24px 0}.brand{display:flex;align-items:center;gap:10px;font-weight:760;letter-spacing:-.02em}.mark{display:grid;place-items:center;width:31px;height:31px;border-radius:9px;background:var(--ink);color:#fff;font-size:13px;letter-spacing:0}.shell{display:grid;place-items:center;min-height:calc(100vh - 80px);padding:24px 18px 64px}.panel{width:min(100%,520px);background:rgba(255,255,255,.94);border:1px solid rgba(198,209,203,.85);border-radius:20px;padding:34px;box-shadow:0 24px 70px rgba(31,49,40,.11)}h1{margin:0 0 10px;font-size:clamp(1.8rem,5vw,2.35rem);letter-spacing:-.045em;line-height:1.05}.intro{margin:0 0 28px;color:var(--muted);line-height:1.55}.field{display:grid;gap:8px;margin:18px 0}label{font-size:.9rem;font-weight:700}input[type=text],input[type=password]{width:100%;min-height:46px;border:1px solid #cbd5d0;border-radius:11px;background:#fff;padding:10px 13px;color:var(--ink);outline:none}input:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(19,111,82,.13)}button,.button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;border-radius:11px;border:1px solid transparent;padding:10px 16px;text-decoration:none;font-weight:740;cursor:pointer}.primary{width:100%;background:var(--accent);color:#fff}.primary:hover{background:var(--accent-dark)}.secondary{background:#fff;border-color:var(--line);color:var(--ink)}button:disabled{cursor:wait;opacity:.65}.error{min-height:1.4em;margin:14px 0 0;color:var(--danger);font-size:.9rem}.drop{display:grid;place-items:center;gap:8px;min-height:150px;border:1.5px dashed #aebdb5;border-radius:14px;background:#f8faf9;padding:22px;text-align:center;cursor:pointer}.drop.dragging{border-color:var(--accent);background:#edf8f2}.drop strong{font-size:.98rem}.drop small{color:var(--muted)}.drop input{position:absolute;width:1px;height:1px;opacity:0}.row{display:flex;align-items:center;justify-content:space-between;gap:14px}.toggle{display:flex;align-items:center;gap:10px;margin:20px 0}.toggle input{width:18px;height:18px;accent-color:var(--accent)}.password-wrap[hidden],.result[hidden],.progress[hidden]{display:none}.hint{color:var(--muted);font-size:.84rem}.preview{margin-top:7px;color:var(--muted);font-size:.83rem;overflow-wrap:anywhere}.actions{display:flex;gap:10px;margin-top:18px}.actions>*{flex:1}.progress{height:6px;margin-top:14px;border-radius:99px;background:#e4ebe7;overflow:hidden}.progress>span{display:block;width:8%;height:100%;background:var(--accent);transition:width .2s ease}.result-box{border:1px solid var(--line);border-radius:13px;background:#f8faf9;padding:14px;overflow-wrap:anywhere}.result-box a{color:var(--accent-dark)}.logout{padding:7px 11px;min-height:34px;background:transparent;border-color:var(--line);color:var(--muted);font-size:.83rem}@media(max-width:520px){.panel{padding:26px 22px;border-radius:16px}.topbar{padding-top:18px}.actions{flex-direction:column}}
`;

function shell({ title, body, script = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>${STYLES}</style>
</head>
<body>
  <header class="topbar"><div class="brand"><span class="mark">H</span><span>HTML Host</span></div></header>
  ${body}
  ${script ? `<script>${script}</script>` : ''}
</body>
</html>`;
}

export function loginPage() {
  return shell({
    title: 'Sign in · HTML Host',
    body: `<div class="shell"><main class="panel">
      <h1>Publish a page</h1>
      <p class="intro">Sign in with the administrator password for this host.</p>
      <form id="login-form">
        <div class="field"><label for="password">Administrator password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div>
        <button class="primary" type="submit">Continue</button>
        <p class="error" id="error" role="alert" aria-live="polite"></p>
      </form>
    </main></div>`,
    script: `
const form=document.getElementById('login-form'),button=form.querySelector('button'),error=document.getElementById('error');
form.addEventListener('submit',async event=>{event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';try{const response=await fetch('/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});const result=await response.json();if(!response.ok)throw new Error(result.message||'Unable to sign in.');location.reload()}catch(problem){error.textContent=problem.message;form.password.select();button.disabled=false;button.textContent='Continue'}});`,
  });
}

export function uploadPage({ csrfToken, maxBytes, contentOrigin }) {
  const maxMiB = Math.floor(maxBytes / 1024 / 1024);
  return shell({
    title: 'Upload · HTML Host',
    body: `<div class="shell"><main class="panel">
      <div class="row"><div><h1 id="heading">Upload HTML</h1></div><button class="logout" id="logout" type="button">Sign out</button></div>
      <p class="intro" id="intro">Publish one trusted, self-contained HTML file.</p>
      <form id="upload-form">
        <label class="drop" id="drop" for="page-file"><strong id="file-title">Choose a .html file</strong><small id="file-meta">or drop it here · up to ${maxMiB} MiB</small><input id="page-file" name="file" type="file" accept=".html,text/html,application/xhtml+xml" required></label>
        <div class="field"><label for="slug">Slug</label><input id="slug" name="slug" type="text" minlength="3" maxlength="80" pattern="[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])" placeholder="launch-notes" required><div class="preview">${escapeHtml(contentOrigin)}/<span id="slug-preview">your-slug</span>/</div></div>
        <label class="toggle"><input id="protected" type="checkbox"><span>Password-protect this page</span></label>
        <div class="field password-wrap" id="password-wrap" hidden><label for="viewer-password">Viewer password</label><input id="viewer-password" type="password" minlength="8" autocomplete="new-password"><span class="hint">At least 8 characters.</span></div>
        <button class="primary" id="submit" type="submit">Publish page</button>
        <div class="progress" id="progress" hidden><span></span></div>
        <p class="error" id="error" role="alert" aria-live="polite"></p>
      </form>
      <section class="result" id="result" hidden>
        <h1>Page published</h1><p class="intro">The link is ready to share.</p>
        <div class="result-box"><a id="page-link" target="_blank" rel="noopener noreferrer"></a></div>
        <div class="actions"><button class="secondary" id="copy" type="button">Copy link</button><a class="button primary" id="open" target="_blank" rel="noopener noreferrer">Open page</a></div>
      </section>
    </main></div>`,
    script: `
const csrf=${JSON.stringify(csrfToken)},maxBytes=${maxBytes},form=document.getElementById('upload-form'),fileInput=document.getElementById('page-file'),drop=document.getElementById('drop'),fileTitle=document.getElementById('file-title'),fileMeta=document.getElementById('file-meta'),slug=document.getElementById('slug'),preview=document.getElementById('slug-preview'),toggle=document.getElementById('protected'),passwordWrap=document.getElementById('password-wrap'),password=document.getElementById('viewer-password'),submit=document.getElementById('submit'),error=document.getElementById('error'),progress=document.getElementById('progress'),bar=progress.firstElementChild;
function chooseFile(file){if(!file)return;if(file.size>maxBytes){error.textContent='That file is too large.';fileInput.value='';return}fileTitle.textContent=file.name;fileMeta.textContent=(file.size/1024).toFixed(1)+' KiB';error.textContent=''}
fileInput.addEventListener('change',()=>chooseFile(fileInput.files[0]));
for(const name of ['dragenter','dragover'])drop.addEventListener(name,event=>{event.preventDefault();drop.classList.add('dragging')});
for(const name of ['dragleave','drop'])drop.addEventListener(name,event=>{event.preventDefault();drop.classList.remove('dragging')});
drop.addEventListener('drop',event=>{if(event.dataTransfer.files.length){fileInput.files=event.dataTransfer.files;chooseFile(fileInput.files[0])}});
slug.addEventListener('input',()=>{slug.value=slug.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+/,'').replace(/-{2,}/g,'-');preview.textContent=slug.value||'your-slug'});
slug.addEventListener('blur',()=>{slug.value=slug.value.replace(/-+$/,'');preview.textContent=slug.value||'your-slug'});
toggle.addEventListener('change',()=>{passwordWrap.hidden=!toggle.checked;password.required=toggle.checked;if(!toggle.checked)password.value=''});
form.addEventListener('submit',event=>{event.preventDefault();error.textContent='';submit.disabled=true;submit.textContent='Publishing…';progress.hidden=false;bar.style.width='8%';const data=new FormData();data.append('slug',slug.value);if(toggle.checked)data.append('password',password.value);data.append('file',fileInput.files[0]);const request=new XMLHttpRequest();request.open('POST','/pages');request.setRequestHeader('X-CSRF-Token',csrf);request.upload.onprogress=e=>{if(e.lengthComputable)bar.style.width=Math.max(8,Math.round(e.loaded/e.total*100))+'%'};request.onload=()=>{let result={};try{result=JSON.parse(request.responseText)}catch{}if(request.status>=200&&request.status<300){bar.style.width='100%';form.hidden=true;document.getElementById('heading').hidden=true;document.getElementById('intro').hidden=true;document.getElementById('logout').hidden=true;document.getElementById('result').hidden=false;const link=document.getElementById('page-link');link.href=result.url;link.textContent=result.url;document.getElementById('open').href=result.url;document.getElementById('copy').dataset.url=result.url}else{error.textContent=result.message||'The page could not be published.';submit.disabled=false;submit.textContent='Publish page';progress.hidden=true}};request.onerror=()=>{error.textContent='The upload failed. Try again.';submit.disabled=false;submit.textContent='Publish page';progress.hidden=true};request.send(data)});
document.getElementById('copy').addEventListener('click',async event=>{await navigator.clipboard.writeText(event.currentTarget.dataset.url);event.currentTarget.textContent='Copied';setTimeout(()=>event.currentTarget.textContent='Copy link',1200)});
document.getElementById('logout').addEventListener('click',async()=>{await fetch('/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});location.reload()});`,
  });
}

export function passwordPage({ slug }) {
  return shell({
    title: 'Protected page · HTML Host',
    body: `<div class="shell"><main class="panel">
      <h1>Protected page</h1><p class="intro">Enter the viewer password to continue.</p>
      <form id="unlock-form"><div class="field"><label for="password">Viewer password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div><button class="primary" type="submit">Open page</button><p class="error" id="error" role="alert" aria-live="polite"></p></form>
    </main></div>`,
    script: `
const form=document.getElementById('unlock-form'),button=form.querySelector('button'),error=document.getElementById('error'),endpoint=${JSON.stringify(`/${slug}/unlock`)};
form.addEventListener('submit',async event=>{event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});const result=await response.json();if(!response.ok)throw new Error(result.message||'Unable to open this page.');location.reload()}catch(problem){error.textContent=problem.message;form.password.select();button.disabled=false;button.textContent='Open page'}});`,
  });
}
