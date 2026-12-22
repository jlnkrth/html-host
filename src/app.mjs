import { createHmac, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import multipart from '@fastify/multipart';
import Fastify from 'fastify';

import {
  AttemptLimiter,
  decryptSecret,
  encryptSecret,
  hashPassword,
  issueToken,
  parseCookies,
  serializeCookie,
  verifyPassword,
  verifyToken,
} from './auth.mjs';
import {
  injectHostHeader,
  injectReportToolbar,
  REPORT_TOOLS_SCRIPT,
} from './report-tools.mjs';
import { ensureRobotsMeta } from './robots-meta.mjs';
import {
  applyGoalChange,
  applyNoteChange,
  applyTaskChange,
  sharedGoalsScope,
  sharedNoteScope,
  sharedPrioritiesScope,
} from './shared-goals.mjs';
import {
  CLIENT_SHELL_SCRIPT,
  clientArchivePath,
  injectClientShell,
} from './client-shell.mjs';
import {
  COMPONENT_FONTS,
  COMPONENTS_CSS,
  COMPONENTS_SCRIPT,
  injectComponents,
} from './components/index.mjs';
import {
  PACKAGE_KINDS,
  ReportStore,
  compareClientReports,
  contentTypeForPath,
  hashOwnerKey,
  ownsReport,
  packageKind,
  publicBase,
  publicPath,
  shouldServeInline,
  teamSsoAllowed,
} from './storage.mjs';
import {
  checkTeamAccount,
  createGoogleOidcClient,
  createPkcePair,
  parseAllowedDomains,
  packageSlugFromPath,
  safeReturnPath,
  sameString,
} from './team-sso.mjs';
import {
  adminDashboardPage,
  adminLoginPage,
  componentLibraryPage,
  loginPage,
  reportPasswordPage,
  signOutPage,
  uploadPage,
} from './templates.mjs';
import {
  appError,
  normalizePackagePath,
  normalizeClientSlug,
  normalizeSlug,
} from './validation.mjs';
import { AUDIENCES } from './upload-facets.mjs';
import { createClientIconLoader } from './client-icons.mjs';

const UPLOADER_COOKIE = 'html_host_uploader';
const ADMIN_COOKIE = 'html_host_admin';
// Browsers (Chrome) cap persistent cookies at ~400 days — use that ceiling.
const MAX_COOKIE_TTL_MS = 400 * 24 * 60 * 60 * 1000;
const UPLOADER_TTL_MS = MAX_COOKIE_TTL_MS;
const REPORT_TTL_MS = MAX_COOKIE_TTL_MS;
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;

// ── Team sign-in (Google) ──
const TEAM_COOKIE = 'html_host_team';
const TEAM_FLOW_COOKIE = 'html_host_team_oauth';
const TEAM_NOTICE_COOKIE = 'html_host_team_notice';
// Path=/ like the uploader cookie, so one sign-in covers every host
// surface (/reports, /guides, /upload). Host-only: no Domain.
const TEAM_COOKIE_PATH = '/';
const TEAM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TEAM_FLOW_TTL_MS = 10 * 60 * 1000;
const TEAM_NOTICE_TTL_MS = 2 * 60 * 1000;
const TEAM_SIGN_IN_PATH = '/upload/sso/google';
const TEAM_CALLBACK_PATH = '/upload/sso/google/callback';
const TEAM_SIGN_OUT_PATH = '/upload/sso/logout';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 2_000;
/** Caller-supplied owner keys: printable ASCII, no whitespace, 16–200 chars. */
const OWNER_KEY_RE = /^[\x21-\x7e]{16,200}$/;

/** Trusted package extensions — no .txt / executable types. */
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.svg',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif',
  '.woff', '.woff2', '.ttf', '.otf',
  '.pdf', '.csv',
]);

function uiHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
}

/**
 * The component library page: uiHeaders, plus this host's own stylesheet, script
 * and fonts (/html/components.css, /html/components.js, /html/fonts/), so the
 * page loads the components the way a report does.
 */
function galleryHeaders(reply) {
  uiHeaders(reply);
  reply.header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
}

/** Report pages: noindex + private cache. No CSP — trusted HTML may run scripts. */
function reportHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
}

function previewHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self'; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
}

function assertOrigin(request, publicOrigin) {
  if (request.headers.origin !== publicOrigin) {
    throw appError('INVALID_ORIGIN', 'Request origin is not allowed.', 403);
  }
}

function requestKey(request, scope) {
  return `${scope}:${request.ip}`;
}

/**
 * Uploader sessions must carry an owner key. Cookies issued before ownership
 * existed are treated as expired so nothing is ever published unowned — the
 * user simply signs in again.
 */
function uploaderSession(request, secret) {
  const token = parseCookies(request.headers.cookie)[UPLOADER_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'uploader'
    && typeof session.ownerKey === 'string'
    && session.ownerKey.length > 0
    ? session
    : null;
}

function adminSession(request, secret) {
  const token = parseCookies(request.headers.cookie)[ADMIN_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'admin' ? session : null;
}

function reportCookieName(slug) {
  return `html_host_page_${slug}`;
}

function reportSession(request, metadata, secret) {
  const token = parseCookies(request.headers.cookie)[reportCookieName(metadata.slug)];
  const session = verifyToken(token, secret);
  return session?.kind === 'report'
    && session.slug === metadata.slug
    && session.versionId === metadata.versionId
    ? session
    : null;
}

function clientCookieName(clientSlug) {
  return `html_host_client_${clientSlug}`;
}

/** A client unlock: one cookie (path /reports/) opens every report in the client's folder. */
function clientSession(request, client, secret) {
  if (!client?.passwordHash) return null;
  const token = parseCookies(request.headers.cookie)[clientCookieName(client.slug)];
  const session = verifyToken(token, secret);
  return session?.kind === 'client'
    && session.client === client.slug
    && session.pwVersion === client.pwVersion
    ? session
    : null;
}

const REPORT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_TYPE_RE = /^[a-z][a-z0-9-]{1,31}$/;
const MAX_TITLE_LENGTH = 160;

/**
 * Normalize report details from an upload or a JSON body. Keys left out stay
 * `undefined` (keep the current value); empty or null clears (`null`).
 */
function normalizeDetails(raw = {}) {
  const details = {};
  if (raw.title !== undefined) {
    if (raw.title !== null && typeof raw.title !== 'string') {
      throw appError('INVALID_TITLE', 'Send the title as text.');
    }
    const title = String(raw.title ?? '').replace(/\s+/g, ' ').trim();
    if (title.length > MAX_TITLE_LENGTH) {
      throw appError('INVALID_TITLE', `Titles can be at most ${MAX_TITLE_LENGTH} characters.`);
    }
    details.title = title || null;
  }
  if (raw.reportDate !== undefined) {
    const value = raw.reportDate === null ? '' : String(raw.reportDate).trim();
    if (value) {
      const parsed = new Date(`${value}T00:00:00Z`);
      if (!REPORT_DATE_RE.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw appError('INVALID_REPORT_DATE', 'reportDate must be a date like 2026-12-07.');
      }
    }
    details.reportDate = value || null;
  }
  if (raw.reportType !== undefined) {
    const value = raw.reportType === null ? '' : String(raw.reportType).trim().toLowerCase();
    if (value && !REPORT_TYPE_RE.test(value)) {
      throw appError('INVALID_REPORT_TYPE', 'reportType must be a short lowercase word, like weekly or plan.');
    }
    details.reportType = value || null;
  }
  if (raw.clientSlug !== undefined) {
    const value = raw.clientSlug === null ? '' : String(raw.clientSlug).trim();
    details.clientSlug = value ? normalizeClientSlug(value) : null;
  }
  if (raw.redirectTo !== undefined) {
    if (raw.redirectTo !== null && typeof raw.redirectTo !== 'string') {
      throw appError('INVALID_REDIRECT', 'Send redirectTo as a report slug, or empty to remove it.');
    }
    const value = String(raw.redirectTo ?? '').trim();
    details.redirectTo = value ? normalizeSlug(value) : null;
  }
  if (raw.audience !== undefined) {
    const value = raw.audience === null ? '' : String(raw.audience).trim().toLowerCase();
    if (value && !AUDIENCES.includes(value)) {
      throw appError('INVALID_AUDIENCE', 'audience must be "internal" or "external".');
    }
    details.audience = value || null;
  }
  return details;
}

function hasDetails(details) {
  return Object.values(details ?? {}).some((value) => value !== undefined);
}

/**
 * Every request is logged with its URL. Google's one-time sign-in code rides
 * in the callback's query string, so team sign-in URLs are logged without it.
 */
function redactRequestUrl(url) {
  const value = String(url ?? '');
  const queryAt = value.indexOf('?');
  return queryAt >= 0 && value.startsWith('/upload/sso/')
    ? `${value.slice(0, queryAt)}?[redacted]`
    : value;
}

/** Fastify's default `req` log serializer, minus sign-in query strings. */
function withRedactedSignInUrls(logger) {
  if (!logger) return logger;
  const options = logger === true ? {} : logger;
  return {
    ...options,
    serializers: {
      ...options.serializers,
      req: (request) => ({
        method: request.method,
        url: redactRequestUrl(request.url),
        version: request.headers?.['accept-version'],
        host: request.host,
        remoteAddress: request.ip,
        remotePort: request.socket?.remotePort,
      }),
    },
  };
}

function normalizeTeamSsoOptions(teamSso, reportSessionSecret) {
  if (!teamSso) return null;
  const { clientId, clientSecret, sessionSecret, allowedDomains, fetch } = teamSso;
  if (typeof clientId !== 'string' || !clientId) {
    throw new Error('teamSso.clientId is required.');
  }
  if (typeof clientSecret !== 'string' || !clientSecret) {
    throw new Error('teamSso.clientSecret is required.');
  }
  if (typeof sessionSecret !== 'string' || sessionSecret.length < 32) {
    throw new Error('teamSso.sessionSecret must contain at least 32 characters.');
  }
  // A separate key: rotating it signs every teammate out without touching
  // viewer-password cookies or the stored viewer passwords.
  if (sessionSecret === String(reportSessionSecret)) {
    throw new Error('teamSso.sessionSecret must differ from the report session secret.');
  }
  return {
    clientId,
    clientSecret,
    sessionSecret,
    allowedDomains: parseAllowedDomains(allowedDomains),
    fetch,
  };
}

/**
 * Parse a multipart package upload. With `fixedSlug` (replace routes) the
 * slug comes from the URL; a `slug` field is tolerated only when it matches.
 * `password` is `undefined` when the field was absent, `null` when sent
 * empty, otherwise the viewer password. `kind` is `undefined` when absent,
 * otherwise `report` or `guide` (where the package is published).
 * `teamSso` is `undefined` when the optional `team_sso` field
 * (`true` / `false`) was absent. `storePassword` defaults to true (UI can
 * reveal it on /upload); send `store_password=false` to hash only.
 */
async function readUpload(request, { fixedSlug = null } = {}) {
  let slug;
  let password;
  let kind;
  let teamSso;
  let storePassword;
  let tempDirectory;
  const rawDetails = {};
  const files = [];
  let totalBytes = 0;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        if (![
          'slug', 'password', 'kind', 'team_sso', 'store_password',
          'title', 'reportDate', 'reportType', 'clientSlug', 'audience',
        ].includes(part.fieldname)) {
          throw appError('UNEXPECTED_FIELD', `Unexpected field: ${part.fieldname}.`);
        }
        if (part.valueTruncated) {
          throw appError('FIELD_TOO_LARGE', `${part.fieldname} is too long.`);
        }
        if (['title', 'reportDate', 'reportType', 'clientSlug', 'audience'].includes(part.fieldname)) {
          if (rawDetails[part.fieldname] !== undefined) {
            throw appError('DUPLICATE_FIELD', `${part.fieldname} was provided twice.`);
          }
          rawDetails[part.fieldname] = String(part.value);
        } else if (part.fieldname === 'slug') {
          if (slug !== undefined) throw appError('DUPLICATE_FIELD', 'Slug was provided twice.');
          slug = String(part.value);
        } else if (part.fieldname === 'kind') {
          if (kind !== undefined) throw appError('DUPLICATE_FIELD', 'Kind was provided twice.');
          kind = String(part.value).trim().toLowerCase();
          if (!PACKAGE_KINDS.has(kind)) {
            throw appError('INVALID_KIND', 'Kind must be "report" or "guide".');
          }
        } else if (part.fieldname === 'team_sso') {
          if (teamSso !== undefined) throw appError('DUPLICATE_FIELD', 'team_sso was provided twice.');
          const value = String(part.value).trim().toLowerCase();
          if (value !== 'true' && value !== 'false') {
            throw appError('INVALID_TEAM_SSO', 'team_sso must be true or false.');
          }
          teamSso = value === 'true';
        } else if (part.fieldname === 'store_password') {
          if (storePassword !== undefined) {
            throw appError('DUPLICATE_FIELD', 'store_password was provided twice.');
          }
          const value = String(part.value).trim().toLowerCase();
          if (value !== 'true' && value !== 'false') {
            throw appError('INVALID_STORE_PASSWORD', 'store_password must be true or false.');
          }
          storePassword = value === 'true';
        } else {
          if (password !== undefined) {
            throw appError('DUPLICATE_FIELD', 'Password was provided twice.');
          }
          password = String(part.value);
        }
        continue;
      }

      if (part.fieldname !== 'file') {
        part.file.resume();
        throw appError('UNEXPECTED_FILE', 'Unexpected uploaded file field.');
      }
      if (files.length >= MAX_UPLOAD_FILES) {
        part.file.resume();
        throw appError(
          'TOO_MANY_FILES',
          `Upload at most ${MAX_UPLOAD_FILES} files.`,
          413,
        );
      }
      const path = normalizePackagePath(String(part.filename ?? ''));
      tempDirectory ??= await mkdtemp(join(tmpdir(), 'html-host-upload-'));
      const tempPath = join(tempDirectory, `file-${files.length}`);
      await pipeline(part.file, createWriteStream(tempPath, {
        flags: 'wx',
        mode: 0o600,
      }));
      if (part.file.truncated) {
        throw appError(
          'FILE_TOO_LARGE',
          `A file is larger than ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
          413,
        );
      }
      const { size } = await stat(tempPath);
      totalBytes += size;
      if (totalBytes > MAX_UPLOAD_BYTES) {
        throw appError(
          'UPLOAD_TOO_LARGE',
          `The package is larger than ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
          413,
        );
      }
      files.push({ path, tempPath });
    }

    let normalizedSlug;
    if (fixedSlug !== null) {
      normalizedSlug = normalizeSlug(fixedSlug);
      if (slug !== undefined && slug !== normalizedSlug) {
        throw appError('SLUG_MISMATCH', 'The slug field does not match the report being replaced.');
      }
    } else {
      normalizedSlug = normalizeSlug(slug);
    }
    if (!files.length) throw appError('FILE_REQUIRED', 'Choose at least one file.');
    if (password !== undefined && password.length > 0 && password.length < 8) {
      throw appError('PASSWORD_TOO_SHORT', 'Report passwords need at least 8 characters.');
    }
    const details = normalizeDetails(rawDetails);
    return {
      slug: normalizedSlug,
      password: password === undefined ? undefined : (password || null),
      kind,
      teamSso,
      details,
      // Absent → true (browser upload form keeps reveal-on-/upload). Explicit
      // false hashes for unlock only and leaves passwordStored false.
      storePassword: storePassword !== false,
      files,
      cleanup: () => rm(tempDirectory, { recursive: true, force: true }),
    };
  } catch (error) {
    if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
    throw error;
  }
}

function decodeUtf8(buffer, path) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (text.includes('\0')) {
      throw appError('INVALID_TEXT_FILE', `${path} contains invalid bytes.`);
    }
    return text;
  } catch (error) {
    if (error instanceof TypeError) {
      throw appError('INVALID_ENCODING', `${path} must use UTF-8.`);
    }
    throw error;
  }
}

/**
 * Trusted uploads are stored byte-for-byte (scripts kept). HTML gets a robots
 * noindex meta injected when missing. Non-allowlisted extensions are rejected.
 */
async function preparePackageFiles(upload) {
  const prepared = [];
  for (const file of upload.files) {
    const extension = extname(file.path).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(extension)) {
      throw appError(
        'INVALID_FILE_TYPE',
        `Unsupported file type: ${file.path}. Upload HTML packages only.`,
      );
    }
    const buffer = await readFile(file.tempPath);
    if (extension === '.html' || extension === '.htm') {
      const html = decodeUtf8(buffer, file.path);
      prepared.push({
        path: file.path,
        content: ensureRobotsMeta(html),
      });
    } else if (extension === '.css' || extension === '.svg') {
      prepared.push({
        path: file.path,
        content: decodeUtf8(buffer, file.path),
      });
    } else {
      prepared.push({ path: file.path, content: buffer });
    }
  }
  return prepared;
}

function extractUploaderPassword(request) {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string') {
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  const header = request.headers['x-upload-password'];
  if (typeof header === 'string' && header) return header;
  return null;
}

async function assertUploaderPassword(request, uploadPasswordHash) {
  const password = extractUploaderPassword(request);
  if (!password || !await verifyPassword(password, uploadPasswordHash)) {
    throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
  }
}

/** Optional `X-Owner-Key` on API publishes; validated, never logged. */
function extractOwnerKey(request) {
  const header = request.headers['x-owner-key'];
  if (header === undefined) return null;
  if (typeof header !== 'string' || !OWNER_KEY_RE.test(header)) {
    throw appError(
      'INVALID_OWNER_KEY',
      'X-Owner-Key must be 16–200 printable ASCII characters without spaces.',
    );
  }
  return header;
}

/**
 * `X-Team-Replace: 1` on an API replace: the caller means to overwrite a
 * report a teammate published. Without it a wrong owner key stays a
 * `NOT_OWNER`, so an agent that reuses a slug by accident cannot clobber it.
 */
function wantsTeamReplace(request) {
  const header = request.headers['x-team-replace'];
  return typeof header === 'string' && /^(1|true|yes)$/i.test(header.trim());
}

/**
 * Resolve who is calling a management API route. `Authorization: Bearer` (or
 * `X-Upload-Password` / `X-Admin-Password`) carries either the uploader or the
 * admin password. Uploaders must also send the report's `X-Owner-Key`.
 */
async function resolveApiActor(request, { uploadPasswordHash, adminPasswordHash }) {
  const adminHeader = request.headers['x-admin-password'];
  if (typeof adminHeader === 'string' && adminHeader) {
    if (!await verifyPassword(adminHeader, adminPasswordHash)) {
      throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    return { actor: 'admin', ownerKey: null };
  }
  const password = extractUploaderPassword(request);
  if (!password) throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
  if (await verifyPassword(password, uploadPasswordHash)) {
    const ownerKey = extractOwnerKey(request);
    if (!ownerKey) {
      throw appError(
        'OWNER_KEY_REQUIRED',
        'Send the X-Owner-Key this report was published with, or use the admin password.',
        401,
      );
    }
    return { actor: 'uploader', ownerKey, teamReplace: wantsTeamReplace(request) };
  }
  if (await verifyPassword(password, adminPasswordHash)) {
    return { actor: 'admin', ownerKey: null };
  }
  throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
}

/** Authorizer for store.delete / store.replace — admins pass, owners must match. */
function ownerAuthorizer({ actor, ownerKey }) {
  return (metadata) => {
    if (actor === 'admin') return;
    if (!ownsReport(metadata, ownerKey)) {
      throw appError(
        'NOT_OWNER',
        'Only the uploader who published this report (or an administrator) can change it.',
        403,
      );
    }
  };
}

const MAX_REDIRECT_HOPS = 5;

/**
 * Where a superseded copy sends its visitors: the report its redirectTo names,
 * followed on while that one is superseded too, so a visitor makes one hop.
 * Checked on every visit, because a target can change after the redirect was
 * saved. Null when the chain reaches a report that is gone or is a guide,
 * circles back, or runs past MAX_REDIRECT_HOPS: the copy then serves its own
 * pages.
 */
async function resolveRedirect(store, metadata) {
  const seen = new Set([metadata.slug]);
  let current = metadata;
  for (let hop = 0; hop < MAX_REDIRECT_HOPS && current.redirectTo; hop += 1) {
    if (seen.has(current.redirectTo)) return null;
    seen.add(current.redirectTo);
    try {
      current = await store.readMetadata(current.redirectTo);
    } catch (error) {
      if (error.code === 'REPORT_NOT_FOUND') return null;
      throw error;
    }
    if (packageKind(current) !== 'report') return null;
  }
  return current === metadata || current.redirectTo ? null : current;
}

/** Temporary (302, no-store), so changing or removing redirectTo takes effect at once. */
function redirectToReport(reply, target) {
  reply.header('Cache-Control', 'private, no-store');
  return reply.redirect(publicPath(target), 302);
}

/**
 * `teamAccess` (null when team sign-in is off) lets a team Google session
 * through the gate and adds the sign-in option to the password page.
 */
async function servePackageFile({
  request,
  reply,
  store,
  slug,
  path,
  sessionSecret,
  base = 'reports',
  teamAccess = null,
  newestReportFor = null,
}) {
  // A superseded copy sends its visitors on to the report that replaced it,
  // from any path: one the copy does not have leads on too, instead of a 404.
  let report;
  try {
    report = await store.read(slug, path);
  } catch (error) {
    if (error.code === 'FILE_NOT_FOUND') {
      const target = await resolveRedirect(store, await store.readMetadata(slug));
      if (target) return redirectToReport(reply, target);
    }
    throw error;
  }
  if (report.metadata.redirectTo) {
    const target = await resolveRedirect(store, report.metadata);
    if (target) return redirectToReport(reply, target);
  }
  // A report in a client folder whose client has a password is gated by it too.
  const clientSlug = packageKind(report.metadata) === 'report' ? report.metadata.clientSlug ?? null : null;
  const client = clientSlug ? await store.readClient(clientSlug) : null;
  const clientLocked = Boolean(client?.passwordHash);
  const extension = extname(report.file.path).toLowerCase();
  // A guide answers only under /guides/ and a report only under /reports/:
  // the other base redirects, so old links keep working after a move.
  if (publicBase(report.metadata) !== base) {
    const rest = path.toLowerCase() === 'index.html'
      ? ''
      : path.split('/').map(encodeURIComponent).join('/');
    return reply.redirect(`${publicPath(report.metadata)}${rest}`, 308);
  }
  if (
    (report.metadata.protected || clientLocked)
    && !reportSession(request, report.metadata, sessionSecret)
    && !clientSession(request, client, sessionSecret)
    && !teamAccess?.unlocks(request, report.metadata)
  ) {
    // The gate is an HTML page: show it for any HTML file and for the report's
    // entry (which may be a standalone PDF or CSV); other assets get a 401.
    if (extension === '.html' || extension === '.htm' || path === report.metadata.entryPath) {
      uiHeaders(reply);
      return reply
        .type('text/html; charset=utf-8')
        .send(reportPasswordPage({
          slug,
          base,
          ...teamAccess?.gate(request, reply, report.metadata),
        }));
    }
    throw appError('REPORT_LOCKED', 'Unlock this report first.', 401);
  }

  reportHeaders(reply);
  const contentType = report.file.contentType
    ?? contentTypeForPath(report.file.path);
  reply.type(contentType);
  if (!shouldServeInline(report.file.path)) {
    const filename = report.file.path.split('/').at(-1).replaceAll('"', '');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
  }
  let content = report.content;
  if (extension === '.html' || extension === '.htm') {
    const isGuide = report.metadata.kind === 'guide';
    // Guides keep the floating Copy-link toolbar. Reports put it in the
    // host nav (injectHostHeader) so markup is deferred here.
    content = injectReportToolbar(content, { includeMarkup: isGuide });
    // A page that uses a library component ([data-mc]) gets the shared
    // stylesheet and script; an upload cannot carry its own .js.
    content = injectComponents(content);
    // Reports carry the host top bar (logo, the report's title, Copy link); guides
    // keep the bare docs layout they were designed against. A teammate's logo
    // leads back to the uploader; the app nav itself stays on the uploader's pages.
    if (!isGuide) {
      content = injectHostHeader(content, {
        loggedIn: Boolean(uploaderSession(request, sessionSecret))
          || Boolean(teamAccess?.signedIn(request)),
        // The newest report this viewer may open; no link when there is none.
        brandHref: clientSlug && newestReportFor
          ? await newestReportFor(request, clientSlug, report.metadata)
          : null,
      });
      // Client reports in the archive share the client shell (sidebar, one
      // section at a time, previous / next into the neighbouring report).
      if (clientSlug && report.metadata.reportType) {
        content = injectClientShell(content, {
          clientSlug,
          slug: report.metadata.slug,
          title: report.metadata.title ?? report.metadata.slug,
          reportDate: report.metadata.reportDate ?? '',
          createdAt: report.metadata.createdAt ?? '',
          url: publicPath(report.metadata),
        });
      }
    }
  }
  return reply.send(content);
}

async function serveUploaderPreviewFile({ reply, store, slug, path }) {
  const report = await store.read(slug, path);
  previewHeaders(reply);
  const contentType = report.file.contentType
    ?? contentTypeForPath(report.file.path);
  reply.type(contentType);
  if (!shouldServeInline(report.file.path)) {
    const filename = report.file.path.split('/').at(-1).replaceAll('"', '');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
  }
  return reply.send(report.content);
}

/**
 * A built-in client for sample reports. It is accepted by slug without being in the
 * client list, and stays out of the pickers, so nobody files a real report under it.
 */
export const DEMO_CLIENT = Object.freeze({ slug: 'demo', name: 'Demo client' });

/**
 * Clean a configured client list: `[{ slug, name?, status?, website?, aliases? }]`.
 * A client without a status counts as active. One malformed entry must not take
 * down the list.
 */
export function normalizeClients(clients) {
  if (!Array.isArray(clients)) {
    throw appError('CLIENT_LIST_UNAVAILABLE', 'The client list is unavailable.', 503);
  }
  return clients
    .flatMap((client) => {
      try {
        return [{
          slug: normalizeClientSlug(client.slug),
          name: String(client.name ?? client.slug),
          status: String(client.status ?? 'active'),
          website: typeof client.website === 'string' ? client.website : '',
          aliases: (Array.isArray(client.aliases) ? client.aliases : []).flatMap((alias) => {
            try {
              return [normalizeClientSlug(alias)];
            } catch {
              return [];
            }
          }),
        }];
      } catch {
        return [];
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * Read the client list from a JSON file (CLIENTS_FILE). The file is read on each
 * load, and the callers below cache it, so an edit shows up without a restart.
 */
export async function loadClientsFile(path) {
  if (!path) return [];
  let parsed;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw appError('CLIENT_LIST_UNAVAILABLE', 'The client list is unavailable.', 503);
  }
  return normalizeClients(parsed);
}

export async function buildApp(options) {
  const {
    storageDir,
    uploadPasswordHash,
    adminPasswordHash,
    sessionSecret,
    publicOrigin,
    // The clients reports can be filed under: a path to a JSON file, or a
    // function that returns the list (tests pass one).
    clientsFile = null,
    clientProvider = null,
    // fetch used for client favicons (tests pass a stub).
    clientIconFetch = undefined,
    // { clientId, clientSecret, sessionSecret, allowedDomains?, fetch? } turns
    // on "Sign in with Google" for teammates; null keeps password-only.
    teamSso = null,
    secureCookies = true,
    logger = true,
  } = options;
  if (!storageDir) throw new Error('storageDir is required.');
  if (!String(uploadPasswordHash).startsWith('scrypt$')) {
    throw new Error('uploadPasswordHash must be a scrypt hash.');
  }
  if (!String(adminPasswordHash).startsWith('scrypt$')) {
    throw new Error('adminPasswordHash must be a scrypt hash.');
  }
  if (String(sessionSecret).length < 32) {
    throw new Error('sessionSecret must contain at least 32 characters.');
  }
  const teamSsoConfig = normalizeTeamSsoOptions(teamSso, sessionSecret);
  const normalizedOrigin = new URL(publicOrigin).origin;
  const google = teamSsoConfig
    ? createGoogleOidcClient({
      clientId: teamSsoConfig.clientId,
      clientSecret: teamSsoConfig.clientSecret,
      redirectUri: `${normalizedOrigin}${TEAM_CALLBACK_PATH}`,
      fetch: teamSsoConfig.fetch,
    })
    : null;
  const loadAllClients = typeof clientProvider === 'function'
    ? async () => normalizeClients(await clientProvider())
    : () => loadClientsFile(clientsFile);
  const loadActiveClients = async () => (await loadAllClients())
    .filter((client) => client.status === 'active')
    .map(({ slug, name }) => ({ slug, name }));
  const store = new ReportStore(storageDir);
  await store.init();

  /** A client named at upload or in an API call must be an active client, or the demo client. */
  async function assertActiveClient(clientSlug) {
    if (!clientSlug || clientSlug === DEMO_CLIENT.slug) return;
    let clients;
    try {
      clients = await loadActiveClients();
    } catch {
      throw appError(
        'CLIENT_LIST_UNAVAILABLE',
        'The client list is unavailable. Try again shortly.',
        503,
      );
    }
    if (!clients.some((client) => client.slug === clientSlug)) {
      throw appError('INVALID_CLIENT', 'Choose an active client.', 400);
    }
  }

  // Client display names for the shell header, refreshed at most every 10 minutes.
  const clientNames = { loadedAt: 0, names: new Map() };
  async function clientDisplayName(clientSlug) {
    if (clientSlug === DEMO_CLIENT.slug) return DEMO_CLIENT.name;
    if (Date.now() - clientNames.loadedAt > 10 * 60_000) {
      try {
        const clients = await loadActiveClients();
        clientNames.names = new Map(clients.map((client) => [client.slug, client.name]));
        clientNames.loadedAt = Date.now();
      } catch {
        // Keep the last names; fall back to the slug below.
      }
    }
    return clientNames.names.get(clientSlug)
      ?? clientSlug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  }

  // Every configured client, whatever its status, for the /upload list and form.
  // Refreshed at most every 10 minutes; a failed load is retried after one.
  const uploadClients = { loadedAt: 0, all: [], available: false };
  async function clientsForUpload() {
    const maxAge = uploadClients.available ? 10 * 60_000 : 60_000;
    if (Date.now() - uploadClients.loadedAt > maxAge) {
      try {
        uploadClients.all = await loadAllClients();
        uploadClients.available = true;
      } catch {
        // Keep the last list: the filter then knows the clients it knew before.
        uploadClients.available = false;
      }
      uploadClients.loadedAt = Date.now();
    }
    return uploadClients;
  }

  const loadClientIcon = createClientIconLoader(clientIconFetch ? { fetch: clientIconFetch } : {});

  const app = Fastify({
    logger: withRedactedSignInUrls(logger),
    bodyLimit: MAX_UPLOAD_BYTES + 5 * 1024 * 1024,
    requestTimeout: 5 * 60_000,
    trustProxy: true,
  });
  await app.register(multipart, {
    preservePath: true,
    limits: {
      fieldNameSize: 50,
      fieldSize: 1024,
      // slug, password, kind, team_sso, store_password, title, reportDate, reportType, clientSlug, audience
      fields: 10,
      fileSize: MAX_UPLOAD_BYTES,
      files: MAX_UPLOAD_FILES,
      headerPairs: 100,
      parts: MAX_UPLOAD_FILES + 10,
    },
  });

  const loginLimiter = new AttemptLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
  const adminLoginLimiter = new AttemptLimiter({
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });
  const unlockLimiter = new AttemptLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const sharedGoalsLimiter = new AttemptLimiter({ limit: 60, windowMs: 15 * 60 * 1000 });
  // Failed Google round trips per IP; a completed sign-in clears the count.
  const teamSignInLimiter = new AttemptLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });

  // ── Team sessions (Google sign-in) ──────────────────────────────────

  function teamSession(request) {
    if (!teamSsoConfig) return null;
    const session = verifyToken(
      parseCookies(request.headers.cookie)[TEAM_COOKIE],
      teamSsoConfig.sessionSecret,
    );
    if (
      session?.kind !== 'team'
      || typeof session.email !== 'string'
      || typeof session.sub !== 'string'
      || typeof session.csrf !== 'string'
    ) {
      return null;
    }
    // Dropping a domain from the allowlist locks its sessions out at once.
    const emailDomain = session.email.slice(session.email.lastIndexOf('@') + 1);
    return teamSsoConfig.allowedDomains.includes(session.hd)
      && teamSsoConfig.allowedDomains.includes(emailDomain)
      ? session
      : null;
  }

  /** Stable per Google account, so a teammate keeps Replace/Delete on any browser. */
  function teamOwnerKey(sub) {
    return createHmac('sha256', sessionSecret)
      .update(`team-owner-key:v1:${sub}`)
      .digest('base64url');
  }

  /** Every uploader session the request carries: password login first, then Google. */
  function uploaderSessions(request) {
    const sessions = [];
    const passwordSession = uploaderSession(request, sessionSecret);
    if (passwordSession) sessions.push(passwordSession);
    const team = teamSession(request);
    if (team) {
      sessions.push({
        kind: 'uploader',
        via: 'google',
        email: team.email,
        csrf: team.csrf,
        ownerKey: teamOwnerKey(team.sub),
      });
    }
    return sessions;
  }

  /**
   * The uploader session a page is rendered with: the password-login cookie
   * when present (it keeps that browser's owner key), else one derived from a
   * team Google sign-in.
   */
  function currentUploader(request) {
    return uploaderSessions(request)[0] ?? null;
  }

  /**
   * The session a change comes from, named by the CSRF token its page was
   * rendered with. A link opened from Slack or email carries only the Lax team
   * cookie, so a page may be rendered with the Google session while a Strict
   * password-login cookie also exists; the page's later requests carry both.
   */
  function uploaderForCsrf(request) {
    const token = request.headers['x-csrf-token'];
    if (typeof token !== 'string' || !token) return null;
    return uploaderSessions(request).find((session) => sameString(token, session.csrf)) ?? null;
  }

  /**
   * A Google-derived uploader session may open only what the team session
   * itself may: a password-only (`team_sso: false`) package stays closed to
   * it in previews and the viewer-password reveal unless it published it.
   */
  function assertUploaderMayOpen(session, metadata) {
    if (session.via !== 'google' || teamSsoAllowed(metadata) || ownsReport(metadata, session.ownerKey)) {
      return;
    }
    throw appError(
      'PASSWORD_ONLY',
      'This report is password-only. Open it with its own password.',
      403,
    );
  }

  function teamCookie(name, value, { path, maxAgeMs }) {
    // Lax, not Strict: Google's redirect back here — and links opened from
    // Slack or email — are cross-site navigations that must carry the session.
    return serializeCookie(name, value, {
      path,
      maxAge: maxAgeMs / 1000,
      sameSite: 'Lax',
      secure: secureCookies,
    });
  }

  function clearTeamSession(reply) {
    reply.header('Set-Cookie', teamCookie(TEAM_COOKIE, '', {
      path: TEAM_COOKIE_PATH,
      maxAgeMs: 0,
    }));
  }

  function teamSignInUrl(returnTo) {
    const target = safeReturnPath(returnTo, normalizedOrigin);
    return `${TEAM_SIGN_IN_PATH}?return_to=${encodeURIComponent(target)}`;
  }

  /** A one-off message for the page the callback sends someone back to. */
  function setTeamNotice(reply, notice) {
    const token = issueToken(
      { kind: 'team-notice', ...notice },
      teamSsoConfig.sessionSecret,
      { ttlMs: TEAM_NOTICE_TTL_MS },
    );
    reply.header('Set-Cookie', teamCookie(TEAM_NOTICE_COOKIE, token, {
      path: TEAM_COOKIE_PATH,
      maxAgeMs: TEAM_NOTICE_TTL_MS,
    }));
  }

  function takeTeamNotice(request, reply) {
    const token = parseCookies(request.headers.cookie)[TEAM_NOTICE_COOKIE];
    if (!token) return null;
    reply.header('Set-Cookie', teamCookie(TEAM_NOTICE_COOKIE, '', {
      path: TEAM_COOKIE_PATH,
      maxAgeMs: 0,
    }));
    const notice = verifyToken(token, teamSsoConfig.sessionSecret);
    return notice?.kind === 'team-notice'
      ? { reason: String(notice.reason ?? ''), email: notice.email ?? null }
      : null;
  }

  /** Gate hooks for protected reports; null keeps the gate password-only. */
  const teamAccess = teamSsoConfig
    ? {
      signedIn: (request) => teamSession(request) !== null,
      signOutUrl: TEAM_SIGN_OUT_PATH,
      unlocks: (request, metadata) => teamSsoAllowed(metadata) && teamSession(request) !== null,
      gate: (request, reply, metadata) => {
        const notice = takeTeamNotice(request, reply);
        if (!teamSsoAllowed(metadata)) {
          return { notice, passwordOnlyFor: teamSession(request)?.email ?? null };
        }
        return { notice, googleSignInUrl: teamSignInUrl(request.url) };
      },
    }
    : null;

  /** The uploader's password page, plus Google sign-in when it is configured. */
  function uploaderLoginPage(request, reply) {
    if (!teamSsoConfig) return loginPage();
    return loginPage({
      googleSignInUrl: teamSignInUrl(request.url),
      notice: takeTeamNotice(request, reply),
    });
  }

  app.setErrorHandler((error, _request, reply) => {
    const statusCode = error.statusCode >= 400 ? error.statusCode : 500;
    if (statusCode >= 500) app.log.error(error);
    reply
      .code(statusCode)
      .header('Cache-Control', 'no-store')
      .send({
        error: error.code ?? 'INTERNAL_ERROR',
        message: statusCode >= 500 ? 'The request could not be completed.' : error.message,
      });
  });

  // The host has no page of its own at the root: the uploader is the front door.
  app.get('/', async (_request, reply) => reply.redirect('/upload', 302));

  app.get('/health', async () => ({ ok: true }));
  app.get('/healthz', async () => ({ ok: true }));

  app.get('/robots.txt', async (_request, reply) => {
    reply.headers({
      'Cache-Control': 'public, max-age=3600',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Robots-Tag': 'noindex',
    });
    return [
      'User-agent: *',
      'Disallow: /reports/',
      'Disallow: /guides/',
      'Disallow: /upload',
      'Disallow: /html/',
      '',
    ].join('\n');
  });

  // The gallery is part of the uploader UI, so it is for signed-in uploaders;
  // the stylesheet, script and fonts below are public, like the reports that load them.
  app.get('/html/components', async (request, reply) => {
    const session = currentUploader(request);
    reply.type('text/html; charset=utf-8');
    if (!session) {
      uiHeaders(reply);
      return uploaderLoginPage(request, reply);
    }
    galleryHeaders(reply);
    return componentLibraryPage({
      account: session.via === 'google' ? session.email : null,
    });
  });

  app.get('/html/components.css', async (_request, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/css; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return COMPONENTS_CSS;
  });

  app.get('/html/components.js', async (_request, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/javascript; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return COMPONENTS_SCRIPT;
  });

  app.get('/html/fonts/:file', async (request, reply) => {
    const font = COMPONENT_FONTS.get(request.params.file);
    if (!font) throw appError('FILE_NOT_FOUND', 'No such font.', 404);
    reply.headers({
      'Cache-Control': 'public, max-age=604800',
      'Content-Type': 'font/woff2',
      'X-Content-Type-Options': 'nosniff',
    });
    return reply.send(font);
  });

  app.get('/html/report-tools.js', async (_request, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/javascript; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return REPORT_TOOLS_SCRIPT;
  });

  app.get('/html/client-shell.js', async (_request, reply) => {
    reply.headers({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/javascript; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return CLIENT_SHELL_SCRIPT;
  });

  app.get('/upload', async (request, reply) => {
    uiHeaders(reply);
    const session = currentUploader(request);
    reply.type('text/html; charset=utf-8');
    if (!session) return uploaderLoginPage(request, reply);
    const [recentReports, directory] = await Promise.all([
      store.list({ ownerKey: session.ownerKey }),
      clientsForUpload(),
    ]);
    return uploadPage({
      csrfToken: session.csrf,
      maxBytes: MAX_UPLOAD_BYTES,
      recentReports,
      publicHost: new URL(normalizedOrigin).host,
      // The list matches slugs against every client; the form offers the active ones.
      clients: [...directory.all, DEMO_CLIENT],
      activeClients: directory.all.filter((client) => !client.status || client.status === 'active'),
      clientDirectoryAvailable: directory.available && directory.all.length > 0,
      clientPasswords: await clientPasswordStates(session, recentReports),
      account: session.via === 'google' ? session.email : null,
      teamSsoAvailable: Boolean(teamSsoConfig),
    });
  });

  /** Browser session + CSRF + Origin gate shared by uploader mutations. */
  function requireUploaderMutation(request) {
    assertOrigin(request, normalizedOrigin);
    if (!currentUploader(request)) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const session = uploaderForCsrf(request);
    if (!session) throw appError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    return session;
  }

  async function deleteReport(request, { actor, ownerKey }) {
    const deleted = await store.delete(request.params.slug, {
      actor,
      authorize: ownerAuthorizer({ actor, ownerKey }),
    });
    request.log.info({
      operation: 'delete-report',
      actor,
      slug: deleted.slug,
      versionId: deleted.versionId,
      size: deleted.size,
      fileCount: deleted.fileCount,
    });
    return { ok: true, slug: deleted.slug };
  }

  /**
   * `teamReplace` is set on the API route only: `true` lets an uploader who
   * does not own the report replace its files (never its password, kind or
   * sign-in setting), `false` adds the hint to the refusal.
   */
  async function replaceReport(request, reply, { actor, ownerKey, teamReplace }) {
    if (!request.isMultipart()) {
      throw appError('MULTIPART_REQUIRED', 'Upload the report as multipart form data.', 415);
    }
    const upload = await readUpload(request, { fixedSlug: request.params.slug });
    try {
      const passwordHash = upload.password === undefined
        ? undefined
        : (upload.password ? await hashPassword(upload.password) : null);
      const encryptedPassword = upload.password === undefined
        ? undefined
        : (upload.password && upload.storePassword
          ? encryptSecret(upload.password, sessionSecret)
          : null);
      await assertActiveClient(upload.details.clientSlug);
      const files = await preparePackageFiles(upload);
      let asTeammate = false;
      const authorize = (previous) => {
        if (actor === 'admin' || ownsReport(previous, ownerKey)) return undefined;
        if (!teamReplace) {
          throw appError(
            'NOT_OWNER',
            teamReplace === false
              ? 'Only the uploader who published this report (or an administrator) can change it. '
                + 'To replace a teammate\'s report on purpose, send X-Team-Replace: 1.'
              : 'Only the uploader who published this report (or an administrator) can change it.',
            403,
          );
        }
        if (
          upload.password !== undefined
          || upload.teamSso !== undefined
          || hasDetails(upload.details)
          || (upload.kind !== undefined && upload.kind !== packageKind(previous))
        ) {
          throw appError(
            'TEAM_REPLACE_FILES_ONLY',
            'A team replace changes the files only. Leave out password, kind, team_sso and the report '
              + 'details (title, reportDate, reportType, clientSlug, audience); the owner or an administrator sets those.',
            403,
          );
        }
        asTeammate = true;
        return { audit: { teamReplace: true, editorKeyHash: hashOwnerKey(ownerKey) } };
      };
      const metadata = await store.replace({
        slug: upload.slug,
        files,
        passwordHash,
        encryptedPassword,
        kind: upload.kind,
        teamSso: upload.teamSso,
        details: upload.details,
        actor,
        authorize,
      });
      request.log.info({
        operation: 'replace-report',
        actor,
        team_replace: asTeammate,
        slug: metadata.slug,
        versionId: metadata.versionId,
        previousVersionId: metadata.previousVersionId,
        size: metadata.size,
        fileCount: metadata.fileCount,
        sha256: metadata.sha256,
        protected: metadata.protected,
        team_sso: teamSsoAllowed(metadata),
      });
      reply.code(200);
      return {
        slug: metadata.slug,
        kind: metadata.kind,
        protected: metadata.protected,
        versionId: metadata.versionId,
        url: `${normalizedOrigin}${publicPath(metadata)}`,
        ...(asTeammate ? { teamReplace: true } : {}),
      };
    } finally {
      await upload.cleanup();
    }
  }

  // ── Uploader self-service: delete / replace what this session published ──
  app.delete('/upload/reports/:slug', async (request) => {
    const session = requireUploaderMutation(request);
    return deleteReport(request, { actor: 'uploader', ownerKey: session.ownerKey });
  });

  app.post('/upload/reports/:slug/replace', async (request, reply) => {
    const session = requireUploaderMutation(request);
    return replaceReport(request, reply, {
      actor: 'uploader',
      ownerKey: session.ownerKey,
    });
  });

  /** Set, change, or remove a report's viewer password without re-uploading. */
  async function setReportPassword(request, { actor, ownerKey }) {
    const raw = request.body?.password;
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      throw appError('INVALID_PASSWORD', 'Send the new viewer password as a string, or empty to remove it.', 400);
    }
    const password = typeof raw === 'string' ? raw : '';
    if (password && password.length < 8) {
      throw appError('PASSWORD_TOO_SHORT', 'Report passwords need at least 8 characters.', 400);
    }
    // storePassword defaults true (upload UI can reveal); API may send false.
    const storePassword = request.body?.storePassword !== false
      && request.body?.store_password !== false;
    const metadata = await store.setPassword(request.params.slug, {
      passwordHash: password ? await hashPassword(password) : null,
      encryptedPassword: password && storePassword
        ? encryptSecret(password, sessionSecret)
        : null,
      actor,
      authorize: ownerAuthorizer({ actor, ownerKey }),
    });
    request.log.info({
      operation: 'set-password',
      actor,
      slug: metadata.slug,
      versionId: metadata.versionId,
      protected: metadata.protected,
    });
    return { ok: true, slug: metadata.slug, protected: metadata.protected };
  }

  app.post('/upload/reports/:slug/password', async (request) => {
    const session = requireUploaderMutation(request);
    return setReportPassword(request, { actor: 'uploader', ownerKey: session.ownerKey });
  });

  // ── Machine twins: uploader password + X-Owner-Key, or admin password ──
  app.delete('/upload/api/reports/:slug', async (request) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    return deleteReport(request, caller);
  });

  app.post('/upload/api/reports/:slug/replace', async (request, reply) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    return replaceReport(request, reply, caller);
  });

  app.post('/upload/api/reports/:slug/password', async (request) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    return setReportPassword(request, caller);
  });

  /**
   * Keep one protected report password-only (`{ "team_sso": false }`) or let
   * team Google sign-in open it again (`true`). Same auth as the password route.
   */
  app.post('/upload/api/reports/:slug/team-sso', async (request) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    const value = request.body?.team_sso;
    if (typeof value !== 'boolean') {
      throw appError('INVALID_TEAM_SSO', 'Send { "team_sso": true } or { "team_sso": false }.', 400);
    }
    const metadata = await store.setTeamSso(request.params.slug, {
      teamSso: value,
      actor: caller.actor,
      authorize: ownerAuthorizer(caller),
    });
    request.log.info({
      operation: 'set-team-sso',
      actor: caller.actor,
      slug: metadata.slug,
      team_sso: metadata.team_sso,
    });
    return { ok: true, slug: metadata.slug, team_sso: metadata.team_sso };
  });

  /**
   * A redirect leads to a report that exists, is not this one and does not
   * redirect itself. Visits check the chain again (resolveRedirect): a target
   * can be deleted or superseded later.
   */
  async function assertRedirectTarget(rawSource, target) {
    if (target === normalizeSlug(rawSource)) {
      throw appError('INVALID_REDIRECT', 'A report cannot redirect to itself.');
    }
    let metadata;
    try {
      metadata = await store.readMetadata(target);
    } catch (error) {
      if (error.code === 'REPORT_NOT_FOUND') {
        throw appError('INVALID_REDIRECT', `There is no report at ${target}.`);
      }
      throw error;
    }
    if (packageKind(metadata) !== 'report') {
      throw appError('INVALID_REDIRECT', `${target} is a guide: redirect to a report.`);
    }
    if (metadata.redirectTo) {
      throw appError('INVALID_REDIRECT', `${target} redirects to ${metadata.redirectTo}: point at that report instead.`);
    }
  }

  /**
   * Set a report's details without re-uploading: title, reportDate
   * (YYYY-MM-DD), reportType (weekly, plan, …), clientSlug, redirectTo
   * (the report that replaced it) and audience (internal or external, for the
   * /upload filter). Same auth as the password route; the owner or an
   * administrator. Null or "" clears one.
   */
  app.post('/upload/api/reports/:slug/details', async (request) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    const body = request.body && typeof request.body === 'object' ? request.body : {};
    const details = normalizeDetails({
      title: body.title,
      reportDate: body.reportDate,
      reportType: body.reportType,
      clientSlug: body.clientSlug,
      redirectTo: body.redirectTo,
      audience: body.audience,
    });
    await assertActiveClient(details.clientSlug);
    const save = () => store.updateDetails(request.params.slug, details, {
      actor: caller.actor,
      authorize: ownerAuthorizer(caller),
    });
    // Check and save under one lock, so two saves cannot point reports at each other.
    const metadata = details.redirectTo === undefined
      ? await save()
      : await store.withRedirectLock(async () => {
        if (details.redirectTo) await assertRedirectTarget(request.params.slug, details.redirectTo);
        return save();
      });
    request.log.info({
      operation: 'update-details',
      actor: caller.actor,
      slug: metadata.slug,
      clientSlug: metadata.clientSlug ?? null,
      reportType: metadata.reportType ?? null,
    });
    return {
      ok: true,
      slug: metadata.slug,
      title: metadata.title ?? null,
      reportDate: metadata.reportDate ?? null,
      reportType: metadata.reportType ?? null,
      clientSlug: metadata.clientSlug ?? null,
      redirectTo: metadata.redirectTo ?? null,
      audience: metadata.audience ?? null,
    };
  });

  /**
   * One viewer password for every report in a client's folder (admin only).
   * `{ "password": "…" }` sets or changes it and signs out its viewers;
   * `{ "password": "" }` removes it.
   */
  app.post('/upload/api/clients/:client/password', async (request) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const caller = await resolveApiActor(request, { uploadPasswordHash, adminPasswordHash });
    loginLimiter.clear(key);
    if (caller.actor !== 'admin') {
      throw appError('ADMIN_REQUIRED', 'Only an administrator can set a client password.', 403);
    }
    const clientSlug = normalizeClientSlug(request.params.client);
    const raw = request.body?.password;
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      throw appError('INVALID_PASSWORD', 'Send the client password as a string, or empty to remove it.', 400);
    }
    const password = typeof raw === 'string' ? raw : '';
    if (password && password.length < 8) {
      throw appError('PASSWORD_TOO_SHORT', 'Client passwords need at least 8 characters.', 400);
    }
    if (password) await assertActiveClient(clientSlug);
    const record = await store.setClientPassword(clientSlug, {
      passwordHash: password ? await hashPassword(password) : null,
      encryptedPassword: password ? encryptSecret(password, sessionSecret) : null,
      actor: caller.actor,
    });
    request.log.info({ operation: 'set-client-password', clientSlug, protected: Boolean(record.passwordHash) });
    return { ok: true, clientSlug, protected: Boolean(record.passwordHash) };
  });

  // ── Client archive: the reports in a client's folder, for the client shell ──
  /**
   * The client's reports this viewer may see, newest report date first; null
   * when the client has a password this viewer has not unlocked. A teammate
   * session or the client's unlock cookie sees every report; anyone else sees
   * only the reports that have no password of their own. The archive and the
   * latest link both go by it, so neither names a report the other hides.
   */
  async function visibleClientReports(request, clientSlug) {
    const client = await store.readClient(clientSlug);
    const unlocked = Boolean(currentUploader(request))
      || Boolean(clientSession(request, client, sessionSecret));
    if (client?.passwordHash && !unlocked) return null;
    return (await store.listClientReports(clientSlug))
      .filter((report) => unlocked || !report.protected);
  }

  /** The client's unlock cookie: one cookie for /reports/, bound to its password version. */
  function clientCookie(client) {
    const token = issueToken({
      kind: 'client',
      client: client.slug,
      pwVersion: client.pwVersion,
    }, sessionSecret, {
      ttlMs: REPORT_TTL_MS,
    });
    return serializeCookie(clientCookieName(client.slug), token, {
      path: '/reports/',
      maxAge: REPORT_TTL_MS / 1000,
      secure: secureCookies,
    });
  }

  /**
   * Where a client report's logo leads: the newest report this viewer
   * may open, by the archive's rule plus the report they are on. Null when
   * there is none, so the logo never leads to an error.
   */
  async function newestReportFor(request, clientSlug, metadata) {
    const visible = (await visibleClientReports(request, clientSlug)) ?? [];
    const own = metadata.reportType && !metadata.redirectTo ? [metadata] : [];
    const [newest] = [...visible.filter((report) => report.slug !== metadata.slug), ...own]
      .sort(compareClientReports);
    return newest ? publicPath(newest) : null;
  }

  /** The client password, entered on the client's own gate (its latest link). */
  app.post('/reports/_clients/:client/unlock', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const clientSlug = normalizeClientSlug(request.params.client);
    const client = await store.readClient(clientSlug);
    if (!client?.passwordHash) {
      throw appError('CLIENT_NOT_PROTECTED', 'This client has no password.');
    }
    const key = requestKey(request, `client-unlock:${clientSlug}`);
    if (!unlockLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (typeof password !== 'string' || !await verifyPassword(password, client.passwordHash)) {
      throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    unlockLimiter.clear(key);
    reply.header('Set-Cookie', clientCookie(client));
    return { ok: true, scope: 'client' };
  });

  app.get('/reports/_clients/:client/index.json', async (request, reply) => {
    const clientSlug = normalizeClientSlug(request.params.client);
    reply.headers({
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    });
    const reports = await visibleClientReports(request, clientSlug);
    if (!reports) {
      throw appError('CLIENT_LOCKED', 'Unlock one of this client\'s reports first.', 401);
    }
    return {
      client: { slug: clientSlug, name: await clientDisplayName(clientSlug) },
      reports: reports.map((report) => ({
        slug: report.slug,
        title: report.title ?? report.slug,
        reportDate: report.reportDate ?? null,
        reportType: report.reportType,
        createdAt: report.createdAt ?? null,
        url: publicPath(report),
      })),
    };
  });

  /**
   * The newest report this viewer may open: one link to share with a client.
   * A locked client gets its own password page here, which names no report;
   * after the unlock the page reloads and lands on the newest report.
   */
  app.get('/reports/_clients/:client/latest', async (request, reply) => {
    const clientSlug = normalizeClientSlug(request.params.client);
    // The answer depends on the viewer's cookies: never cache it.
    reply.headers({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
    const reports = await visibleClientReports(request, clientSlug);
    if (!reports) {
      uiHeaders(reply);
      return reply
        .type('text/html; charset=utf-8')
        .send(reportPasswordPage({
          slug: clientSlug,
          unlockUrl: `/reports/_clients/${clientSlug}/unlock`,
          subject: `${await clientDisplayName(clientSlug)}'s reports`,
        }));
    }
    const [latest] = reports;
    if (!latest) throw appError('REPORT_NOT_FOUND', 'Report not found.', 404);
    return reply.redirect(publicPath(latest), 302);
  });

  /**
   * A client's favicon for the upload form's client picker, fetched from the
   * client's own website and cached here. 404 when the client is unknown or its
   * site has no icon: the picker then shows the client's initial.
   */
  app.get('/upload/client-icons/:client', async (request, reply) => {
    if (!currentUploader(request)) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const clientSlug = normalizeClientSlug(request.params.client);
    const { all } = await clientsForUpload();
    const client = all.find((entry) => entry.slug === clientSlug);
    const icon = client?.website ? await loadClientIcon(client.website) : null;
    reply.headers({
      // An SVG opened on its own must not run anything.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    });
    if (!icon) {
      reply.header('Cache-Control', 'private, max-age=3600');
      throw appError('ICON_NOT_FOUND', 'This client has no icon.', 404);
    }
    reply.header('Cache-Control', 'private, max-age=86400');
    reply.type(icon.contentType);
    return reply.send(icon.body);
  });

  app.get('/upload/previews/:slug/', async (request, reply) => {
    const session = currentUploader(request);
    if (!session) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    assertUploaderMayOpen(session, metadata);
    if (metadata.entryPath.toLowerCase() !== 'index.html') {
      const encodedPath = metadata.entryPath
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      return reply.redirect(`/upload/previews/${slug}/${encodedPath}`, 302);
    }
    return serveUploaderPreviewFile({
      reply,
      store,
      slug,
      path: metadata.entryPath,
    });
  });

  app.get('/upload/previews/:slug/*', async (request, reply) => {
    const session = currentUploader(request);
    if (!session) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const slug = normalizeSlug(request.params.slug);
    assertUploaderMayOpen(session, await store.readMetadata(slug));
    const rawPath = String(request.params['*'] ?? '');
    const path = normalizePackagePath(
      rawPath.endsWith('/') ? `${rawPath}index.html` : rawPath,
    );
    return serveUploaderPreviewFile({ reply, store, slug, path });
  });

  /**
   * Viewer password for a protected report. Uploader session only, fetched on
   * demand so the plaintext is never embedded in the upload page HTML.
   */
  app.get('/upload/reports/:slug/password', async (request, reply) => {
    const session = currentUploader(request);
    if (!session) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    assertUploaderMayOpen(session, metadata);
    if (!metadata.protected) {
      throw appError('REPORT_NOT_PROTECTED', 'This report does not have a viewer password.', 404);
    }
    if (!metadata.encryptedPassword) {
      throw appError(
        'PASSWORD_NOT_STORED',
        'This report was uploaded before viewer passwords were kept, so it cannot be shown.',
        404,
      );
    }
    const password = decryptSecret(metadata.encryptedPassword, sessionSecret);
    if (password === null) {
      throw appError(
        'PASSWORD_UNREADABLE',
        'The stored viewer password could not be decrypted — SESSION_SECRET may have changed.',
        409,
      );
    }
    reply.header('Cache-Control', 'no-store');
    return { slug, password };
  });

  /**
   * A client password opens every report in the client's folder, so a
   * teammate signed in with Google sees it only where they could open each of
   * those reports anyway: none may be password-only for them (team_sso off
   * and not theirs). An upload-password session sees every one.
   */
  function uploaderMaySeeClientPassword(session, clientSlug, reports) {
    if (session.via !== 'google') return true;
    return reports.every((report) => (
      report.clientSlug !== clientSlug || packageKind(report) !== 'report'
        || teamSsoAllowed(report) || report.owned
    ));
  }

  /**
   * For the upload page: per client of the listed reports that has a password,
   * whether it can be shown and whether this session may see it. The password
   * itself is fetched on demand, like a report's.
   */
  async function clientPasswordStates(session, reports) {
    const slugs = new Set(reports
      .filter((report) => packageKind(report) === 'report' && report.clientSlug)
      .map((report) => report.clientSlug));
    const states = {};
    for (const clientSlug of slugs) {
      let client;
      try {
        client = await store.readClient(clientSlug);
      } catch {
        continue;
      }
      if (!client?.passwordHash) continue;
      states[clientSlug] = {
        stored: Boolean(client.encryptedPassword),
        visible: uploaderMaySeeClientPassword(session, clientSlug, reports),
      };
    }
    return states;
  }

  /**
   * Reveal a client's password to a teammate on the upload page, fetched on
   * demand like a report's viewer password so it is never in the page HTML.
   */
  app.get('/upload/clients/:client/password', async (request, reply) => {
    const session = currentUploader(request);
    if (!session) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const clientSlug = normalizeClientSlug(request.params.client);
    const client = await store.readClient(clientSlug);
    if (!client?.passwordHash) {
      throw appError('CLIENT_NOT_PROTECTED', 'This client has no password.', 404);
    }
    const reports = await store.list({ ownerKey: session.ownerKey });
    if (!uploaderMaySeeClientPassword(session, clientSlug, reports)) {
      throw appError(
        'PASSWORD_ONLY',
        'This client has password-only reports. Sign in with the upload password to see its password.',
        403,
      );
    }
    if (!client.encryptedPassword) {
      throw appError(
        'PASSWORD_NOT_STORED',
        'This client password was set before it could be shown. An administrator has to set it again.',
        404,
      );
    }
    const password = decryptSecret(client.encryptedPassword, sessionSecret);
    if (password === null) {
      throw appError(
        'PASSWORD_UNREADABLE',
        'The stored client password could not be decrypted — an administrator has to set it again.',
        409,
      );
    }
    reply.header('Cache-Control', 'no-store');
    return { clientSlug, password };
  });

  app.post('/upload/login', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const key = requestKey(request, 'upload-login');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (typeof password !== 'string' || !await verifyPassword(password, uploadPasswordHash)) {
      throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    loginLimiter.clear(key);
    const token = issueToken({
      kind: 'uploader',
      csrf: randomBytes(24).toString('base64url'),
      // Per-login owner key: reports published by this session can later be
      // replaced or deleted from the same browser session.
      ownerKey: randomBytes(32).toString('base64url'),
    }, sessionSecret, { ttlMs: UPLOADER_TTL_MS });
    // Path '/' (not '/upload') so served /reports pages can show the shell's
    // real session state. HttpOnly + SameSite=Strict + the signed token keep
    // it a server-side read; every mutating route still demands CSRF + Origin.
    reply.header('Set-Cookie', serializeCookie(UPLOADER_COOKIE, token, {
      path: '/',
      maxAge: UPLOADER_TTL_MS / 1000,
      secure: secureCookies,
    }));
    return { ok: true };
  });

  /** Signs out of the uploader and, when present, the Google team session. */
  app.post('/upload/logout', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const session = uploaderForCsrf(request);
    if (!session) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    // Clear both paths: '/' for current sessions and '/upload' for cookies
    // issued before the path widened.
    reply.header('Set-Cookie', [
      serializeCookie(UPLOADER_COOKIE, '', {
        path: '/',
        maxAge: 0,
        secure: secureCookies,
      }),
      serializeCookie(UPLOADER_COOKIE, '', {
        path: '/upload',
        maxAge: 0,
        secure: secureCookies,
      }),
    ]);
    if (teamSsoConfig) {
      clearTeamSession(reply);
      if (session.via === 'google') {
        request.log.info({ operation: 'team-sign-out', email: session.email });
      }
    }
    return { ok: true };
  });

  // ── Team sign-in with Google (OpenID Connect, code flow + PKCE) ──
  function requireTeamSso() {
    if (!teamSsoConfig) throw appError('NOT_FOUND', 'Not found.', 404);
  }

  function signInHeaders(reply) {
    reply.headers({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    });
  }

  app.get(TEAM_SIGN_IN_PATH, async (request, reply) => {
    requireTeamSso();
    signInHeaders(reply);
    const returnTo = safeReturnPath(request.query?.return_to, normalizedOrigin);
    if (teamSession(request)) return reply.redirect(returnTo, 303);
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const pkce = createPkcePair();
    // Short-lived and single-use; binds Google's answer to this browser.
    const flow = issueToken(
      { kind: 'team-oauth', state, nonce, verifier: pkce.verifier, returnTo },
      teamSsoConfig.sessionSecret,
      { ttlMs: TEAM_FLOW_TTL_MS },
    );
    reply.header('Set-Cookie', teamCookie(TEAM_FLOW_COOKIE, flow, {
      path: TEAM_CALLBACK_PATH,
      maxAgeMs: TEAM_FLOW_TTL_MS,
    }));
    const { allowedDomains } = teamSsoConfig;
    return reply.redirect(google.authorizationUrl({
      state,
      nonce,
      codeChallenge: pkce.challenge,
      hostedDomain: allowedDomains.length === 1 ? allowedDomains[0] : null,
    }), 302);
  });

  /**
   * Google sends the browser back here. Every outcome redirects to the page
   * the person asked for: signed in, or back at its password prompt with a
   * notice. Codes, tokens, and cookies never reach the logs or the audit file.
   */
  app.get(TEAM_CALLBACK_PATH, async (request, reply) => {
    requireTeamSso();
    signInHeaders(reply);
    const flowToken = verifyToken(
      parseCookies(request.headers.cookie)[TEAM_FLOW_COOKIE],
      teamSsoConfig.sessionSecret,
    );
    const flow = flowToken?.kind === 'team-oauth' ? flowToken : null;
    const returnTo = safeReturnPath(flow?.returnTo, normalizedOrigin);
    const slug = packageSlugFromPath(returnTo);
    reply.header('Set-Cookie', teamCookie(TEAM_FLOW_COOKIE, '', {
      path: TEAM_CALLBACK_PATH,
      maxAgeMs: 0,
    }));

    const limitKey = requestKey(request, 'team-sign-in');
    try {
      const { state, code, error } = request.query ?? {};
      if (!flow || typeof state !== 'string' || !sameString(state, flow.state)) {
        throw appError('STATE_MISMATCH', 'The sign-in expired or started in another browser.', 400);
      }
      // Counted only once the state matches this browser's own sign-in, so
      // bare or forged hits (e.g. <img> tags on another site) can't use up an
      // IP's attempts and lock teammates out.
      if (!teamSignInLimiter.take(limitKey)) {
        throw appError('RATE_LIMITED', 'Too many sign-in attempts. Try again later.', 429);
      }
      if (error !== undefined) {
        throw appError(
          error === 'access_denied' ? 'CANCELLED' : 'GOOGLE_ERROR',
          'Google did not complete the sign-in.',
          400,
        );
      }
      if (typeof code !== 'string' || !code || code.length > 4096) {
        throw appError('CODE_MISSING', 'Google did not return a sign-in code.', 400);
      }
      const idToken = await google.exchangeCode({ code, codeVerifier: flow.verifier });
      const claims = await google.verifyIdToken(idToken, { nonce: flow.nonce });
      const account = checkTeamAccount(claims, teamSsoConfig.allowedDomains);
      if (!account.ok) {
        await store.recordEvent({
          action: 'team-sign-in-refused',
          actor: 'google',
          email: account.email,
          reason: account.reason,
          slug,
        });
        request.log.warn({
          operation: 'team-sign-in-refused',
          email: account.email,
          reason: account.reason,
          slug,
        });
        setTeamNotice(reply, { reason: 'refused', email: account.email });
        return reply.redirect(returnTo, 303);
      }

      teamSignInLimiter.clear(limitKey);
      // Audit first: a session is only issued once its sign-in is on record.
      await store.recordEvent({
        action: 'team-sign-in',
        actor: 'google',
        email: account.email,
        slug,
      });
      request.log.info({ operation: 'team-sign-in', email: account.email, slug });
      const session = issueToken({
        kind: 'team',
        email: account.email,
        sub: account.sub,
        hd: account.hostedDomain,
        csrf: randomBytes(24).toString('base64url'),
      }, teamSsoConfig.sessionSecret, { ttlMs: TEAM_TTL_MS });
      reply.header('Set-Cookie', teamCookie(TEAM_COOKIE, session, {
        path: TEAM_COOKIE_PATH,
        maxAgeMs: TEAM_TTL_MS,
      }));
      return reply.redirect(returnTo, 303);
    } catch (error) {
      request.log.warn({
        operation: 'team-sign-in-failed',
        reason: error.code ?? error.name ?? 'Error',
        // Only messages this service wrote (they never carry codes or tokens).
        message: error.statusCode ? error.message : undefined,
        slug,
      });
      setTeamNotice(reply, {
        reason: error.code === 'CANCELLED' ? 'cancelled' : 'failed',
      });
      return reply.redirect(returnTo, 303);
    }
  });

  /** A sign-out link that works from anywhere: shows the account, then signs out. */
  app.get(TEAM_SIGN_OUT_PATH, async (request, reply) => {
    requireTeamSso();
    uiHeaders(reply);
    const session = currentUploader(request);
    return reply.type('text/html; charset=utf-8').send(signOutPage({
      csrfToken: session?.csrf ?? null,
      email: session?.via === 'google' ? session.email : null,
    }));
  });

  app.get('/upload/admin', async (request, reply) => {
    uiHeaders(reply);
    const session = adminSession(request, sessionSecret);
    reply.type('text/html; charset=utf-8');
    if (!session) return adminLoginPage();

    const requestedOffset = Number(request.query?.eventsOffset ?? 0);
    const eventsOffset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0
      ? requestedOffset
      : 0;
    const [reports, timeline] = await Promise.all([
      store.list(),
      store.timeline({ offset: eventsOffset, limit: 50 }),
    ]);
    let clients = [];
    let clientDirectoryAvailable = true;
    try {
      clients = await loadActiveClients();
    } catch (error) {
      clientDirectoryAvailable = false;
      request.log.warn({ error }, 'could not load active clients');
    }
    return adminDashboardPage({
      csrfToken: session.csrf,
      reports,
      clients,
      clientDirectoryAvailable,
      events: timeline.events,
      hasMoreEvents: timeline.hasMore,
      eventsOffset,
    });
  });

  app.post('/upload/admin/login', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const key = requestKey(request, 'admin-login');
    if (!adminLoginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (
      typeof password !== 'string'
      || !await verifyPassword(password, adminPasswordHash)
    ) {
      throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    adminLoginLimiter.clear(key);
    const token = issueToken({
      kind: 'admin',
      csrf: randomBytes(24).toString('base64url'),
    }, sessionSecret, { ttlMs: ADMIN_TTL_MS });
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, token, {
      path: '/upload/admin',
      maxAge: ADMIN_TTL_MS / 1000,
      secure: secureCookies,
    }));
    return { ok: true };
  });

  app.post('/upload/admin/logout', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const session = adminSession(request, sessionSecret);
    if (!session || request.headers['x-csrf-token'] !== session.csrf) {
      throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, '', {
      path: '/upload/admin',
      maxAge: 0,
      secure: secureCookies,
    }));
    return { ok: true };
  });

  app.delete('/upload/admin/reports/:slug', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const session = adminSession(request, sessionSecret);
    if (!session) throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    if (request.headers['x-csrf-token'] !== session.csrf) {
      throw appError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    }
    const deleted = await store.delete(request.params.slug);
    request.log.info({
      operation: 'delete-report',
      slug: deleted.slug,
      versionId: deleted.versionId,
      size: deleted.size,
      fileCount: deleted.fileCount,
    });
    return { ok: true, slug: deleted.slug };
  });

  app.post('/upload/admin/reports/:slug/client', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const session = adminSession(request, sessionSecret);
    if (!session) throw appError('INVALID_SESSION', 'Your session has expired.', 401);
    if (request.headers['x-csrf-token'] !== session.csrf) {
      throw appError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    }
    const requestedClientSlug = request.body?.clientSlug;
    if (
      requestedClientSlug !== null
      && requestedClientSlug !== undefined
      && typeof requestedClientSlug !== 'string'
    ) {
      throw appError('INVALID_CLIENT', 'Choose a valid client.', 400);
    }
    const clientSlug = requestedClientSlug ? normalizeClientSlug(requestedClientSlug) : null;
    await assertActiveClient(clientSlug);
    const report = await store.assignClient(request.params.slug, clientSlug);
    return { ok: true, slug: report.slug, clientSlug: report.clientSlug };
  });

  /**
   * `ownerKey` is the secret that will later authorize replace/delete.
   * `revealOwnerKey` echoes it in the response (API publishes that had the
   * server mint one — the caller has no other way to learn it).
   */
  async function publishUpload(request, reply, { ownerKey, revealOwnerKey = false }) {
    if (!request.isMultipart()) {
      throw appError('MULTIPART_REQUIRED', 'Upload the report as multipart form data.', 415);
    }
    const upload = await readUpload(request);
    try {
      const passwordHash = upload.password ? await hashPassword(upload.password) : null;
      const encryptedPassword = upload.password && upload.storePassword
        ? encryptSecret(upload.password, sessionSecret)
        : null;
      await assertActiveClient(upload.details.clientSlug);
      const files = await preparePackageFiles(upload);
      const metadata = await store.publish({
        slug: upload.slug,
        files,
        passwordHash,
        encryptedPassword,
        ownerKeyHash: hashOwnerKey(ownerKey),
        kind: upload.kind ?? 'report',
        teamSso: upload.teamSso ?? true,
        details: upload.details,
      });
      request.log.info({
        operation: 'publish-report',
        slug: metadata.slug,
        size: metadata.size,
        fileCount: metadata.fileCount,
        sha256: metadata.sha256,
        protected: metadata.protected,
        team_sso: metadata.team_sso,
      });
      reply.code(201);
      const result = {
        slug: metadata.slug,
        kind: metadata.kind,
        protected: metadata.protected,
        url: `${normalizedOrigin}${publicPath(metadata)}`,
      };
      if (revealOwnerKey) result.ownerKey = ownerKey;
      return result;
    } finally {
      await upload.cleanup();
    }
  }

  app.post('/upload', async (request, reply) => {
    const session = requireUploaderMutation(request);
    return publishUpload(request, reply, { ownerKey: session.ownerKey });
  });

  /**
   * Machine twin of POST /upload — same publish path, uploader password auth.
   * Send `X-Owner-Key` to bind the report to a key you keep; otherwise the
   * server mints one and returns it as `ownerKey` (shown once).
   */
  app.post('/upload/api', async (request, reply) => {
    const key = requestKey(request, 'upload-api');
    if (!loginLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    await assertUploaderPassword(request, uploadPasswordHash);
    loginLimiter.clear(key);
    const suppliedKey = extractOwnerKey(request);
    return publishUpload(request, reply, {
      ownerKey: suppliedKey ?? randomBytes(32).toString('base64url'),
      revealOwnerKey: suppliedKey === null,
    });
  });

  // Goals a reader adds in a report's goals card (goal-list with add and shared):
  // kept on the host, so everyone who can open the report sees them. Reading
  // follows the report's own gate. Writing also needs that gate to exist: a report
  // anyone can open is one anyone could write through. A read says which it is
  // (writable), so a page keeps a reader's additions in the browser when the host
  // would refuse them.
  async function sharedGoalsAccess(request, { write = false } = {}) {
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    if (packageKind(metadata) !== 'report') throw appError('REPORT_NOT_FOUND', 'Report not found.', 404);
    const client = metadata.clientSlug ? await store.readClient(metadata.clientSlug) : null;
    const locked = Boolean(metadata.protected) || Boolean(client?.passwordHash);
    const allowed = reportSession(request, metadata, sessionSecret)
      || clientSession(request, client, sessionSecret)
      || teamAccess?.unlocks(request, metadata);
    if (locked && !allowed) throw appError('REPORT_LOCKED', 'Unlock this report first.', 401);
    if (write && !locked) {
      throw appError('SHARED_NEEDS_PASSWORD', 'Goals and tasks can be shared on password-protected reports only.', 403);
    }
    return { scope: sharedGoalsScope(metadata), writable: locked, metadata };
  }

  app.get('/reports/:slug/_shared/goals', async (request, reply) => {
    const { scope, writable } = await sharedGoalsAccess(request);
    reportHeaders(reply);
    return { goals: await store.readSharedGoals(scope), writable };
  });

  app.post('/reports/:slug/_shared/goals', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const { scope } = await sharedGoalsAccess(request, { write: true });
    if (!sharedGoalsLimiter.take(requestKey(request, `shared-goals:${scope}`))) {
      throw appError('RATE_LIMITED', 'Too many changes. Try again later.', 429);
    }
    reportHeaders(reply);
    return { goals: await store.changeSharedGoals(scope, (goals) => applyGoalChange(goals, request.body)) };
  });

  // Priorities a reader adds in a report's Monthly priorities card (monthly-priorities with add and shared): the
  // same rules and the same changes as goals, but one list per report, since each month has its own priorities.
  app.get('/reports/:slug/_shared/priorities', async (request, reply) => {
    const { metadata, writable } = await sharedGoalsAccess(request);
    reportHeaders(reply);
    return { priorities: await store.readSharedPriorities(sharedPrioritiesScope(metadata)), writable };
  });

  app.post('/reports/:slug/_shared/priorities', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const { metadata } = await sharedGoalsAccess(request, { write: true });
    const scope = sharedPrioritiesScope(metadata);
    if (!sharedGoalsLimiter.take(requestKey(request, `shared-priorities:${scope}`))) {
      throw appError('RATE_LIMITED', 'Too many changes. Try again later.', 429);
    }
    reportHeaders(reply);
    return { priorities: await store.changeSharedPriorities(scope, (list) => applyGoalChange(list, request.body)) };
  });

  // Tasks a reader adds in a report's task table (task-table with add and shared): the same rules, their own list.
  app.get('/reports/:slug/_shared/tasks', async (request, reply) => {
    const { scope, writable } = await sharedGoalsAccess(request);
    reportHeaders(reply);
    return { tasks: await store.readSharedTasks(scope), writable };
  });

  app.post('/reports/:slug/_shared/tasks', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const { scope } = await sharedGoalsAccess(request, { write: true });
    if (!sharedGoalsLimiter.take(requestKey(request, `shared-tasks:${scope}`))) {
      throw appError('RATE_LIMITED', 'Too many changes. Try again later.', 429);
    }
    reportHeaders(reply);
    return { tasks: await store.changeSharedTasks(scope, (tasks) => applyTaskChange(tasks, request.body)) };
  });

  // The written note on a report's Overview (callout with shared): one per report, kept on the host.
  // Everyone who can open the report reads it. Only the team writes it: a teammate signed in to
  // the uploader, with the upload password or a team Google account (which, like everywhere else, does
  // not reach a password-only report it did not publish). So a client reads the note but cannot change
  // it, and it works on reports with no password too. A read says which the reader is (writable).
  function noteWriter(request, metadata) {
    return uploaderSessions(request).find((session) => session.via !== 'google'
      || teamSsoAllowed(metadata)
      || ownsReport(metadata, session.ownerKey)) ?? null;
  }

  async function sharedNoteAccess(request, { write = false } = {}) {
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    if (packageKind(metadata) !== 'report') throw appError('REPORT_NOT_FOUND', 'Report not found.', 404);
    const client = metadata.clientSlug ? await store.readClient(metadata.clientSlug) : null;
    const locked = Boolean(metadata.protected) || Boolean(client?.passwordHash);
    const writer = noteWriter(request, metadata);
    const allowed = !locked
      || reportSession(request, metadata, sessionSecret)
      || clientSession(request, client, sessionSecret)
      || teamAccess?.unlocks(request, metadata)
      || writer;
    if (!allowed) throw appError('REPORT_LOCKED', 'Unlock this report first.', 401);
    if (write && !writer) {
      throw appError('NOTE_TEAM_ONLY', 'Only the team can change this note. Sign in at /upload first.', 403);
    }
    return { slug, scope: sharedNoteScope(metadata), writer };
  }

  app.get('/reports/:slug/_shared/note', async (request, reply) => {
    const { scope, writer } = await sharedNoteAccess(request);
    reportHeaders(reply);
    return { note: await store.readSharedNote(scope), writable: writer !== null };
  });

  app.post('/reports/:slug/_shared/note', async (request, reply) => {
    assertOrigin(request, normalizedOrigin);
    const { slug, scope, writer } = await sharedNoteAccess(request, { write: true });
    if (!sharedGoalsLimiter.take(requestKey(request, `shared-note:${scope}`))) {
      throw appError('RATE_LIMITED', 'Too many changes. Try again later.', 429);
    }
    const note = await store.changeSharedNote(scope, (current) => applyNoteChange(current, request.body));
    request.log.info({
      operation: note ? 'save-note' : 'clear-note',
      actor: writer.via === 'google' ? writer.email : 'uploader',
      slug,
    });
    reportHeaders(reply);
    return { note };
  });

  // Public routes exist under both bases; a package answers only under its own
  // (servePackageFile redirects the other one).
  for (const base of ['reports', 'guides']) {
    app.get(`/${base}/:slug`, async (request, reply) => {
      const slug = normalizeSlug(request.params.slug);
      reply.redirect(`/${base}/${slug}/`, 308);
    });

    app.get(`/${base}/:slug/`, async (request, reply) => {
      const slug = normalizeSlug(request.params.slug);
      const metadata = await store.readMetadata(slug);
      if (metadata.redirectTo) {
        const target = await resolveRedirect(store, metadata);
        if (target) return redirectToReport(reply, target);
      }
      if (publicBase(metadata) !== base) {
        return reply.redirect(publicPath(metadata), 308);
      }
      if (metadata.entryPath.toLowerCase() !== 'index.html') {
        const encodedPath = metadata.entryPath
          .split('/')
          .map(encodeURIComponent)
          .join('/');
        return reply.redirect(`/${base}/${slug}/${encodedPath}`, 302);
      }
      return servePackageFile({
        request,
        reply,
        store,
        slug,
        path: metadata.entryPath,
        sessionSecret,
        base,
        teamAccess,
        newestReportFor,
      });
    });

    app.get(`/${base}/:slug/*`, async (request, reply) => {
      const slug = normalizeSlug(request.params.slug);
      const rawPath = String(request.params['*'] ?? '');
      const path = normalizePackagePath(
        rawPath.endsWith('/') ? `${rawPath}index.html` : rawPath,
      );
      return servePackageFile({
        request,
        reply,
        store,
        slug,
        path,
        sessionSecret,
        base,
        teamAccess,
        newestReportFor,
      });
    });

    app.post(`/${base}/:slug/unlock`, unlockHandler);
  }

  async function unlockHandler(request, reply) {
    assertOrigin(request, normalizedOrigin);
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    const clientSlug = packageKind(metadata) === 'report' ? metadata.clientSlug ?? null : null;
    const client = clientSlug ? await store.readClient(clientSlug) : null;
    const reportHash = metadata.protected ? metadata.passwordHash ?? null : null;
    const clientHash = client?.passwordHash ?? null;
    if (!reportHash && !clientHash) {
      throw appError('REPORT_NOT_PROTECTED', 'This report does not need a password.');
    }
    const key = requestKey(request, `report-unlock:${slug}`);
    if (!unlockLimiter.take(key)) {
      throw appError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    // The client password opens the whole folder: one cookie for /reports/.
    if (typeof password === 'string' && clientHash && await verifyPassword(password, clientHash)) {
      unlockLimiter.clear(key);
      reply.header('Set-Cookie', clientCookie(client));
      return { ok: true, scope: 'client' };
    }
    if (typeof password !== 'string'
      || !reportHash
      || !await verifyPassword(password, reportHash)) {
      throw appError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    unlockLimiter.clear(key);
    const token = issueToken({
      kind: 'report',
      slug,
      versionId: metadata.versionId,
    }, sessionSecret, {
      ttlMs: REPORT_TTL_MS,
    });
    const cookies = [serializeCookie(reportCookieName(slug), token, {
      path: publicPath(metadata),
      maxAge: REPORT_TTL_MS / 1000,
      secure: secureCookies,
    })];
    // The report's own (older) password keeps working. In a client folder that
    // has a password it opens the folder too, so the archive, the previous /
    // next reports and the logo work the same as with the client password.
    if (clientHash) cookies.push(clientCookie(client));
    reply.header('Set-Cookie', cookies.length === 1 ? cookies[0] : cookies);
    return clientHash ? { ok: true, scope: 'client' } : { ok: true };
  }

  return app;
}
