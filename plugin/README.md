# HTML Host plugin for Claude Code

Publish pages to your own HTML Host server from a Claude Code session.

| Piece | Use |
|---|---|
| `skills/share-html` | Publish any HTML file and get a link |
| `skills/generate-html-guide` | Build a setup or handoff guide from a template and publish it |
| `scripts/publish.py` | Publish, replace, set a password, delete, verify |
| `docs/client-report-contract.md` | The markup a client report needs for the sidebar |
| `templates/client-report/` | A base page and stylesheet for client reports |

## Settings

| Environment | `~/.config/html-host/config.json` | Holds |
|---|---|---|
| `HTML_HOST_ORIGIN` | `origin` | Your host, such as `https://reports.example.com` |
| `HTML_HOST_UPLOAD_PASSWORD` | `uploadPassword` | The shared upload password |
| `HTML_HOST_OWNER_KEY` | `ownerKey` | Optional; a random key is made on first use |
| `HTML_HOST_ADMIN_PASSWORD` | — | Only for `--admin`; environment only |

The owner key is what lets you replace or delete a page later. It is kept in
`~/.config/html-host/owner-key` and in each `upload-receipt.json`.

## Try it

```bash
python3 scripts/publish.py publish --slug hello-2026-01-12 --file index.html
python3 scripts/publish.py verify --slug hello-2026-01-12
python3 scripts/publish.py delete --slug hello-2026-01-12
```
