import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const HASH_BYTES = 64;

function buffersEqual(left, right) {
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

export async function verifyPassword(password, encodedHash) {
  try {
    const [scheme, saltValue, digestValue, extra] = String(encodedHash).split('$');
    if (scheme !== 'scrypt' || !saltValue || !digestValue || extra) return false;
    const salt = Buffer.from(saltValue, 'base64url');
    const expected = Buffer.from(digestValue, 'base64url');
    if (expected.length !== HASH_BYTES) return false;
    const actual = await scrypt(String(password), salt, HASH_BYTES);
    return buffersEqual(actual, expected);
  } catch {
    return false;
  }
}

export function issueToken(payload, secret, options = {}) {
  const now = options.now ?? Date.now();
  const expiresAt = now + (options.ttlMs ?? 8 * 60 * 60 * 1000);
  const body = Buffer.from(JSON.stringify({ ...payload, exp: expiresAt })).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function verifyToken(token, secret, options = {}) {
  try {
    const [body, signature, extra] = String(token).split('.');
    if (!body || !signature || extra) return null;
    const expected = createHmac('sha256', secret).update(body).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (!buffersEqual(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!Number.isFinite(payload.exp) || payload.exp <= (options.now ?? Date.now())) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    try {
      const name = decodeURIComponent(trimmed.slice(0, separator));
      const value = decodeURIComponent(trimmed.slice(separator + 1));
      cookies[name] = value;
    } catch {
      // Ignore malformed cookie pairs rather than failing the request.
    }
  }
  return cookies;
}

export function serializeCookie(name, value, options = {}) {
  const parts = [
    `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? '/'}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAge ?? 0))}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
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
    if (this.attempts.size > 10_000) this.prune(now);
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

  prune(now = Date.now()) {
    for (const [key, attempt] of this.attempts) {
      if (attempt.resetAt <= now) this.attempts.delete(key);
    }
  }
}
