import sanitizeHtml from 'sanitize-html';

import { resolvePackageReference } from './validation.mjs';

const STATIC_TAGS = [
  'html', 'head', 'body', 'title', 'meta', 'style', 'link',
  'address', 'article', 'aside', 'footer', 'header', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'hgroup', 'main', 'nav', 'section', 'search',
  'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'hr',
  'li', 'menu', 'ol', 'p', 'pre', 'ul',
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'data', 'dfn',
  'em', 'i', 'kbd', 'mark', 'q', 'rp', 'rt', 'ruby', 's', 'samp',
  'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr',
  'caption', 'col', 'colgroup', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr',
  'details', 'summary', 'picture', 'source', 'img', 'audio', 'video',
  'svg', 'g', 'defs', 'clippath', 'lineargradient', 'radialgradient',
  'stop', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan',
];

function safeAssetReference(value, documentPath) {
  const reference = String(value ?? '').trim();
  if (/^data:image\//i.test(reference)) return reference;
  return resolvePackageReference(documentPath, reference);
}

export function sanitizePageCss(css, options = {}) {
  const documentPath = options.documentPath ?? 'index.css';
  return String(css)
    .replace(/@import\s+(?:url\()?[^;]+;?/gi, '')
    .replace(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi, (_match, _quote, value) => {
      const safe = safeAssetReference(value, documentPath);
      return safe ? `url("${safe.replaceAll('"', '%22')}")` : 'none';
    })
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/@(?:document|supports)\b[^{]*\{[\s\S]*?\}/gi, '')
    .replace(/(?:behavior|-moz-binding)\s*:[^;]+;?/gi, '');
}

function scrubStyleBlocks(html, documentPath) {
  return String(html).replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
    (_match, open, css, close) => (
      `${open}${sanitizePageCss(css, { documentPath })}${close}`
    ),
  );
}

function stripActiveMarkup(html, documentPath) {
  return scrubStyleBlocks(html, documentPath)
    .replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=)[^>]*>/gi, '');
}

function safeLink(href, blockedOrigin, documentPath) {
  if (/^(?:mailto:|tel:|#)/i.test(href)) return true;
  if (!/^https?:\/\//i.test(href)) {
    return Boolean(resolvePackageReference(documentPath, href));
  }
  if (!blockedOrigin) return true;
  try {
    return new URL(href).origin !== blockedOrigin;
  } catch {
    return false;
  }
}

export function sanitizePageHtml(input, options = {}) {
  const blockedOrigin = options.blockedOrigin
    ? new URL(options.blockedOrigin).origin
    : null;
  const documentPath = options.documentPath ?? 'index.html';
  const cleaned = sanitizeHtml(stripActiveMarkup(input, documentPath), {
    allowedTags: STATIC_TAGS,
    allowedAttributes: {
      '*': [
        'id', 'class', 'style', 'title', 'role', 'dir', 'lang', 'hidden',
        'aria-*', 'data-*',
      ],
      a: ['href', 'target', 'rel'],
      link: ['href', 'rel', 'media'],
      meta: ['charset', 'name', 'content'],
      img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
      source: ['src', 'type', 'media', 'width', 'height'],
      audio: ['src', 'controls', 'loop', 'muted', 'preload'],
      video: [
        'src', 'poster', 'controls', 'loop', 'muted', 'preload', 'width',
        'height',
      ],
      col: ['span'],
      td: ['colspan', 'rowspan', 'headers'],
      th: ['colspan', 'rowspan', 'headers', 'scope'],
      ol: ['start', 'reversed', 'type'],
      li: ['value'],
      time: ['datetime'],
      details: ['open'],
      svg: ['viewbox', 'width', 'height', 'fill', 'stroke', 'xmlns'],
      g: ['fill', 'stroke', 'transform', 'clip-path'],
      path: [
        'd', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
        'stroke-linejoin', 'fill-rule', 'clip-rule', 'opacity', 'transform',
      ],
      rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'opacity'],
      circle: ['cx', 'cy', 'r', 'fill', 'stroke', 'opacity'],
      ellipse: ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'opacity'],
      line: ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width'],
      polyline: ['points', 'fill', 'stroke', 'stroke-width'],
      polygon: ['points', 'fill', 'stroke', 'stroke-width'],
      text: ['x', 'y', 'dx', 'dy', 'fill', 'text-anchor', 'transform'],
      tspan: ['x', 'y', 'dx', 'dy', 'fill'],
      lineargradient: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientunits', 'gradienttransform'],
      radialgradient: ['id', 'cx', 'cy', 'r', 'fx', 'fy', 'gradientunits'],
      stop: ['offset', 'stop-color', 'stop-opacity'],
      clippath: ['id', 'clippathunits', 'transform'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['data'], source: ['data'] },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'textarea', 'option', 'xmp', 'noscript', 'template'],
    allowVulnerableTags: true,
    transformTags: {
      '*': (tagName, attribs) => {
        const transformed = { ...attribs };
        if (transformed.style) {
          transformed.style = sanitizePageCss(transformed.style, { documentPath });
        }
        if (tagName === 'a') {
          if (
            transformed.href
            && !safeLink(transformed.href, blockedOrigin, documentPath)
          ) {
            delete transformed.href;
          }
          transformed.rel = 'noopener noreferrer';
          if (transformed.target !== '_blank') delete transformed.target;
        }
        if (tagName === 'link') {
          if (
            String(transformed.rel).toLowerCase() !== 'stylesheet'
            || !safeAssetReference(transformed.href, documentPath)
          ) {
            return { tagName: 'span', attribs: {} };
          }
        }
        for (const attribute of ['src', 'poster']) {
          if (
            transformed[attribute]
            && !safeAssetReference(transformed[attribute], documentPath)
          ) {
            delete transformed[attribute];
          }
        }
        return { tagName, attribs: transformed };
      },
    },
    exclusiveFilter: (frame) => {
      if (frame.tag === 'meta' && frame.attribs['http-equiv']) return true;
      return false;
    },
  });

  return `<!doctype html>\n${cleaned}`;
}

export function sanitizePageSvg(input) {
  return sanitizeHtml(String(input), {
    allowedTags: STATIC_TAGS.filter((tag) => [
      'svg', 'g', 'defs', 'clippath', 'lineargradient', 'radialgradient',
      'stop', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline',
      'polygon', 'text', 'tspan', 'title',
    ].includes(tag)),
    allowedAttributes: {
      '*': [
        'id', 'class', 'style', 'title', 'role', 'aria-*', 'data-*',
        'viewbox', 'width', 'height', 'fill', 'stroke', 'xmlns', 'transform',
        'd', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule',
        'clip-rule', 'opacity', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'rx', 'ry',
        'cx', 'cy', 'r', 'fx', 'fy', 'points', 'offset', 'stop-color',
        'stop-opacity', 'gradientunits', 'gradienttransform', 'clip-path',
        'clippathunits', 'text-anchor', 'dx', 'dy',
      ],
    },
    allowedSchemes: [],
    disallowedTagsMode: 'discard',
    nonTextTags: ['script', 'style', 'foreignobject'],
    transformTags: {
      '*': (tagName, attribs) => {
        const transformed = { ...attribs };
        if (transformed.style) {
          transformed.style = sanitizePageCss(transformed.style, {
            documentPath: 'image.svg',
          });
        }
        return { tagName, attribs: transformed };
      },
    },
  });
}
