// ---------------------------------------------------------------------------
// Facets for the "Recent uploads" search and filter on /upload: the client an
// upload belongs to, its type, and whether it is internal or external.
//
// A value stored on the upload (clientSlug, reportType, audience) always wins.
// Where one is missing it is derived from the slug, for the list only: nothing
// is written back. Storing a client and a type on an old upload would file it
// into that client's archive and behind the client's password, which a filter
// must not do.
// ---------------------------------------------------------------------------

export const AUDIENCES = Object.freeze(['internal', 'external']);

/** Sample reports: a client in the store, but not someone outside the team. */
const INTERNAL_CLIENTS = new Set(['demo']);

const TYPE_LABELS = Object.freeze({
  audit: 'Audit',
  guide: 'Guide',
  mockup: 'Mockup',
  other: 'Other',
  plan: 'Plan',
  review: 'Review',
  sop: 'SOP',
  update: 'Update',
  monthly: 'Monthly report',
  weekly: 'Weekly report',
});

const DATED_REST = /^\d{4}-\d{2}-\d{2}(?:-urls)?(?:-v\d+)?$/;

function titleCase(slug) {
  return String(slug)
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function typeLabel(type) {
  return TYPE_LABELS[type] ?? titleCase(type);
}

/** The slug without a leading "mockup-", so "mockup-{client}-…" still names its client. */
function clientPart(slug) {
  return slug.startsWith('mockup-') ? slug.slice('mockup-'.length) : slug;
}

/**
 * The client a slug names: the longest known client slug (or one of the client's
 * `aliases`, shorter prefixes a team uses in slugs) the slug starts with, on a
 * hyphen boundary. Null when it names none.
 */
export function deriveClient(slug, clients = []) {
  const subject = clientPart(String(slug ?? ''));
  const prefixes = clients.flatMap((client) => [
    [client.slug, client.slug],
    ...(Array.isArray(client.aliases) ? client.aliases : []).map((alias) => [alias, client.slug]),
  ]);
  let best = null;
  for (const [prefix, clientSlug] of prefixes) {
    if (subject !== prefix && !subject.startsWith(`${prefix}-`)) continue;
    if (!best || prefix.length > best.prefix.length) best = { prefix, clientSlug };
  }
  return best ? { slug: best.clientSlug, rest: subject.slice(best.prefix.length + 1) } : null;
}

/** The type a slug names when the upload has no reportType. First match wins. */
export function deriveType(report, derivedClient = null) {
  const slug = String(report?.slug ?? '');
  if (report?.kind === 'guide') return 'guide';
  if (slug.startsWith('mockup-') || slug.endsWith('-mockup')) return 'mockup';
  if (slug.startsWith('review-') || slug.endsWith('-review')) return 'review';
  if (slug.startsWith('sop-') || slug === 'sops') return 'sop';
  if (/-weekly(?:-|$)/.test(slug)) return 'weekly';
  if (/-monthly(?:-|$)/.test(slug)) return 'monthly';
  if (/-plan(?:-|$)/.test(slug)) return 'plan';
  if (slug.includes('audit')) return 'audit';
  // "{client}-{date}" alone reads as a dated audit.
  if (derivedClient && DATED_REST.test(derivedClient.rest)) return 'audit';
  return 'other';
}

/**
 * Client, type and audience of one upload. `clients` is every configured client the host
 * knows ({ slug, name }), whatever its status; an empty list leaves only the
 * stored values.
 */
export function uploadFacets(report, clients = []) {
  const stored = typeof report?.clientSlug === 'string' && report.clientSlug ? report.clientSlug : '';
  const derived = deriveClient(report?.slug, clients);
  const client = stored || derived?.slug || '';
  const type = typeof report?.reportType === 'string' && report.reportType
    ? report.reportType
    : deriveType(report, derived);
  const audience = AUDIENCES.includes(report?.audience)
    ? report.audience
    : client && !INTERNAL_CLIENTS.has(client) ? 'external' : 'internal';
  const clientName = client
    ? clients.find((entry) => entry.slug === client)?.name ?? titleCase(client)
    : '';
  return { client, clientName, type, typeLabel: typeLabel(type), audience };
}

/** Filter options for a list of facets: every value in use, with how many uploads carry it. */
export function facetOptions(facetsList) {
  const count = (pick, label) => {
    const totals = new Map();
    for (const facets of facetsList) {
      const value = pick(facets);
      if (!value) continue;
      const entry = totals.get(value) ?? { value, label: label(facets), count: 0 };
      entry.count += 1;
      totals.set(value, entry);
    }
    return [...totals.values()].sort((left, right) => left.label.localeCompare(right.label));
  };
  return {
    types: count((facets) => facets.type, (facets) => facets.typeLabel),
    clients: count((facets) => facets.client, (facets) => facets.clientName),
    audiences: AUDIENCES.map((value) => ({
      value,
      label: value === 'internal' ? 'Internal' : 'External',
      count: facetsList.filter((facets) => facets.audience === value).length,
    })),
    withoutClient: facetsList.filter((facets) => !facets.client).length,
  };
}
