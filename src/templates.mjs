import { BRAND_MARK, BRAND_NAME } from "./brand.mjs";
import { GALLERY_CSS, GALLERY_HEAD, GALLERY_SCRIPT, galleryBody } from "./components/gallery.mjs";
import { readFileSync } from "node:fs";
import { facetOptions, uploadFacets } from "./upload-facets.mjs";

// Search and filter for the Recent uploads list, inlined into /upload's script.
export const RECENT_FILTER_SCRIPT = readFileSync(
  new URL("./recent-filter.browser.js", import.meta.url),
  "utf8",
);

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
  --warn:#d97706;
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
.brand svg{width:44px;height:44px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.08))}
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
.nav-account{max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.status-dot{width:8px;height:8px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 3px rgba(31,114,88,.12)}
.status-dot.warn{background:var(--warn);box-shadow:0 0 0 3px rgba(217,119,6,.16)}
.status-dot.down{background:var(--danger);box-shadow:0 0 0 3px rgba(180,35,66,.16)}
.status-dot.off,.status-dot.unknown{background:#c8c8c8;box-shadow:0 0 0 3px rgba(0,0,0,.05)}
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
  position:absolute;top:0;right:0;z-index:1;display:grid;place-items:center;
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
const ICON_PEN = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15.3 4.7l4 4L8.6 19.4 4 20l.6-4.6L15.3 4.7Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.2 6.8l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ICON_COPY = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" stroke-width="1.5"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9 7V4.5h6V7M7 7l.7 12h8.6L17 7M10 10.5v5M14 10.5v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_SEARCH = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ICON_FILTER = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6.5h16M7 12h10M10 17.5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ICON_CHEVRON = `<svg class="chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_FOLDER_PLUS = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h4l2 2h6A2.5 2.5 0 0 1 20.5 9.5v7A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5v-9Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10.5v5M9.5 13h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;
const PASSWORD_TOGGLE = `<button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false">
  <svg class="eye" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.8 12s3.2-5 9.2-5 9.2 5 9.2 5-3.2 5-9.2 5-9.2-5-9.2-5Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.3" stroke="currentColor" stroke-width="1.7"/></svg>
  <svg class="eye-off" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m4 4 16 16M10.6 7.1A10.6 10.6 0 0 1 12 7c6 0 9.2 5 9.2 5a14.8 14.8 0 0 1-2.3 2.8M14.1 16.7c-.7.2-1.4.3-2.1.3-6 0-9.2-5-9.2-5a14.5 14.5 0 0 1 3-3.4M9.9 9.9a3 3 0 0 0 4.2 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>`;

const PASSWORD_VISIBILITY_SCRIPT = `
for(const toggle of document.querySelectorAll('[data-password-toggle]')){
  toggle.addEventListener('click',(event)=>{
    event.preventDefault();
    event.stopPropagation();
    const input=toggle.closest('.password-control')?.querySelector('input')
      ||toggle.previousElementSibling;
    if(!input||input.tagName!=='INPUT')return;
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
  return `<a class="brand" href="/upload" aria-label="Go to report uploader">${BRAND_MARK}<span>${BRAND_NAME}</span></a>`;
}

/** `account` is the Google address when the session came from team sign-in. */
function loggedInHeader({ account = null } = {}) {
  const state = account
    ? `<span class="nav-account" title="${escapeHtml(account)}">Signed in as ${escapeHtml(account)}</span>`
    : '<span>Logged in</span>';
  return `${brand()}
<nav class="top-nav" aria-label="Account navigation">
  <div class="nav-group">
    <a href="/upload/admin">Admin</a>
    <a href="/html/components">Component library</a>
  </div>
  <div class="nav-state"><span class="status-dot" aria-hidden="true"></span>${state}</div>
</nav>`;
}

// Google's "G" mark, as used on "Sign in with Google" buttons.
const GOOGLE_MARK = `<svg viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72A5.41 5.41 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>`;

const AUTH_CSS = `
.auth-intro{padding:28px 22px 8px}
.auth-intro h1{margin:0;font-size:22px;letter-spacing:-.03em;font-weight:650}
.auth-intro p{margin:8px 0 0;color:var(--muted);font-size:14px}
.auth-form .panel-foot{border-top:0;padding-top:10px}
.auth-notice{margin:0;padding:4px 22px 10px;color:var(--danger);font-size:var(--font-size-label);line-height:1.4}
.auth-note{margin:0;padding:4px 22px 10px;color:var(--muted);font-size:var(--font-size-label);line-height:1.4}
.team-sso{display:grid;gap:12px;padding:6px 18px 18px}
.team-sso-label{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:var(--font-size-label)}
.team-sso-label::before,.team-sso-label::after{content:"";flex:1;height:1px;background:var(--line)}
.google-button{
  display:flex;align-items:center;justify-content:center;gap:10px;height:44px;
  border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--text);
  font-size:var(--font-size-control);font-weight:600;line-height:1;text-decoration:none;
  transition-property:background-color,scale;transition-duration:120ms;
}
.google-button:hover{background:#f7f7f7}
.google-button:active{scale:.96}
.google-button svg{width:18px;height:18px;flex:none}
a.pill{display:grid;place-items:center;text-decoration:none}
`;

/** Shown on password prompts when team sign-in can open the page. */
function teamSignInBlock(googleSignInUrl) {
  if (!googleSignInUrl) return '';
  // A link, not a form: the page CSP limits form targets to this host.
  return `<div class="team-sso">
      <span class="team-sso-label">On the team?</span>
      <a class="google-button" href="${escapeHtml(googleSignInUrl)}">${GOOGLE_MARK}<span>Sign in with Google</span></a>
    </div>`;
}

function teamNoticeLine(notice) {
  if (!notice) return '';
  let message;
  if (notice.reason === 'refused') {
    message = notice.email
      ? `${notice.email} is not a team Google account. Use the password, or sign in with your team Google account.`
      : 'That Google account is not a team account. Use the password instead.';
  } else if (notice.reason === 'cancelled') {
    message = 'Google sign-in was cancelled. Use the password, or try again.';
  } else {
    message = "Google sign-in didn't finish. Try again, or use the password.";
  }
  return `<p class="auth-notice" role="status">${escapeHtml(message)}</p>`;
}

export function loginPage({ googleSignInUrl = null, notice = null } = {}) {
  return documentShell({
    title: 'Report uploader access',
    css: `${AUTH_CSS}
.auth-form .field{border-bottom:1px solid var(--line)}
`,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>Password</h1>
      <p>Enter the shared upload password to publish a report.</p>
    </div>
    ${teamNoticeLine(notice)}
    <form id="login-form" class="auth-form">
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
    ${teamSignInBlock(googleSignInUrl)}
  </main>
</div>`,
    script: `
const form=document.getElementById('login-form'),button=form.querySelector('button[type="submit"]'),error=document.getElementById('error');
form.addEventListener('submit',async(event)=>{
  event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';
  try{
    const response=await fetch('/upload/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});
    if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');
    window.location.reload();
  }catch(problem){error.textContent=problem.message||'Could not sign in.';form.password.select();button.disabled=false;button.textContent='Continue'}
});`,
  });
}

export function adminLoginPage() {
  return documentShell({
    title: 'Report admin access',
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
      <p>Enter the admin password to manage reports.</p>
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
const form=document.getElementById('admin-login-form'),button=form.querySelector('button[type="submit"]'),error=document.getElementById('error');
form.addEventListener('submit',async(event)=>{
  event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';
  try{
    const response=await fetch('/upload/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});
    if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');
    window.location.reload();
  }catch(problem){error.textContent=problem.message||'Could not sign in.';form.password.select();button.disabled=false;button.textContent='Continue'}
});`,
  });
}

/** Dashboard chrome for the admin page. */
const ADMIN_SHARED_CSS = `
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
.empty-state{margin:0;padding:24px 20px;color:var(--muted);font-size:14px}
`;

const TEAM_REFUSAL_REASONS = {
  'not-workspace': 'not a Google Workspace account',
  'other-workspace': "another organization's Workspace",
  'email-unverified': 'email address not verified',
  'email-domain': 'email outside the allowed domains',
  'no-email': 'no email address on the account',
};

function eventDotClass(action) {
  if (action === 'delete' || action === 'team-sign-in-refused') return 'delete';
  if ([
    'assign-client', 'replace', 'set-password', 'set-team-sso', 'team-sign-in',
    'update-details', 'set-client-password',
  ].includes(action)) {
    return 'assign';
  }
  return 'publish';
}

export function adminDashboardPage({
  csrfToken,
  reports = [],
  clients = [],
  clientDirectoryAvailable = true,
  events = [],
  hasMoreEvents = false,
  eventsOffset = 0,
}) {
  const safeReports = Array.isArray(reports) ? reports : [];
  const safeClients = (Array.isArray(clients) ? clients : [])
    .map((client) => ({
      slug: String(client?.slug ?? ''),
      name: String(client?.name ?? client?.slug ?? ''),
    }))
    .filter((client) => client.slug && client.name);
  const clientNames = new Map(safeClients.map((client) => [client.slug, client.name]));
  const safeEvents = Array.isArray(events) ? events : [];
  const nextOffset =
    Math.max(0, Number.isFinite(Number(eventsOffset)) ? Math.trunc(Number(eventsOffset)) : 0) +
    safeEvents.length;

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
      const clientSlug = report?.clientSlug ? String(report.clientSlug) : '';
      const clientName = clientSlug
        ? clientNames.get(clientSlug) ?? clientSlug
        : '';
      const clientOptions = [
        '<option value="">No client</option>',
        ...safeClients.map((client) => (
          `<option value="${escapeHtml(client.slug)}"${client.slug === clientSlug ? ' selected' : ''}>${escapeHtml(client.name)}</option>`
        )),
      ];
      if (clientSlug && !clientNames.has(clientSlug)) {
        clientOptions.push(
          `<option value="${escapeHtml(clientSlug)}" selected>${escapeHtml(clientSlug)} (inactive)</option>`,
        );
      }
      if (!clientDirectoryAvailable) {
        clientOptions.length = 0;
        clientOptions.push('<option value="">Client list unavailable</option>');
      }
      const base = report?.kind === 'guide' ? 'guides' : 'reports';
      return `<li class="admin-row">
  <div class="admin-main">
    <a class="report-link" href="/${base}/${encodeURIComponent(slug)}/">${escapeHtml(slug)}</a>
    <span>${report?.kind === 'guide' ? 'Guide · ' : ''}${escapeHtml(fileCount)} ${fileCount === 1 ? 'file' : 'files'} · ${escapeHtml(formatBytes(totalBytes))}${clientName ? ` · ${escapeHtml(clientName)}` : ''}</span>
  </div>
  <div class="admin-meta">
    <span>${escapeHtml(formatDate(createdAt))}</span>
    <span>${isProtected ? 'Protected' : 'Public'}</span>
  </div>
  <div class="admin-row-actions">
    <label class="report-action client-assignment${clientSlug ? ' assigned' : ''}${!clientDirectoryAvailable ? ' unavailable' : ''}" title="${clientName ? `Client: ${escapeHtml(clientName)}` : 'Add to client folder'}">
      ${ICON_FOLDER_PLUS}
      <select data-client-assignment data-slug="${escapeHtml(slug)}" data-current-client="${escapeHtml(clientSlug)}" aria-label="Choose client for ${escapeHtml(slug)}"${!clientDirectoryAvailable ? ' disabled' : ''}>
        ${clientOptions.join('')}
      </select>
    </label>
    <a class="report-action open-report" href="/${base}/${encodeURIComponent(slug)}/" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(slug)}" title="Open ${report?.kind === 'guide' ? 'guide' : 'report'}">${ICON_EXTERNAL_LINK}</a>
    <button class="report-action delete-report" type="button" data-slug="${escapeHtml(slug)}" aria-label="Delete ${escapeHtml(slug)}" title="Delete report">${ICON_TRASH}</button>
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
      const actor = String(event?.actor ?? '');
      const byUploader = actor === 'uploader' ? ' (uploader)' : '';
      if (action === 'delete') {
        label = `Deleted ${slug}${byUploader}`;
        detail = `${formatDate(timestamp)} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)}`;
      } else if (action === 'replace') {
        label = `Replaced ${slug}${actor === 'admin' ? ' (admin)' : event?.teamReplace ? ' (teammate)' : ''}`;
        detail = `${formatDate(timestamp)} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)}`;
      } else if (action === 'assign-client') {
        const assignedClientSlug = event?.clientSlug ? String(event.clientSlug) : '';
        const assignedClientName = assignedClientSlug
          ? clientNames.get(assignedClientSlug) ?? assignedClientSlug
          : '';
        label = assignedClientName
          ? `Assigned ${slug} to ${assignedClientName}`
          : `Removed ${slug} from its client folder`;
        detail = formatDate(timestamp);
      } else if (action === 'set-password') {
        const wasProtected = Boolean(event?.previouslyProtected);
        const isProtected = Boolean(event?.protected);
        const verb = !isProtected
          ? 'Removed the viewer password from'
          : wasProtected ? 'Changed the viewer password for' : 'Added a viewer password to';
        label = `${verb} ${slug}${actor === 'admin' ? ' (admin)' : byUploader}`;
        detail = formatDate(timestamp);
      } else if (action === 'set-team-sso') {
        label = event?.team_sso === false
          ? `Made ${slug} password-only`
          : `Let team Google sign-in open ${slug}`;
        label += actor === 'admin' ? ' (admin)' : byUploader;
        detail = formatDate(timestamp);
      } else if (action === 'team-sign-in') {
        const email = String(event?.email ?? 'A teammate');
        label = slug ? `${email} signed in with Google to open ${slug}` : `${email} signed in with Google`;
        detail = formatDate(timestamp);
      } else if (action === 'update-details') {
        const changed = Array.isArray(event?.changed) ? event.changed.join(', ') : 'details';
        label = `Updated ${changed} on ${slug}${actor === 'admin' ? ' (admin)' : byUploader}`;
        detail = formatDate(timestamp);
      } else if (action === 'set-client-password') {
        const eventClient = String(event?.clientSlug ?? '');
        const eventClientName = clientNames.get(eventClient) ?? eventClient;
        const wasProtected = Boolean(event?.previouslyProtected);
        label = !event?.protected
          ? `Removed the client password for ${eventClientName}`
          : wasProtected
            ? `Changed the client password for ${eventClientName}`
            : `Added a client password for ${eventClientName}`;
        detail = formatDate(timestamp);
      } else if (action === 'team-sign-in-refused') {
        label = `Refused Google sign-in for ${event?.email ? String(event.email) : 'an account without an email'}`;
        const reason = TEAM_REFUSAL_REASONS[String(event?.reason ?? '')] ?? 'not a team account';
        detail = `${formatDate(timestamp)} · ${reason}${slug ? ` · ${slug}` : ''}`;
      } else {
        label = `Published ${slug}`;
        detail = `${formatDate(timestamp)} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes)}`;
      }
      return `<li class="event-row">
  <span class="event-dot ${eventDotClass(action)}" aria-hidden="true"></span>
  <div>
    <strong>${escapeHtml(label)}</strong>
    <span>${escapeHtml(detail)}</span>
  </div>
</li>`;
    })
    .join('');

  return documentShell({
    title: 'Report admin',
    head: `<meta name="csrf-token" content="${escapeHtml(csrfToken)}">`,
    css: `${ADMIN_SHARED_CSS}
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
.client-assignment{position:relative;overflow:hidden;cursor:pointer}
.client-assignment.assigned{border-color:rgba(37,99,235,.22);background:#eff6ff;color:#2563eb}
.client-assignment:hover{background:#f1f5f9}
.client-assignment.assigned:hover{background:#e4efff}
.client-assignment.unavailable{cursor:not-allowed;opacity:.45}
.client-assignment select{
  position:absolute;inset:0;width:100%;height:100%;margin:0;
  border:0;opacity:0;cursor:pointer;font-size:16px;
}
.client-assignment select:disabled{cursor:not-allowed}
.delete-report{border-color:rgba(180,35,66,.24);color:var(--danger)}
.delete-report:hover{border-color:rgba(180,35,66,.38);background:#fff2f4}
.delete-report:disabled{cursor:wait;opacity:.5}
.event-row{display:flex;align-items:flex-start;gap:12px;padding:14px 20px;border-bottom:1px solid var(--line)}
.event-row strong{display:block;font-size:14px;font-weight:580}
.event-dot{flex:0 0 auto;width:8px;height:8px;margin-top:6px;border-radius:50%;background:var(--ok)}
.event-dot.delete{background:var(--danger)}
.event-dot.assign{background:#2563eb}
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
        <h1>Reports</h1>
        <p>Manage published report packages.</p>
      </div>
      <div class="admin-actions">
        <a class="text-link" href="/upload">Upload</a>
        <button class="quiet-button" id="admin-logout" type="button">Sign out</button>
      </div>
    </header>
    <p class="admin-error" id="admin-error" role="alert" aria-live="polite"></p>
    <section class="admin-card" aria-labelledby="reports-heading">
      <div class="section-head">
        <h2 id="reports-heading">Published reports</h2>
        <span>${escapeHtml(safeReports.length)} total</span>
      </div>
      ${
        reportRows
          ? `<ul class="admin-list">${reportRows}</ul>`
          : '<p class="empty-state">No reports published yet.</p>'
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
for(const select of document.querySelectorAll('[data-client-assignment]')){
  select.addEventListener('change',async()=>{
    const slug=select.dataset.slug;
    const previous=select.dataset.currentClient;
    const clientSlug=select.value||null;
    if((clientSlug||'')===previous)return;
    adminError.textContent='';
    select.disabled=true;
    try{
      const response=await fetch('/upload/admin/reports/'+encodeURIComponent(slug)+'/client',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify({clientSlug})
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.message||'The client folder could not be updated.');
      window.location.reload();
    }catch(problem){
      adminError.textContent=problem.message||'The client folder could not be updated.';
      select.value=previous;
      select.disabled=false;
    }
  });
}
for(const button of document.querySelectorAll('.delete-report')){
  button.addEventListener('click',async()=>{
    const slug=button.dataset.slug;
    if(!window.confirm('Delete report "'+slug+'"? This cannot be undone.'))return;
    adminError.textContent='';
    button.disabled=true;
    button.setAttribute('aria-label','Deleting '+slug);
    button.title='Deleting report';
    try{
      const response=await fetch('/upload/admin/reports/'+encodeURIComponent(slug),{method:'DELETE',headers:{'X-CSRF-Token':csrf}});
      if(!response.ok)throw new Error('The report could not be deleted.');
      window.location.reload();
    }catch(problem){
      adminError.textContent=problem.message||'The report could not be deleted.';
      button.disabled=false;
      button.setAttribute('aria-label','Delete '+slug);
      button.title='Delete report';
    }
  });
}
document.getElementById('admin-logout').addEventListener('click',async()=>{
  const response=await fetch('/upload/admin/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
  if(response.ok)window.location.reload();
  else adminError.textContent='Could not sign out.';
});`,
  });
}

/** "Northwind · weekly · 2026-11-27 · Title" under a report's slug when it has details. */
function reportDetailsLine(report) {
  const parts = [report?.clientSlug, report?.reportType, report?.reportDate, report?.title]
    .filter((part) => typeof part === 'string' && part)
    .map((part) => escapeHtml(part));
  return parts.length ? `\n      <span class="recent-details">${parts.join(' · ')}</span>` : '';
}

/**
 * The client's password beside each of its reports: a lock chip named after
 * the client that reveals and copies it like a report's viewer password. A
 * password set before it was kept (hash only) shows that it cannot be shown.
 */
function clientPasswordCell(report, clientPasswords) {
  const clientSlug = report?.kind === 'guide' ? null : report?.clientSlug;
  const state = clientSlug && clientPasswords ? clientPasswords[clientSlug] : null;
  if (!state) return '';
  const client = escapeHtml(clientSlug);
  const stored = Boolean(state.stored) && Boolean(state.visible);
  const hint = !state.visible
    ? 'Sign in with the upload password to see it'
    : state.stored
      ? ''
      : 'Not stored — an admin has to set it again';
  const label = stored
    ? `Show client password for ${client}`
    : `Client password for ${client}: ${escapeHtml(hint)}`;
  const title = stored ? 'Show client password' : `Client password set. ${escapeHtml(hint)}`;
  return `<div class="recent-secret recent-client-secret" data-client-secret="${client}" data-secret-stored="${stored ? 'true' : 'false'}">
    <button type="button" class="recent-lock recent-client-lock" aria-label="${label}" title="${title}" aria-expanded="false">${ICON_LOCK_CLOSED}<span>${client}</span></button>
    <div class="secret-reveal">
      <div class="secret-field">
        <span class="secret-text"><code class="secret-value${stored ? '' : ' secret-hint'}" aria-live="polite">${stored ? '…' : escapeHtml(hint)}</code></span>${stored ? `
        <button type="button" class="secret-copy" aria-label="Copy client password for ${client}"><span data-copy-label>Copy</span>${ICON_COPY}</button>` : ''}
      </div>
    </div>
  </div>`;
}

export function uploadPage({
  csrfToken,
  maxBytes,
  recentReports = [],
  clientPasswords = {},
  account = null,
  teamSsoAvailable = false,
  // The host this page is served from, shown before the slug.
  publicHost = '',
  // Every configured client: the list matches upload slugs against them.
  clients = [],
  // The clients the form offers, and whether the client list loaded.
  activeClients = [],
  clientDirectoryAvailable = false,
}) {
  const maxMb = Math.floor(maxBytes / 1024 / 1024);
  const reports = Array.isArray(recentReports) ? recentReports : [];
  const knownClients = Array.isArray(clients) ? clients : [];
  const formClients = Array.isArray(activeClients) ? activeClients : [];
  // Client, type and audience of each upload: stored, or read from the slug.
  const facetsList = reports.map((report) => uploadFacets(report, knownClients));
  const filterOptions = facetOptions(facetsList);
  const optionTags = (options) => options
    .map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)} (${option.count})</option>`)
    .join('');
  // Types the form suggests: the ones in use plus the usual ones. "guide" is a kind, not a type.
  const typeSuggestions = [...new Set([
    'weekly', 'monthly', 'plan', 'audit', 'review', 'mockup',
    ...filterOptions.types.map((option) => option.value),
  ])].filter((type) => type !== 'guide' && type !== 'other').sort();
  const historyRows = reports
    .map((report, index) => {
      const reportSlug = String(report?.slug ?? '');
      const reportKind = report?.kind === 'guide' ? 'guide' : 'report';
      const facets = facetsList[index];
      const searchText = [
        reportSlug, facets.client, facets.clientName, facets.type, facets.typeLabel,
        facets.audience, report?.title, report?.reportDate, reportKind,
      ].filter((part) => typeof part === 'string' && part).join(' ').toLowerCase();
      const reportBase = reportKind === 'guide' ? 'guides' : 'reports';
      const fileCount = Math.max(0, Math.trunc(Number(report?.fileCount ?? 0) || 0));
      const createdAt = String(report?.createdAt ?? '');
      const updatedAt = String(report?.updatedAt ?? '');
      const shownAt = updatedAt || createdAt;
      const owned = Boolean(report?.owned);
      const ownedActions = owned
        ? `<button type="button" class="recent-action recent-delete" data-delete-slug="${escapeHtml(reportSlug)}" aria-label="Delete ${escapeHtml(reportSlug)}" title="Delete report">${ICON_TRASH}</button>`
        : '';
      const passwordStored = Boolean(report?.passwordStored);
      const isProtected = Boolean(report?.protected);
      const lockLabel = !isProtected
        ? `Add a viewer password to ${escapeHtml(reportSlug)}`
        : passwordStored
          ? `Show viewer password for ${escapeHtml(reportSlug)}`
          : owned
            ? `Set a new viewer password for ${escapeHtml(reportSlug)}`
            : 'Password protected — viewer password not stored';
      const lockTitle = !isProtected
        ? 'Add a viewer password'
        : passwordStored
          ? 'Show viewer password'
          : owned
            ? 'Viewer password not stored — set a new one'
            : 'Viewer password not stored (uploaded before reveal was enabled)';
      // Lock lives outside the preview <button> so the chips are not nested controls.
      // Owners edit the viewer password inline: the pen turns the field into an
      // input (typed over the faded current value) and the Copy button into Save.
      // Nothing else in the row moves or resizes between the two modes.
      const placeholder = passwordStored ? '…' : isProtected ? 'Not stored' : 'No password';
      const secretCell = isProtected || owned
        ? `<div class="recent-secret" data-secret-slug="${escapeHtml(reportSlug)}" data-secret-stored="${passwordStored ? 'true' : 'false'}" data-secret-protected="${isProtected ? 'true' : 'false'}" data-secret-owned="${owned ? 'true' : 'false'}">
    <button type="button" class="recent-lock${isProtected ? '' : ' recent-lock-open'}" aria-label="${lockLabel}" title="${lockTitle}"${passwordStored ? ' aria-expanded="false"' : ''}>${isProtected ? ICON_LOCK_CLOSED : ICON_LOCK_OPEN}</button>${passwordStored || owned ? `
    <div class="secret-reveal">
      <form class="secret-field">
        <span class="secret-text">
          <code class="secret-value" aria-live="polite">${placeholder}</code>${owned ? `
          <input type="text" class="secret-input" hidden size="1" minlength="8" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="New viewer password for ${escapeHtml(reportSlug)}">` : ''}
        </span>
        <button type="button" class="secret-copy" aria-label="Copy viewer password for ${escapeHtml(reportSlug)}"><span data-copy-label>Copy</span>${ICON_COPY}</button>
      </form>${owned ? `
      <button type="button" class="secret-pen" aria-label="Change viewer password for ${escapeHtml(reportSlug)}" title="Change viewer password" aria-pressed="false">${ICON_PEN}</button>` : ''}
    </div>` : ''}
  </div>`
        : '';
      const clientCell = clientPasswordCell(report, clientPasswords);
      const secrets = clientCell || secretCell
        ? `<div class="recent-secrets">${clientCell}${secretCell}</div>`
        : '<span class="recent-lock-spacer" aria-hidden="true"></span>';
      return `<li class="recent-item${owned ? ' owned' : ''}" data-kind="${reportKind}" data-type="${escapeHtml(facets.type)}" data-client="${escapeHtml(facets.client)}" data-audience="${facets.audience}" data-search="${escapeHtml(searchText)}">
  <button type="button" class="recent-preview" data-preview-slug="${escapeHtml(reportSlug)}" data-kind="${reportKind}" aria-pressed="false" aria-label="Preview ${escapeHtml(reportSlug)}">
    <span class="recent-icon" aria-hidden="true">${ICON_FILE}</span>
    <span class="recent-copy">
      <strong>${escapeHtml(reportSlug)}</strong>${reportDetailsLine(report)}
      <span><time datetime="${escapeHtml(shownAt)}" title="${escapeHtml(formatDate(shownAt))}">${updatedAt ? 'updated ' : ''}${escapeHtml(formatRelativeDate(shownAt))}</time> · ${reportKind === 'guide' ? 'guide · ' : ''}${escapeHtml(fileCount)} ${fileCount === 1 ? 'file' : 'files'}${owned ? ' · yours' : ''}</span>
    </span>
  </button>
  ${secrets}
  <div class="recent-actions">
  <a class="recent-open" href="/${reportBase}/${encodeURIComponent(reportSlug)}/" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(reportSlug)}">
    <span>Open</span>
    ${ICON_EXTERNAL_LINK}
  </a>
  ${ownedActions}
  </div>
</li>`;
    })
    .join('');
  const historyCount = reports.length;
  const historyLabel =
    historyCount === 1 ? '1 upload' : `${historyCount} uploads`;
  return documentShell({
    title: 'Upload HTML report',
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
.recent-head{display:flex;align-items:center;gap:6px;flex:none;min-height:30px;padding:0 2px 10px}
.recent-head h2{flex:none;margin:0 2px 0 0;font-size:13px;font-weight:650;letter-spacing:.01em;line-height:30px;white-space:nowrap}
/* Filter, then search, follow the heading; the count keeps the right edge. */
.recent-tools{display:flex;align-items:center;gap:0;min-width:0}
.recent-status{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto}
.recent-count{color:var(--muted);font-size:12px;white-space:nowrap}
.recent-clear{padding:2px 4px;border:0;border-radius:4px;background:transparent;color:#2563eb;font-size:12px;font-weight:600;cursor:pointer;outline:none}
.recent-clear:hover,.recent-clear:focus-visible{text-decoration:underline}
.recent-clear[hidden],.recent-item[hidden],.recent-empty[hidden],.recent-filter-badge[hidden]{display:none}
/* Search and filter buttons: the lock's size and motion, muted until used. */
.recent-tool{
  position:relative;display:grid;place-items:center;flex:none;width:24px;height:28px;
  padding:0;border:0;border-radius:7px;outline:none;background:transparent;color:var(--muted);cursor:pointer;
  transition-property:background-color,color;transition-duration:220ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.recent-tool svg{width:15px;height:15px}
.recent-tool:hover,.recent-tool:focus-visible,.recent-tool[aria-expanded="true"]{color:var(--text)}
.recent-tool:hover,.recent-tool:focus-visible,
.recent-filter .recent-tool[aria-expanded="true"]{background:rgba(0,0,0,.06)}
.recent-tool.is-active{color:#2563eb}
/* Open, the icon and the field read as one search box. */
.recent-search{
  display:inline-flex;align-items:center;min-width:0;
  border:1px solid transparent;border-radius:6px;
  transition-property:border-color,background-color;transition-duration:220ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.recent-search.is-open{border-color:var(--line);background:#fff}
.recent-search.is-open .recent-tool{background:transparent}
.recent-search.is-open .recent-tool:focus-visible{background:rgba(0,0,0,.06)}
.recent-search.is-open .search-reveal{max-width:min(220px,46vw);opacity:1;transform:translateX(0);pointer-events:auto}
.search-reveal input{
  width:200px;max-width:100%;min-width:0;height:28px;padding:0 8px 0 2px;
  border:0;outline:0;background:transparent;color:var(--text);font-size:13px;
}
.search-reveal input::placeholder{color:#a3a3a3}
.recent-filter{position:relative;flex:none}
.recent-filter-badge{
  position:absolute;top:-3px;right:-3px;min-width:14px;height:14px;padding:0 3px;
  border-radius:999px;background:#2563eb;color:#fff;
  font-size:9px;font-weight:700;line-height:14px;text-align:center;
}
.recent-filter-panel{left:0;bottom:auto;top:calc(100% + 8px);display:grid;gap:10px;width:248px;padding:12px;z-index:6}
.recent-filter-panel[hidden]{display:none}
.recent-filter-panel label{display:grid;gap:4px;color:var(--muted);font-size:12px}
.recent-filter-panel select{
  width:100%;height:34px;padding:0 8px;border:1px solid var(--line);border-radius:8px;
  background:#fff;color:var(--text);font-size:13px;
}
.recent-filter-panel select:focus-visible{outline:none;border-color:var(--accent)}
.recent-filter-panel .recent-clear{justify-self:start}
.recent-empty{margin:0;padding:22px 12px;color:var(--muted);font-size:13px;text-align:center}
.recent-list-wrap{
  --recent-max:min(360px,42vh);
  position:relative;min-height:0;max-height:var(--recent-max);
  border-radius:12px;
  transition-property:max-height;
  transition-duration:300ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.preview-stack.preview-active .recent-list-wrap{
  --recent-max:min(268px,28vh);
}
/* Searching or filtering keeps the list's height, so the column does not jump as rows drop out. */
.recent-uploads.is-narrowed .recent-list-wrap{height:min(var(--recent-full,100vh),var(--recent-max))}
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
  display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:12px;
  padding:4px 8px 4px 4px;border-radius:10px;background:rgba(255,255,255,.42);
}
.recent-preview{
  display:grid;grid-template-columns:36px minmax(0,1fr);align-items:center;gap:11px;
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
.recent-copy span{display:block;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:12px}
.recent-lock,.recent-lock-spacer{display:grid;place-items:center;width:28px;height:28px}
.recent-lock{
  color:#2563eb;padding:0;border:0;border-radius:8px;background:transparent;cursor:pointer;
  transition-property:background-color;transition-duration:220ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.recent-lock:hover,.recent-lock:focus-visible,.recent-lock[aria-expanded="true"]{background:rgba(37,99,235,.08)}
.recent-lock svg{width:15px;height:15px}
.recent-secret{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:28px}
.recent-secrets{display:flex;align-items:center;justify-content:flex-end;gap:6px}
.recent-client-lock{
  display:inline-flex;align-items:center;gap:5px;width:auto;padding:0 9px;
  border:1px solid rgba(37,99,235,.22);border-radius:999px;
  font-size:12px;font-weight:600;white-space:nowrap;
}
.recent-client-lock svg{width:13px;height:13px}
.recent-client-secret[data-secret-stored="false"] .recent-client-lock{color:var(--muted);border-color:var(--line)}
.secret-value.secret-hint{color:var(--muted);font-family:inherit;font-size:12px;user-select:text}
/* The reveal sits to the LEFT of the lock (order:-1), so the lock stays
   anchored on the right and the password slides out beside it. */
.secret-reveal,.search-reveal{
  display:inline-flex;align-items:center;gap:6px;
  max-width:0;opacity:0;overflow:hidden;white-space:nowrap;
  transform:translateX(8px);pointer-events:none;
  transition-property:max-width,opacity,transform;transition-duration:420ms;
  transition-timing-function:cubic-bezier(.2,0,0,1);
}
.secret-reveal{order:-1}
/* The search field opens the same way, to the right of its icon. */
.search-reveal{transform:translateX(-8px)}
.recent-secret[data-secret-stored="true"]:focus-within .secret-reveal,
.recent-client-secret:focus-within .secret-reveal,
.recent-secret.is-open .secret-reveal,
.recent-secret.is-editing .secret-reveal{
  max-width:440px;opacity:1;transform:translateX(0);pointer-events:auto;
}
/* Hover-to-reveal only where hover is real; touch relies on the click toggle
   (tap-emulated :hover would otherwise pin the password open). */
@media (hover:hover){
  .recent-secret[data-secret-stored="true"]:hover .secret-reveal,
  .recent-client-secret:hover .secret-reveal{max-width:440px;opacity:1;transform:translateX(0);pointer-events:auto}
}
.secret-field{
  display:inline-flex;align-items:center;gap:10px;margin:0;
  min-height:34px;padding:3px 3px 3px 12px;border:1px solid var(--line);border-radius:6px;background:#fff;
}
/* Current value and the new-password input share one grid cell, so the draft
   is typed directly over the faded current password. */
.secret-text{display:grid;align-items:center;min-width:0}
.secret-text>*{grid-area:1/1}
.secret-value{
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;
  padding:0;border:0;background:transparent;color:var(--text);user-select:all;
  transition:opacity 200ms ease;
}
.recent-secret.is-editing .secret-value{opacity:.35;user-select:none;pointer-events:none}
.recent-secret.has-draft .secret-value{opacity:0}
.secret-input{
  width:100%;min-width:0;padding:0;border:0;outline:0;background:transparent;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;color:var(--text);
  caret-color:#2563eb;
}
.secret-input[hidden]{display:none}
.secret-copy{
  display:inline-flex;align-items:center;gap:5px;min-height:26px;padding:0 9px;
  border:1px solid rgba(37,99,235,.28);border-radius:3px;background:rgba(37,99,235,.08);color:#2563eb;
  font-size:12px;font-weight:600;line-height:1;cursor:pointer;
  transition-property:background-color,border-color,color,scale;transition-duration:120ms;
}
.secret-copy svg{width:12px;height:12px;color:currentColor;opacity:.75}
.secret-copy:hover{background:rgba(37,99,235,.14);border-color:rgba(37,99,235,.4)}
.secret-copy:active{scale:.96}
.secret-copy[data-copied="true"]{color:#15803d;border-color:#86efac;background:#f0fdf4}
.secret-copy[data-copied="true"] svg{color:#15803d}
[data-copy-label]{display:inline-block;min-width:32px}
.secret-copy.is-save{border-color:rgba(217,119,6,.32);background:rgba(217,119,6,.12);color:#d97706}
.secret-copy.is-save:hover{background:rgba(217,119,6,.2);border-color:rgba(217,119,6,.45)}
.secret-pen{
  display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;
  background:transparent;color:#d97706;cursor:pointer;
  transition-property:background-color,color;transition-duration:120ms;
}
.secret-pen svg{width:15px;height:15px}
.secret-pen:hover,.secret-pen:focus-visible,.secret-pen[aria-pressed="true"]{background:rgba(217,119,6,.12)}
.recent-lock-open{color:var(--muted)}
.recent-lock-open:hover,.recent-lock-open:focus-visible{color:#2563eb}
.secret-chip{
  display:inline-flex;align-items:center;min-height:28px;padding:0 10px;
  border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--text);
  font-size:12px;font-weight:600;cursor:pointer;
}
.secret-chip:hover{background:#f7f7f7}
.field-hint{display:block;margin-top:6px;color:var(--muted);font-size:12px}
.team-sso-option{display:flex;align-items:center;gap:8px;margin-top:10px;color:var(--muted);font-size:12px;cursor:pointer}
.password-field .team-sso-option input{width:15px;height:15px;margin:0;accent-color:var(--accent)}
@media (prefers-reduced-motion:reduce){
  .recent-lock,.secret-reveal,.search-reveal,.recent-tool,.recent-search{transition:none}
}
.recent-open{
  display:inline-flex;align-items:center;gap:6px;flex:none;
  min-height:36px;padding:0 12px;border-radius:8px;
  color:var(--text);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap;
  transition-property:background-color,color,scale;transition-duration:120ms;
}
.recent-open:hover{background:rgba(255,255,255,.9)}
.recent-open:active{scale:.96}
.recent-open svg{width:14px;height:14px;color:var(--muted)}
.recent-actions{display:flex;align-items:center;gap:2px;flex:none}
.recent-action{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;
  min-height:36px;padding:0 10px;border:0;border-radius:8px;background:transparent;
  color:var(--muted);font-size:13px;font-weight:600;white-space:nowrap;
  transition-property:background-color,color,scale;transition-duration:120ms;
}
.recent-action:hover{background:rgba(255,255,255,.9);color:var(--text)}
.recent-action:active{scale:.96}
.recent-action:disabled{cursor:wait;opacity:.5}
.recent-delete{width:36px;padding:0}
.recent-delete svg{width:16px;height:16px}
.recent-delete:hover{color:var(--danger);background:#fff2f4}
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
#kind-field{padding-bottom:4px}
.field-label{display:block;margin-bottom:6px;color:var(--muted);font-size:12px}
.kind-switch{display:inline-flex;gap:3px;padding:3px;border:1px solid var(--line);border-radius:999px;background:#fff}
.kind-option{position:relative;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;color:var(--muted);cursor:pointer;user-select:none}
.kind-option input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}
.kind-option:has(input:checked){background:var(--accent);color:#fff}
.kind-option:has(input:focus-visible){outline:2px solid #2563eb;outline-offset:2px}
#audience-field{padding-bottom:14px}
.external-fields{display:grid;gap:14px;margin-top:16px}
.external-fields[hidden]{display:none}
/* Client and type share a row. */
.external-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:end}
.field .external-fields label,.external-fields .field-label{margin:0 0 2px;color:var(--muted);font-size:12px}
.details-row{min-width:0}
.details-row input[type="text"],.details-row input[type="date"]{
  width:100%;height:36px;padding:0;margin:0;
  border:0;border-bottom:1px solid rgba(0,0,0,.24);border-radius:0;outline:none;
  background:transparent;color:var(--text);
  font-family:inherit;font-size:var(--font-size-control);line-height:1.5;
  transition-property:box-shadow;transition-duration:120ms;
}
.details-row input[type="text"]:focus,.details-row input[type="date"]:focus{box-shadow:inset 0 -2px 0 var(--text)}
.external-fields .field-hint{margin:0}
/* Client picker: a select whose options carry the client's favicon. */
.client-picker{position:relative}
.client-picker-button{
  display:flex;align-items:center;gap:8px;width:100%;height:36px;padding:0;
  border:0;border-bottom:1px solid rgba(0,0,0,.24);border-radius:0;outline:none;
  background:transparent;color:var(--text);cursor:pointer;
  font-family:inherit;font-size:var(--font-size-control);line-height:1.5;text-align:left;
  transition-property:box-shadow;transition-duration:120ms;
}
.client-picker-button:focus-visible,.client-picker-button[aria-expanded="true"]{box-shadow:inset 0 -2px 0 var(--text)}
.client-picker-button:disabled{color:var(--muted);cursor:default}
.client-picker-current{display:flex;align-items:center;gap:8px;flex:1;min-width:0;overflow:hidden;white-space:nowrap}
.client-picker-current>span:last-child{overflow:hidden;text-overflow:ellipsis}
.client-picker-button .chevron{flex:none;width:13px;height:13px;color:var(--muted)}
.client-picker-list{
  left:0;bottom:auto;top:calc(100% + 6px);z-index:8;
  min-width:100%;width:max-content;max-width:260px;max-height:216px;overflow-y:auto;
  margin:0;padding:6px;list-style:none;outline:none;
}
.client-option{gap:8px;padding:7px 10px;font-size:14px;white-space:nowrap;cursor:pointer}
.client-option.is-active{background:#f1f1ee}
.client-option[aria-selected="true"]{font-weight:600}
.client-icon{
  position:relative;display:grid;place-items:center;flex:none;width:16px;height:16px;
  border-radius:4px;overflow:hidden;background:#ecece8;color:var(--muted);
  font-size:10px;font-weight:700;line-height:1;
}
/* The client's initial shows until its favicon loads, and stays when it has none. */
.client-icon::before{content:attr(data-initial)}
.client-icon img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#fff}
@media(max-width:960px){
  .upload-shell{align-items:center}
  .upload-layout{flex-direction:column;align-items:center;gap:28px}
  .upload-column,.preview-column{flex:none;width:100%;align-items:center}
  .upload-column{width:min(100%,380px)}
  .preview-stack{width:min(100%,820px)}
  .preview-stack.preview-active .preview-panel{height:min(440px,52vh);max-height:min(440px,52vh)}
  .preview-stack.preview-active .recent-list-wrap{--recent-max:min(268px,30vh)}
}
@media(max-width:600px){
  .upload-column,.preview-column{align-items:center}
  .preview-stack.preview-active .preview-panel{height:min(380px,48vh);max-height:min(380px,48vh)}
  .recent-item{grid-template-columns:minmax(0,1fr);gap:4px}
  .recent-actions{justify-self:end}
  .field input,.client-picker-button{font-size:16px}
  /* The open search field takes its own row under the heading; the filter opens across the list. */
  .recent-head{position:relative;flex-wrap:wrap}
  .recent-tools{display:contents}
  .recent-filter{position:static}
  .recent-filter-panel{right:0;top:100%}
  .recent-search.is-open{order:9;flex:1 0 100%}
  .recent-search.is-open .search-reveal{flex:1;max-width:none}
  .search-reveal input{width:100%;font-size:16px}
  .recent-filter-panel{width:auto}
  .recent-filter-panel select{font-size:16px}
}
`,
    body: `${loggedInHeader({ account })}
<div class="shell upload-shell">
  <div class="upload-layout">
  <div class="upload-column">
  <main class="panel transfer" aria-label="Upload HTML report">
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
          <input class="sr-only" id="report-files" type="file" multiple aria-label="Choose report files">
          <input class="sr-only" id="report-folder" type="file" webkitdirectory directory multiple aria-label="Choose report folder">

          <div class="field" id="kind-field">
            <span class="field-label" id="kind-label">Publish as</span>
            <div class="kind-switch" role="radiogroup" aria-labelledby="kind-label">
              <label class="kind-option"><input type="radio" name="kind" value="report" checked><span>Report</span></label>
              <label class="kind-option"><input type="radio" name="kind" value="guide"><span>Guide</span></label>
            </div>
          </div>

          <div class="field" id="slug-field">
            <label for="slug">Link slug</label>
            <div class="slug-control">
              <span class="slug-prefix" id="slug-prefix" aria-hidden="true">${escapeHtml(publicHost)}/reports/</span>
              <input id="slug" name="slug" type="text" pattern="[a-z0-9](?:[a-z0-9\\-]{1,78}[a-z0-9])" minlength="3" maxlength="80" required autocomplete="off">
            </div>
            <span class="trail" id="slug-ok" hidden>${ICON_CHECK}</span>
          </div>

          <div class="field" id="audience-field">
            <span class="field-label" id="audience-label">Audience</span>
            <div class="kind-switch" role="radiogroup" aria-labelledby="audience-label">
              <label class="kind-option"><input type="radio" name="audience" value="internal" checked><span>Internal</span></label>
              <label class="kind-option"><input type="radio" name="audience" value="external"><span>External</span></label>
            </div>
            <div class="external-fields" id="external-fields" hidden>
              <div class="external-pair">
                <div class="details-row">
                  <span class="field-label" id="detail-client-label">Client</span>
                  <div class="client-picker" id="client-picker">
                    <button type="button" class="client-picker-button" id="detail-client-button" aria-haspopup="listbox" aria-expanded="false" aria-controls="detail-client-list" aria-labelledby="detail-client-label detail-client-current"${clientDirectoryAvailable ? '' : ' disabled'}>
                      <span class="client-picker-current" id="detail-client-current">None</span>${ICON_CHEVRON}
                    </button>
                    <ul class="menu-pop client-picker-list" id="detail-client-list" role="listbox" tabindex="-1" aria-labelledby="detail-client-label" hidden>
                      <li class="menu-item client-option" role="option" id="client-option-0" data-value="" data-name="None" aria-selected="true">None</li>${formClients.map((client, index) => `
                      <li class="menu-item client-option" role="option" id="client-option-${index + 1}" data-value="${escapeHtml(client.slug)}" data-name="${escapeHtml(client.name)}" aria-selected="false"><span class="client-icon" data-initial="${escapeHtml(String(client.name).trim().charAt(0).toUpperCase())}">${client.website ? `<img src="/upload/client-icons/${encodeURIComponent(client.slug)}" alt="" width="16" height="16" loading="lazy">` : ''}</span><span>${escapeHtml(client.name)}</span></li>`).join('')}
                    </ul>
                    <input type="hidden" id="detail-client" value="">
                  </div>
                </div>
                <div class="details-row">
                  <label for="detail-type">Type</label>
                  <input id="detail-type" type="text" list="detail-type-options" pattern="[a-z][a-z0-9\\-]{1,31}" maxlength="32" placeholder="weekly, plan…" title="A short lowercase word, like weekly or plan" autocomplete="off" autocapitalize="off" spellcheck="false" disabled>
                  <datalist id="detail-type-options">${typeSuggestions.map((type) => `<option value="${escapeHtml(type)}"></option>`).join('')}</datalist>
                </div>
              </div>
              <div class="details-row">
                <label for="detail-date">Report date</label>
                <input id="detail-date" type="date" disabled>
              </div>${clientDirectoryAvailable ? '' : `
              <span class="field-hint">The client list is unavailable right now.</span>`}
              <span class="field-hint">A client and a type file it in that client's archive.</span>
            </div>
          </div>

          <div class="field password-field" id="password-field">
            <label for="report-password">Password (optional)</label>
            <div class="password-control">
              <input id="report-password" name="password" type="password" minlength="8" autocomplete="new-password" aria-describedby="password-hint">
              ${PASSWORD_TOGGLE}
            </div>
            <span class="field-hint" id="password-hint" hidden>Passwords need at least 8 characters.</span>
            ${teamSsoAvailable ? `<label class="team-sso-option" id="team-sso-option" hidden>
              <input id="team-sso" type="checkbox" checked>
              <span>Teammates can also open it with Google</span>
            </label>` : ''}
          </div>
        </div>

        <div class="progress" id="progress" hidden><span></span></div>
        <p class="error" id="error" role="alert" aria-live="polite"></p>

        <div class="panel-foot">
          <input class="sr-only" id="protected" type="checkbox">
          <button class="icon-btn protection-toggle" id="protection-toggle" type="button" aria-pressed="false" aria-label="Add password protection" title="Add password protection">${ICON_LOCK_OPEN}${ICON_LOCK_CLOSED}</button>
          <button class="pill" id="submit" type="submit" disabled>Publish</button>
        </div>
      </form>
    </div>

    <div id="success" hidden>
      <div class="success-head">
        <h1 id="panel-title">Report published</h1>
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
        <div class="recent-tools">
          <div class="recent-filter" id="recent-filter">
            <button type="button" class="recent-tool" id="recent-filter-toggle" aria-label="Filter uploads" title="Filter uploads" aria-expanded="false" aria-controls="recent-filter-panel">${ICON_FILTER}<span class="recent-filter-badge" id="recent-filter-badge" aria-hidden="true" hidden></span></button>
            <div class="menu-pop recent-filter-panel" id="recent-filter-panel" role="group" aria-label="Filter uploads" hidden>
              <label>Type
                <select id="recent-filter-type"><option value="">All types</option>${optionTags(filterOptions.types)}</select>
              </label>
              <label>Client
                <select id="recent-filter-client"><option value="">All clients</option>${optionTags(filterOptions.clients)}${filterOptions.withoutClient ? `<option value="__none__">No client (${filterOptions.withoutClient})</option>` : ''}</select>
              </label>
              <label>Audience
                <select id="recent-filter-audience"><option value="">Internal and external</option>${optionTags(filterOptions.audiences)}</select>
              </label>
              <button type="button" class="recent-clear" id="recent-filter-reset">Clear filters</button>
            </div>
          </div>
          <div class="recent-search" id="recent-search" role="search">
            <button type="button" class="recent-tool" id="recent-search-toggle" aria-label="Search uploads" title="Search uploads" aria-expanded="false" aria-controls="recent-search-reveal">${ICON_SEARCH}</button>
            <div class="search-reveal" id="recent-search-reveal">
              <input type="search" id="recent-search-input" placeholder="Type to search…" aria-label="Search uploads" autocomplete="off" autocapitalize="off" spellcheck="false" tabindex="-1">
            </div>
          </div>
        </div>
        <div class="recent-status">
          <span class="recent-count" id="recent-count" aria-live="polite">${escapeHtml(historyLabel)}</span>
          <button type="button" class="recent-clear" id="recent-clear" data-recent-clear hidden>Clear</button>
        </div>
      </div>
      <div class="recent-list-wrap" data-recent-scroll>
        <ol class="recent-list">${historyRows}</ol>
        <p class="recent-empty" id="recent-empty" hidden>No uploads match. <button type="button" class="recent-clear" data-recent-clear>Clear</button></p>
      </div>
    </section>` : ''}
    </div>
  </div>
  </div>
</div>`,
    script: `
const csrf=document.querySelector('meta[name="csrf-token"]').content,maxBytes=${Number(maxBytes)},maxMb=${Number(maxMb)};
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
const passwordHint=document.getElementById('password-hint');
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
const kindBySlug=new Map(recentPreviewButtons.map(b=>[b.dataset.previewSlug,b.dataset.kind||'report']));
function pageUrlForSlug(slug){
  const base=kindBySlug.get(slug)==='guide'?'guides':'reports';
  return '/'+base+'/'+encodeURIComponent(slug)+'/';
}
const audienceInputs=Array.from(document.querySelectorAll('input[name="audience"]'));
const externalFields=document.getElementById('external-fields');
const detailClient=document.getElementById('detail-client');
const detailType=document.getElementById('detail-type');
const detailDate=document.getElementById('detail-date');
function selectedAudience(){
  return (audienceInputs.find(input=>input.checked)||{}).value||'internal';
}
// External shows the client, the type and the report date. Hidden, the fields are
// disabled, so a value left in them neither blocks the upload nor goes with it.
function syncAudience(){
  const external=selectedAudience()==='external';
  externalFields.hidden=!external;
  detailType.disabled=!external;
  detailDate.disabled=!external;
  // A client report needs a date to sort in the client's archive: offer today's.
  if(external&&!detailDate.value){
    const now=new Date();
    detailDate.value=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
}
for(const input of audienceInputs)input.addEventListener('change',syncAudience);
syncAudience();
detailType.addEventListener('input',()=>{
  const lower=detailType.value.toLowerCase();
  if(lower!==detailType.value)detailType.value=lower;
});
// Client picker: a listbox, because a native select cannot show a favicon per option.
const clientPicker=document.getElementById('client-picker');
const clientButton=document.getElementById('detail-client-button');
const clientList=document.getElementById('detail-client-list');
const clientCurrent=document.getElementById('detail-client-current');
const clientOptions=Array.from(clientList.querySelectorAll('[role="option"]'));
let clientActive=0;
function setClientActive(index){
  clientActive=Math.max(0,Math.min(clientOptions.length-1,index));
  clientOptions.forEach((option,at)=>option.classList.toggle('is-active',at===clientActive));
  clientList.setAttribute('aria-activedescendant',clientOptions[clientActive].id);
  clientOptions[clientActive].scrollIntoView({block:'nearest'});
}
function setClientOpen(open){
  clientList.hidden=!open;
  clientButton.setAttribute('aria-expanded',open?'true':'false');
  if(!open)return;
  // The form panel clips what leaves it: the list takes the room down to the panel's edge.
  const panel=clientPicker.closest('.panel');
  if(panel)clientList.style.maxHeight=Math.max(120,Math.min(216,panel.getBoundingClientRect().bottom-clientList.getBoundingClientRect().top-10))+'px';
  setClientActive(Math.max(0,clientOptions.findIndex(option=>option.getAttribute('aria-selected')==='true')));
  clientList.focus();
}
function chooseClient(option){
  for(const other of clientOptions)other.setAttribute('aria-selected',other===option?'true':'false');
  detailClient.value=option.dataset.value;
  clientCurrent.replaceChildren(...Array.from(option.childNodes).map(node=>node.cloneNode(true)));
  setClientOpen(false);
  clientButton.focus();
}
clientButton.addEventListener('click',()=>setClientOpen(clientList.hidden));
clientButton.addEventListener('keydown',event=>{
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
  event.preventDefault();
  setClientOpen(true);
});
clientList.addEventListener('click',event=>{
  const option=event.target.closest('[role="option"]');
  if(option)chooseClient(option);
});
clientList.addEventListener('pointermove',event=>{
  const option=event.target.closest('[role="option"]');
  if(option&&clientOptions.indexOf(option)!==clientActive)setClientActive(clientOptions.indexOf(option));
});
clientList.addEventListener('keydown',event=>{
  const key=event.key;
  if(key==='ArrowDown'||key==='ArrowUp'||key==='Home'||key==='End'){
    event.preventDefault();
    setClientActive(key==='ArrowDown'?clientActive+1:key==='ArrowUp'?clientActive-1:key==='Home'?0:clientOptions.length-1);
  }else if(key==='Enter'||key===' '){
    event.preventDefault();
    chooseClient(clientOptions[clientActive]);
  }else if(key==='Escape'){
    event.preventDefault();
    event.stopPropagation();
    setClientOpen(false);
    clientButton.focus();
  }else if(key==='Tab'){
    setClientOpen(false);
  }else if(key.length===1){
    // Type a letter to jump to the next client that starts with it.
    const letter=key.toLowerCase();
    for(let step=1;step<=clientOptions.length;step+=1){
      const at=(clientActive+step)%clientOptions.length;
      if(clientOptions[at].dataset.name.toLowerCase().startsWith(letter)){setClientActive(at);break}
    }
  }
});
clientList.addEventListener('focusout',event=>{
  if(event.relatedTarget&&!clientPicker.contains(event.relatedTarget))setClientOpen(false);
});
document.addEventListener('pointerdown',event=>{
  if(!clientList.hidden&&!clientPicker.contains(event.target))setClientOpen(false);
});
// A client without a favicon keeps its initial.
clientPicker.addEventListener('error',event=>{
  if(event.target.tagName==='IMG')event.target.remove();
},true);
const kindInputs=Array.from(document.querySelectorAll('input[name="kind"]'));
const slugPrefix=document.getElementById('slug-prefix');
function selectedKind(){
  return (kindInputs.find(input=>input.checked)||{}).value||'report';
}
for(const input of kindInputs){
  input.addEventListener('change',()=>{
    if(slugPrefix)slugPrefix.textContent=location.host+'/'+(selectedKind()==='guide'?'guides':'reports')+'/';
  });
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
    const path=pageUrlForSlug(slug);
    previewStatus.textContent=window.location.host+path;
    previewStatus.title=window.location.origin+path;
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
  previewEmpty.textContent=selectedFiles.length?'Add an HTML page to preview it here. PDF and CSV uploads preview once published.':'Choose a package with an HTML page to preview it here.';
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
for(const button of document.querySelectorAll('[data-delete-slug]')){
  button.addEventListener('click',async()=>{
    const target=button.dataset.deleteSlug;
    if(!window.confirm('Delete report "'+target+'"? The link stops working and this cannot be undone.'))return;
    error.textContent='';
    button.disabled=true;
    try{
      const response=await fetch('/upload/reports/'+encodeURIComponent(target),{method:'DELETE',headers:{'X-CSRF-Token':csrf}});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.message||'The report could not be deleted.');
      window.location.reload();
    }catch(problem){
      error.textContent=problem.message||'The report could not be deleted.';
      button.disabled=false;
    }
  });
}

function formatSize(bytes){
  if(bytes<1024)return bytes+' B';
  if(bytes<1024*1024)return (bytes/1024).toFixed(1)+' KB';
  return (bytes/(1024*1024)).toFixed(1)+' MB';
}
// Mirrors the server's slug rule; checked here rather than via the pattern
// attribute so a browser's regex dialect can never leave Publish stuck off.
const SLUG_PATTERN=/^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;
function slugIsValid(){
  return SLUG_PATTERN.test(slug.value);
}
function syncSubmit(){
  const hasEntry=selectedFiles.some(entry=>/\\.(html?|pdf|csv)$/i.test(entry.path)||entry.file.type==='text/html');
  const passwordShort=password.value.length>0&&password.value.length<8;
  passwordHint.hidden=!passwordShort;
  submit.disabled=!(hasEntry&&slugIsValid()&&!passwordShort);
}
function updateSlugState(){
  slugOk.hidden=!slugIsValid();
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
    previewEmpty.textContent=selectedFiles.length?'Add an HTML page to preview it here. PDF and CSV uploads preview once published.':'Choose a package with an HTML page to preview it here.';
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
  const htmlEntry=selectedFiles.find(entry=>/\\.(html?|pdf|csv)$/i.test(entry.path)||entry.file.type==='text/html');
  if(!htmlEntry)return;
  const filename=htmlEntry.path.split('/').at(-1)||htmlEntry.file.name;
  const base=filename.replace(/\\.(html?|pdf|csv)$/i,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80);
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
    previewFrame.src='/upload/previews/'+encodeURIComponent(previewSlug)+'/';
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
  // Only protected uploads can be password-only; the choice hides otherwise.
  const teamSsoOption=document.getElementById('team-sso-option');
  if(teamSsoOption)teamSsoOption.hidden=!locked;
  protectedToggle.checked=locked;
  protectionButton.setAttribute('aria-pressed',locked?'true':'false');
  protectionButton.setAttribute('aria-label',locked?'Password protection active':'Add password protection');
  protectionButton.title=locked?'Password protection active':'Add password protection';
  // The two lock icons crossfade via the [aria-pressed] CSS rules. Toggling
  // the .hidden property here was a no-op (SVG elements have none), which
  // left the closed lock display:none and the pressed button icon-less.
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
  const idleLabel='Publish';
  error.textContent='';
  submit.disabled=true;
  submit.textContent='Publishing…';
  progress.hidden=false;
  bar.style.width='8%';
  const data=new FormData();
  data.append('slug',slug.value);
  data.append('kind',selectedKind());
  const audienceChoice=selectedAudience();
  data.append('audience',audienceChoice);
  if(audienceChoice==='external'){
    const detailTypeValue=detailType.value.trim();
    if(detailClient.value)data.append('clientSlug',detailClient.value);
    if(detailTypeValue)data.append('reportType',detailTypeValue);
    if(detailDate.value)data.append('reportDate',detailDate.value);
  }
  if(password.value)data.append('password',password.value);
  if(password.value&&document.getElementById('team-sso')?.checked===false)data.append('team_sso','false');
  for(const entry of selectedFiles)data.append('file',entry.file,entry.path);
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/upload');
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
    }else{
      error.textContent=result.message||'The report could not be published.';
      submit.textContent=idleLabel;
      progress.hidden=true;
      syncSubmit();
    }
  };
  xhr.onerror=()=>{
    error.textContent='The upload failed. Try again.';
    submit.textContent=idleLabel;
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
for(const secret of document.querySelectorAll('[data-secret-slug]')){
  const target=secret.dataset.secretSlug;
  const stored=secret.dataset.secretStored==='true';
  const owned=secret.dataset.secretOwned==='true';
  const lock=secret.querySelector('.recent-lock');
  const value=secret.querySelector('.secret-value');
  const copy=secret.querySelector('.secret-copy');
  const copyLabel=copy?copy.querySelector('[data-copy-label]'):null;
  const field=secret.querySelector('.secret-field');
  const input=secret.querySelector('.secret-input');
  const pen=secret.querySelector('.secret-pen');
  // Fetched fresh on every reveal (only an in-flight request is shared), so a
  // change that swaps or clears the password is reflected on the next hover.
  let inflight=null;
  function loadSecret(){
    if(!stored)return Promise.resolve(null);
    if(inflight)return inflight;
    const request=(async()=>{
      const response=await fetch('/upload/reports/'+encodeURIComponent(target)+'/password',{headers:{Accept:'application/json'},cache:'no-store'});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.message||'The viewer password could not be loaded.');
      return result.password;
    })();
    inflight=request;
    request.then(password=>{value.textContent=password},problem=>{value.textContent=problem.message||'Unavailable'})
      .finally(()=>{if(inflight===request)inflight=null});
    return request;
  }
  if(stored){
    secret.addEventListener('mouseenter',loadSecret);
    secret.addEventListener('focusin',loadSecret);
  }
  function setOpen(open){
    secret.classList.toggle('is-open',open);
    if(stored)lock.setAttribute('aria-expanded',open?'true':'false');
  }
  const isEditing=()=>secret.classList.contains('is-editing');
  function setEditing(editing){
    if(!owned)return;
    secret.classList.toggle('is-editing',editing);
    secret.classList.remove('has-draft');
    input.hidden=!editing;
    copy.classList.toggle('is-save',editing);
    copyLabel.textContent=editing?'Save':'Copy';
    copy.setAttribute('aria-label',(editing?'Save viewer password for ':'Copy viewer password for ')+target);
    pen.setAttribute('aria-pressed',editing?'true':'false');
    input.value='';
    error.textContent='';
    // Stay revealed on exit so the row does not collapse and re-expand.
    if(editing){setOpen(true);loadSecret();input.focus()}
    else if(!stored)setOpen(false);
  }
  lock.addEventListener('click',event=>{
    if(isEditing()){setEditing(false);lock.blur();return}
    // Nothing to reveal: the lock opens the editor instead.
    if(!stored){setEditing(true);return}
    const open=!secret.classList.contains('is-open');
    setOpen(open);
    if(open){loadSecret();return}
    // A pointer click leaves the lock focused, and :focus-within would keep the
    // password visible - drop focus so a second click (or tap) really dismisses it.
    if(event.detail>0)lock.blur();
  });
  secret.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    if(isEditing()){event.stopPropagation();setEditing(false);lock.focus();return}
    setOpen(false);
    // Focus may be on the Copy chip, not the lock; :focus-within keeps the
    // password visible until whatever is focused inside the cell lets go.
    const focused=document.activeElement;
    if(secret.contains(focused))focused.blur();
  });
  if(copy)copy.addEventListener('click',async()=>{
    if(isEditing()){field.requestSubmit();return}
    const password=await loadSecret().catch(()=>null);
    if(!password)return;
    try{await navigator.clipboard.writeText(password)}catch{return}
    copyLabel.textContent='Copied';
    copy.dataset.copied='true';
    setTimeout(()=>{copyLabel.textContent='Copy';delete copy.dataset.copied},1200);
  });
  if(!owned)continue;
  pen.addEventListener('click',()=>setEditing(!isEditing()));
  // Typing fades the current password out; clearing the draft brings it back.
  input.addEventListener('input',()=>secret.classList.toggle('has-draft',input.value.length>0));
  async function submitPassword(password){
    error.textContent='';
    for(const control of field.elements)control.disabled=true;
    try{
      const response=await fetch('/upload/reports/'+encodeURIComponent(target)+'/password',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({password})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.message||'The password could not be updated.');
      window.location.reload();
    }catch(problem){
      error.textContent=problem.message||'The password could not be updated.';
      for(const control of field.elements)control.disabled=false;
      input.focus();
    }
  }
  field.addEventListener('submit',event=>{
    event.preventDefault();
    if(!isEditing())return;
    if(input.value.length<8){error.textContent='Report passwords need at least 8 characters.';input.focus();return}
    submitPassword(input.value);
  });
}
// A client's password: same reveal and copy as a report's, from its own route.
// Hash-only clients reveal a hint instead; nothing to fetch or copy.
for(const secret of document.querySelectorAll('[data-client-secret]')){
  const target=secret.dataset.clientSecret;
  const stored=secret.dataset.secretStored==='true';
  const lock=secret.querySelector('.recent-lock');
  const value=secret.querySelector('.secret-value');
  const copy=secret.querySelector('.secret-copy');
  let inflight=null;
  function loadSecret(){
    if(!stored)return Promise.resolve(null);
    if(inflight)return inflight;
    const request=(async()=>{
      const response=await fetch('/upload/clients/'+encodeURIComponent(target)+'/password',{headers:{Accept:'application/json'},cache:'no-store'});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.message||'The client password could not be loaded.');
      return result.password;
    })();
    inflight=request;
    request.then(password=>{value.textContent=password},problem=>{value.textContent=problem.message||'Unavailable'})
      .finally(()=>{if(inflight===request)inflight=null});
    return request;
  }
  if(stored){
    secret.addEventListener('mouseenter',loadSecret);
    secret.addEventListener('focusin',loadSecret);
  }
  function setOpen(open){
    secret.classList.toggle('is-open',open);
    lock.setAttribute('aria-expanded',open?'true':'false');
  }
  lock.addEventListener('click',event=>{
    const open=!secret.classList.contains('is-open');
    setOpen(open);
    if(open){loadSecret();return}
    if(event.detail>0)lock.blur();
  });
  secret.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    setOpen(false);
    const focused=document.activeElement;
    if(secret.contains(focused))focused.blur();
  });
  if(copy){
    const copyLabel=copy.querySelector('[data-copy-label]');
    copy.addEventListener('click',async()=>{
      const password=await loadSecret().catch(()=>null);
      if(!password)return;
      try{await navigator.clipboard.writeText(password)}catch{return}
      copyLabel.textContent='Copied';
      copy.dataset.copied='true';
      setTimeout(()=>{copyLabel.textContent='Copy';delete copy.dataset.copied},1200);
    });
  }
}
document.getElementById('logout').addEventListener('click',async()=>{
  await fetch('/upload/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
  window.location.reload();
});
showPackage();
updateSlugState();
syncProtectionState();
syncSubmit();
${RECENT_FILTER_SCRIPT}
`,
  });
}

/**
 * The component library (/html/components): the six report components, each
 * rendered from the shared stylesheet and script a report loads. `account` is
 * the Google address when the session came from team sign-in.
 */
export function componentLibraryPage({ account = null } = {}) {
  return documentShell({
    title: 'Component library',
    head: GALLERY_HEAD,
    css: GALLERY_CSS,
    body: `${loggedInHeader({ account })}
${galleryBody()}`,
    script: GALLERY_SCRIPT,
  });
}

/**
 * `googleSignInUrl` adds the team sign-in option; `passwordOnlyFor` is the
 * signed-in teammate's address when this package is kept password-only.
 */
export function reportPasswordPage({
  slug,
  base = 'reports',
  googleSignInUrl = null,
  notice = null,
  passwordOnlyFor = null,
  // A client's own gate (its latest link) posts to the client unlock route
  // and names what the password opens, e.g. "Northwind's reports".
  unlockUrl = null,
  subject = null,
}) {
  const isGuide = base === 'guides';
  const passwordOnlyNote = passwordOnlyFor
    ? `<p class="auth-note">You're signed in as ${escapeHtml(passwordOnlyFor)}, but this ${isGuide ? 'guide' : 'report'} is password-only.</p>`
    : '';
  return documentShell({
    title: isGuide ? 'Protected guide' : 'Protected report',
    head: `<meta name="report-slug" content="${escapeHtml(slug)}"><meta name="report-base" content="${escapeHtml(base)}">`
      + (unlockUrl ? `<meta name="unlock-url" content="${escapeHtml(unlockUrl)}">` : ''),
    css: AUTH_CSS,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>Password</h1>
      <p>Enter the shared password to view ${subject ? escapeHtml(subject) : `this ${isGuide ? 'guide' : 'report'}`}.</p>
    </div>
    ${teamNoticeLine(notice)}${passwordOnlyNote}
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
    ${teamSignInBlock(googleSignInUrl)}
  </main>
</div>`,
    script: `
const form=document.getElementById('unlock-form'),button=form.querySelector('button[type="submit"]'),error=document.getElementById('error'),reportSlug=document.querySelector('meta[name="report-slug"]').content,reportBase=document.querySelector('meta[name="report-base"]')?.content||'reports',unlockUrl=document.querySelector('meta[name="unlock-url"]')?.content||('/'+reportBase+'/'+encodeURIComponent(reportSlug)+'/unlock');
form.addEventListener('submit',async(event)=>{event.preventDefault();error.textContent='';button.disabled=true;button.textContent='Checking…';try{const response=await fetch(unlockUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.password.value})});if(!response.ok)throw new Error(response.status===429?'Too many attempts. Try again later.':'That password is incorrect.');window.location.reload()}catch(problem){error.textContent=problem.message||'Could not open the report.';form.password.select();button.disabled=false;button.textContent='Continue'}});
`,
  });
}

/** Target of the sign-out link; `csrfToken` is null when nobody is signed in. */
export function signOutPage({ csrfToken = null, email = null } = {}) {
  const signedIn = Boolean(csrfToken);
  const who = email ? ` as ${escapeHtml(email)}` : '';
  return documentShell({
    title: 'Sign out',
    head: signedIn ? `<meta name="csrf-token" content="${escapeHtml(csrfToken)}">` : '',
    css: AUTH_CSS,
    body: `${brand()}
<div class="shell">
  <main class="panel">
    <div class="auth-intro">
      <h1>${signedIn ? 'Sign out' : 'Signed out'}</h1>
      <p>${signedIn
    ? `You're signed in${who}. Signing out ends your session for reports and the uploader on this browser.`
    : "You're not signed in on this browser."}</p>
    </div>
    <p class="error" id="error" role="alert" aria-live="polite"></p>
    <div class="panel-foot">
      ${signedIn
    ? '<button class="pill block" id="sign-out" type="button">Sign out</button>'
    : '<a class="pill block" href="/upload">Go to the uploader</a>'}
    </div>
  </main>
</div>`,
    script: signedIn ? `
const button=document.getElementById('sign-out'),error=document.getElementById('error'),csrf=document.querySelector('meta[name="csrf-token"]').content;
button.addEventListener('click',async()=>{
  button.disabled=true;error.textContent='';
  try{
    const response=await fetch('/upload/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
    if(!response.ok&&response.status!==401)throw new Error('Could not sign out. Try again.');
    window.location.reload();
  }catch(problem){error.textContent=problem.message||'Could not sign out. Try again.';button.disabled=false}
});` : '',
  });
}
