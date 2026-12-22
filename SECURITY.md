# Security policy

## Supported versions

Security fixes are applied to the latest release and the `main` branch.

## Reporting a vulnerability

Please use the repository's **Security** tab to submit a private vulnerability
report. Do not publish credentials, exploit details, or private hosted content
in a public issue.

If private reporting is temporarily unavailable, open a public issue asking the
maintainer for a private contact channel without including vulnerability details.

## Trust model

HTML Host serves uploads as trusted content. HTML, CSS and SVG are stored byte
for byte, scripts run, and there is no content security policy on hosted pages.
Only allowlisted file extensions are accepted.

The uploader, the admin dashboard and the hosted pages share one origin. A
script in an upload therefore runs on the same origin as the uploader, and can
act with the session of any signed-in person who opens that page. Give the
upload password only to people you would trust with that. Do not offer uploads
to unknown or untrusted users.

Other properties worth knowing:

- Upload and admin passwords are stored only as salted scrypt hashes.
- Viewer passwords are stored as a hash and also encrypted with
  `SESSION_SECRET`, so signed-in uploaders can reveal and share them. They keep
  casual visitors out; they do not hide a report from teammates.
- Sessions use signed, HttpOnly, SameSite=Strict cookies, marked Secure when
  `PUBLIC_ORIGIN` is HTTPS. Browser writes need the exact Origin and a CSRF token.
- Login, unlock and sign-in attempts are rate limited per address.
- Every hosted page is sent with `X-Robots-Tag: noindex, nofollow, noarchive`.
- Client favicons are fetched from the configured client websites. Fetches go
  to public addresses only, redirects included.

Version 0.2 sanitized uploads and split admin and content across two origins.
Version 0.3 does neither. If you need untrusted uploads, stay on 0.2.
