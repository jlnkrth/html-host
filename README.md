# HTML Host

A self-hosted publisher for HTML reports: upload a page, get a link, share it.

## Features

| Area | What you get |
|---|---|
| Publish | One HTML file or a folder of assets, a standalone PDF or CSV, from the browser or an API |
| Share | A stable link per upload, with a top bar for copy link, download and print |
| Protect | Optional viewer password per report, or one password per client |
| Organize | Client folders with an archive, a "latest" link and previous / next navigation |
| Update | Replace a report in place, redirect a superseded copy, set title, date and type |
| Find | Search and filter recent uploads by type, client and audience |
| Build | 29 report components (charts, tables, goals, tasks) served by the host |
| Collaborate | Readers add goals and tasks; the team edits a report's overview note |
| Sign in | Shared upload password, plus optional Google sign-in for teammates |
| Operate | Admin dashboard, audit timeline, admin CLI, Docker Compose with automatic HTTPS |

## Trust model

- **Uploads are trusted.** HTML, CSS and SVG are stored byte for byte, and scripts run.
- **One origin.** Uploader, admin and hosted pages share a host, split by path.
- **So:** give the upload password only to people who may run code on that host.
- **Search engines stay out.** Every page is `noindex`, and `robots.txt` disallows the hosted paths.

Read [SECURITY.md](SECURITY.md) before you deploy.

## Quick start (Docker)

Requirements: one DNS record pointing to the server, Docker with Compose, ports 80 and 443 open.

```bash
git clone https://github.com/jlnkrth/html-host.git
cd html-host
npm ci
cp .env.example .env
```

Generate two password hashes and a secret, then put them in `.env`:

```bash
printf '%s' 'a-long-upload-password' | npm run --silent hash-password
printf '%s' 'a-different-admin-password' | npm run --silent hash-password
openssl rand -hex 32
```

Keep the hashes single-quoted. Set `SITE_HOST`, then start:

```bash
docker compose --env-file .env --file deploy/compose.yml up -d --build
```

Open `https://<SITE_HOST>/upload`. Caddy obtains the certificate once DNS resolves.

## Local development

Needs Node.js 24 or newer.

```bash
npm ci
PUBLIC_ORIGIN=http://localhost:3000 \
UPLOAD_PASSWORD_HASH="$(printf '%s' 'local-upload' | npm run --silent hash-password)" \
ADMIN_PASSWORD_HASH="$(printf '%s' 'local-admin' | npm run --silent hash-password)" \
SESSION_SECRET="$(openssl rand -hex 32)" \
STORAGE_DIR=./data \
npm run dev
```

Open <http://localhost:3000/upload>.

## Configuration

| Variable | Required | Default | Purpose |
|---|:-:|---|---|
| `PUBLIC_ORIGIN` | yes | — | The origin people open, such as `https://reports.example.com` |
| `UPLOAD_PASSWORD_HASH` | yes | — | scrypt hash of the shared upload password |
| `ADMIN_PASSWORD_HASH` | yes | — | scrypt hash of the admin password |
| `SESSION_SECRET` | yes | — | At least 32 characters; signs cookies, encrypts stored viewer passwords |
| `STORAGE_DIR` | no | `/data` | Where uploads are kept |
| `BRAND_NAME` | no | `HTML Host` | Name and initial shown in the uploader and report top bar |
| `CLIENTS_FILE` | no | — | JSON file with the client list |
| `GOOGLE_OAUTH_CLIENT_ID` | no | — | Google sign-in for teammates |
| `GOOGLE_OAUTH_CLIENT_SECRET` | no | — | Google sign-in for teammates |
| `TEAM_SSO_SESSION_SECRET` | no | — | Signs Google sign-in sessions |
| `TEAM_SSO_ALLOWED_DOMAINS` | with Google | — | Comma-separated Workspace domains allowed to sign in |
| `PORT` | no | `3000` | Internal HTTP port |
| `LOG_LEVEL` | no | `info` | Fastify log level |

With Compose, set `SITE_HOST` instead of `PUBLIC_ORIGIN`.

Limits: 100 MiB and 2,000 files per upload. Slugs are 3–80 lowercase letters, numbers or hyphens.

## Routes

| Path | Who | What |
|---|---|---|
| `/upload` | Uploaders | Publish, replace, delete, set passwords, search recent uploads |
| `/upload/admin` | Admin | Every upload, client assignment, audit timeline |
| `/upload/api` | Agents | The same publishing actions over HTTP |
| `/reports/<slug>/` | Readers | A hosted report, or its password page |
| `/guides/<slug>/` | Readers | The same for uploads published as `kind=guide` |
| `/reports/_clients/<client>/latest` | Readers | Redirects to the client's newest report |
| `/html/components` | Uploaders | The component gallery |
| `/health`, `/healthz` | Anyone | Health check |

## Publishing API

Authenticate with the upload password. Keep an owner key to change your uploads later.

```bash
# Publish
curl -sS -X POST "$ORIGIN/upload/api" \
  -H "Authorization: Bearer $UPLOAD_PASSWORD" \
  -H "X-Owner-Key: $OWNER_KEY" \
  -F "slug=acme-2026-08-06" \
  -F "file=@./index.html;filename=index.html;type=text/html"

# Replace at the same link
curl -sS -X POST "$ORIGIN/upload/api/reports/acme-2026-08-06/replace" \
  -H "Authorization: Bearer $UPLOAD_PASSWORD" \
  -H "X-Owner-Key: $OWNER_KEY" \
  -F "file=@./index.html;filename=index.html;type=text/html"

# Delete
curl -sS -X DELETE "$ORIGIN/upload/api/reports/acme-2026-08-06" \
  -H "Authorization: Bearer $UPLOAD_PASSWORD" \
  -H "X-Owner-Key: $OWNER_KEY"
```

| Form field | Meaning |
|---|---|
| `slug` | The link name |
| `file` | One or more files; one `.html`, `.pdf` or `.csv` is the entry |
| `password` | Viewer password; empty on replace removes it |
| `kind` | `report` (default) or `guide` |
| `clientSlug`, `title`, `reportDate`, `reportType` | Details for client folders |
| `audience` | `internal` or `external` |

| Endpoint | Purpose |
|---|---|
| `POST /upload/api/reports/:slug/password` | Set, change or remove the viewer password |
| `POST /upload/api/reports/:slug/details` | Set title, date, type, client, audience or `redirectTo` |
| `POST /upload/api/clients/:client/password` | One password for a client's reports (admin only) |

Ownership rules:

- **Owner key:** `X-Owner-Key` is 16–200 printable characters. Without it the server returns one once.
- **Only the owner** replaces or deletes a report. Others get `403 NOT_OWNER`.
- **Team replace:** add `X-Team-Replace: 1` to overwrite a teammate's files on purpose.
- **Admin override:** send the admin password as `X-Admin-Password` to change any upload.

## Client folders

List your clients in a JSON file and point `CLIENTS_FILE` at it:

```json
[
  { "slug": "acme", "name": "Acme Inc", "website": "acme.example" },
  { "slug": "globex-systems", "name": "Globex Systems", "aliases": ["globex"] },
  { "slug": "initech", "name": "Initech", "status": "paused" }
]
```

| Field | Meaning |
|---|---|
| `slug` | 2–80 lowercase characters; the folder name |
| `name` | Display name |
| `status` | `active` (default) is offered for new uploads; anything else only filters |
| `website` | Source of the favicon in the client picker |
| `aliases` | Shorter slug prefixes that also mean this client |

With Compose, put the file in `deploy/` and set `CLIENTS_FILE=./clients.json` in `.env`.

A report with a client and a type gets:

- **A sidebar** with its sections and the client's other reports.
- **Previous / next cards** into the neighbouring reports.
- **One password** for the whole folder, if you set a client password.
- **A latest link** to share once: `/reports/_clients/<client>/latest`.

The built-in `demo` client is always accepted, for sample reports.

The sidebar reads the page's sections. Mark them up like this:

```html
<main>
  <section id="overview" data-nav-title="Overview"><h2>Overview</h2>…</section>
  <section id="notes" data-nav-title="Notes"><h2>Notes</h2>…</section>
</main>
```

## Component library

Place a component as an element with its data in a JSON block:

```html
<div data-mc="kpi-row">
  <script type="application/json">
    { "items": [{ "label": "Clicks", "value": 2711, "change": "+0.4%" }] }
  </script>
</div>
```

- The host adds the stylesheet and script to any page that uses a component.
- Open `/html/components` for every component, its fields and copyable markup.
- Fonts: Geist and Geist Mono, under the SIL Open Font License (`src/components/fonts/OFL.txt`).

## Claude Code plugin

`plugin/` is a Claude Code plugin that publishes to your host from a session.

| Piece | Use |
|---|---|
| `share-html` skill | Publish any HTML file and get a link |
| `generate-html-guide` skill | Build a setup or handoff guide from a template and publish it |
| `scripts/publish.py` | Publish, replace, set a password, delete and verify from the command line |
| `docs/client-report-contract.md` | The markup a client report needs for the sidebar |
| `templates/client-report/` | A base page and stylesheet for client reports |

Point it at your host once:

```bash
export HTML_HOST_ORIGIN=https://reports.example.com
export HTML_HOST_UPLOAD_PASSWORD='the-upload-password'
```

Or put `origin` and `uploadPassword` in `~/.config/html-host/config.json` (mode 600).

```bash
python3 plugin/scripts/publish.py publish --slug hello-2026-01-12 --file index.html
```

## Google sign-in

- Create an OAuth client with the redirect URI `<PUBLIC_ORIGIN>/upload/sso/google/callback`.
- Set the three secrets and `TEAM_SSO_ALLOWED_DOMAINS`. A partial set stops the server.
- Only verified Google Workspace accounts on an allowed domain get in.
- A report can stay password-only: untick the Google option when you protect it.

## Admin CLI

Run admin tasks on the server without typing the admin password:

```bash
docker compose --env-file .env --file deploy/compose.yml exec -T app \
  node src/admin-cli.mjs client-password acme
docker compose --env-file .env --file deploy/compose.yml exec -T app \
  node src/admin-cli.mjs details acme-2026-08-06 --client acme --type weekly --date 2026-08-06
```

The generated client password is never printed; signed-in uploaders reveal it on `/upload`.

## Storage and backups

Everything lives in the `html-host-data` volume:

| Path | Contents |
|---|---|
| `reports/<slug>/` | The files and `metadata.json` |
| `clients/` | Client password records |
| `shared/` | Goals, tasks and notes that readers and the team add |
| `audit.jsonl` | Append-only log of publish, replace, delete and sign-in events |

```bash
mkdir -p backups
docker run --rm \
  -v html-host-data:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine tar czf "/backup/html-host-$(date +%F).tgz" -C /data .
```

Backups hold hosted pages, password hashes and encrypted viewer passwords. Treat them as sensitive.

## Upgrading from 0.2

Version 0.3 is a breaking change.

| 0.2 | 0.3 |
|---|---|
| Uploads sanitized, scripts stripped | Uploads trusted, scripts run |
| `ADMIN_ORIGIN` + `CONTENT_ORIGIN` | One `PUBLIC_ORIGIN` |
| Pages at `/<slug>/` | Reports at `/reports/<slug>/` |
| `UPLOADER_PASSWORD_HASH` optional | `UPLOAD_PASSWORD_HASH` required |
| Storage in `<slug>/site/` | Storage in `reports/<slug>/` |

Existing 0.2 uploads are not migrated. Publish them again after upgrading.

## Development

```bash
npm test
npm audit --omit=dev
docker build -t html-host .
```

## License

[MIT](LICENSE). Bundled fonts: SIL Open Font License 1.1.
