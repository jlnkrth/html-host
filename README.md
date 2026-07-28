# HTML Host

HTML Host is a small, self-hosted publisher for trusted, self-contained HTML
pages. Sign in with one administrator password, upload a `.html` file, choose a
slug, and share the resulting URL. Individual pages can optionally require a
viewer password.

Uploaded HTML is stored and served without rewriting it. The administrator UI
and hosted pages use different origins so page JavaScript does not share the
administrator origin.

## Features

- One immutable, self-contained HTML file per slug
- Optional password protection for each page
- Exact-byte storage with UTF-8, type, size, and slug validation
- Salted scrypt password hashes and signed, expiring sessions
- Origin checks, CSRF protection, login rate limits, and host-only cookies
- Atomic filesystem storage with no database
- Hardened Docker Compose deployment with automatic HTTPS through Caddy

## Trust model

HTML Host is for a trusted administrator or small trusted team. Uploaded pages
can run arbitrary JavaScript, load external resources, submit forms, and
navigate visitors. Do not give upload access to unknown users.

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
| `ADMIN_ORIGIN` | yes | — | Exact origin for login and uploads |
| `CONTENT_ORIGIN` | yes | — | Distinct origin for hosted pages |
| `ADMIN_PASSWORD_HASH` | yes | — | Salted scrypt administrator hash |
| `SESSION_SECRET` | yes | — | Cookie-signing secret, at least 32 characters |
| `STORAGE_DIR` | no | `/data` | Persistent page storage |
| `PORT` | no | `3000` | Internal HTTP port |
| `LOG_LEVEL` | no | `info` | Fastify log level |

Uploads are limited to one UTF-8 `.html` file of at most 10 MiB. Slugs contain
3–80 lowercase letters, numbers, or hyphens and cannot be replaced.

## Storage and backups

Compose stores page files in the `html-host-data` volume. Metadata includes the
slug, creation time, size, SHA-256 digest, protection state, and salted viewer
password hash. Plaintext passwords are never stored.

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

The test suite covers authentication, origin isolation, CSRF, upload limits,
byte preservation, atomic storage, password gates, cookies, and route scoping.

## License

[MIT](LICENSE)
