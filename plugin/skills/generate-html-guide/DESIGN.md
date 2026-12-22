# Design — guide page

Disclosed reference for [`generate-html-guide`](SKILL.md).

## Tokens (fixed)

Copied into `template.html` as `:root`:

| Token | Value | Use |
|---|---|---|
| `--bg` / `--fg` | `#ffffff` / `#202020` | page, text |
| `--fg-secondary` / `--fg-tertiary` | `#646464` / `#8d8d8d` | body copy, captions |
| `--fill-2/3/4` | `#0000001f` / `#0000000f` / `#00000006` | hover, chips, bars |
| `--stroke-1/2/3` | `#00000031` / `#0000001f` / `#0000000f` | borders |
| `--accent` / `--on-accent` | `#202020` / `#ffffff` | primary button, selected chip |
| `--success` `--warning` `--info` `--danger` | `#24735b` `#815d14` `#28679f` `#b42342` | status, pills, terminal arguments |
| `--mono` | ui-monospace stack | code, prompts, terminal |
| `--sans` | system stack | everything else; no web fonts |

Shapes: buttons 40px (`.btn`, `.btn.primary`, `.btn.sm` 28px), radius 8px on boxes, 12px on cards, 9999px on pills and chips.

## Layout

One column, `max-width: 820px`, body 15px/24px, h1 34px, h2 22px, sections 56px apart, 16px side gutter on phones. The host adds its own floating toolbar (Copy link, Download HTML, Print) top-right on every hosted page. Guides carry no host header, so the page has **no navbar of its own**.

## Components in `template.html`

| Component | Class | Notes |
|---|---|---|
| Hero | `.hero` | brand line with favicon, h1, lede, actions row: one primary button, up to two secondary |
| Setup questions | `.quiz` | collapsible box; rows with a status circle, icon tile, title, subtitle, choice chips (`.choice`, checkbox or radio), an action button, hints per answer. Answers persist in `localStorage` |
| Quick start | `.tabs` + `.terminal` | tabs over one terminal block; bar with copy; arguments in `.a` |
| Agent prompt | `.prompt` | label, optional warning pill, copy and chevron; clamped body with fade and Show more |
| Table | `.skills` | three columns: name · what it does · reach for it when |
| Steps | `.steps` + `.say` | numbered; the `.say` box is what the reader types: mono, no border radius, no accent rail |
| Cards | `.cards > .card` | two columns, icon + h3 + two lines; one column on phones |
| What's changed | `.changelog > .change` | date column, bold title, one-line result, newest first |
| Download | `.download` | size pill, warning pill when the bundle carries a secret, file chips, primary button with `download` and a data-URI zip |
| Transcript | `details` | collapsed table of turns |
| Links | `.links` | two-column list |

## Setup questions

- Each `.todo-item` has a `data-key`; its inputs use that key as their `name`.
- `data-hint="KEY-VALUE"` on a hint shows it while that answer is chosen.
- `data-show-when="KEY-VALUE"` and `data-hide-when="KEY-VALUE"` work anywhere on the page.
- `data-store-key` on `#todo` names the `localStorage` entry; give each guide its own.
- Adding or removing a question needs no script change.

## Rules

- Match the tokens.
- No callout with a border radius.
- Wording and passwords stay generic unless the guide is for one person.
- Every copy button flashes "Copied".
- The page stays under 500 KB with the bundle embedded.
