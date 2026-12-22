import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from 'node:crypto';

import { appError } from './validation.mjs';

// Google's OpenID Connect endpoints and issuers, as published in
// https://accounts.google.com/.well-known/openid-configuration
export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export const DEFAULT_RETURN_PATH = '/upload';
const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const PACKAGE_PATH_RE = /^\/(?:reports|guides)\/([a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9]))(?:\/|$)/;
const CLOCK_SKEW_SECONDS = 60;
const JWKS_DEFAULT_TTL_MS = 60 * 60 * 1000;
const JWKS_MAX_TTL_MS = 24 * 60 * 60 * 1000;
const JWKS_RETRY_MS = 60 * 1000;

export function sameString(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function invalidToken(problem) {
  return appError('INVALID_ID_TOKEN', `The Google ID token ${problem}.`, 401);
}

function decodeSegment(segment) {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function parseAllowedDomains(value) {
  const domains = (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((domain) => String(domain).trim().toLowerCase())
    .filter(Boolean);
  if (!domains.length) {
    throw new Error('TEAM_SSO_ALLOWED_DOMAINS is required: name the Google Workspace domains that may sign in.');
  }
  for (const domain of domains) {
    if (!DOMAIN_RE.test(domain)) {
      throw new Error(`TEAM_SSO_ALLOWED_DOMAINS: "${domain}" is not a domain name.`);
    }
  }
  return [...new Set(domains)];
}

/**
 * Team sign-in stays off until all three secrets are set. A partial set is a
 * deploy mistake, so it stops the service instead of silently staying off.
 */
export function teamSsoConfigFromEnv(env = process.env) {
  const values = {
    GOOGLE_OAUTH_CLIENT_ID: (env.GOOGLE_OAUTH_CLIENT_ID ?? '').trim(),
    GOOGLE_OAUTH_CLIENT_SECRET: (env.GOOGLE_OAUTH_CLIENT_SECRET ?? '').trim(),
    TEAM_SSO_SESSION_SECRET: (env.TEAM_SSO_SESSION_SECRET ?? '').trim(),
  };
  const missing = Object.keys(values).filter((name) => !values[name]);
  if (missing.length === 3) return null;
  if (missing.length) {
    throw new Error(`Team sign-in is half configured: also set ${missing.join(', ')} (or unset all three).`);
  }
  return {
    clientId: values.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: values.GOOGLE_OAUTH_CLIENT_SECRET,
    sessionSecret: values.TEAM_SSO_SESSION_SECRET,
    allowedDomains: parseAllowedDomains(env.TEAM_SSO_ALLOWED_DOMAINS),
  };
}

/**
 * Where to send someone after sign-in. Only this host's own gated pages
 * qualify (reports, guides, the uploader); other hosts,
 * scheme-relative URLs, and the other services behind the proxy all fall back
 * to the uploader.
 */
export function safeReturnPath(value, origin) {
  if (
    typeof value !== 'string'
    || value.length > 2048
    || !value.startsWith('/')
    || value.startsWith('//')
    || /[\\\u0000-\u001f\u007f]/.test(value)
  ) {
    return DEFAULT_RETURN_PATH;
  }
  let url;
  try {
    url = new URL(value, origin);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (url.origin !== origin) return DEFAULT_RETURN_PATH;
  const { pathname } = url;
  const isUploader = pathname === '/upload' || pathname.startsWith('/upload/');
  const isSignInRoute = pathname === '/upload/sso' || pathname.startsWith('/upload/sso/');
  const isGated = isUploader || pathname === '/directory' || PACKAGE_PATH_RE.test(pathname);
  if (isSignInRoute || !isGated) {
    return DEFAULT_RETURN_PATH;
  }
  return `${pathname}${url.search}`;
}

/** The report or guide slug in a return path, for the audit log. */
export function packageSlugFromPath(path) {
  return PACKAGE_PATH_RE.exec(String(path))?.[1] ?? null;
}

export function createPkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  };
}

/**
 * Decide whether verified Google claims belong to a teammate. Google
 * documents `hd` as the Workspace-membership signal (it is absent for consumer
 * accounts, even ones registered with a company address) and warns against
 * trusting the email domain alone, so `hd` must match; the address must also
 * be verified and sit on an allowed domain.
 */
export function checkTeamAccount(claims, allowedDomains) {
  const email = typeof claims?.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!email.includes('@')) return { ok: false, reason: 'no-email', email: null };
  if (claims.email_verified !== true) return { ok: false, reason: 'email-unverified', email };
  const hostedDomain = typeof claims.hd === 'string' ? claims.hd.trim().toLowerCase() : '';
  if (!hostedDomain) return { ok: false, reason: 'not-workspace', email };
  if (!allowedDomains.includes(hostedDomain)) {
    return { ok: false, reason: 'other-workspace', email };
  }
  if (!allowedDomains.includes(email.slice(email.lastIndexOf('@') + 1))) {
    return { ok: false, reason: 'email-domain', email };
  }
  return { ok: true, email, hostedDomain, sub: claims.sub };
}

/**
 * Minimal Google OpenID Connect client for the authorization-code flow with
 * PKCE. `fetch` and `now` are injectable so tests can stand in for Google.
 */
export function createGoogleOidcClient({
  clientId,
  clientSecret,
  redirectUri,
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
}) {
  let keys = new Map();
  let keysFetchedAt = 0;
  let keysExpireAt = 0;
  let pendingRefresh = null;

  function authorizationUrl({ state, nonce, codeChallenge, hostedDomain = null }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      // Lets people signed in to a personal and a team account pick the right one.
      prompt: 'select_account',
    });
    // A UI hint only — Google says not to rely on it, so the callback checks `hd`.
    if (hostedDomain) params.set('hd', hostedDomain);
    return `${GOOGLE_AUTHORIZATION_ENDPOINT}?${params}`;
  }

  async function exchangeCode({ code, codeVerifier }) {
    const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || typeof body?.id_token !== 'string') {
      // Google's error code is safe to report; nothing else from the body is.
      const reason = typeof body?.error === 'string' && /^[a-z_]{1,64}$/.test(body.error)
        ? ` ${body.error}`
        : '';
      throw appError(
        'TOKEN_EXCHANGE_FAILED',
        `Google did not accept the sign-in code (HTTP ${response.status}${reason}).`,
        502,
      );
    }
    return body.id_token;
  }

  async function refreshKeys() {
    const response = await fetchImpl(GOOGLE_JWKS_URI, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      throw appError('JWKS_UNAVAILABLE', `Google signing keys are unavailable (HTTP ${response.status}).`, 502);
    }
    const body = await response.json();
    const next = new Map();
    for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
      if (jwk?.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
      if ((jwk.alg ?? 'RS256') !== 'RS256' || (jwk.use ?? 'sig') !== 'sig') continue;
      try {
        next.set(jwk.kid, createPublicKey({
          key: { kty: 'RSA', n: jwk.n, e: jwk.e },
          format: 'jwk',
        }));
      } catch {
        // Skip a malformed key rather than failing every sign-in.
      }
    }
    const maxAge = Number(/max-age=(\d+)/i.exec(response.headers.get('cache-control') ?? '')?.[1]);
    keys = next;
    keysFetchedAt = now();
    keysExpireAt = keysFetchedAt + (maxAge > 0
      ? Math.min(maxAge * 1000, JWKS_MAX_TTL_MS)
      : JWKS_DEFAULT_TTL_MS);
  }

  async function signingKey(kid) {
    const current = now();
    const unknownKey = !keys.has(kid) && current - keysFetchedAt >= JWKS_RETRY_MS;
    if (current >= keysExpireAt || unknownKey) {
      pendingRefresh ??= refreshKeys().finally(() => {
        pendingRefresh = null;
      });
      try {
        await pendingRefresh;
      } catch (error) {
        // Google rotates keys with overlap, so a key already held stays usable.
        if (!keys.has(kid)) throw error;
      }
    }
    const key = keys.get(kid);
    if (!key) throw invalidToken('was signed with an unknown key');
    return key;
  }

  /**
   * The token comes straight from Google's token endpoint over TLS, which the
   * spec accepts as proof of origin; the signature is checked anyway so the
   * claims never rest on the transport alone.
   */
  async function verifyIdToken(idToken, { nonce }) {
    const segments = String(idToken).split('.');
    if (segments.length !== 3) throw invalidToken('is malformed');
    const [encodedHeader, encodedPayload, encodedSignature] = segments;
    const header = decodeSegment(encodedHeader);
    // Google signs ID tokens with RS256 only; refusing anything else rules out alg confusion.
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string') {
      throw invalidToken('uses an unexpected algorithm');
    }
    const key = await signingKey(header.kid);
    let signatureValid = false;
    try {
      signatureValid = verify(
        'RSA-SHA256',
        Buffer.from(`${encodedHeader}.${encodedPayload}`),
        key,
        Buffer.from(encodedSignature, 'base64url'),
      );
    } catch {
      signatureValid = false;
    }
    if (!signatureValid) throw invalidToken('has an invalid signature');

    const claims = decodeSegment(encodedPayload);
    if (!claims || typeof claims !== 'object') throw invalidToken('is malformed');
    const nowSeconds = Math.floor(now() / 1000);
    if (!GOOGLE_ISSUERS.has(claims.iss)) throw invalidToken('has the wrong issuer');
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(clientId)) throw invalidToken('was issued to a different client');
    if ((audiences.length > 1 || claims.azp !== undefined) && claims.azp !== clientId) {
      throw invalidToken('has the wrong authorized party');
    }
    if (!Number.isFinite(claims.exp) || claims.exp + CLOCK_SKEW_SECONDS <= nowSeconds) {
      throw invalidToken('has expired');
    }
    if (Number.isFinite(claims.iat) && claims.iat - CLOCK_SKEW_SECONDS > nowSeconds) {
      throw invalidToken('was issued in the future');
    }
    if (typeof claims.nonce !== 'string' || !sameString(claims.nonce, nonce)) {
      throw invalidToken('does not belong to this sign-in');
    }
    if (typeof claims.sub !== 'string' || !claims.sub) throw invalidToken('has no subject');
    return claims;
  }

  return { authorizationUrl, exchangeCode, verifyIdToken };
}
