# Client report contract

A hosted client report ships its sections; the host adds the navigation around them.

| Part | The page | The host |
|---|---|---|
| Sections and their content | Builds them | — |
| Sidebar: contents, then the client's latest reports | An empty slot | Fills the slot |
| One section at a time | — | Shows one, hides the rest |
| Previous / next buttons | — | Ends each section with them |
| Header, Copy link, password gate | — | Adds them |
| Client, title, date, type | Sent by `scripts/publish.py` | Stores them, builds the archive |

## Page skeleton

```html
<div class="layout">
  <nav class="toc" id="toc" aria-label="Contents"></nav>
  <div class="wrap">
    <h1 class="sr">Monthly report</h1>
    <section class="sec" id="performance" data-nav-title="Performance" aria-labelledby="performance-h">
      <div class="bar"><div>
        <h2 id="performance-h">Performance</h2>
        <p class="sub">December against November.</p>
      </div></div>
      …
    </section>
    <section class="sec" id="tasks" data-nav-title="Tasks" data-nav-count="42" aria-labelledby="tasks-h">
      …
    </section>
    <footer><p>Data pulled Jan 4, 2027.</p></footer>
  </div>
</div>
```

- `nav#toc` stays empty, with no whitespace inside: the host swaps in the sidebar.
- `h1` is visually hidden: the sidebar shows the report's title.
- The footer sits outside the sections, so it shows under every one.

## Sections

| Attribute | Rule |
|---|---|
| `class="sec"` | On every section |
| `id` | Lowercase words and hyphens; never renamed once sent |
| `data-nav-title` | Sidebar label, one to three words |
| `data-nav-count` | Optional number beside the label, e.g. rows in its table |
| `h2` | Exactly one, inside `.bar` |

- Sections sit directly in `.wrap`, in reading order.
- Page order is sidebar order and button order.
- Never nest one section in another.
- Leave every section visible: the host hides the others.
- Link to a section or anything inside one with a plain `href="#id"`.
- No ids starting with `mcs-`: the host uses them.

## Leave out

- Sidebar markup or code: keep only the empty `nav#toc`.
- `nav.secnav` buttons, `showSec`, hash routing.
- `hidden` on sections.
- A host header, a Copy link button, a password form.

## Scripts inside a section

- Fine for tables, tabs and popovers.
- A hidden section measures 0 px wide and high.
- Size things on `resize`: the host fires one on every section switch.

## Base template

| File | Holds |
|---|---|
| [`templates/client-report/page.html`](../templates/client-report/page.html) | Head, layout, the sidebar slot, placeholders |
| [`templates/client-report/base.css`](../templates/client-report/base.css) | Tokens, layout, sections, tables, pills, chips, footer |

| Placeholder | Fill with |
|---|---|
| `@@TITLE@@` | The report's title, HTML-escaped (same as `--title`) |
| `@@CSS@@` | `base.css`, then the report's own CSS |
| `@@SECTIONS@@` | The `section.sec` elements |
| `@@FOOTER@@` | A `<footer>` element, or nothing |
| `@@SCRIPT@@` | `<script>` elements for in-section behaviour, or nothing |

- Copy both files into the report's folder.
- The host takes one file: keep CSS, images and scripts inline.

```python
import html, pathlib
T = pathlib.Path("template")   # the folder holding the copied page.html and base.css
page = (T / "page.html").read_text(encoding="utf-8")
for key, value in {"@@TITLE@@": html.escape(title),
                   "@@CSS@@": (T / "base.css").read_text(encoding="utf-8") + EXTRA_CSS,
                   "@@SECTIONS@@": sections, "@@FOOTER@@": footer, "@@SCRIPT@@": script}.items():
    page = page.replace(key, value)
```

## Tag the report

`scripts/publish.py` sends these with `publish`, `upload` and `replace`:

| Flag | Field | Value |
|---|---|---|
| `--client` | `clientSlug` | A slug from the host's client list, e.g. `acme` |
| `--title` | `title` | Short; no client name, no date; at most 160 characters |
| `--date` | `reportDate` | `YYYY-MM-DD`; the archive and its buttons go by it |
| `--type` | `reportType` | One short lowercase word, such as `weekly`, `monthly`, `plan` or `update` |

- `--client` with `--type`: listed in the client's archive.
- Send all four on the first publish; later replaces keep them.
- Leave `--type` off pages that stay out of the archive: one-off pages, mockups.
- `update` covers any other main report, such as a one-off deep dive.
- A `--team` replace cannot change them; the owner or an admin can.
- `demo` is a built-in client for sample reports: never file a real report under it.

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/scripts/publish.py" publish --slug <client>-monthly-2026-12 \
  --file upload.html --kind report --client <client> --title "Monthly report" --date 2026-12-31 --type monthly
```

## Before publishing

- Each section has an `id`, a `data-nav-title` and one `h2`.
- `grep -o 'data-nav-title=' upload.html | wc -l` matches the number of sections.
- `grep -oE 'secnav|showSec' upload.html | wc -l` prints 0.
- `nav#toc` is present and empty.

## Older reports

- They still work: the host reads `section.sec` and each section's `h2`.
- It replaces their own sidebar and removes their `nav.secnav` buttons.
