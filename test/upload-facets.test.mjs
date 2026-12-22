import test from 'node:test';
import assert from 'node:assert/strict';

import { deriveClient, facetOptions, typeLabel, uploadFacets } from '../src/upload-facets.mjs';

const CLIENTS = [
  { slug: 'northwind', name: 'Northwind' },
  { slug: 'harbor-health', name: 'Harbor Health' },
  { slug: 'acme-labs', name: 'Acme Labs' },
  { slug: 're', name: 'Re' },
  { slug: 'wallcraft-systems', name: 'Wallcraft Systems', aliases: ['wallcraft'] },
  { slug: 'emberly', name: 'Emberly' },
  { slug: 'demo', name: 'Demo client' },
];

const facets = (report) => uploadFacets({ kind: 'report', ...report }, CLIENTS);

test('the client is the longest client slug the upload slug starts with', () => {
  assert.equal(deriveClient('northwind-weekly-2026-12-04', CLIENTS).slug, 'northwind');
  assert.equal(deriveClient('harbor-health-weekly', CLIENTS).slug, 'harbor-health');
  assert.equal(deriveClient('acme-labs-roadmap-2026-12', CLIENTS).slug, 'acme-labs');
  assert.equal(deriveClient('re', CLIENTS).slug, 're');
  // Only on a hyphen boundary: "report-…" does not belong to the client "re".
  assert.equal(deriveClient('report-components-2026-11', CLIENTS), null);
  assert.equal(deriveClient('review-2026-11-22-28', CLIENTS), null);
});

test('mockups name their client after the mockup- prefix, and aliases reach the client slug', () => {
  assert.equal(deriveClient('mockup-emberly-blog-new-design-2026-12-09', CLIENTS).slug, 'emberly');
  assert.equal(deriveClient('wallcraft-weekly-2026-11-19', CLIENTS).slug, 'wallcraft-systems');
  // An alias only counts while its client is in the list.
  assert.equal(deriveClient('wallcraft-weekly-2026-11-19', [{ slug: 'northwind', name: 'Northwind' }]), null);
});

test('the type comes from the kind and the slug when no reportType is stored', () => {
  const type = (slug, extra = {}) => facets({ slug, ...extra }).type;
  assert.equal(type('acme-q4-plan-2026-10-14', { kind: 'guide' }), 'guide');
  assert.equal(type('mockup-emberly-quick-answer-2026-12-05'), 'mockup');
  assert.equal(type('sproutly-stripe-integration-hub-mockup'), 'mockup');
  assert.equal(type('review-2026-11-29-12-05'), 'review');
  assert.equal(type('sop-onboarding'), 'sop');
  assert.equal(type('sops'), 'sop');
  assert.equal(type('emberly-weekly-2026-11-18'), 'weekly');
  assert.equal(type('brightside-weekly-dashboard'), 'weekly');
  assert.equal(type('acme-labs-monthly-2026-12'), 'monthly');
  assert.equal(type('brightside-launch-plan-q4-2026'), 'plan');
  assert.equal(type('brightside-growth-plan'), 'plan');
  assert.equal(type('northwind-relaunch-audit-2026-12-08'), 'audit');
  assert.equal(type('re-site-audit'), 'audit');
  assert.equal(type('re-2026-11-10'), 'audit');
  assert.equal(type('re-2026-11-10-urls'), 'audit');
  assert.equal(type('emberly-notes'), 'other');
  assert.equal(type('weekly-strategy-engineering-brief'), 'other');
  assert.equal(type('northwind-signup-tracking'), 'other');
  // A dated slug is an audit only when what precedes the date is a client.
  assert.equal(type('neighbor-2026-07-20'), 'other');
});

test('stored details win over what the slug says', () => {
  const stored = facets({
    slug: 'mockup-emberly-homepage',
    clientSlug: 'northwind',
    reportType: 'review',
    audience: 'internal',
  });
  assert.deepEqual(stored, {
    client: 'northwind',
    clientName: 'Northwind',
    type: 'review',
    typeLabel: 'Review',
    audience: 'internal',
  });
});

test('an upload with a client is external, one without is internal, and demo stays internal', () => {
  assert.equal(facets({ slug: 'northwind-weekly-2026-12-04' }).audience, 'external');
  assert.equal(facets({ slug: 'mockup-emberly-homepage' }).audience, 'external');
  assert.equal(facets({ slug: 'review-2026-11-22-28' }).audience, 'internal');
  assert.equal(facets({ slug: 'sops' }).audience, 'internal');
  assert.equal(facets({ slug: 'demo-weekly-2026-12-04', clientSlug: 'demo' }).audience, 'internal');
  // A stored audience overrides both ways; anything else is ignored.
  assert.equal(facets({ slug: 'sops', audience: 'external' }).audience, 'external');
  assert.equal(facets({ slug: 'northwind-weekly', audience: 'public' }).audience, 'external');
});

test('without a client list only stored clients are known', () => {
  assert.deepEqual(uploadFacets({ slug: 'northwind-weekly-2026-12-04', kind: 'report' }), {
    client: '',
    clientName: '',
    type: 'weekly',
    typeLabel: 'Weekly report',
    audience: 'internal',
  });
  const stored = uploadFacets({ slug: 'x-report', kind: 'report', clientSlug: 'new-client' });
  assert.equal(stored.client, 'new-client');
  assert.equal(stored.clientName, 'New Client');
  assert.equal(stored.audience, 'external');
});

test('unknown types get a readable label', () => {
  assert.equal(typeLabel('weekly'), 'Weekly report');
  assert.equal(typeLabel('link-map'), 'Link Map');
});

test('filter options count every value in use', () => {
  const options = facetOptions([
    facets({ slug: 'northwind-weekly-2026-12-04' }),
    facets({ slug: 'emberly-weekly-2026-11-18' }),
    facets({ slug: 'mockup-emberly-homepage' }),
    facets({ slug: 'sops' }),
  ]);
  assert.deepEqual(options.types, [
    { value: 'mockup', label: 'Mockup', count: 1 },
    { value: 'sop', label: 'SOP', count: 1 },
    { value: 'weekly', label: 'Weekly report', count: 2 },
  ]);
  assert.deepEqual(options.clients, [
    { value: 'emberly', label: 'Emberly', count: 2 },
    { value: 'northwind', label: 'Northwind', count: 1 },
  ]);
  assert.deepEqual(options.audiences, [
    { value: 'internal', label: 'Internal', count: 1 },
    { value: 'external', label: 'External', count: 3 },
  ]);
  assert.equal(options.withoutClient, 1);
});
