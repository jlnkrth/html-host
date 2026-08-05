import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import multipart from '@fastify/multipart';
import Fastify from 'fastify';

import {
  AttemptLimiter,
  hashPassword,
  issueToken,
  parseCookies,
  serializeCookie,
  verifyPassword,
  verifyToken,
} from './auth.mjs';
import {
  injectPageToolbar,
  PAGE_TOOLS_SCRIPT,
} from './page-tools.mjs';
import {
  sanitizePageCss,
  sanitizePageHtml,
  sanitizePageSvg,
} from './sanitize.mjs';
import {
  contentTypeForPath,
  PageStore,
  shouldServeInline,
} from './store.mjs';
import {
  adminDashboardPage,
  adminLoginPage,
  componentLibraryPage,
  loginPage,
  pagePasswordPage,
  uploadPage,
} from './templates.mjs';
import {
  applicationError,
  normalizeOrigin,
  normalizePackagePath,
  normalizeSlug,
} from './validation.mjs';

const UPLOADER_COOKIE = 'html_host_uploader';
const ADMIN_COOKIE = 'html_host_admin';
const VIEWER_COOKIE = 'html_host_viewer';
const MAX_COOKIE_TTL_MS = 400 * 24 * 60 * 60 * 1000;
const UPLOADER_TTL_MS = MAX_COOKIE_TTL_MS;
const VIEWER_TTL_MS = MAX_COOKIE_TTL_MS;
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 2_000;

function uiHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
}

function pageHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self'; script-src 'self'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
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

function requireSurface(request, expected) {
  if (request.surface !== expected) {
    throw applicationError('WRONG_ORIGIN', 'Not found.', 404);
  }
}

function assertOrigin(request, expectedOrigin) {
  if (request.headers.origin !== expectedOrigin) {
    throw applicationError('INVALID_ORIGIN', 'Request origin is not allowed.', 403);
  }
}

function requestKey(request, scope) {
  return `${scope}:${request.ip}`;
}

function uploaderSession(request, secret) {
  const token = parseCookies(request.headers.cookie)[UPLOADER_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'uploader' ? session : null;
}

function adminSession(request, secret) {
  const token = parseCookies(request.headers.cookie)[ADMIN_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'admin' ? session : null;
}

function viewerSession(request, metadata, secret) {
  const token = parseCookies(request.headers.cookie)[VIEWER_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'viewer'
    && session.slug === metadata.slug
    && session.versionId === metadata.versionId
    ? session
    : null;
}

function slugPrefixFromOrigin(contentOrigin) {
  const url = new URL(contentOrigin);
  const host = url.host;
  return `${host}/`;
}

async function readUpload(request) {
  let slug;
  let password;
  let tempDirectory;
  const files = [];
  let totalBytes = 0;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        if (part.fieldname !== 'slug' && part.fieldname !== 'password') {
          throw applicationError('UNEXPECTED_FIELD', `Unexpected field: ${part.fieldname}.`);
        }
        if (part.valueTruncated) {
          throw applicationError('FIELD_TOO_LARGE', `${part.fieldname} is too long.`);
        }
        if (part.fieldname === 'slug') {
          if (slug !== undefined) {
            throw applicationError('DUPLICATE_FIELD', 'Slug was provided twice.');
          }
          slug = String(part.value);
        } else {
          if (password !== undefined) {
            throw applicationError('DUPLICATE_FIELD', 'Password was provided twice.');
          }
          password = String(part.value);
        }
        continue;
      }

      if (part.fieldname !== 'file') {
        part.file.resume();
        throw applicationError('UNEXPECTED_FILE', 'Unexpected uploaded file field.');
      }
      if (files.length >= MAX_UPLOAD_FILES) {
        part.file.resume();
        throw applicationError(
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
        throw applicationError(
          'FILE_TOO_LARGE',
          `A file is larger than ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
          413,
        );
      }
      const { size } = await stat(tempPath);
      totalBytes += size;
      if (totalBytes > MAX_UPLOAD_BYTES) {
        throw applicationError(
          'UPLOAD_TOO_LARGE',
          `The package is larger than ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`,
          413,
        );
      }
      files.push({ path, tempPath });
    }

    const normalizedSlug = normalizeSlug(slug);
    if (!files.length) throw applicationError('FILE_REQUIRED', 'Choose at least one file.');
    if (password !== undefined && password.length < 8) {
      throw applicationError(
        'PASSWORD_TOO_SHORT',
        'Page passwords need at least 8 characters.',
      );
    }
    return {
      slug: normalizedSlug,
      password: password || null,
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
      throw applicationError('INVALID_TEXT_FILE', `${path} contains invalid bytes.`);
    }
    return text;
  } catch (error) {
    if (error instanceof TypeError) {
      throw applicationError('INVALID_ENCODING', `${path} must use UTF-8.`);
    }
    throw error;
  }
}

async function preparePackageFiles(upload, blockedOrigin) {
  const prepared = [];
  for (const file of upload.files) {
    const buffer = await readFile(file.tempPath);
    const extension = extname(file.path).toLowerCase();
    if (extension === '.html' || extension === '.htm') {
      const html = decodeUtf8(buffer, file.path);
      prepared.push({
        path: file.path,
        content: sanitizePageHtml(html, {
          blockedOrigin,
          documentPath: file.path,
        }),
      });
    } else if (extension === '.css') {
      prepared.push({
        path: file.path,
        content: sanitizePageCss(decodeUtf8(buffer, file.path), {
          documentPath: file.path,
        }),
      });
    } else if (extension === '.svg') {
      prepared.push({
        path: file.path,
        content: sanitizePageSvg(decodeUtf8(buffer, file.path)),
      });
    } else {
      prepared.push({ path: file.path, content: buffer });
    }
  }
  return prepared;
}

async function servePackageFile({
  request,
  reply,
  store,
  slug,
  path,
  sessionSecret,
}) {
  const page = await store.read(slug, path);
  const extension = extname(page.file.path).toLowerCase();
  if (
    page.metadata.protected
    && !viewerSession(request, page.metadata, sessionSecret)
  ) {
    if (extension === '.html' || extension === '.htm') {
      uiHeaders(reply);
      return reply
        .type('text/html; charset=utf-8')
        .send(pagePasswordPage({ slug }));
    }
    throw applicationError('PAGE_LOCKED', 'Unlock this page first.', 401);
  }

  pageHeaders(reply);
  const contentType = page.file.contentType
    ?? contentTypeForPath(page.file.path);
  reply.type(contentType);
  if (!shouldServeInline(page.file.path)) {
    const filename = page.file.path.split('/').at(-1).replaceAll('"', '');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
  }
  const content = extension === '.html' || extension === '.htm'
    ? injectPageToolbar(page.content)
    : page.content;
  return reply.send(content);
}

async function serveUploaderPreviewFile({ reply, store, slug, path }) {
  const page = await store.read(slug, path);
  previewHeaders(reply);
  const contentType = page.file.contentType
    ?? contentTypeForPath(page.file.path);
  reply.type(contentType);
  if (!shouldServeInline(page.file.path)) {
    const filename = page.file.path.split('/').at(-1).replaceAll('"', '');
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
  }
  return reply.send(page.content);
}

export async function buildApp(options) {
  const {
    storageDir,
    adminOrigin,
    contentOrigin,
    adminPasswordHash,
    uploaderPasswordHash = null,
    sessionSecret,
    secureCookies = null,
    logger = true,
  } = options;
  if (!storageDir) throw new Error('storageDir is required.');
  if (!String(adminPasswordHash).startsWith('scrypt$')) {
    throw new Error('adminPasswordHash must be a scrypt hash.');
  }
  const resolvedUploaderHash = uploaderPasswordHash ?? adminPasswordHash;
  if (!String(resolvedUploaderHash).startsWith('scrypt$')) {
    throw new Error('uploaderPasswordHash must be a scrypt hash.');
  }
  if (String(sessionSecret).length < 32) {
    throw new Error('sessionSecret must contain at least 32 characters.');
  }

  const adminUrl = normalizeOrigin(adminOrigin, 'adminOrigin');
  const contentUrl = normalizeOrigin(contentOrigin, 'contentOrigin');
  if (adminUrl.hostname === contentUrl.hostname) {
    throw new Error('adminOrigin and contentOrigin must use different hosts.');
  }
  const adminOriginValue = adminUrl.origin;
  const contentOriginValue = contentUrl.origin;
  const slugPrefix = slugPrefixFromOrigin(contentOriginValue);
  const adminSecure = secureCookies ?? adminUrl.protocol === 'https:';
  const contentSecure = secureCookies ?? contentUrl.protocol === 'https:';

  const store = new PageStore(storageDir);
  await store.initialize();

  const app = Fastify({
    logger,
    bodyLimit: MAX_UPLOAD_BYTES + 5 * 1024 * 1024,
    requestTimeout: 5 * 60_000,
    trustProxy: true,
  });
  await app.register(multipart, {
    preservePath: true,
    limits: {
      fieldNameSize: 50,
      fieldSize: 1024,
      fields: 2,
      fileSize: MAX_UPLOAD_BYTES,
      files: MAX_UPLOAD_FILES,
      headerPairs: 100,
      parts: MAX_UPLOAD_FILES + 2,
    },
  });

  const loginLimiter = new AttemptLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
  const adminLoginLimiter = new AttemptLimiter({
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });
  const unlockLimiter = new AttemptLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });

  app.decorateRequest('surface', null);
  app.addHook('onRequest', async (request) => {
    const path = request.url.split('?', 1)[0];
    if (path === '/healthz' || path === '/health') return;
    const host = String(request.headers.host ?? '').toLowerCase();
    if (host === adminUrl.host.toLowerCase()) request.surface = 'admin';
    else if (host === contentUrl.host.toLowerCase()) request.surface = 'content';
    else {
      throw applicationError('UNKNOWN_HOST', 'Request host is not configured.', 421);
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    const statusCode = error.statusCode >= 400 ? error.statusCode : 500;
    if (statusCode >= 500) app.log.error(error);
    reply
      .code(statusCode)
      .header('Cache-Control', 'no-store')
      .send({
        error: error.code ?? 'INTERNAL_ERROR',
        message: statusCode >= 500
          ? 'The request could not be completed.'
          : error.message,
      });
  });

  app.get('/healthz', async () => ({ ok: true }));
  app.get('/health', async () => ({ ok: true }));

  app.get('/components', async (request, reply) => {
    requireSurface(request, 'admin');
    uiHeaders(reply);
    return reply
      .type('text/html; charset=utf-8')
      .send(componentLibraryPage({ slugPrefix }));
  });

  app.get('/page-tools.js', async (request, reply) => {
    requireSurface(request, 'content');
    reply.headers({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/javascript; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    return PAGE_TOOLS_SCRIPT;
  });

  app.get('/', async (request, reply) => {
    requireSurface(request, 'admin');
    uiHeaders(reply);
    const session = uploaderSession(request, sessionSecret);
    reply.type('text/html; charset=utf-8');
    if (!session) return loginPage();
    const recentReports = await store.list();
    return uploadPage({
      csrfToken: session.csrf,
      maxBytes: MAX_UPLOAD_BYTES,
      recentReports,
      contentOrigin: contentOriginValue,
      slugPrefix,
    });
  });

  app.get('/previews/:slug/', async (request, reply) => {
    requireSurface(request, 'admin');
    if (!uploaderSession(request, sessionSecret)) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    if (metadata.entryPath.toLowerCase() !== 'index.html') {
      const encodedPath = metadata.entryPath
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      return reply.redirect(`/previews/${slug}/${encodedPath}`, 302);
    }
    return serveUploaderPreviewFile({
      reply,
      store,
      slug,
      path: metadata.entryPath,
    });
  });

  app.get('/previews/:slug/*', async (request, reply) => {
    requireSurface(request, 'admin');
    if (!uploaderSession(request, sessionSecret)) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    const slug = normalizeSlug(request.params.slug);
    const rawPath = String(request.params['*'] ?? '');
    const path = normalizePackagePath(
      rawPath.endsWith('/') ? `${rawPath}index.html` : rawPath,
    );
    return serveUploaderPreviewFile({ reply, store, slug, path });
  });

  app.post('/session', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const key = requestKey(request, 'upload-login');
    if (!loginLimiter.take(key)) {
      throw applicationError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (
      typeof password !== 'string'
      || !await verifyPassword(password, resolvedUploaderHash)
    ) {
      throw applicationError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    loginLimiter.clear(key);
    const token = issueToken({
      kind: 'uploader',
      csrf: randomBytes(24).toString('base64url'),
    }, sessionSecret, { ttlMs: UPLOADER_TTL_MS });
    reply.header('Set-Cookie', serializeCookie(UPLOADER_COOKIE, token, {
      path: '/',
      maxAge: UPLOADER_TTL_MS / 1000,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.post('/logout', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const session = uploaderSession(request, sessionSecret);
    if (!session || request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    reply.header('Set-Cookie', serializeCookie(UPLOADER_COOKIE, '', {
      path: '/',
      maxAge: 0,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.get('/admin', async (request, reply) => {
    requireSurface(request, 'admin');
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
    return adminDashboardPage({
      csrfToken: session.csrf,
      reports,
      events: timeline.events,
      hasMoreEvents: timeline.hasMore,
      eventsOffset,
      contentOrigin: contentOriginValue,
    });
  });

  app.post('/admin/login', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const key = requestKey(request, 'admin-login');
    if (!adminLoginLimiter.take(key)) {
      throw applicationError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (
      typeof password !== 'string'
      || !await verifyPassword(password, adminPasswordHash)
    ) {
      throw applicationError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    adminLoginLimiter.clear(key);
    const token = issueToken({
      kind: 'admin',
      csrf: randomBytes(24).toString('base64url'),
    }, sessionSecret, { ttlMs: ADMIN_TTL_MS });
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, token, {
      path: '/admin',
      maxAge: ADMIN_TTL_MS / 1000,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.post('/admin/logout', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const session = adminSession(request, sessionSecret);
    if (!session || request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, '', {
      path: '/admin',
      maxAge: 0,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.delete('/admin/pages/:slug', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const session = adminSession(request, sessionSecret);
    if (!session) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    if (request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    }
    const deleted = await store.delete(request.params.slug);
    request.log.info({
      operation: 'delete-page',
      slug: deleted.slug,
      versionId: deleted.versionId,
      size: deleted.size,
      fileCount: deleted.fileCount,
    });
    return { ok: true, slug: deleted.slug };
  });

  app.post('/pages', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminOriginValue);
    const session = uploaderSession(request, sessionSecret);
    if (!session) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    if (request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    }
    if (!request.isMultipart()) {
      throw applicationError(
        'MULTIPART_REQUIRED',
        'Upload the page as multipart form data.',
        415,
      );
    }

    const upload = await readUpload(request);
    try {
      const passwordHash = upload.password ? await hashPassword(upload.password) : null;
      const files = await preparePackageFiles(upload, adminOriginValue);
      const metadata = await store.publish({
        slug: upload.slug,
        files,
        passwordHash,
      });
      request.log.info({
        operation: 'publish-page',
        slug: metadata.slug,
        size: metadata.size,
        fileCount: metadata.fileCount,
        sha256: metadata.sha256,
        protected: metadata.protected,
      });
      reply.code(201);
      return {
        slug: metadata.slug,
        protected: metadata.protected,
        url: `${contentOriginValue}/${metadata.slug}/`,
      };
    } finally {
      await upload.cleanup();
    }
  });

  app.get('/:slug', async (request, reply) => {
    requireSurface(request, 'content');
    const slug = normalizeSlug(request.params.slug);
    reply.redirect(`/${slug}/`, 308);
  });

  app.get('/:slug/', async (request, reply) => {
    requireSurface(request, 'content');
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    if (metadata.entryPath.toLowerCase() !== 'index.html') {
      const encodedPath = metadata.entryPath
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      return reply.redirect(`/${slug}/${encodedPath}`, 302);
    }
    return servePackageFile({
      request,
      reply,
      store,
      slug,
      path: metadata.entryPath,
      sessionSecret,
    });
  });

  app.get('/:slug/*', async (request, reply) => {
    requireSurface(request, 'content');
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
    });
  });

  app.post('/:slug/unlock', async (request, reply) => {
    requireSurface(request, 'content');
    assertOrigin(request, contentOriginValue);
    const slug = normalizeSlug(request.params.slug);
    const metadata = await store.readMetadata(slug);
    if (!metadata.protected || !metadata.passwordHash) {
      throw applicationError('PAGE_NOT_PROTECTED', 'This page does not need a password.');
    }
    const key = requestKey(request, `page-unlock:${slug}`);
    if (!unlockLimiter.take(key)) {
      throw applicationError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (
      typeof password !== 'string'
      || !await verifyPassword(password, metadata.passwordHash)
    ) {
      throw applicationError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    unlockLimiter.clear(key);
    const token = issueToken({
      kind: 'viewer',
      slug,
      versionId: metadata.versionId,
    }, sessionSecret, {
      ttlMs: VIEWER_TTL_MS,
    });
    reply.header('Set-Cookie', serializeCookie(VIEWER_COOKIE, token, {
      path: `/${slug}/`,
      maxAge: VIEWER_TTL_MS / 1000,
      secure: contentSecure,
    }));
    return { ok: true };
  });

  return app;
}
