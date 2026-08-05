# HTML Host

HTML Host is a self-hosted publisher for sanitized, self-contained HTML page
packages. Sign in with an administrator password, upload one HTML file or a
folder of static assets, choose a slug, and share the resulting URL. Individual
pages can optionally require a viewer password.

Uploaded HTML, CSS, and SVG are sanitized before storage. Scripts and other
active content are removed. The administrator UI and hosted pages use different
origins so administrator sessions are not shared with the content host.

## Features

- Multi-file HTML packages (HTML entry plus local CSS, images, fonts, and media)
- HTML/CSS/SVG sanitization on upload
- Upload preview with recent-upload list on the admin origin
- Optional password protection for each page
- Injected page toolbar (copy link, download HTML, print)
- Admin dashboard with delete and activity timeline
- Salted scrypt password hashes and signed, expiring sessions
- Origin checks, CSRF protection, login rate limits, and host-only cookies
- Atomic filesystem storage with no database
- Hardened Docker Compose deployment with automatic HTTPS through Caddy

## Trust model

HTML Host is for a trusted administrator or small trusted team. Uploads are
rewritten: scripts, event handlers, remote stylesheets, and other active content
are stripped. Do not treat sanitization as a substitute for access control —
only give the upload password to people you trust.

The two configured origins must have different hosts. For the clearest
separation, use different registrable domains, such as `admin.example.com` and
`pages.example.net`. Pages share the content origin with each other; this
release does not provide per-page origin isolation.

## Requirements

- Two DNS records pointing to the server
- Docker Engine with Docker Compose
- Ports 80 and 443 reachable from the internet

For local development without Docker, use Node.js 24 or newer.

## Production deployment

Clone the repository, install dependencies to generate a password hash, and
create the deployment environment:

```bash
git clone https://github.com/jlnkrth/html-host.git
cd html-host
npm ci
cp .env.example .env
printf '%s' 'choose-a-long-administrator-password' | npm run --silent hash-password
openssl rand -hex 32
```

Put the generated hash and secret in `.env`, set `ADMIN_HOST` and
`CONTENT_HOST`, and keep the hash single-quoted because it contains dollar
signs. Then start the stack:

```bash
docker compose --env-file .env --file deploy/compose.yml up -d --build
docker compose --env-file .env --file deploy/compose.yml ps
```

Caddy obtains and renews certificates automatically after both DNS records
resolve to the server. The application container is not published directly;
only Caddy binds host ports.

## Local development

The `.localhost` names resolve to the loopback interface in modern browsers:

```bash
npm ci
printf '%s' 'local administrator password' | npm run --silent hash-password
openssl rand -hex 32
```

Start the application with the generated values:

```bash
ADMIN_ORIGIN=http://admin.localhost:3000 \
CONTENT_ORIGIN=http://content.localhost:3000 \
ADMIN_PASSWORD_HASH='scrypt$replace$replace' \
SESSION_SECRET='replace-with-the-generated-secret' \
STORAGE_DIR=./data \
npm run dev
```

Open <http://admin.localhost:3000>. Published pages appear below
`http://content.localhost:3000/<slug>/`.

## Configuration

| Variable | Required | Default | Purpose |
|---|---:|---|---|
| `ADMIN_ORIGIN` | yes | — | Exact origin for login, uploads, preview, and admin |
| `CONTENT_ORIGIN` | yes | — | Distinct origin for hosted pages |
| `ADMIN_PASSWORD_HASH` | yes | — | Salted scrypt administrator hash (also used for upload unless overridden) |
| `UPLOADER_PASSWORD_HASH` | no | same as admin | Optional separate hash for the uploader login |
| `SESSION_SECRET` | yes | — | Cookie-signing secret, at least 32 characters |
| `STORAGE_DIR` | no | `/data` | Persistent page storage |
| `PORT` | no | `3000` | Internal HTTP port |
| `LOG_LEVEL` | no | `info` | Fastify log level |

Uploads accept up to 100 MiB and 2000 files per package. At least one `.html`
entry is required. Slugs contain 3–80 lowercase letters, numbers, or hyphens
and cannot be replaced — delete from admin to free a slug.

## Storage and backups

Compose stores page packages in the `html-host-data` volume. Each slug has a
`site/` directory, `metadata.json`, and an append-only `audit.jsonl` at the
storage root. Metadata includes size, SHA-256, file manifest, protection state,
and salted viewer password hash. Plaintext passwords are never stored.

Back up the volume from the repository root:

```bash
mkdir -p backups
docker run --rm \
  -v html-host-data:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine tar czf "/backup/html-host-$(date +%F).tgz" -C /data .
```

To restore, stop the app, restore into an empty `html-host-data` volume, and
start the stack again. Verify the archive before removing or replacing any
volume; backups contain hosted pages and password hashes and should be treated
as sensitive.

## Operations

```bash
docker compose --env-file .env --file deploy/compose.yml logs -f app
docker compose --env-file .env --file deploy/compose.yml pull
docker compose --env-file .env --file deploy/compose.yml up -d --build
curl -fsS "https://$ADMIN_HOST/healthz"
```

Uploads are logged by slug, size, digest, and protection state. Passwords,
cookies, and CSRF tokens are redacted.

## Development

```bash
npm test
npm audit --omit=dev
docker build -t html-host .
```

The test suite covers authentication, origin isolation, CSRF, sanitization,
packages, preview, admin delete, toolbar injection, cookies, and route scoping.

## License

[MIT](LICENSE)
