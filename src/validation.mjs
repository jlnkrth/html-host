const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;

export function applicationError(code, message, statusCode = 400) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

export function normalizeSlug(value) {
  if (typeof value !== 'string' || !SLUG_PATTERN.test(value)) {
    throw applicationError(
      'INVALID_SLUG',
      'Slug must be 3–80 characters using lowercase letters, numbers, and hyphens.',
    );
  }
  return value;
}

export function normalizeOrigin(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute HTTP or HTTPS origin.`);
  }
  if (!['http:', 'https:'].includes(url.protocol)
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash) {
    throw new Error(`${name} must contain only an HTTP or HTTPS origin.`);
  }
  return url;
}
