# Publish — guide page

Disclosed reference for [`generate-html-guide`](SKILL.md).

## Host

Guides are hosted at **`<origin>/guides/{slug}/`** (`kind=guide`); other pages stay at `/reports/{slug}/`. Same host, uploader, passwords, owner keys and gate for both. A slug is one or the other, and the other base 308-redirects to the right one. Pages are noindex, with no public listing. `scripts/publish.py` wraps every call below; pass `--kind guide` (its default is `report`).

| Call | Auth | Notes |
|---|---|---|
| `POST /upload/api` — fields `slug`, `kind` (`guide` / `report`), `file` (`filename=index.html`), optional `password` | `Authorization: Bearer <upload password>` + `X-Owner-Key` | Without an owner key the server mints one and returns it once as `ownerKey`. Either way it goes into the receipt |
| `POST /upload/api/reports/{slug}/replace` — field `file`, optional `kind` | Bearer + `X-Owner-Key` | New version at the same URL; the password stays; `kind` moves the page between `/reports/` and `/guides/` |
| `POST /upload/api/reports/{slug}/password` — JSON `{"password": "…"}` (empty string removes) | Bearer + `X-Owner-Key` | 8+ characters |
| `DELETE /upload/api/reports/{slug}` | Bearer + `X-Owner-Key` | Gone for good |
| `POST /guides/{slug}/unlock` (or `/reports/…`) — JSON `{"password"}`, header `Origin: <origin>` | cookie scoped to that base | How a viewer (or the verify step) opens a protected page |

`409 SLUG_EXISTS` means replace, never a `-v2` slug. `400 INVALID_KIND` means a typo in `kind`. `401 INVALID_PASSWORD` on upload means the upload password changed: ask the user to update their setting.

## Settings

`publish.py` reads the environment first, then `~/.config/html-host/config.json`:

| Environment | Config key | Holds |
|---|---|---|
| `HTML_HOST_ORIGIN` | `origin` | The host, such as `https://reports.example.com` |
| `HTML_HOST_UPLOAD_PASSWORD` | `uploadPassword` | The shared upload password |
| `HTML_HOST_OWNER_KEY` | `ownerKey` | Optional; otherwise a random key is kept in `~/.config/html-host/owner-key` |

## Secrets

When the brief says secrets go into the page:

- The agent prompt carries the config lines so the reader's assistant writes the config file itself; the bundle ships the filled-in config too.
- The page is uploaded **with a viewer password**, generic and 8+ characters. The password goes into the receipt and the hand-off message, never into the page.
- Values are substituted at build time from an env file (`--env`, placeholder `__ENV_LINES__` in the prompt). They are never typed into chat, and the build confirms they are present in the page and absent from the redacted copy.
- Local preview serves the redacted copy only.
- Files that hold the key (`index.html`, the zip, the receipt) get mode 600 in the task folder.

## Receipt

`upload-receipt.json` beside the page, mode 600:

```json
{"slug": "…", "kind": "guide", "url": "https://reports.example.com/guides/…/", "protected": true, "viewerPassword": "…", "ownerKey": "…", "versionId": "…", "updated": "YYYY-MM-DD", "note": "what this version is"}
```

## Verify

1. Anonymous `GET /guides/{slug}/` → 200; a protected page titles `Protected guide`, an open page shows its own title. A 308 means the page is under the other base.
2. Protected: unlock with the password, then confirm a string unique to this version is in the served page (`publish.py verify --password … --expect …`).
3. Headers carry `x-robots-tag: noindex`.

## Served chrome

The host adds its toolbar to served HTML at request time. Two consequences:

- Pages ship chrome-free; a toolbar written into the upload would double up.
- When checking page content on a protected slug, go through the unlock: the anonymous 200 is the password page and contains none of the guide's HTML.
