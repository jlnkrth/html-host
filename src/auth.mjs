import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const HASH_BYTES = 64;

function equalBuffers(left, right) {
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must contain at least 8 characters.');
  }
  const salt = randomBytes(16);
  const digest = await scrypt(password, salt, HASH_BYTES);
  return `scrypt$${salt.toString('base64url')}$${digest.toString('base64url')}`;
}

export async function verifyPassword(password, encoded) {
  try {
    const [scheme, saltValue, digestValue] = String(encoded).split('$');
    if (scheme !== 'scrypt' || !saltValue || !digestValue) return false;
    const salt = Buffer.from(saltValue, 'base64url');
    const expected = Buffer.from(digestValue, 'base64url');
    if (expected.length !== HASH_BYTES) return false;
    const actual = await scrypt(String(password), salt, HASH_BYTES);
    return equalBuffers(actual, expected);
  } catch {
    return false;
  }
}

const SECRET_KEY_SALT = 'html-host-secret';
const SECRET_KEY_INFO = 'viewer-password-v1';

function secretKey(secret) {
  return Buffer.from(hkdfSync('sha256', String(secret), SECRET_KEY_SALT, SECRET_KEY_INFO, 32));
}

/**
 * Reversible encryption for secrets uploaders need to read back (viewer
 * passwords). Keyed from the session secret so the ciphertext alone — e.g. a
 * leaked report_data backup — reveals nothing. Format: aes256gcm$iv$data$tag.
 */
export function encryptSecret(plaintext, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(secret), iv);
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return [
    'aes256gcm',
    iv.toString('base64url'),
    data.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
  ].join('$');
}

/** Returns the plaintext, or null when the value is malformed, tampered, or keyed differently. */
export function decryptSecret(encoded, secret) {
  try {
    const [scheme, ivValue, dataValue, tagValue, extra] = String(encoded).split('$');
    if (scheme !== 'aes256gcm' || !ivValue || !dataValue || !tagValue || extra !== undefined) {
      return null;
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      secretKey(secret),
      Buffer.from(ivValue, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataValue, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

export function issueToken(payload, secret, options = {}) {
  const now = options.now ?? Date.now();
  const ttlMs = options.ttlMs ?? 400 * 24 * 60 * 60 * 1000;
  const body = Buffer.from(JSON.stringify({
    ...payload,
    exp: now + ttlMs,
  })).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyToken(token, secret, options = {}) {
  try {
    const [body, signature, extra] = String(token).split('.');
    if (!body || !signature || extra) return null;
    const expected = createHmac('sha256', secret).update(body).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (!equalBuffers(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!Number.isFinite(payload.exp) || payload.exp <= (options.now ?? Date.now())) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf('=');
        if (index < 0) return [part, ''];
        return [
          decodeURIComponent(part.slice(0, index)),
          decodeURIComponent(part.slice(index + 1)),
        ];
      }),
  );
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge ?? 0))}`);
  parts.push('HttpOnly');
  parts.push(`SameSite=${options.sameSite ?? 'Strict'}`);
  if (options.secure !== false) parts.push('Secure');
  return parts.join('; ');
}

export class AttemptLimiter {
  constructor({ limit, windowMs }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.attempts = new Map();
  }

  take(key, now = Date.now()) {
    const current = this.attempts.get(key);
    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (current.count >= this.limit) return false;
    current.count += 1;
    return true;
  }

  clear(key) {
    this.attempts.delete(key);
  }
}
