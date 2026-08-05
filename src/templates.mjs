function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function formatRelativeDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const elapsedMs = date.getTime() - Date.now();
  const elapsedMinutes = Math.round(elapsedMs / 60_000);
  if (Math.abs(elapsedMinutes) < 1) return 'Just now';
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (Math.abs(elapsedMinutes) < 60) return formatter.format(elapsedMinutes, 'minute');
  const elapsedHours = Math.round(elapsedMinutes / 60);
  if (Math.abs(elapsedHours) < 24) return formatter.format(elapsedHours, 'hour');
  return formatter.format(Math.round(elapsedHours / 24), 'day');
}

const HOST_MARK = `<span class="mark" aria-hidden="true">H</span>`;

// WeTransfer-inspired transfer card with a neutral palette.
const BASE_CSS = `
:root{
  color-scheme:light;
  --bg:#f6f6f3;
  --panel:#fff;
  --text:#202020;
  --muted:#717171;
  --line:rgba(0,0,0,.11);
  --accent:#222;
  --accent-press:#343434;
  --danger:#b42342;
  --ok:#1f7258;
  --pill-disabled:#c8c8c8;
  --shadow:0 18px 50px rgba(0,0,0,.09),0 2px 8px rgba(0,0,0,.04);
  --font-size-caption:12px;
  --font-size-label:13px;
  --font-size-control:15px;
  --font-size-title:16px;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{min-height:100%;margin:0}
body{
  background:
    radial-gradient(circle at 15% 95%,rgba(246,196,220,.32),transparent 30%),
    radial-gradient(circle at 85% 85%,rgba(178,218,255,.32),transparent 30%),
    var(--bg);
  color:var(--text);
  font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;
  -moz-osx-font-smoothing:grayscale;
  font-synthesis:none;
}
button,input{font:inherit;color:inherit}
button{cursor:pointer;user-select:none}
.brand{position:fixed;top:24px;left:64px;z-index:2;display:flex;align-items:center;gap:11px;color:var(--text);font-size:17px;font-weight:650;letter-spacing:-.02em;text-decoration:none}
.brand .mark{display:grid;place-items:center;width:36px;height:36px;border-radius:9px;background:var(--text);color:#fff;font-size:14px;font-weight:700;letter-spacing:0}
.top-nav{position:fixed;top:24px;right:64px;z-index:3;display:flex;align-items:center;gap:10px}
.nav-group,.nav-state{
  display:flex;align-items:center;height:44px;border:1px solid var(--line);
  border-radius:8px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.035);
  overflow:hidden;
}
.nav-group a{
  display:flex;align-items:center;height:100%;padding:0 16px;color:var(--text);
  font-size:13px;font-weight:570;letter-spacing:.012em;text-decoration:none;border-left:1px solid var(--line);
}
.nav-group a:first-child{border-left:0}
.nav-group a:hover{background:#f5f5f2}
.nav-state{gap:8px;padding:0 14px;font-size:13px;font-weight:570;letter-spacing:.012em}
.status-dot{width:8px;height:8px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 3px rgba(31,114,88,.12)}
.shell{min-height:100vh;display:flex;align-items:center;justify-content:flex-start;padding:88px 64px 28px}
.panel{
  width:min(100%,380px);
  background:var(--panel);
  border:1px solid var(--line);
  border-radius:12px;
  box-shadow:var(--shadow);
  overflow:hidden;
}
.panel-body{padding:0}
.panel-foot{
  display:flex;align-items:center;gap:14px;
  padding:14px 18px;
  border-top:1px solid var(--line);
}
.row{
  display:flex;align-items:center;gap:14px;
  width:100%;padding:20px 22px;
  border:0;background:transparent;text-align:left;
  border-bottom:1px solid var(--line);
}
.row:last-child{border-bottom:0}
.icon-btn{
  flex:0 0 auto;display:grid;place-items:center;
  width:44px;height:44px;border:0;border-radius:50%;
  background:var(--accent);color:#fff;
  transition-property:background-color,scale;transition-duration:120ms;
}
.icon-btn:hover{background:var(--accent-press)}
.icon-btn:active{scale:.96}
.icon-btn svg{width:18px;height:18px;display:block}
.icon-btn.ghost{background:transparent;color:var(--muted);border:1px solid var(--line)}
.icon-btn.ghost:hover{background:#f7f7f7;color:var(--text)}
.row-copy{min-width:0;flex:1}
.row-copy strong{
  display:block;font-size:var(--font-size-title);font-weight:600;
  line-height:1.25;letter-spacing:-.012em;text-wrap:balance;
}
.row-copy > span{
  display:block;margin-top:4px;color:var(--muted);
  font-size:var(--font-size-label);line-height:1.4;
}
.field{
  position:relative;padding:16px 22px 14px;
  border-bottom:1px solid var(--line);
}
.field:focus-within{background:transparent}
.field label{
  display:block;margin:0 0 6px;
  color:var(--muted);font-size:var(--font-size-label);font-weight:500;line-height:1.3;
  transition:color 120ms;
}
.field:focus-within label{color:var(--accent)}
.field input{
  width:100%;height:28px;padding:0;margin:0;
  border:0;outline:none;background:transparent;
  font-size:var(--font-size-control);line-height:1.5;letter-spacing:-.005em;
}
.field input::placeholder{color:#b5b5b5}
.password-control{
  position:relative;height:44px;border-bottom:1px solid rgba(0,0,0,.24);
  background:transparent;transition-property:background-color,box-shadow;
  transition-duration:120ms;
}
.password-control:focus-within{
  background:rgba(0,0,0,.028);box-shadow:inset 0 -2px 0 var(--text);
}
.field .password-control input{
  height:44px;padding:0 12px;border:0;border-radius:0;
  background:transparent;box-shadow:none;
}
.field .password-control input{padding-right:46px}
.field .password-control input:focus{
  border:0;background:transparent;box-shadow:none;
}
.password-toggle{
  position:absolute;top:0;right:0;display:grid;place-items:center;
  width:44px;height:44px;padding:0;border:0;background:transparent;
  color:var(--muted);border-radius:6px;
  transition-property:background-color,color,scale;transition-duration:120ms;
}
.password-toggle:hover{color:var(--text);background:rgba(0,0,0,.04)}
.password-toggle:active{scale:.96}
.password-toggle svg{width:18px;height:18px}
.password-toggle .eye-off{display:none}
.password-toggle[aria-pressed="true"] .eye{display:none}
.password-toggle[aria-pressed="true"] .eye-off{display:block}
.field .trail{
  position:absolute;right:22px;top:50%;transform:translateY(-50%);
  color:var(--ok);
}
.field .trail svg{width:22px;height:22px;display:block}
.slug-control{
  display:flex;align-items:center;gap:4px;height:44px;
  border:0;border-bottom:1px solid rgba(0,0,0,.24);
  border-radius:0;background:transparent;overflow:hidden;
  transition-property:box-shadow;transition-duration:120ms;
}
.slug-control:focus-within{
  background:transparent;box-shadow:inset 0 -2px 0 var(--text);
}
.slug-prefix{
  display:flex;align-items:center;flex:0 0 auto;padding:0;
  color:#898989;background:transparent;
  font-size:var(--font-size-label);font-weight:450;line-height:1;white-space:nowrap;
  transition:color 120ms;
}
.slug-control:focus-within .slug-prefix{color:#666}
.field .slug-control input{
  min-width:0;height:42px;padding:0 36px 0 0;
}
.hint-line{
  padding:10px 22px 4px;color:var(--muted);font-size:12px;
}
.pill{
  flex:1;height:44px;border:0;border-radius:9px;
  background:var(--accent);color:#fff;
  font-size:var(--font-size-control);font-weight:600;line-height:1;letter-spacing:-.005em;
  transition-property:background-color,scale,opacity;transition-duration:120ms;
}
.pill:hover{background:var(--accent-press)}
.pill:active{scale:.96}
.pill:disabled{background:var(--pill-disabled);color:#fff;cursor:not-allowed;scale:none}
.pill.block{width:100%;margin:0}
.error{
  min-height:0;margin:0;padding:0 22px 12px;
  color:var(--danger);font-size:var(--font-size-label);line-height:1.4;
}
.error:empty{display:none;padding:0}
.progress{
  height:3px;margin:0;background:#f0f0f0;overflow:hidden;
}
.progress span{
  display:block;width:0;height:100%;background:var(--accent);
  transition:width 100ms linear;
}
.menu{position:relative}
.menu-pop{
  position:absolute;left:0;bottom:calc(100% + 10px);
  min-width:220px;padding:8px;border-radius:10px;
  background:#fff;box-shadow:var(--shadow);border:1px solid var(--line);
  z-index:3;
}
.menu-pop[hidden]{display:none}
.menu-item{
  display:flex;align-items:center;gap:10px;width:100%;
  padding:10px 12px;border:0;border-radius:7px;background:transparent;
  color:inherit;font-size:14px;text-align:left;text-decoration:none;
}
.menu-item:hover{background:#f5f5f5}
.menu-item input{width:16px;height:16px;accent-color:var(--accent)}
.sr-only{
  position:absolute;width:1px;height:1px;padding:0;margin:-1px;
  overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
}
@media (max-width:600px){
  .brand{left:24px}
  .top-nav{top:78px;left:24px;right:24px}
  .nav-group{flex:1}.nav-group a{flex:1;justify-content:center;padding:0 8px}
  .nav-state{padding:0 10px}
  .shell{justify-content:center;padding:146px 24px 24px}
}
`;

const ICON_PLUS = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const ICON_LOCK_OPEN = `<svg class="lock-open" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M7 11V7a5 5 0 0 1 9.9-1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1.15" fill="currentColor"/></svg>`;
const ICON_LOCK_CLOSED = `<svg class="lock-closed" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M7 11V7a5 5 0 0 1 10 0v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1.15" fill="currentColor"/></svg>`;
const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M8.2 12.3 10.7 14.8 15.8 9.4" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_FILE = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 20V5A1.5 1.5 0 0 1 7 3.5Z" stroke="currentColor" stroke-width="1.6"/><path d="M14 3.5V8h4.5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const ICON_EXTERNAL_LINK = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 14v3a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9 7V4.5h6V7M7 7l.7 12h8.6L17 7M10 10.5v5M14 10.5v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PASSWORD_TOGGLE = `<button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false">
  <svg class="eye" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.8 12s3.2-5 9.2-5 9.2 5 9.2 5-3.2 5-9.2 5-9.2-5-9.2-5Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.3" stroke="currentColor" stroke-width="1.7"/></svg>
  <svg class="eye-off" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m4 4 16 16M10.6 7.1A10.6 10.6 0 0 1 12 7c6 0 9.2 5 9.2 5a14.8 14.8 0 0 1-2.3 2.8M14.1 16.7c-.7.2-1.4.3-2.1.3-6 0-9.2-5-9.2-5a14.5 14.5 0 0 1 3-3.4M9.9 9.9a3 3 0 0 0 4.2 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>`;

const PASSWORD_VISIBILITY_SCRIPT = `
for(const toggle of document.querySelectorAll('[data-password-toggle]')){
  toggle.addEventListener('click',()=>{
    const input=toggle.previousElementSibling;
    const visible=input.type==='text';
    input.type=visible?'password':'text';
    toggle.setAttribute('aria-pressed',visible?'false':'true');
    toggle.setAttribute('aria-label',visible?'Show password':'Hide password');
    input.focus({preventScroll:true});
  });
}
`;

function documentShell({ title, body, css = '', script = '', head = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow,noarchive">
  ${head}
  <title>${escapeHtml(title)}</title>
  <style>${BASE_CSS}${css}</style>
</head>
<body>${body}<script>${PASSWORD_VISIBILITY_SCRIPT}${script}</script></body>
</html>`;
}

function brand() {
  return `<a class="brand" href="/" aria-label="Go to uploader">${HOST_MARK}<span>HTML Host</span></a>`;
}

function loggedInHeader() {
  return `${brand()}
<nav class="top-nav" aria-label="Account navigation">
  <div class="nav-group">
    <a href="/admin">Admin</a>
    <a href="/components">Component library</a>
  </div>
  <div class="nav-state"><span class="status-dot" aria-hidden="true"></span><span>Logged in</span></div>
</nav>`;
}

export function loginPage() {
  return documentShell({
    title: 'Sign in · HTML Host',
    css: `
.auth-intro{padding:28px 22px 8px}
.auth-intro h1{margin:0;font-size:22px;letter-spacing:-.03em;font-weight:650}
.auth-intro p{margin:8px 0 0;color:var(--muted);font-size:14px}
.auth-form .field{border-bottom:1px solid var(--line)}
.auth-form .panel-foot{border-top:0;padding-top:10px}
`,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>Password</h1>
      <p>Enter the administrator password to upload a page.</p>
    </div>
    <form id="login-form" class="auth-form">
      <div class="field">
        <label for="password">Administrator password</label>
        <div class="password-control">
          <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
          ${PASSWORD_TOGGLE}
        </div>
      </div>
      <p class="error" id="error" role="alert" aria-live="polite"></p>
      <div class="panel-foot">
        <button class="pill block" type="submit">Continue</button>
      </div>
    </form>
  </main>
</div>`,
    script: `
const form=document.getElementById('login-form'),button=form.querySelector('button'),error=document.getElementById('error');
form.addEventListener('submit',async(event)=>{
  event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';
  try{
    const response=await fetch('/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});
    if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');
    window.location.reload();
  }catch(problem){error.textContent=problem.message||'Could not sign in.';form.password.select();button.disabled=false;button.textContent='Continue'}
});`,
  });
}

export function adminLoginPage() {
  return documentShell({
    title: 'Admin access',
    css: `
.auth-intro{padding:28px 22px 8px}
.auth-intro h1{margin:0;font-size:22px;letter-spacing:-.03em;font-weight:650}
.auth-intro p{margin:8px 0 0;color:var(--muted);font-size:14px}
.auth-form .field{border-bottom:1px solid var(--line)}
.auth-form .panel-foot{border-top:0;padding-top:10px}
`,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>Admin</h1>
      <p>Enter the admin password to manage pages.</p>
    </div>
    <form id="admin-login-form" class="auth-form">
      <div class="field">
        <label for="admin-password">Password</label>
        <div class="password-control">
          <input id="admin-password" name="password" type="password" autocomplete="current-password" required autofocus>
          ${PASSWORD_TOGGLE}
        </div>
      </div>
      <p class="error" id="error" role="alert" aria-live="polite"></p>
      <div class="panel-foot">
        <button class="pill block" type="submit">Continue</button>
      </div>
    </form>
  </main>
</div>`,
    script: `
const form=document.getElementById('admin-login-form'),button=form.querySelector('button'),error=document.getElementById('error');
form.addEventListener('submit',async(event)=>{
  event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';
  try{
    const response=await fetch('/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});
    if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');
    window.location.reload();
  }catch(problem){error.textContent=problem.message||'Could not sign in.';form.password.select();button.disabled=false;button.textContent='Continue'}
});`,
  });
}

export function adminDashboardPage({
  csrfToken,
  reports = [],
  events = [],
  hasMoreEvents = false,
  eventsOffset = 0,
  contentOrigin,
}) {
  const safeReports = Array.isArray(reports) ? reports : [];
  const safeEvents = Array.isArray(events) ? events : [];
  const nextOffset =
    Math.max(0, Number.isFinite(Number(eventsOffset)) ? Math.trunc(Number(eventsOffset)) : 0) +
    safeEvents.length;
  const origin = String(contentOrigin ?? '').replace(/\/$/, '');

  const reportRows = safeReports
    .map((report) => {
      const slug = String(report?.slug ?? '');
      const fileCount = Math.max(
        0,
        Math.trunc(Number(report?.fileCount ?? report?.files?.length ?? 0) || 0),
      );
      const totalBytes = report?.totalBytes ?? report?.size ?? 0;
      const createdAt = report?.createdAt ?? report?.created_at;
      const isProtected = Boolean(report?.protected ?? report?.passwordProtected);
      const pageUrl = `${origin}/${encodeURIComponent(slug)}/`;
      return `<li class="admin-row">
  <div class="admin-main">
    <a class="report-link" href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(slug)}</a>
    <span>${escapeHtml(fileCount)} ${fileCount === 1 ? 'file' : 'files'} · ${escapeHtml(formatBytes(totalBytes))}</span>
  </div>
  <div class="admin-meta">
    <span>${escapeHtml(formatDate(createdAt))}</span>
    <span>${isProtected ? 'Protected' : 'Public'}</span>
  </div>
  <div class="admin-row-actions">
    <a class="report-action open-report" href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(slug)}" title="Open page">${ICON_EXTERNAL_LINK}</a>
    <button class="report-action delete-report" type="button" data-slug="${escapeHtml(slug)}" aria-label="Delete ${escapeHtml(slug)}" title="Delete page">${ICON_TRASH}</button>
  </div>
</li>`;
    })
    .join('');

  const eventRows = safeEvents
    .map((event) => {
      const action = String(event?.action ?? event?.type ?? '').toLowerCase();
      const slug = String(event?.slug ?? '');
      const fileCount = Math.max(
        0,
        Math.trunc(Number(event?.fileCount ?? event?.files?.length ?? 0) || 0),
      );
      const totalBytes = event?.totalBytes ?? event?.bytes ?? event?.size ?? 0;
      const timestamp = event?.timestamp ?? event?.createdAt ?? event?.created_at;
      let label;
      let detail;
      if (action === 'delete') {
        label = `Deleted ${slug}`;
        detail = `${formatDate(timestamp)} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)}`;
      } else {
        label = `Published ${slug}`;
        detail = `${formatDate(timestamp)} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)}`;
      }
      return `<li class="event-row">
  <span class="event-dot ${action === 'delete' ? 'delete' : 'publish'}" aria-hidden="true"></span>
  <div>
    <strong>${escapeHtml(label)}</strong>
    <span>${escapeHtml(detail)}</span>
  </div>
</li>`;
    })
    .join('');

  return documentShell({
    title: 'Admin · HTML Host',
    head: `<meta name="csrf-token" content="${escapeHtml(csrfToken)}">`,
    css: `
.admin-shell{align-items:flex-start;padding-top:88px}
.admin-wrap{width:min(100%,900px)}
.admin-head{display:flex;align-items:end;justify-content:space-between;gap:20px;margin:0 0 18px}
.admin-head h1{margin:0;font-size:26px;line-height:1.15;letter-spacing:-.035em;font-weight:650}
.admin-head p{margin:5px 0 0;color:var(--muted);font-size:14px}
.admin-actions{display:flex;align-items:center;gap:8px}
.text-link,.quiet-button{
  display:inline-flex;align-items:center;justify-content:center;height:38px;padding:0 14px;
  border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--text);
  font-size:14px;font-weight:550;text-decoration:none;
}
.text-link:hover,.quiet-button:hover{background:#f7f7f7}
.admin-card{
  margin:0 0 16px;background:var(--panel);border:1px solid var(--line);
  border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.055);overflow:hidden;
}
.section-head{display:flex;align-items:center;justify-content:space-between;padding:17px 20px;border-bottom:1px solid var(--line)}
.section-head h2{margin:0;font-size:16px;letter-spacing:-.015em;font-weight:650}
.section-head span{color:var(--muted);font-size:13px}
.admin-list,.event-list{list-style:none;padding:0;margin:0}
.admin-row{
  display:grid;grid-template-columns:minmax(180px,1fr) minmax(220px,.9fr) auto;
  align-items:center;gap:18px;padding:15px 20px;border-bottom:1px solid var(--line);
}
.admin-row:last-child,.event-row:last-child{border-bottom:0}
.admin-main,.admin-meta{min-width:0}
.admin-main a{display:block;overflow:hidden;text-overflow:ellipsis;color:var(--text);font-weight:620;text-decoration:none}
.admin-main a:hover{text-decoration:underline}
.admin-main span,.admin-meta span,.event-row span{display:block;color:var(--muted);font-size:12px}
.admin-meta{display:flex;gap:18px}
.admin-meta span{flex:1}
.admin-row-actions{display:flex;align-items:center;gap:8px}
.report-action{
  display:grid;place-items:center;width:40px;height:40px;padding:0;
  border:1px solid var(--line);border-radius:7px;background:#fff;color:var(--text);
  text-decoration:none;transition-property:background-color,border-color,color,scale;
  transition-duration:120ms;
}
.report-action:hover{background:#f7f7f7}
.report-action:active{scale:.96}
.report-action svg{width:18px;height:18px}
.delete-report{border-color:rgba(180,35,66,.24);color:var(--danger)}
.delete-report:hover{border-color:rgba(180,35,66,.38);background:#fff2f4}
.delete-report:disabled{cursor:wait;opacity:.5}
.empty-state{margin:0;padding:24px 20px;color:var(--muted);font-size:14px}
.event-row{display:flex;align-items:flex-start;gap:12px;padding:14px 20px;border-bottom:1px solid var(--line)}
.event-row strong{display:block;font-size:14px;font-weight:580}
.event-dot{flex:0 0 auto;width:8px;height:8px;margin-top:6px;border-radius:50%;background:var(--ok)}
.event-dot.delete{background:var(--danger)}
.more-events{display:block;padding:13px 20px;border-top:1px solid var(--line);color:var(--text);font-size:13px;text-align:center;text-decoration:none}
.more-events:hover{background:#f7f7f7}
.admin-error{margin:0 0 12px;padding:0;color:var(--danger);font-size:13px}
@media(max-width:700px){
  .admin-head{align-items:flex-start;flex-direction:column}
  .admin-row{grid-template-columns:1fr auto;gap:10px}
  .admin-meta{grid-column:1/2}
  .admin-row-actions{grid-column:2;grid-row:1/3}
}
@media(max-width:600px){.brand{left:20px}}
`,
    body: `${loggedInHeader()}
<div class="shell admin-shell">
  <main class="admin-wrap">
    <header class="admin-head">
      <div>
        <h1>Pages</h1>
        <p>Manage published HTML packages.</p>
      </div>
      <div class="admin-actions">
        <a class="text-link" href="/">Upload</a>
        <button class="quiet-button" id="admin-logout" type="button">Sign out</button>
      </div>
    </header>
    <p class="admin-error" id="admin-error" role="alert" aria-live="polite"></p>
    <section class="admin-card" aria-labelledby="reports-heading">
      <div class="section-head">
        <h2 id="reports-heading">Published pages</h2>
        <span>${escapeHtml(safeReports.length)} total</span>
      </div>
      ${
        reportRows
          ? `<ul class="admin-list">${reportRows}</ul>`
          : '<p class="empty-state">No pages published yet.</p>'
      }
    </section>
    <section class="admin-card" aria-labelledby="timeline-heading">
      <div class="section-head">
        <h2 id="timeline-heading">Timeline</h2>
      </div>
      ${
        eventRows
          ? `<ul class="event-list">${eventRows}</ul>`
          : '<p class="empty-state">No activity yet.</p>'
      }
      ${
        hasMoreEvents
          ? `<a class="more-events" href="?eventsOffset=${encodeURIComponent(nextOffset)}">Load older activity</a>`
          : ''
      }
    </section>
  </main>
</div>`,
    script: `
const csrf=document.querySelector('meta[name="csrf-token"]').content;
const adminError=document.getElementById('admin-error');
for(const button of document.querySelectorAll('.delete-report')){
  button.addEventListener('click',async()=>{
    const slug=button.dataset.slug;
    if(!window.confirm('Delete page "'+slug+'"? This cannot be undone.'))return;
    adminError.textContent='';
    button.disabled=true;
    button.setAttribute('aria-label','Deleting '+slug);
    button.title='Deleting page';
    try{
      const response=await fetch('/admin/pages/'+encodeURIComponent(slug),{method:'DELETE',headers:{'X-CSRF-Token':csrf}});
      if(!response.ok)throw new Error('The page could not be deleted.');
      window.location.reload();
    }catch(problem){
      adminError.textContent=problem.message||'The page could not be deleted.';
      button.disabled=false;
      button.setAttribute('aria-label','Delete '+slug);
      button.title='Delete page';
    }
  });
}
document.getElementById('admin-logout').addEventListener('click',async()=>{
  await fetch('/admin/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
  window.location.reload();
});`,
  });
}


export function uploadPage({ csrfToken, maxBytes, recentReports = [], contentOrigin, slugPrefix }) {
  const contentOriginJs = JSON.stringify(String(contentOrigin ?? '').replace(/\/$/, ''));
  const maxMb = Math.floor(maxBytes / 1024 / 1024);
  const reports = Array.isArray(recentReports) ? recentReports : [];
  const historyRows = reports
    .map((report) => {
      const reportSlug = String(report?.slug ?? '');
      const fileCount = Math.max(0, Math.trunc(Number(report?.fileCount ?? 0) || 0));
      const createdAt = String(report?.createdAt ?? '');
      return `<li class="recent-item">
  <button type="button" class="recent-preview" data-preview-slug="${escapeHtml(reportSlug)}" aria-pressed="false" aria-label="Preview ${escapeHtml(reportSlug)}">
    <span class="recent-icon" aria-hidden="true">${ICON_FILE}</span>
    <span class="recent-copy">
      <strong>${escapeHtml(reportSlug)}</strong>
      <span><time datetime="${escapeHtml(createdAt)}" title="${escapeHtml(formatDate(createdAt))}">${escapeHtml(formatRelativeDate(createdAt))}</time> · ${escapeHtml(fileCount)} ${fileCount === 1 ? 'file' : 'files'}</span>
    </span>
    ${report?.protected ? `<span class="recent-lock" aria-label="Password protected" title="Password protected">${ICON_LOCK_CLOSED}</span>` : '<span class="recent-lock-spacer" aria-hidden="true"></span>'}
  </button>
  <a class="recent-open" href="${escapeHtml(String(contentOrigin).replace(/\/$/,''))}/${encodeURIComponent(reportSlug)}/" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(reportSlug)}">
    <span>Open</span>
    ${ICON_EXTERNAL_LINK}
  </a>
</li>`;
    })
    .join('');
  const historyCount = reports.length;
  const historyLabel =
    historyCount === 1 ? '1 upload' : `${historyCount} uploads`;
  return documentShell({
    title: 'Upload HTML page',
    head: `<meta name="csrf-token" content="${escapeHtml(csrfToken)}">`,
    css: `
.upload-shell{
  width:100%;max-width:none;gap:0;
  align-items:center;justify-content:stretch;
}
.upload-layout{
  display:flex;align-items:center;justify-content:flex-start;
  gap:clamp(24px,4vw,48px);
  width:100%;min-width:0;
}
.upload-column{
  flex:0 0 auto;width:min(100%,380px);
  display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch;
}
.upload-column .transfer{width:100%}
.transfer{display:flex;flex-direction:column}
.transfer-main{flex:1;display:flex;flex-direction:column}
#form-view,#success{flex:1;display:flex;flex-direction:column}
#upload-row.dragging{background:#f1f1ee}
.protection-toggle{
  position:relative;background:#fff;color:var(--text);border:1px solid var(--line);
  box-shadow:0 1px 2px rgba(0,0,0,.04);
  transition-property:background-color,color,border-color,box-shadow,scale;
  transition-duration:220ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.protection-toggle:hover{background:#f5f5f2}
.protection-toggle[aria-pressed="true"]{
  background:#2563eb;color:#fff;border-color:#2563eb;
  box-shadow:0 4px 12px rgba(37,99,235,.28);
}
.protection-toggle[aria-pressed="true"]:hover{background:#1d4ed8;border-color:#1d4ed8}
.protection-toggle svg{
  position:absolute;inset:12px;width:20px;height:20px;
  transition-property:opacity,transform,filter;
  transition-duration:240ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.protection-toggle .lock-open{opacity:1;transform:scale(1);filter:blur(0)}
.protection-toggle .lock-closed{opacity:0;transform:translateY(3px) rotate(-18deg) scale(.25);filter:blur(4px);pointer-events:none}
.protection-toggle[aria-pressed="true"] .lock-open{opacity:0;transform:translateY(-3px) rotate(18deg) scale(.25);filter:blur(4px);pointer-events:none}
.protection-toggle[aria-pressed="true"] .lock-closed{opacity:1;transform:scale(1);filter:blur(0)}
@media (prefers-reduced-motion:reduce){
  .protection-toggle .lock-open,.protection-toggle .lock-closed{transition:none;filter:none}
  .protection-toggle .lock-closed,.protection-toggle[aria-pressed="true"] .lock-open{display:none}
  .protection-toggle[aria-pressed="true"] .lock-closed{display:block}
}
.outside-links{display:flex;gap:20px;padding:10px 4px 0;width:100%}
.outside-links a,.outside-links button{
  display:inline-flex;align-items:center;min-height:40px;padding:0;
  border:0;background:transparent;color:var(--muted);
  font-size:var(--font-size-label);line-height:1.3;text-decoration:none;
}
.outside-links a:hover,.outside-links button:hover{color:var(--text)}
.folder-link{
  display:inline;padding:0;border:0;background:transparent;color:inherit;
  font:inherit;text-decoration-line:underline;
  text-decoration-thickness:from-font;text-underline-position:from-font;
  text-decoration-skip-ink:auto;
}
.folder-link:hover{color:var(--text)}
#upload-status.empty-state{
  font-size:var(--font-size-caption);letter-spacing:.04em;text-transform:uppercase;
}
.preview-column{
  flex:1 1 0;min-width:0;
  display:flex;flex-direction:column;
  justify-content:center;align-items:center;
}
.preview-stack{
  display:flex;flex-direction:column;width:min(100%,820px);
  margin-inline:auto;
}
.preview-panel{
  display:flex;flex-direction:column;width:100%;
  height:0;max-height:0;opacity:0;overflow:hidden;flex:none;
  background:#fff;border-radius:12px;
  box-shadow:0 0 0 0 rgba(0,0,0,0);
  transform:translateY(10px);filter:blur(4px);
  pointer-events:none;visibility:hidden;
  transition-property:height,max-height,opacity,transform,filter,box-shadow,visibility;
  transition-duration:300ms,300ms,220ms,220ms,220ms,300ms,0ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
  transition-delay:0ms,0ms,0ms,0ms,0ms,0ms,220ms;
}
.preview-stack.preview-active .preview-panel{
  height:min(520px,58vh);max-height:min(520px,58vh);opacity:1;
  transform:translateY(0);filter:blur(0);
  box-shadow:var(--shadow);
  pointer-events:auto;visibility:visible;
  transition-delay:0ms;
}
.preview-head{
  display:flex;align-items:center;justify-content:space-between;
  min-height:46px;padding:0 16px;border-bottom:1px solid var(--line);
  opacity:0;transform:translateY(6px);
  transition-property:opacity,transform;
  transition-duration:200ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
  transition-delay:0ms;
}
.preview-stack.preview-active .preview-head{
  opacity:1;transform:translateY(0);transition-delay:80ms;
}
.preview-head strong{font-size:13px;font-weight:600}
.preview-head span{color:var(--muted);font-size:12px}
.preview-url{
  max-width:min(420px,46vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  color:var(--muted);font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
}
.preview-stage{
  position:relative;flex:1;min-height:0;background:#fff;
  opacity:0;transform:translateY(8px);
  transition-property:opacity,transform;
  transition-duration:220ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
  transition-delay:0ms;
}
.preview-stack.preview-active .preview-stage{
  opacity:1;transform:translateY(0);transition-delay:120ms;
}
.preview-stage iframe{display:block;width:100%;height:100%;border:0;background:#fff}
.preview-empty{
  position:absolute;inset:0;display:grid;place-items:center;
  padding:28px;color:var(--muted);font-size:13px;text-align:center;
}
.recent-uploads{
  display:flex;flex-direction:column;width:100%;margin-top:18px;
  transition-property:margin-top,transform;
  transition-duration:280ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.recent-head{display:flex;align-items:baseline;justify-content:space-between;flex:none;padding:0 2px 10px}
.recent-head h2{margin:0;font-size:13px;font-weight:650;letter-spacing:.01em}
.recent-head span{color:var(--muted);font-size:12px}
.recent-list-wrap{
  position:relative;min-height:0;max-height:min(360px,42vh);
  border-radius:12px;
  transition-property:max-height;
  transition-duration:300ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.preview-stack.preview-active .recent-list-wrap{
  max-height:min(268px,28vh);
}
.preview-stack.preview-active .recent-uploads{
  margin-top:16px;
}
.recent-list{
  display:flex;flex-direction:column;gap:8px;
  margin:0;padding:0 2px 8px;list-style:none;
  max-height:inherit;overflow-y:auto;overscroll-behavior:contain;
  scrollbar-gutter:stable;
}
.recent-list-wrap::after{
  content:"";pointer-events:none;position:absolute;inset-inline:0;bottom:0;height:28px;
  border-radius:0 0 10px 10px;
  background:linear-gradient(to bottom,rgba(246,246,243,0),var(--bg, #f6f6f3));
  opacity:0;transition:opacity 160ms ease;
}
.recent-list-wrap.has-overflow::after{opacity:1}
.recent-item{
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;
  padding:4px 8px 4px 4px;border-radius:10px;background:rgba(255,255,255,.42);
}
.recent-preview{
  display:grid;grid-template-columns:36px minmax(0,1fr) 28px;align-items:center;gap:11px;
  width:100%;min-height:52px;padding:6px 8px;border:0;border-radius:8px;
  background:transparent;color:var(--text);text-align:left;
  transition-property:background-color,scale;transition-duration:120ms;
}
.recent-preview:hover{background:rgba(255,255,255,.72)}
.recent-preview:active{scale:.96}
.recent-preview[aria-pressed="true"]{background:#fff;box-shadow:0 5px 18px rgba(0,0,0,.07)}
.recent-icon{display:grid;place-items:center;width:36px;height:36px;border-radius:8px;background:rgba(255,255,255,.78);color:var(--muted)}
.recent-icon svg{width:17px;height:17px}
.recent-copy{min-width:0}
.recent-copy strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600}
.recent-copy span{display:block;margin-top:2px;color:var(--muted);font-size:12px}
.recent-lock,.recent-lock-spacer{display:grid;place-items:center;width:28px;height:28px}
.recent-lock{color:#2563eb}
.recent-lock svg{width:15px;height:15px}
.recent-open{
  display:inline-flex;align-items:center;gap:6px;flex:none;
  min-height:36px;padding:0 12px;border-radius:8px;
  color:var(--text);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;
  transition-property:background-color,color,scale;transition-duration:120ms;
}
.recent-open:hover{background:rgba(255,255,255,.9)}
.recent-open:active{scale:.96}
.recent-open svg{width:14px;height:14px;color:var(--muted)}
.preview-head-actions{display:flex;align-items:center;gap:10px}
.preview-open{
  display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 10px;
  border:1px solid var(--line);border-radius:7px;background:#fff;color:var(--text);
  font-size:12px;font-weight:600;text-decoration:none;
  transition-property:background-color,scale;transition-duration:120ms;
}
.preview-open:hover{background:#f7f7f7}
.preview-open:active{scale:.96}
.preview-open svg{width:13px;height:13px}
.preview-open[hidden]{display:none!important}
.success-head{padding:28px 22px 10px}
.success-head h1{margin:0;font-size:22px;letter-spacing:-.03em;font-weight:650}
.success-head p{margin:8px 0 0;color:var(--muted);font-size:14px}
.success-actions{display:flex;gap:10px;width:100%}
.success-actions .pill{flex:1}
.success-actions .secondary{
  flex:1;display:grid;place-items:center;height:44px;border-radius:9px;
  border:1px solid var(--line);background:#fff;color:var(--text);
  text-decoration:none;font-weight:600;
}
.success-actions .secondary:hover{background:#f7f7f7}
#result-url{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}
@media(max-width:960px){
  .upload-shell{align-items:center}
  .upload-layout{flex-direction:column;align-items:center;gap:28px}
  .upload-column,.preview-column{flex:none;width:100%;align-items:center}
  .upload-column{width:min(100%,380px)}
  .preview-stack{width:min(100%,820px)}
  .preview-stack.preview-active .preview-panel{height:min(440px,52vh);max-height:min(440px,52vh)}
  .preview-stack.preview-active .recent-list-wrap{max-height:min(268px,30vh)}
}
@media(max-width:600px){
  .upload-column,.preview-column{align-items:center}
  .preview-stack.preview-active .preview-panel{height:min(380px,48vh);max-height:min(380px,48vh)}
  .recent-item{grid-template-columns:minmax(0,1fr);gap:4px}
  .recent-open{justify-self:end}
  .field input{font-size:16px}
}
`,
    body: `${loggedInHeader()}
<div class="shell upload-shell">
  <div class="upload-layout">
  <div class="upload-column">
  <main class="panel transfer" aria-label="Upload HTML page">
    <div id="form-view" class="transfer-main">
      <form id="upload-form">
        <div class="panel-body">
          <label class="row" id="upload-row" for="report-files">
            <span class="icon-btn" aria-hidden="true">${ICON_PLUS}</span>
            <span class="row-copy">
              <strong>Upload your HTML files</strong>
              <span id="upload-meta"><span class="empty-state" id="upload-status">or </span><button class="folder-link" id="add-folder" type="button">select a folder</button></span>
            </span>
          </label>
          <input class="sr-only" id="report-files" type="file" multiple aria-label="Choose HTML files">
          <input class="sr-only" id="report-folder" type="file" webkitdirectory directory multiple aria-label="Choose HTML folder">

          <div class="field" id="slug-field">
            <label for="slug">Page link slug</label>
            <div class="slug-control">
              <span class="slug-prefix" aria-hidden="true">${escapeHtml(slugPrefix)}</span>
              <input id="slug" name="slug" type="text" pattern="[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])" minlength="3" maxlength="80" required autocomplete="off">
            </div>
            <span class="trail" id="slug-ok" hidden>${ICON_CHECK}</span>
          </div>

          <div class="field password-field" id="password-field">
            <label for="report-password">Password (optional)</label>
            <div class="password-control">
              <input id="report-password" name="password" type="password" minlength="8" autocomplete="new-password">
              ${PASSWORD_TOGGLE}
            </div>
          </div>
        </div>

        <div class="progress" id="progress" hidden><span></span></div>
        <p class="error" id="error" role="alert" aria-live="polite"></p>

        <div class="panel-foot">
          <input class="sr-only" id="protected" type="checkbox">
          <button class="icon-btn protection-toggle" id="protection-toggle" type="button" aria-pressed="false" aria-label="Add password protection" title="Add password protection">${ICON_LOCK_OPEN}${ICON_LOCK_CLOSED.replace('<svg class="lock-closed"', '<svg class="lock-closed" hidden')}</button>
          <button class="pill" id="submit" type="submit" disabled>Publish</button>
        </div>
      </form>
    </div>

    <div id="success" hidden>
      <div class="success-head">
        <h1 id="panel-title">Page published</h1>
        <p id="panel-intro">Your hosted link is ready.</p>
      </div>
      <div class="field">
        <label for="result-url">Link</label>
        <input id="result-url" type="text" readonly>
      </div>
      <div class="panel-foot">
        <div class="success-actions">
          <button class="pill" id="copy-link" type="button">Copy link</button>
          <a class="secondary" id="open-link" target="_blank" rel="noopener noreferrer">Open</a>
        </div>
      </div>
    </div>
  </main>
  <nav class="outside-links" aria-label="Uploader links">
    <button id="clear-file" type="button" hidden>Clear files</button>
    <button id="logout" type="button">Sign out</button>
  </nav>
  </div>
  <div class="preview-column">
    <div class="preview-stack" id="preview-stack">
    <aside class="preview-panel" id="preview-panel" aria-label="Page preview" aria-hidden="true">
      <div class="preview-head">
        <strong>Preview</strong>
        <div class="preview-head-actions">
          <span class="preview-url" id="preview-status">No page selected</span>
          <a class="preview-open" id="preview-open" href="#" target="_blank" rel="noopener noreferrer" hidden>
            ${ICON_EXTERNAL_LINK}
            <span>Open</span>
          </a>
        </div>
      </div>
      <div class="preview-stage">
        <iframe id="preview-frame" title="Selected page preview" sandbox="allow-same-origin"></iframe>
        <div class="preview-empty" id="preview-empty">Choose a package with an HTML page to preview it here.</div>
      </div>
    </aside>
    ${historyRows ? `<section class="recent-uploads" aria-labelledby="recent-heading">
      <div class="recent-head">
        <h2 id="recent-heading">Recent uploads</h2>
        <span>${escapeHtml(historyLabel)}</span>
      </div>
      <div class="recent-list-wrap" data-recent-scroll>
        <ol class="recent-list">${historyRows}</ol>
      </div>
    </section>` : ''}
    </div>
  </div>
  </div>
</div>`,
    script: `
const csrf=document.querySelector('meta[name="csrf-token"]').content,maxBytes=${Number(maxBytes)},maxMb=${Number(maxMb)};
const contentOrigin=${contentOriginJs};
const form=document.getElementById('upload-form');
const fileInput=document.getElementById('report-files');
const folderInput=document.getElementById('report-folder');
const uploadRow=document.getElementById('upload-row');
const uploadStatus=document.getElementById('upload-status');
const addFolderButton=document.getElementById('add-folder');
const clearFile=document.getElementById('clear-file');
const slug=document.getElementById('slug');
const slugOk=document.getElementById('slug-ok');
const protectedToggle=document.getElementById('protected');
const protectionButton=document.getElementById('protection-toggle');
const password=document.getElementById('report-password');
const submit=document.getElementById('submit');
const error=document.getElementById('error');
const progress=document.getElementById('progress');
const bar=progress.firstElementChild;
const resultUrl=document.getElementById('result-url');
const previewFrame=document.getElementById('preview-frame');
const previewEmpty=document.getElementById('preview-empty');
const previewStatus=document.getElementById('preview-status');
const previewPanel=document.getElementById('preview-panel');
const previewOpen=document.getElementById('preview-open');
const previewStack=document.getElementById('preview-stack');
const recentPreviewButtons=Array.from(document.querySelectorAll('[data-preview-slug]'));
const recentScrollWrap=document.querySelector('[data-recent-scroll]');
const recentList=recentScrollWrap?recentScrollWrap.querySelector('.recent-list'):null;
function pageUrlForSlug(slug){
  return contentOrigin+'/'+encodeURIComponent(slug)+'/';
}
function setHostedPreviewOpen(slug){
  if(!previewOpen)return;
  if(!slug){
    previewOpen.hidden=true;
    previewOpen.removeAttribute('href');
    return;
  }
  previewOpen.hidden=false;
  previewOpen.href=pageUrlForSlug(slug);
  previewOpen.setAttribute('aria-label','Open '+slug);
}
function setPreviewStatus(slug,fallback){
  if(!previewStatus)return;
  if(slug){
    const url=pageUrlForSlug(slug);
    previewStatus.textContent=url.startsWith('https://')?url.slice(8):url.startsWith('http://')?url.slice(7):url;
    previewStatus.title=url;
    return;
  }
  previewStatus.textContent=fallback||'No page selected';
  previewStatus.removeAttribute('title');
}
function setPreviewVisible(visible){
  const open=Boolean(visible);
  if(previewStack)previewStack.classList.toggle('preview-active',open);
  if(previewPanel)previewPanel.setAttribute('aria-hidden',open?'false':'true');
  requestAnimationFrame(()=>syncRecentOverflow());
  setTimeout(syncRecentOverflow,320);
}
function closeHostedPreview(){
  previewRun+=1;
  clearPreviewUrls();
  previewFrame.removeAttribute('src');
  previewFrame.removeAttribute('srcdoc');
  setPreviewVisible(false);
  setHostedPreviewOpen(null);
  for(const candidate of recentPreviewButtons)candidate.setAttribute('aria-pressed','false');
  previewEmpty.hidden=false;
  previewEmpty.textContent=selectedFiles.length?'Add an HTML page to preview this package.':'Choose a package with an HTML page to preview it here.';
  setPreviewStatus(null);
}
function syncRecentOverflow(){
  if(!recentScrollWrap||!recentList)return;
  const canScroll=recentList.scrollHeight>recentList.clientHeight+1;
  const atBottom=recentList.scrollTop+recentList.clientHeight>=recentList.scrollHeight-2;
  recentScrollWrap.classList.toggle('has-overflow',canScroll&&!atBottom);
}
if(recentList){
  recentList.addEventListener('scroll',syncRecentOverflow,{passive:true});
  window.addEventListener('resize',syncRecentOverflow);
  syncRecentOverflow();
}
let selectedFiles=[];
let slugAutoGenerated=false;
let previewUrls=[];
let previewRun=0;

function formatSize(bytes){
  if(bytes<1024)return bytes+' B';
  if(bytes<1024*1024)return (bytes/1024).toFixed(1)+' KB';
  return (bytes/(1024*1024)).toFixed(1)+' MB';
}
function syncSubmit(){
  const hasHtml=selectedFiles.some(entry=>/\\.html?$/i.test(entry.path)||entry.file.type==='text/html');
  const slugOkValue=slug.value.length>=3 && slug.checkValidity();
  const passwordOk=!password.value||(password.value.length>=8&&password.checkValidity());
  submit.disabled=!(hasHtml&&slugOkValue&&passwordOk);
}
function updateSlugState(){
  slugOk.hidden=!(slug.value.length>=3&&slug.checkValidity());
}
function packagePath(file){
  const source=(file.webkitRelativePath||file.name).replace(/\\\\/g,'/');
  const parts=source.split('/').filter(Boolean);
  if(file.webkitRelativePath&&parts.length>1)return parts.slice(1).join('/');
  return parts.at(-1)||file.name;
}
function clearPreviewUrls(){
  for(const url of previewUrls)URL.revokeObjectURL(url);
  previewUrls=[];
}
function readFileText(file){
  return file.text();
}
function resolvePreviewPath(basePath,reference){
  const value=String(reference||'').trim();
  if(!value||value.startsWith('#'))return null;
  if(value.startsWith('data:image/'))return value;
  try{
    const resolved=new URL(value,'https://preview.invalid/'+basePath);
    if(resolved.origin!=='https://preview.invalid')return null;
    return decodeURIComponent(resolved.pathname.slice(1));
  }catch{return null}
}
function previewMime(path,file){
  if(file.type)return file.type;
  const extension=(path.split('.').at(-1)||'').toLowerCase();
  return ({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg'})[extension]||'application/octet-stream';
}
function makePreviewAssetUrl(entry,cache){
  if(cache.has(entry.path.toLowerCase()))return cache.get(entry.path.toLowerCase());
  const url=URL.createObjectURL(new Blob([entry.file],{type:previewMime(entry.path,entry.file)}));
  cache.set(entry.path.toLowerCase(),url);
  previewUrls.push(url);
  return url;
}
async function rewritePreviewCss(css,cssPath,assetMap,cache){
  let clean=String(css)
    .replace(/@import\\s+(?:url\\()?[^;]+;?/gi,'')
    .replace(/expression\\s*\\([^)]*\\)/gi,'')
    .replace(/(?:behavior|-moz-binding)\\s*:[^;]+;?/gi,'');
  const matches=Array.from(clean.matchAll(/url\\s*\\(\\s*(['\"]?)(.*?)\\1\\s*\\)/gi));
  for(let index=matches.length-1;index>=0;index-=1){
    const match=matches[index];
    const resolved=resolvePreviewPath(cssPath,match[2]);
    let replacement='none';
    if(resolved&&resolved.startsWith('data:image/'))replacement='url(\"'+resolved.replaceAll('\"','%22')+'\")';
    else if(resolved){
      const asset=assetMap.get(resolved.toLowerCase());
      if(asset)replacement='url(\"'+makePreviewAssetUrl(asset,cache)+'\")';
    }
    clean=clean.slice(0,match.index)+replacement+clean.slice(match.index+match[0].length);
  }
  return clean;
}
async function renderPreview(){
  const run=++previewRun;
  clearPreviewUrls();
  previewFrame.removeAttribute('src');
  setHostedPreviewOpen(null);
  for(const button of recentPreviewButtons)button.setAttribute('aria-pressed','false');
  const htmlEntry=selectedFiles.find(entry=>entry.path.toLowerCase()==='index.html')
    ||selectedFiles.find(entry=>/\\.html?$/i.test(entry.path)||entry.file.type==='text/html');
  if(!htmlEntry){
    setPreviewVisible(false);
    setHostedPreviewOpen(null);
    previewFrame.removeAttribute('srcdoc');
    previewEmpty.hidden=false;
    previewEmpty.textContent=selectedFiles.length?'Add an HTML page to preview this package.':'Choose a package with an HTML page to preview it here.';
    setPreviewStatus(null);
    return;
  }
  setPreviewVisible(true);
  setPreviewStatus(null,'Rendering…');
  try{
    const assetMap=new Map(selectedFiles.map(entry=>[entry.path.toLowerCase(),entry]));
    const cache=new Map();
    const source=await readFileText(htmlEntry.file);
    if(run!==previewRun)return;
    const doc=new DOMParser().parseFromString(source,'text/html');
    doc.querySelectorAll('script,iframe,frame,object,embed,form,input,button,textarea,select,base,meta[http-equiv]').forEach(node=>node.remove());
    for(const element of doc.querySelectorAll('*')){
      for(const attribute of Array.from(element.attributes)){
        if(/^on/i.test(attribute.name)||attribute.name==='srcdoc'||attribute.name==='formaction')element.removeAttribute(attribute.name);
      }
      element.removeAttribute('srcset');
    }
    for(const style of doc.querySelectorAll('style')){
      style.textContent=await rewritePreviewCss(style.textContent,htmlEntry.path,assetMap,cache);
    }
    for(const element of doc.querySelectorAll('[style]')){
      element.setAttribute('style',await rewritePreviewCss(element.getAttribute('style'),htmlEntry.path,assetMap,cache));
    }
    for(const link of Array.from(doc.querySelectorAll('link'))){
      if(String(link.rel).toLowerCase()!=='stylesheet'){link.remove();continue}
      const resolved=resolvePreviewPath(htmlEntry.path,link.getAttribute('href'));
      const stylesheet=resolved&&assetMap.get(resolved.toLowerCase());
      if(!stylesheet){link.remove();continue}
      const style=doc.createElement('style');
      style.textContent=await rewritePreviewCss(await readFileText(stylesheet.file),stylesheet.path,assetMap,cache);
      link.replaceWith(style);
    }
    for(const element of doc.querySelectorAll('img[src],source[src],video[src],audio[src]')){
      const value=element.getAttribute('src');
      const resolved=resolvePreviewPath(htmlEntry.path,value);
      if(resolved&&resolved.startsWith('data:image/'))continue;
      const asset=resolved&&assetMap.get(resolved.toLowerCase());
      if(asset)element.setAttribute('src',makePreviewAssetUrl(asset,cache));
      else element.removeAttribute('src');
    }
    for(const element of doc.querySelectorAll('[poster]')){
      const resolved=resolvePreviewPath(htmlEntry.path,element.getAttribute('poster'));
      const asset=resolved&&assetMap.get(resolved.toLowerCase());
      if(asset)element.setAttribute('poster',makePreviewAssetUrl(asset,cache));
      else element.removeAttribute('poster');
    }
    for(const anchor of doc.querySelectorAll('a[href]')){
      const href=anchor.getAttribute('href');
      anchor.setAttribute('href',href&&href.startsWith('#')?href:'#');
      anchor.removeAttribute('target');
    }
    const policy=doc.createElement('meta');
    policy.httpEquiv='Content-Security-Policy';
    policy.content=\"default-src 'none'; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src blob:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'\";
    doc.head.prepend(policy);
    if(run!==previewRun)return;
    previewFrame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;
    previewEmpty.hidden=true;
    setPreviewStatus(null,'Page preview');
  }catch{
    if(run!==previewRun)return;
    previewFrame.removeAttribute('srcdoc');
    previewEmpty.hidden=false;
    previewEmpty.textContent='This page could not be previewed.';
    setPreviewStatus(null,'Preview unavailable');
  }
}
function showPackage(){
  uploadStatus.classList.toggle('empty-state',!selectedFiles.length);
  if(!selectedFiles.length){
    uploadStatus.textContent='or ';
    addFolderButton.textContent='select a folder';
    clearFile.hidden=true;
    syncSubmit();
    renderPreview();
    return;
  }
  const totalBytes=selectedFiles.reduce((sum,entry)=>sum+entry.file.size,0);
  uploadStatus.textContent=selectedFiles.length+' '+(selectedFiles.length===1?'file':'files')+' ready · '+formatSize(totalBytes)+' · ';
  addFolderButton.textContent='add a folder';
  clearFile.hidden=false;
  syncSubmit();
  renderPreview();
}
function maybeGenerateSlug(){
  if(slug.value)return;
  const htmlEntry=selectedFiles.find(entry=>/\\.html?$/i.test(entry.path)||entry.file.type==='text/html');
  if(!htmlEntry)return;
  const filename=htmlEntry.path.split('/').at(-1)||htmlEntry.file.name;
  const base=filename.replace(/\\.html?$/i,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80);
  if(base.length>=3){
    slug.value=base;
    slugAutoGenerated=true;
    updateSlugState();
  }
}
function addFiles(files){
  error.textContent='';
  const existing=new Set(selectedFiles.map(entry=>entry.path.toLowerCase()));
  const additions=[];
  let duplicates=0;
  for(const file of files){
    const path=packagePath(file);
    const key=path.toLowerCase();
    if(!path||existing.has(key)){
      duplicates+=1;
      continue;
    }
    existing.add(key);
    additions.push({file,path});
  }
  const currentBytes=selectedFiles.reduce((sum,entry)=>sum+entry.file.size,0);
  const addedBytes=additions.reduce((sum,entry)=>sum+entry.file.size,0);
  if(currentBytes+addedBytes>maxBytes){
    error.textContent='The selected package is larger than '+maxMb+' MB.';
    fileInput.value='';
    folderInput.value='';
    syncSubmit();
    return;
  }
  selectedFiles=selectedFiles.concat(additions);
  if(duplicates)error.textContent=duplicates+' duplicate '+(duplicates===1?'path was':'paths were')+' skipped.';
  maybeGenerateSlug();
  showPackage();
  fileInput.value='';
  folderInput.value='';
}
function clearSelection(){
  selectedFiles=[];
  fileInput.value='';
  folderInput.value='';
  if(slugAutoGenerated){
    slug.value='';
    slugAutoGenerated=false;
    updateSlugState();
  }
  error.textContent='';
  progress.hidden=true;
  bar.style.width='0';
  submit.textContent='Publish';
  showPackage();
}
function bindDrop(el){
  for(const name of ['dragenter','dragover'])el.addEventListener(name,event=>{event.preventDefault();el.classList.add('dragging')});
  for(const name of ['dragleave','drop'])el.addEventListener(name,event=>{event.preventDefault();el.classList.remove('dragging')});
  el.addEventListener('drop',event=>{
    if(event.dataTransfer.files.length)addFiles(Array.from(event.dataTransfer.files));
  });
}
bindDrop(uploadRow);
for(const button of recentPreviewButtons){
  button.addEventListener('click',()=>{
    const previewSlug=button.dataset.previewSlug;
    const alreadyOpen=previewStack&&previewStack.classList.contains('preview-active')&&button.getAttribute('aria-pressed')==='true';
    if(alreadyOpen){
      closeHostedPreview();
      return;
    }
    previewRun+=1;
    clearPreviewUrls();
    previewFrame.removeAttribute('srcdoc');
    previewFrame.src='/previews/'+encodeURIComponent(previewSlug)+'/';
    setPreviewVisible(true);
    previewEmpty.hidden=true;
    setPreviewStatus(previewSlug);
    setHostedPreviewOpen(previewSlug);
    slugAutoGenerated=false;
    slug.value=previewSlug;
    updateSlugState();
    syncSubmit();
    for(const candidate of recentPreviewButtons){
      candidate.setAttribute('aria-pressed',candidate===button?'true':'false');
    }
  });
}
clearFile.addEventListener('click',event=>{
  event.preventDefault();
  event.stopPropagation();
  clearSelection();
});
addFolderButton.addEventListener('click',event=>{
  event.preventDefault();
  event.stopPropagation();
  folderInput.click();
});
fileInput.addEventListener('change',()=>addFiles(Array.from(fileInput.files)));
folderInput.addEventListener('change',()=>addFiles(Array.from(folderInput.files)));
slug.addEventListener('input',()=>{
  slugAutoGenerated=false;
  slug.value=slug.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+/,'').replace(/-{2,}/g,'-');
  updateSlugState();
  syncSubmit();
});
slug.addEventListener('blur',()=>{
  slug.value=slug.value.replace(/-+$/,'');
  updateSlugState();
  syncSubmit();
});
function syncProtectionState(){
  const locked=password.value.length>0;
  protectedToggle.checked=locked;
  protectionButton.setAttribute('aria-pressed',locked?'true':'false');
  protectionButton.setAttribute('aria-label',locked?'Password protection active':'Add password protection');
  protectionButton.title=locked?'Password protection active':'Add password protection';
  const openIcon=protectionButton.querySelector('.lock-open');
  const closedIcon=protectionButton.querySelector('.lock-closed');
  if(openIcon)openIcon.hidden=locked;
  if(closedIcon)closedIcon.hidden=!locked;
}
password.addEventListener('input',()=>{
  syncProtectionState();
  syncSubmit();
});
syncProtectionState();
protectionButton.addEventListener('click',()=>password.focus());
form.addEventListener('submit',event=>{
  event.preventDefault();
  syncSubmit();
  if(submit.disabled)return;
  error.textContent='';
  submit.disabled=true;
  submit.textContent='Publishing…';
  progress.hidden=false;
  bar.style.width='8%';
  const data=new FormData();
  data.append('slug',slug.value);
  if(password.value)data.append('password',password.value);
  for(const entry of selectedFiles)data.append('file',entry.file,entry.path);
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/pages');
  xhr.setRequestHeader('X-CSRF-Token',csrf);
  xhr.upload.onprogress=e=>{if(e.lengthComputable)bar.style.width=Math.max(8,Math.round(e.loaded/e.total*100))+'%'};
  xhr.onload=()=>{
    let result={};
    try{result=JSON.parse(xhr.responseText)}catch{}
    if(xhr.status>=200&&xhr.status<300){
      bar.style.width='100%';
      document.getElementById('form-view').hidden=true;
      document.getElementById('success').hidden=false;
      resultUrl.value=result.url;
      document.getElementById('open-link').href=result.url;
      document.getElementById('copy-link').dataset.url=result.url;
      if(result.slug){
        previewRun+=1;
        clearPreviewUrls();
        previewFrame.removeAttribute('srcdoc');
        previewFrame.src='/previews/'+encodeURIComponent(result.slug)+'/';
        setPreviewVisible(true);
        previewEmpty.hidden=true;
        setPreviewStatus(result.slug);
        setHostedPreviewOpen(result.slug);
        for(const candidate of recentPreviewButtons){
          candidate.setAttribute('aria-pressed',candidate.dataset.previewSlug===result.slug?'true':'false');
        }
      }
    }else{
      error.textContent=result.message||'The page could not be published.';
      submit.textContent='Publish';
      progress.hidden=true;
      syncSubmit();
    }
  };
  xhr.onerror=()=>{
    error.textContent='The upload failed. Try again.';
    submit.textContent='Publish';
    progress.hidden=true;
    syncSubmit();
  };
  xhr.send(data);
});
document.getElementById('copy-link').addEventListener('click',async event=>{
  await navigator.clipboard.writeText(event.currentTarget.dataset.url);
  event.currentTarget.textContent='Copied';
  setTimeout(()=>event.currentTarget.textContent='Copy link',1200);
});
document.getElementById('logout').addEventListener('click',async()=>{
  await fetch('/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
  window.location.reload();
});
showPackage();
updateSlugState();
syncProtectionState();
syncSubmit();
`,
  });
}

export function componentLibraryPage({ slugPrefix = 'pages.example.net/' } = {}) {
  return documentShell({
    title: 'HTML component library',
    css: `
.nav-group a[href="/components"]{background:#f1f1ee}
.components-shell{align-items:flex-start;padding-top:112px}
.components-wrap{width:min(100%,920px)}
.components-head{margin-bottom:24px}
.components-head h1{margin:0;font-size:28px;line-height:1.15;letter-spacing:-.035em}
.components-head p{max-width:580px;margin:7px 0 0;color:var(--muted)}
.component-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.component-card{
  padding:20px;background:#fff;border:1px solid var(--line);border-radius:10px;
  box-shadow:0 8px 28px rgba(0,0,0,.045);
}
.component-card.wide{grid-column:1/-1}
.component-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:15px}
.component-card h2{margin:0;font-size:15px;letter-spacing:-.015em}
.component-command{
  display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:0 10px;
  border:0;border-radius:7px;background:#f3f3f0;color:var(--muted);
  transition-property:background-color,color,scale;transition-duration:120ms;
}
.component-command:hover{background:#eaeae6;color:var(--text)}
.component-command:active{scale:.96}
.component-command code{font:11px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace}
.component-command svg{width:13px;height:13px}
.sample-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.sample-button{
  height:40px;padding:0 15px;border:0;border-radius:8px;background:var(--accent);
  color:#fff;font-weight:600;
}
.sample-button.secondary{border:1px solid var(--line);background:#fff;color:var(--text)}
.swatch{flex:1;min-width:90px}
.swatch-color{height:54px;border:1px solid var(--line);border-radius:7px}
.swatch span{display:block;margin-top:6px;color:var(--muted);font-size:11px}
.demo-field{margin-top:12px}.demo-field:first-of-type{margin-top:0}
.demo-field>label{display:block;margin-bottom:5px;color:var(--muted);font-size:12px}
.demo-field .field{padding:0;border:0}
.demo-field .slug-control input{border:0;outline:0;background:transparent}
.status-chip{display:inline-flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--line);border-radius:999px;font-size:12px}
.status-chip .status-dot{width:7px;height:7px}
.toolbar-demo-wrap{padding:18px;border-radius:8px;background:#f8f8f5;min-height:280px}
.toolbar-demo-note{margin:0 0 13px;color:var(--muted);font-size:12px}
.toolbar-demo{position:relative;display:inline-block;font-size:13px;line-height:1.3;color:#202020}
.toolbar-demo-split{display:inline-flex;box-shadow:0 12px 34px rgba(0,0,0,.12),0 2px 8px rgba(0,0,0,.05)}
.toolbar-demo-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:8px;
  height:32px;margin:0;padding:0 14px;border:0;background:#202020;color:#fff;
  font:inherit;font-weight:500;white-space:nowrap;cursor:pointer;user-select:none;
  transition:background-color 120ms ease;
}
.toolbar-demo-btn:hover{background:#343434}
.toolbar-demo-main{border-radius:8px 0 0 8px}
.toolbar-demo-toggle{
  width:32px;min-width:32px;padding:0;border-radius:0 8px 8px 0;
  border-left:1px solid rgba(255,255,255,.24);
}
.toolbar-demo-toggle svg{display:block;transition:transform 160ms cubic-bezier(.2,0,0,1)}
.toolbar-demo.open .toolbar-demo-toggle svg{transform:rotate(180deg)}
.toolbar-demo-menu{
  display:none;position:absolute;top:calc(100% + 8px);left:0;z-index:2;
  width:420px;max-width:min(420px,calc(100vw - 64px));
  padding:8px;border:1px solid rgba(0,0,0,.1);border-radius:12px;background:#fff;
  box-shadow:0 16px 40px rgba(0,0,0,.18),0 2px 8px rgba(0,0,0,.08);
  flex-direction:column;gap:2px;
}
.toolbar-demo.open .toolbar-demo-menu{display:flex}
.toolbar-demo-menu::before{content:"";position:absolute;left:0;right:0;top:-8px;height:8px}
.toolbar-demo-item{
  width:100%;display:grid;grid-template-columns:24px minmax(0,1fr);gap:12px;
  align-items:start;padding:12px 14px;border:0;border-radius:8px;
  background:transparent;color:#202020;font:inherit;text-align:left;cursor:pointer;
  transition:background-color 120ms ease;
}
.toolbar-demo-item:hover,
.toolbar-demo-item:focus-visible{background:#ebebe6;outline:none}
.toolbar-demo-item>svg{margin-top:2px;width:20px;height:20px;flex:none}
.toolbar-demo-title{display:block;font-size:14px;line-height:20px;font-weight:500;white-space:nowrap}
.toolbar-demo-description{display:block;margin-top:1px;font-size:12px;line-height:18px;color:#717171}
.report-header-demo{padding:22px;border-radius:8px;background:#f8f8f5}
.report-breadcrumbs{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:12px}
.report-breadcrumbs a{color:inherit;text-decoration:none}
.report-header-demo h3{max-width:640px;margin:14px 0 18px;font-size:24px;line-height:1.2;letter-spacing:-.03em}
.report-meta{display:flex;align-items:center;gap:9px;min-height:40px;color:var(--muted);font-size:12px}
.report-author{display:flex;align-items:center;gap:6px;color:inherit;text-decoration:none}
.report-avatar{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#202020;color:#fff;font-size:9px;font-weight:700}
.report-separator{width:4px;height:4px;border-radius:50%;background:#b6b6b1}
.report-copy{
  display:inline-flex;align-items:center;gap:7px;min-height:40px;margin-left:auto;padding:0 4px;
  border:0;background:transparent;color:var(--muted);font-size:12px;font-weight:570;
  transition-property:color,scale;transition-duration:120ms;
}
.report-copy:hover{color:var(--text)}
.report-copy:active{scale:.96}
.report-copy svg{width:15px;height:15px}
.report-toc{display:grid;gap:3px;margin:0;padding:0;list-style:none}
.report-toc-label{margin-bottom:9px;color:var(--muted);font-size:10px;font-weight:650;letter-spacing:.08em;text-transform:uppercase}
.report-toc a{display:block;padding:7px 10px;border-left:2px solid transparent;color:var(--muted);font-size:12px;text-decoration:none}
.report-toc a.active{border-left-color:var(--text);color:var(--text);font-weight:600}
.report-table{width:100%;border-collapse:collapse;font-size:12px}
.report-table th,.report-table td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left}
.report-table th{background:#f3f3f0;font-weight:650}
.report-table tr:last-child td{border-bottom:0}
.report-callout{overflow:hidden;border-radius:8px;background:#f3f3f0}
.report-callout-visual{height:80px;background:linear-gradient(135deg,#dce9ff,#f4dce8)}
.report-callout-body{padding:15px}
.report-callout h3{margin:0;font-size:15px}
.report-callout p{margin:7px 0 14px;color:var(--muted);font-size:12px}
@media(max-width:700px){
  .component-grid{grid-template-columns:1fr}
  .component-card.wide{grid-column:auto}
  .component-heading{align-items:flex-start;flex-direction:column;gap:8px}
  .report-meta{align-items:flex-start;flex-wrap:wrap}
  .report-copy{margin-left:0}
}
`,
    body: `${loggedInHeader()}
<div class="shell components-shell">
  <main class="components-wrap">
    <header class="components-head">
      <h1>Component library</h1>
      <p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Copy a component command for reuse in page interfaces.</p>
    </header>
    <div class="component-grid">
      <section class="component-card" id="colors">
        <div class="component-heading">
          <h2>Color palette</h2>
          <button class="component-command" type="button" data-copy-command="/component color-palette" aria-label="Copy color palette command">
            <code>/component color-palette</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="sample-row">
          <div class="swatch"><div class="swatch-color" style="background:#202020"></div><span>Text · #202020</span></div>
          <div class="swatch"><div class="swatch-color" style="background:#f6f6f3"></div><span>Canvas · #f6f6f3</span></div>
          <div class="swatch"><div class="swatch-color" style="background:#2563eb"></div><span>Protected · #2563eb</span></div>
        </div>
      </section>
      <section class="component-card" id="actions">
        <div class="component-heading">
          <h2>Action buttons</h2>
          <button class="component-command" type="button" data-copy-command="/component action-buttons" aria-label="Copy action buttons command">
            <code>/component action-buttons</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="sample-row">
          <button class="sample-button" type="button">Primary action</button>
          <button class="sample-button secondary" type="button">Secondary</button>
          <button class="icon-btn" type="button" aria-label="Add item">${ICON_PLUS}</button>
        </div>
      </section>
      <section class="component-card" id="inputs">
        <div class="component-heading">
          <h2>Report inputs</h2>
          <button class="component-command" type="button" data-copy-command="/component report-inputs" aria-label="Copy report inputs command">
            <code>/component report-inputs</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="demo-field">
          <label for="component-slug">Page link slug</label>
          <div class="slug-control">
            <span class="slug-prefix" aria-hidden="true">${escapeHtml(slugPrefix)}</span>
            <input id="component-slug" type="text" value="lorem-ipsum-page" readonly>
          </div>
        </div>
        <div class="demo-field">
          <label for="component-password">Password</label>
          <div class="field">
            <div class="password-control">
              <input id="component-password" type="password" value="example-password" readonly>
              ${PASSWORD_TOGGLE}
            </div>
          </div>
        </div>
      </section>
      <section class="component-card" id="status">
        <div class="component-heading">
          <h2>Status indicators</h2>
          <button class="component-command" type="button" data-copy-command="/component status-indicators" aria-label="Copy status indicators command">
            <code>/component status-indicators</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="sample-row">
          <span class="status-chip"><span class="status-dot" aria-hidden="true"></span>Logged in</span>
          <span class="status-chip"><span class="status-dot" style="background:#2563eb" aria-hidden="true"></span>Password protected</span>
        </div>
      </section>
      <section class="component-card wide" id="report-toolbar">
        <div class="component-heading">
          <h2>Report toolbar</h2>
          <button class="component-command" type="button" data-copy-command="/component report-toolbar" aria-label="Copy report toolbar command">
            <code>/component report-toolbar</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="toolbar-demo-wrap">
          <p class="toolbar-demo-note">Lorem ipsum dolor sit amet — click the chevron to open; closes when you move away.</p>
          <div class="toolbar-demo" data-toolbar-demo aria-label="Page toolbar example">
            <div class="toolbar-demo-split">
              <button class="toolbar-demo-btn toolbar-demo-main" type="button" data-toolbar-demo-copy>
                <svg fill="none" height="12" stroke="currentColor" stroke-width="1.5" viewBox="0 0 16 16" width="12" aria-hidden="true"><rect height="9" rx="1.5" width="9" x="5" y="5"></rect><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"></path></svg>
                <span data-toolbar-demo-label>Copy link</span>
              </button>
              <button class="toolbar-demo-btn toolbar-demo-toggle" type="button" data-toolbar-demo-toggle aria-expanded="false" aria-haspopup="menu" aria-label="More page actions">
                <svg aria-hidden="true" fill="none" height="14" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" viewBox="0 0 24 24" width="14"><path d="m6 9 6 6 6-6"></path></svg>
              </button>
            </div>
            <div class="toolbar-demo-menu" data-toolbar-demo-menu role="menu" aria-label="Page actions" hidden>
              <button class="toolbar-demo-item" type="button" role="menuitem" data-toolbar-demo-copy>
                <svg fill="none" height="20" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><rect height="13" rx="2" width="13" x="8" y="8"></rect><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"></path></svg>
                <span><span class="toolbar-demo-title">Copy link</span><span class="toolbar-demo-description">Lorem ipsum dolor sit amet</span></span>
              </button>
              <button class="toolbar-demo-item" type="button" role="menuitem">
                <svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"></path><path d="M5 21h14"></path></svg>
                <span><span class="toolbar-demo-title">Download HTML</span><span class="toolbar-demo-description">Consectetur adipiscing elit</span></span>
              </button>
              <button class="toolbar-demo-item" type="button" role="menuitem">
                <svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" viewBox="0 0 24 24" width="20" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><path d="M6 14h12v7H6z"></path></svg>
                <span><span class="toolbar-demo-title">Print or save PDF</span><span class="toolbar-demo-description">Sed do eiusmod tempor</span></span>
              </button>
            </div>
          </div>
        </div>
      </section>
      <section class="component-card wide" id="report-header">
        <div class="component-heading">
          <h2>Report header</h2>
          <button class="component-command" type="button" data-copy-command="/component report-header" aria-label="Copy report header command">
            <code>/component report-header</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="report-header-demo">
          <div class="report-breadcrumbs">
            <a href="#">Lorem</a><span>/</span><a href="#">Ipsum</a>
          </div>
          <h3>Lorem ipsum dolor sit amet, consectetur adipiscing elit</h3>
          <div class="report-meta">
            <a class="report-author" href="#">
              <span class="report-avatar" aria-hidden="true">LI</span>
              <span>Lorem Ipsum</span>
            </a>
            <span class="report-separator" aria-hidden="true"></span>
            <time datetime="2026-01-01">Jan 1, 2026</time>
            <span class="report-separator" aria-hidden="true"></span>
            <span>5 min read</span>
            <button class="report-copy" type="button" data-copy-page>
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/>
                <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/>
              </svg>
              <span data-copy-label>Copy link</span>
            </button>
          </div>
        </div>
      </section>
      <section class="component-card" id="section-navigation">
        <div class="component-heading">
          <h2>Section navigation</h2>
          <button class="component-command" type="button" data-copy-command="/component section-navigation" aria-label="Copy section navigation command">
            <code>/component section-navigation</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="report-toc-label">Jump to section</div>
        <ol class="report-toc">
          <li><a class="active" href="#">Lorem ipsum</a></li>
          <li><a href="#">Dolor sit amet</a></li>
          <li><a href="#">Consectetur elit</a></li>
          <li><a href="#">Sed do eiusmod</a></li>
        </ol>
      </section>
      <section class="component-card" id="sidebar-callout">
        <div class="component-heading">
          <h2>Sidebar callout</h2>
          <button class="component-command" type="button" data-copy-command="/component sidebar-callout" aria-label="Copy sidebar callout command">
            <code>/component sidebar-callout</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <div class="report-callout">
          <div class="report-callout-visual" aria-hidden="true"></div>
          <div class="report-callout-body">
            <h3>Lorem ipsum dolor sit</h3>
            <p>Ut enim ad minim veniam, quis nostrud exercitation ullamco.</p>
            <button class="sample-button" type="button">Lorem action</button>
          </div>
        </div>
      </section>
      <section class="component-card wide" id="comparison-table">
        <div class="component-heading">
          <h2>Comparison table</h2>
          <button class="component-command" type="button" data-copy-command="/component comparison-table" aria-label="Copy comparison table command">
            <code>/component comparison-table</code>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.7"/></svg>
          </button>
        </div>
        <table class="report-table">
          <thead><tr><th>Item</th><th>Description</th><th>Value</th></tr></thead>
          <tbody>
            <tr><td>Lorem</td><td>Dolor sit amet</td><td>Alpha</td></tr>
            <tr><td>Ipsum</td><td>Consectetur adipiscing</td><td>Beta</td></tr>
            <tr><td>Dolor</td><td>Sed do eiusmod</td><td>Gamma</td></tr>
          </tbody>
        </table>
      </section>
    </div>
  </main>
</div>`,
    script: `
for(const button of document.querySelectorAll('[data-copy-page]')){
  button.addEventListener('click',async()=>{
    const label=button.querySelector('[data-copy-label]');
    try{
      await navigator.clipboard.writeText(window.location.href);
      label.textContent='Copied';
    }catch{
      label.textContent='Copy failed';
    }
    setTimeout(()=>label.textContent='Copy link',1200);
  });
}
for(const button of document.querySelectorAll('[data-copy-command]')){
  button.addEventListener('click',async()=>{
    const command=button.dataset.copyCommand;
    const code=button.querySelector('code');
    try{
      await navigator.clipboard.writeText(command);
      code.textContent='Copied';
    }catch{
      code.textContent='Copy failed';
    }
    setTimeout(()=>code.textContent=command,1200);
  });
}
(()=>{
  const demo=document.querySelector('[data-toolbar-demo]');
  if(!demo)return;
  const toggle=demo.querySelector('[data-toolbar-demo-toggle]');
  const menu=demo.querySelector('[data-toolbar-demo-menu]');
  let closeTimer=0;
  function setOpen(open){
    clearTimeout(closeTimer);
    closeTimer=0;
    demo.classList.toggle('open',open);
    menu.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  }
  toggle.addEventListener('click',event=>{
    event.stopPropagation();
    setOpen(!demo.classList.contains('open'));
  });
  demo.addEventListener('pointerleave',()=>{
    if(!demo.classList.contains('open'))return;
    closeTimer=setTimeout(()=>setOpen(false),160);
  });
  demo.addEventListener('pointerenter',()=>clearTimeout(closeTimer));
  document.addEventListener('pointerdown',event=>{
    if(!demo.contains(event.target))setOpen(false);
  });
  for(const button of demo.querySelectorAll('[data-toolbar-demo-copy]')){
    button.addEventListener('click',async event=>{
      event.stopPropagation();
      const label=demo.querySelector('[data-toolbar-demo-label]');
      try{await navigator.clipboard.writeText(window.location.href)}catch{}
      if(label){
        const previous=label.textContent;
        label.textContent='Copied';
        setTimeout(()=>{label.textContent=previous||'Copy link'},1200);
      }
      setOpen(false);
    });
  }
  for(const item of menu.querySelectorAll('[role="menuitem"]:not([data-toolbar-demo-copy])')){
    item.addEventListener('click',()=>setOpen(false));
  }
})();
`,
  });
}

export function pagePasswordPage({ slug }) {
  return documentShell({
    title: 'Protected page',
    head: `<meta name="report-slug" content="${escapeHtml(slug)}">`,
    css: `
.auth-intro{padding:28px 22px 8px}
.auth-intro h1{margin:0;font-size:22px;letter-spacing:-.03em;font-weight:650}
.auth-intro p{margin:8px 0 0;color:var(--muted);font-size:14px}
.auth-form .panel-foot{border-top:0;padding-top:10px}
`,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>Password</h1>
      <p>Enter the shared password to view this page.</p>
    </div>
    <form id="unlock-form" class="auth-form">
      <div class="field">
        <label for="password">Password</label>
        <div class="password-control">
          <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
          ${PASSWORD_TOGGLE}
        </div>
      </div>
      <p class="error" id="error" role="alert" aria-live="polite"></p>
      <div class="panel-foot">
        <button class="pill block" type="submit">Continue</button>
      </div>
    </form>
  </main>
</div>`,
    script: `
const form=document.getElementById('unlock-form'),button=form.querySelector('button'),error=document.getElementById('error'),reportSlug=document.querySelector('meta[name="report-slug"]').content;
form.addEventListener('submit',async(event)=>{event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';try{const response=await fetch('/'+encodeURIComponent(reportSlug)+'/unlock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');window.location.reload()}catch(problem){error.textContent=problem.message||'Could not open the page.';form.password.select();button.disabled=false;button.textContent='Continue'}});
`,
  });
}
