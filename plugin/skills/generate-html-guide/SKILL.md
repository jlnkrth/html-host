---
name: generate-html-guide
description: >
  Build and publish a guide page (setup guide, handoff, how-to for a teammate
  or client) at <origin>/guides/{slug}/ on your HTML Host server. Use when the
  user wants a guide, setup page, handoff page or onboarding page hosted for
  someone else, wants a conversation turned into instructions another person
  can follow, wants an existing hosted guide updated, or runs
  /generate-html-guide. Not for mockups or other pages (use share-html).
---

# Guide page

A **guide** is one hosted HTML page that walks a **reader** from nothing to done: what to install, the prompt to paste, the steps to run, what changed, the files to download. The page ships from `template.html` and is published with `kind=guide`.

Reference: [`DESIGN.md`](DESIGN.md) (tokens, components, layout rules), [`PUBLISH.md`](PUBLISH.md) (host API, secrets, receipt). Scripts are python3, standard library; `${CLAUDE_PLUGIN_ROOT}` below is the plugin's install folder.

## 1. Brief

Settle these with the user before writing a line.

| Question | Why it matters |
|---|---|
| Who is the reader, and which assistant do they use? | Decides whether the guide can ask them to run scripts at all |
| What does the reader already have (tools, access, files)? | "Update" vs "install"; a setup question for anything unknown |
| Do secrets go into the page (keys in the agent prompt, a filled-in config)? | Yes → the page gets a viewer password and the bundle ships the real config; no → placeholders and a "get it from X" line |
| Is it for one person or reusable? | Names, passwords and wording stay generic unless it is for one person |
| Which reference layout, if any? | The user's screenshots decide the shape; the tokens are fixed |
| Slug and viewer password | `{topic}-{YYYY-MM-DD}`, hosted at `/guides/{slug}/`; password generic and 8+ characters |

**Done when** the brief is one short table the user has confirmed, including the secrets decision.

## 2. Content

Pull every fact from the session that produced the work: what was done (with dates), the prompts that worked, the rules learned, the files. A changelog row needs a date and a one-line result. An agent prompt is written so the reader's assistant does the setup itself, then follows the rules.

**Done when** every section in the brief has real content, every date and number traces to the session or a source opened now, and nothing is left as "TBD".

## 3. Build

Copy `${CLAUDE_PLUGIN_ROOT}/skills/generate-html-guide/template.html` into the task folder, replace the sample content, keep the components. Delete sections the guide does not need. `scripts/build.py` fills the placeholders (bundle zip as a data URI, favicon, prompt, page as Markdown, secrets from an env file) and writes the page plus a **redacted copy** without the secrets and the bundle.

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/skills/generate-html-guide/scripts/build.py --template page.html --out index.html \
  --bundle-dir bundle --favicon-domain example.com --prompt prompt.txt --page-md GUIDE.md [--env ~/.config/x/site.env]
```

**Done when** the build reports zero placeholders left, says whether secrets are present, and the redacted copy has none.

## 4. Preview

Serve only the redacted copy locally and look at desktop and phone width. Exercise every interactive piece: tabs, Show more, setup answers and their hints, copy buttons.

**Done when** both widths render without overflow and every interactive piece has been clicked once.

## 5. Publish

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/publish.py publish --slug SLUG --file index.html --kind guide [--password '…']
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/publish.py replace --slug SLUG --file index.html --kind guide  # existing slug
python3 ${CLAUDE_PLUGIN_ROOT}/scripts/publish.py verify  --slug SLUG --base guides [--password '…']
```

Always pass `--kind guide`: the script defaults to `report`. A slug is replaced, never duplicated with `-v2`. The receipt (`upload-receipt.json`, mode 600) holds the kind, owner key, version id and password; it lives in the task folder next to the page.

**Done when** the URL returns 200, the gate matches the secrets decision (a protected page shows the password page anonymously and the content after unlock), and the receipt is saved.

## 6. Hand off

Reply with the URL, the password, a table of the sections, the file paths, and anything the user still has to do.
