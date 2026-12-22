const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;
const MAX_PATH_BYTES = 512;
const MAX_PATH_DEPTH = 20;
const RESERVED_PATHS = new Set(['metadata.json']);

export function appError(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

export function normalizeSlug(value) {
  if (typeof value !== 'string' || !SLUG_RE.test(value)) {
    throw appError(
      'INVALID_SLUG',
      'Slug must be 3–80 characters of lowercase letters, numbers, and hyphens.',
    );
  }
  return value;
}

// Client slugs come from the configured client list, where 2-character names
// (e.g. "ro") exist, so they allow one character fewer than report slugs.
const CLIENT_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])$/;

export function normalizeClientSlug(value) {
  if (typeof value !== 'string' || !CLIENT_SLUG_RE.test(value)) {
    throw appError(
      'INVALID_SLUG',
      'Client slug must be 2–80 characters of lowercase letters, numbers, and hyphens.',
    );
  }
  return value;
}

export function normalizePackagePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\0')) {
    throw appError('INVALID_FILE_PATH', 'Every file needs a valid relative path.');
  }
  if (
    value.startsWith('/')
    || value.startsWith('\\')
    || value.includes('\\')
    || /^[a-zA-Z]:/.test(value)
    || Buffer.byteLength(value) > MAX_PATH_BYTES
  ) {
    throw appError('INVALID_FILE_PATH', `Unsafe file path: ${value}.`);
  }

  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw appError('INVALID_FILE_PATH', `Invalid encoded file path: ${value}.`);
  }
  const pathOnly = decoded.split(/[?#]/, 1)[0];
  const segments = pathOnly.split('/');
  if (
    segments.length > MAX_PATH_DEPTH
    || segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw appError('INVALID_FILE_PATH', `Unsafe file path: ${value}.`);
  }

  const normalized = segments.join('/');
  if (RESERVED_PATHS.has(normalized.toLowerCase())) {
    throw appError('RESERVED_FILE_PATH', `${normalized} is reserved.`);
  }
  return normalized;
}

export function resolvePackageReference(documentPath, reference) {
  const raw = String(reference ?? '').trim();
  if (!raw || raw.startsWith('#')) return raw;
  if (
    raw.startsWith('/')
    || raw.startsWith('//')
    || raw.includes('\\')
    || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
  ) return null;

  const suffixIndex = raw.search(/[?#]/);
  const rawPath = suffixIndex < 0 ? raw : raw.slice(0, suffixIndex);
  const suffix = suffixIndex < 0 ? '' : raw.slice(suffixIndex);
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  const base = String(documentPath).split('/').slice(0, -1);
  for (const segment of decoded.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!base.length) return null;
      base.pop();
    } else {
      base.push(segment);
    }
  }
  if (!base.length) return null;
  try {
    normalizePackagePath(base.join('/'));
  } catch {
    return null;
  }
  return `${rawPath}${suffix}`;
}
