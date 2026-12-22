// ---------------------------------------------------------------------------
// Client favicons for the upload form's client picker.
//
// The picker shows each client's favicon in front of its name. The page's CSP
// allows images from this host only, so the host fetches the icon from the
// client's own website (its `website` field in the client list), keeps it in memory and
// serves it at /upload/client-icons/<client>. No third-party icon service.
//
// A site without a usable icon is remembered as a miss for a while; the picker
// then shows the client's initial.
//
// The website comes from configuration and its pages name further URLs, so every
// request is held to the public internet twice: by name (publicUrl) and by the
// address the name resolves to, checked where the connection is made
// (guardedLookup), so a public name that points at this host's own network is
// not connected to.
// ---------------------------------------------------------------------------

import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

const PAGE_LIMIT = 512 * 1024;
const ICON_LIMIT = 256 * 1024;
const FETCH_TIMEOUT_MS = 4_000;
const MAX_REDIRECTS = 3;
// Icon links tried before /favicon.ico, which is always tried last.
const MAX_LINKED_ICONS = 3;
const HIT_TTL_MS = 24 * 60 * 60_000;
const MISS_TTL_MS = 60 * 60_000;

/** The image type by its first bytes: what the server says a file is can be wrong. */
export function sniffImageType(bytes) {
  if (!bytes || bytes.length < 4) return null;
  const head = bytes.subarray(0, 12);
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01 && head[3] === 0x00) return 'image/x-icon';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  const text = bytes.subarray(0, 1024).toString('utf8').trimStart().toLowerCase();
  if (text.startsWith('<svg') || ((text.startsWith('<?xml') || text.startsWith('<!--')) && text.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

/**
 * A public http(s) URL, or null. Names without a dot, localhost and IP
 * addresses are refused, so a website field or a redirect cannot point the
 * server at something on its own network.
 */
export function publicUrl(value, base = undefined) {
  let url;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.') || host === 'localhost' || host.endsWith('.localhost')) return null;
  if (host.endsWith('.internal') || host.endsWith('.local')) return null;
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return null;
  if (url.username || url.password) return null;
  return url;
}

/** The client's website as a URL: it may be written with or without a scheme. */
export function websiteUrl(website) {
  const value = String(website ?? '').trim();
  if (!value) return null;
  return publicUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
}

/** Icon links of a page, best first: rel="icon" before an Apple touch icon. */
export function iconLinks(html, pageUrl) {
  const links = [];
  for (const [tag] of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const rel = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!rel || !href) continue;
    const rels = (rel[1] ?? rel[2] ?? rel[3] ?? '').toLowerCase().split(/\s+/);
    const target = publicUrl((href[1] ?? href[2] ?? href[3] ?? '').replaceAll('&amp;', '&'), pageUrl);
    if (!target) continue;
    if (rels.includes('icon')) links.push({ rank: 0, url: target });
    else if (rels.includes('apple-touch-icon')) links.push({ rank: 1, url: target });
  }
  return links.sort((left, right) => left.rank - right.rank).map((link) => link.url);
}

/**
 * The body, up to `limit` bytes. Past the limit an icon is refused (null); a
 * page is cut there instead (`truncate`), because its icon links sit in the
 * head, at the start.
 */
async function readLimited(response, limit, { truncate = false } = {}) {
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body ?? []) {
    const bytes = Buffer.from(chunk);
    if (total + bytes.length > limit) {
      if (!truncate) return null;
      chunks.push(bytes.subarray(0, limit - total));
      break;
    }
    total += bytes.length;
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

/** Let go of a response whose body is not read, so its connection closes. */
function discard(response) {
  const body = response?.body;
  if (typeof body?.destroy === 'function') body.destroy();
  else if (typeof body?.cancel === 'function') body.cancel().catch(() => {});
}

// Addresses that are not the public internet: this host, private and
// link-local networks, carrier NAT, multicast and the reserved ranges.
const NON_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
]) NON_PUBLIC.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) NON_PUBLIC.addSubnet(network, prefix, 'ipv6');

/** True for an address a favicon fetch must not connect to. Anything unreadable counts. */
export function isNonPublicAddress(address) {
  const value = String(address ?? '');
  const family = isIP(value);
  if (family === 4) return NON_PUBLIC.check(value, 'ipv4');
  if (family !== 6) return true;
  // An IPv4 address written as IPv6 (::ffff:127.0.0.1) is judged as the IPv4 one.
  const mapped = value.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isNonPublicAddress(mapped[1]);
  if (/^::ffff:/i.test(value)) return true;
  return NON_PUBLIC.check(value, 'ipv6');
}

/**
 * A DNS lookup for http(s).get that fails when the name resolves to a
 * non-public address. The connection uses the addresses checked here, so a
 * name cannot answer one thing for the check and another for the connection.
 */
export function createGuardedLookup({ lookup = dnsLookup, isBlocked = isNonPublicAddress } = {}) {
  return function guardedLookup(hostname, options, callback) {
    const done = typeof options === 'function' ? options : callback;
    const settings = typeof options === 'function' ? {} : options ?? {};
    lookup(hostname, { ...settings, all: true }, (error, addresses) => {
      if (error) return done(error);
      const list = Array.isArray(addresses) ? addresses : [];
      if (!list.length || list.some((entry) => isBlocked(entry.address))) {
        return done(Object.assign(new Error(`${hostname} is not a public address.`), { code: 'ENONPUBLIC' }));
      }
      return settings.all ? done(null, list) : done(null, list[0].address, list[0].family);
    });
  };
}

/**
 * GET over node's http(s), shaped like the part of fetch the loader uses
 * ({ status, ok, headers.get, body }). It never follows a redirect, and it
 * connects only to addresses `lookup` lets through.
 */
export function publicFetch(url, { signal, headers = {}, lookup = createGuardedLookup() } = {}) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, {
      agent: false,
      headers: { ...headers, 'Accept-Encoding': 'identity' },
      lookup,
      signal,
    }, (incoming) => {
      const status = incoming.statusCode ?? 0;
      // Asked for no compression; a server that compresses anyway is still read.
      const encoding = String(incoming.headers['content-encoding'] ?? '').toLowerCase();
      const decoder = encoding === 'gzip' ? createGunzip()
        : encoding === 'br' ? createBrotliDecompress()
          : encoding === 'deflate' ? createInflate()
            : null;
      if (decoder) {
        incoming.on('error', (error) => decoder.destroy(error));
        decoder.on('close', () => incoming.destroy());
      }
      resolve({
        status,
        ok: status >= 200 && status < 300,
        headers: {
          get(name) {
            const value = incoming.headers[String(name).toLowerCase()];
            return Array.isArray(value) ? value[0] : value ?? null;
          },
        },
        body: decoder ? incoming.pipe(decoder) : incoming,
      });
    });
    request.on('error', reject);
  });
}

export function createClientIconLoader({ fetch: fetchImpl = publicFetch, now = () => Date.now() } = {}) {
  const cache = new Map();
  const pending = new Map();

  /** GET that follows redirects itself, so every hop is checked by publicUrl. */
  async function get(startUrl, limit, accept, { truncate = false } = {}) {
    let url = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetchImpl(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: accept, 'User-Agent': 'html-host' },
      });
      if (response.status >= 300 && response.status < 400) {
        discard(response);
        url = publicUrl(response.headers.get('location') ?? '', url);
        if (!url) return null;
        continue;
      }
      if (!response.ok) {
        discard(response);
        return null;
      }
      const body = await readLimited(response, limit, { truncate });
      return body ? { url, body } : null;
    }
    return null;
  }

  async function fetchIcon(url) {
    const icon = await get(url, ICON_LIMIT, 'image/*');
    const contentType = icon ? sniffImageType(icon.body) : null;
    return contentType ? { body: icon.body, contentType } : null;
  }

  async function find(site) {
    const candidates = [];
    let home = site;
    try {
      // A long page is read up to the limit: the head, with its icon links, comes first.
      const page = await get(site, PAGE_LIMIT, 'text/html', { truncate: true });
      if (page) {
        // After a redirect (to www, say) the icon lives on the host that answered.
        home = page.url;
        candidates.push(...iconLinks(page.body.toString('utf8'), page.url).slice(0, MAX_LINKED_ICONS));
      }
    } catch {
      // The home page did not answer: /favicon.ico may still.
    }
    // Always the last try, however many icons the page links.
    candidates.push(new URL('/favicon.ico', home));
    for (const candidate of candidates) {
      try {
        const icon = await fetchIcon(candidate);
        if (icon) return icon;
      } catch {
        // Try the next one.
      }
    }
    return null;
  }

  /** The icon of a client's website ({ body, contentType }), or null when it has none. */
  return async function loadClientIcon(website) {
    const site = websiteUrl(website);
    if (!site) return null;
    const key = site.origin;
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return cached.icon;
    if (!pending.has(key)) {
      pending.set(key, find(site)
        .catch(() => null)
        .then((icon) => {
          cache.set(key, { icon, expires: now() + (icon ? HIT_TTL_MS : MISS_TTL_MS) });
          pending.delete(key);
          return icon;
        }));
    }
    return pending.get(key);
  };
}
