import { isUtf8 } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { PageStore } from './store.mjs';
import { loginPage, passwordPage, uploadPage } from './templates.mjs';
import { applicationError, normalizeOrigin, normalizeSlug } from './validation.mjs';

const ADMIN_COOKIE = 'html_host_admin';
const VIEWER_COOKIE = 'html_host_viewer';
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;
const VIEWER_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function uiHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
}

function contentHeaders(reply) {
  reply.headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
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

function rateLimitKey(request, scope) {
  return `${scope}:${request.ip}`;
}

function adminSession(request, secret) {
  const token = parseCookies(request.headers.cookie)[ADMIN_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'admin' ? session : null;
}

function viewerSession(request, slug, secret) {
  const token = parseCookies(request.headers.cookie)[VIEWER_COOKIE];
  const session = verifyToken(token, secret);
  return session?.kind === 'viewer' && session.slug === slug ? session : null;
}

async function readUpload(request) {
  let slug;
  let password;
  let uploadedPath;
  let temporaryDirectory;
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

      if (part.fieldname !== 'file' || uploadedPath) {
        part.file.resume();
        throw applicationError('UNEXPECTED_FILE', 'Upload exactly one HTML file.');
      }
      const filename = String(part.filename ?? '');
      const allowedTypes = new Set([
        'text/html',
        'application/xhtml+xml',
        'application/octet-stream',
      ]);
      if (!filename.toLowerCase().endsWith('.html') || !allowedTypes.has(part.mimetype)) {
        part.file.resume();
        throw applicationError('INVALID_FILE_TYPE', 'Upload a .html file.');
      }

      temporaryDirectory = await mkdtemp(join(tmpdir(), 'html-host-upload-'));
      uploadedPath = join(temporaryDirectory, 'page.html');
      await pipeline(part.file, createWriteStream(uploadedPath, { flags: 'wx', mode: 0o600 }));
      if (part.file.truncated) {
        throw applicationError('FILE_TOO_LARGE', 'The HTML file is larger than 10 MiB.', 413);
      }
    }

    const normalizedSlug = normalizeSlug(slug);
    if (!uploadedPath) throw applicationError('FILE_REQUIRED', 'Choose an HTML file.');
    if (password !== undefined && password !== '' && password.length < 8) {
      throw applicationError('PASSWORD_TOO_SHORT', 'Viewer passwords need at least 8 characters.');
    }
    const html = await readFile(uploadedPath);
    if (!isUtf8(html)) {
      throw applicationError('INVALID_ENCODING', 'The HTML file must use UTF-8.');
    }
    if (html.includes(0)) {
      throw applicationError('INVALID_HTML', 'The HTML file contains invalid bytes.');
    }
    return {
      slug: normalizedSlug,
      password: password || null,
      html,
      cleanup: () => rm(temporaryDirectory, { recursive: true, force: true }),
    };
  } catch (error) {
    if (temporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
    throw error;
  }
}

export async function buildApp(options) {
  const {
    storageDir,
    adminOrigin,
    contentOrigin,
    adminPasswordHash,
    sessionSecret,
    logger = true,
  } = options;
  if (!storageDir) throw new Error('storageDir is required.');
  if (!String(adminPasswordHash).startsWith('scrypt$')) {
    throw new Error('adminPasswordHash must be a scrypt hash.');
  }
  if (String(sessionSecret).length < 32) {
    throw new Error('sessionSecret must contain at least 32 characters.');
  }
  const adminUrl = normalizeOrigin(adminOrigin, 'adminOrigin');
  const contentUrl = normalizeOrigin(contentOrigin, 'contentOrigin');
  if (adminUrl.hostname === contentUrl.hostname) {
    throw new Error('adminOrigin and contentOrigin must use different hosts.');
  }

  const store = new PageStore(storageDir);
  await store.initialize();
  const app = Fastify({
    logger,
    bodyLimit: MAX_UPLOAD_BYTES + 1024 * 1024,
    requestTimeout: 30_000,
    trustProxy: true,
  });
  app.decorateRequest('surface', null);
  app.addHook('onRequest', async (request) => {
    if (request.url === '/healthz') return;
    const host = String(request.headers.host ?? '').toLowerCase();
    if (host === adminUrl.host.toLowerCase()) request.surface = 'admin';
    else if (host === contentUrl.host.toLowerCase()) request.surface = 'content';
    else throw applicationError('UNKNOWN_HOST', 'Request host is not configured.', 421);
  });

  await app.register(multipart, {
    limits: {
      fieldNameSize: 50,
      fieldSize: 1024,
      fields: 2,
      fileSize: MAX_UPLOAD_BYTES,
      files: 1,
      headerPairs: 100,
      parts: 3,
    },
  });

  const adminLimiter = new AttemptLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
  const viewerLimiter = new AttemptLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const adminSecure = adminUrl.protocol === 'https:';
  const contentSecure = contentUrl.protocol === 'https:';

  app.setErrorHandler((error, _request, reply) => {
    if (error.code === 'FST_REQ_FILE_TOO_LARGE') {
      error.code = 'FILE_TOO_LARGE';
      error.statusCode = 413;
      error.message = 'The HTML file is larger than 10 MiB.';
    }
    const statusCode = Number.isInteger(error.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : 500;
    if (statusCode >= 500) app.log.error(error);
    return reply
      .code(statusCode)
      .header('Cache-Control', 'no-store')
      .send({
        error: error.code ?? 'INTERNAL_ERROR',
        message: statusCode >= 500 ? 'The request could not be completed.' : error.message,
      });
  });

  app.get('/healthz', async () => ({ ok: true }));

  app.get('/', async (request, reply) => {
    requireSurface(request, 'admin');
    uiHeaders(reply);
    const session = adminSession(request, sessionSecret);
    reply.type('text/html; charset=utf-8');
    return session
      ? uploadPage({
        csrfToken: session.csrf,
        maxBytes: MAX_UPLOAD_BYTES,
        contentOrigin: contentUrl.origin,
      })
      : loginPage();
  });

  app.post('/session', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminUrl.origin);
    const key = rateLimitKey(request, 'admin-login');
    if (!adminLimiter.take(key)) {
      throw applicationError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (typeof password !== 'string' || !await verifyPassword(password, adminPasswordHash)) {
      throw applicationError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    adminLimiter.clear(key);
    const token = issueToken({
      kind: 'admin',
      csrf: randomBytes(24).toString('base64url'),
    }, sessionSecret, { ttlMs: ADMIN_TTL_MS });
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, token, {
      path: '/',
      maxAge: ADMIN_TTL_MS / 1000,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.post('/logout', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminUrl.origin);
    const session = adminSession(request, sessionSecret);
    if (!session || request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    }
    reply.header('Set-Cookie', serializeCookie(ADMIN_COOKIE, '', {
      path: '/',
      maxAge: 0,
      secure: adminSecure,
    }));
    return { ok: true };
  });

  app.post('/pages', async (request, reply) => {
    requireSurface(request, 'admin');
    assertOrigin(request, adminUrl.origin);
    const session = adminSession(request, sessionSecret);
    if (!session) throw applicationError('INVALID_SESSION', 'Your session has expired.', 401);
    if (request.headers['x-csrf-token'] !== session.csrf) {
      throw applicationError('INVALID_CSRF', 'Refresh the page and try again.', 403);
    }
    if (!request.isMultipart()) {
      throw applicationError('MULTIPART_REQUIRED', 'Upload the page as multipart form data.', 415);
    }

    const upload = await readUpload(request);
    try {
      const passwordHash = upload.password ? await hashPassword(upload.password) : null;
      const metadata = await store.publish({
        slug: upload.slug,
        html: upload.html,
        passwordHash,
      });
      request.log.info({
        operation: 'publish-page',
        slug: metadata.slug,
        size: metadata.size,
        sha256: metadata.sha256,
        protected: metadata.protected,
      });
      reply.code(201);
      return {
        slug: metadata.slug,
        protected: metadata.protected,
        url: new URL(`/${metadata.slug}/`, contentUrl).href,
      };
    } finally {
      await upload.cleanup();
    }
  });

  app.get('/:slug', async (request, reply) => {
    requireSurface(request, 'content');
    const slug = normalizeSlug(request.params.slug);
    return reply.redirect(`/${slug}/`, 308);
  });

  app.get('/:slug/', async (request, reply) => {
    requireSurface(request, 'content');
    const slug = normalizeSlug(request.params.slug);
    const page = await store.read(slug);
    if (page.metadata.protected && !viewerSession(request, slug, sessionSecret)) {
      uiHeaders(reply);
      return reply.type('text/html; charset=utf-8').send(passwordPage({ slug }));
    }
    contentHeaders(reply);
    return reply.type('text/html; charset=utf-8').send(page.html);
  });

  app.post('/:slug/unlock', async (request, reply) => {
    requireSurface(request, 'content');
    assertOrigin(request, contentUrl.origin);
    const slug = normalizeSlug(request.params.slug);
    const page = await store.read(slug);
    if (!page.metadata.protected || !page.metadata.passwordHash) {
      throw applicationError('PAGE_NOT_PROTECTED', 'This page does not need a password.');
    }
    const key = rateLimitKey(request, `viewer-unlock:${slug}`);
    if (!viewerLimiter.take(key)) {
      throw applicationError('RATE_LIMITED', 'Too many attempts. Try again later.', 429);
    }
    const password = request.body?.password;
    if (typeof password !== 'string'
      || !await verifyPassword(password, page.metadata.passwordHash)) {
      throw applicationError('INVALID_PASSWORD', 'That password is incorrect.', 401);
    }
    viewerLimiter.clear(key);
    const token = issueToken({ kind: 'viewer', slug }, sessionSecret, {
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
