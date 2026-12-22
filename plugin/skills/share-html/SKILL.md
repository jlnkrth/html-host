---
name: share-html
description: >
  Share an HTML page, mockup or static prototype on your HTML Host server and
  return a link. Use when the user wants to host a local HTML file, pasted
  HTML, a UI mockup, a prototype or a landing-page draft, or runs /share-html.
  Not for guides (use generate-html-guide).
---

# Share HTML

Upload a self-contained HTML file to the host and return a shareable link.

Hosted URL shape: `<origin>/reports/{slug}/`

- Pages are **noindex** and there is no public listing.
- A viewer password is optional; the default is open to anyone with the link.
- Guides and handoffs publish with `kind=guide` at `/guides/{slug}/`: that is `generate-html-guide`.

Setup, once: `HTML_HOST_ORIGIN` and `HTML_HOST_UPLOAD_PASSWORD` in the environment, or
`origin` and `uploadPassword` in `~/.config/html-host/config.json`. If the script says one
is missing, ask the user to set it. Never ask them to paste the password into chat.

## Procedure

### 1. Get the HTML

Accept any of:

- A path to an `.html` file on disk
- HTML pasted in the chat
- HTML generated in this session (write it to a file first)

The script uploads one file. Keep CSS, scripts and images inline (data URIs).

**Done when:** you have a local file path to upload.

### 2. Pick a slug

Kebab-case, unique, 3–80 characters. Prefer `{short-name}-{YYYY-MM-DD}`, such as
`pricing-hero-2026-08-07`. Ask the user if the name is ambiguous.

**Done when:** the slug is confirmed.

### 3. Confirm

Show the slug and the intended URL. Skip the gate when the user already said to upload a
file they named.

**Done when:** the user agreed, or it was already clear.

### 4. Upload

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/publish.py" publish \
  --slug SLUG --file /path/to/file.html --kind report
```

- **Same slug again:** `publish` replaces the page at the same link. Never mint a `-v2` slug.
- **Viewer password:** add `--password 'at-least-8-chars'`.
- **Host header:** the host paints its logo, top bar and Copy link button over every report.
  Add `--header hide` when the page stands in for a real page (a website, a landing page,
  an app screen). The choice is kept in the receipt and reused on the next publish.

The script prints the server response and saves `upload-receipt.json` (mode 600) in the
current directory. It holds the owner key that lets you replace or delete the page later.

### 4b. Delete, ownership, errors

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/publish.py" delete --slug SLUG
```

Confirm with the user before deleting.

| Error | Meaning | What to do |
|---|---|---|
| `403 NOT_OWNER` | Someone else published that slug, or you did from another machine | Ask the user. On a yes, rerun with `--team` (files only, the old version is not kept). On a no, publish under a new slug and say so |
| `401 INVALID_PASSWORD` | The upload password is wrong or was changed | Ask the user to update their setting |
| `400 INVALID_SLUG` | The slug breaks the rules in step 2 | Pick another |

With `HTML_HOST_ADMIN_PASSWORD` set, `--admin` replaces or deletes any page.

### 5. Verify and return

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/publish.py" verify --slug SLUG
```

Then tell the user the URL, and the viewer password only if one was set.

**Done when:** the user has the live link.

## Hard rules

- Use only `publish.py`: no direct file copies to the server.
- Never put the upload password or an owner key in the HTML, a chat message or an email.
- Never mint a `-v2` slug when a slug exists; replace instead.
- Never add the URL to a public sitemap or a public page.
