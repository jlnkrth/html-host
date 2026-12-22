const ROBOTS_META = '<meta name="robots" content="noindex,nofollow,noarchive">';
const ROBOTS_META_PATTERN = /<meta\b[^>]*\bname\s*=\s*["']robots["'][^>]*>/i;

/**
 * Ensure HTML carries a robots noindex meta. Injects into <head> when missing.
 * Does not rewrite an existing robots meta tag.
 */
export function ensureRobotsMeta(input) {
  const html = String(input);
  if (ROBOTS_META_PATTERN.test(html)) return html;
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (opening) => `${opening}${ROBOTS_META}`);
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(
      /<html\b[^>]*>/i,
      (opening) => `${opening}<head>${ROBOTS_META}</head>`,
    );
  }
  if (/^\s*<!doctype\s+html>/i.test(html)) {
    return html.replace(
      /^\s*<!doctype\s+html>\s*/i,
      `<!doctype html><head>${ROBOTS_META}</head>`,
    );
  }
  return `<!doctype html><head>${ROBOTS_META}</head><body>${html}</body>`;
}
