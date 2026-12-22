// The name and mark shown in the uploader, on password pages and in the top bar
// of hosted reports. Set BRAND_NAME to show your own name.

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const name = String(process.env.BRAND_NAME ?? '').trim().slice(0, 40) || 'HTML Host';

/** The brand name, escaped for HTML. */
export const BRAND_NAME = escapeHtml(name);

/** A square mark with the name's first letter. */
export const BRAND_MARK = `<svg aria-hidden="true" viewBox="0 0 38 38" fill="none">
  <rect width="38" height="38" rx="9" fill="#111"/>
  <text x="19" y="25.5" text-anchor="middle" font-family="ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif" font-size="18" font-weight="700" fill="#fff">${escapeHtml([...name][0].toUpperCase())}</text>
</svg>`;
