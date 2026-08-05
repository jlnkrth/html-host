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

HTML Host sanitizes uploaded HTML, CSS, and SVG before storage. Scripts, event
handlers, remote stylesheets, and other active content are removed. Sanitization
reduces risk from hosted pages, but it is not a perfect sandbox. Only trusted
administrators should receive the upload password.

The administrator and content origins must be different. This isolates the
administrator session from the content host. Pages on the content origin are
not isolated from one another. Do not offer uploads to unknown or untrusted
users.
