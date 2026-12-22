#!/usr/bin/env python3
"""Fill a guide page template and write the page plus a redacted copy.

  python3 build.py --template page.html --out index.html [--bundle-dir DIR] [--favicon-domain HOST]
                   [--prompt prompt.txt] [--page-md HANDOFF.md] [--env site.env]

Placeholders in the template:
  __BUNDLE_HREF__   data URI of the zipped --bundle-dir       __BUNDLE_SIZE__  e.g. "40 KB"
  __FAVICON_B64__   base64 PNG of the --favicon-domain icon   __PROMPT__       HTML-escaped --prompt text
                    (fetched from Google's favicon service)
  __PAGE_MD__       HTML-escaped --page-md text (for "Copy page as Markdown")
  __ENV_LINES__ (inside --prompt) → the KEY=VALUE lines of --env, indented three spaces

The redacted copy (<out>.redacted.html) drops the bundle and every --env value longer than 20 characters,
so it can be served locally without exposing a key.
"""
import argparse
import base64
import html
import os
import re
import subprocess
import sys
import tempfile
import urllib.request


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bundle-dir")
    ap.add_argument("--favicon-domain")
    ap.add_argument("--prompt")
    ap.add_argument("--page-md")
    ap.add_argument("--env")
    a = ap.parse_args()

    page = open(a.template, encoding="utf-8").read()
    secrets = []
    env_lines = []
    if a.env:
        for line in open(a.env):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                env_lines.append(line)
                secrets.append(line.split("=", 1)[1].strip().strip("\"'"))

    prompt = open(a.prompt, encoding="utf-8").read() if a.prompt else ""
    if "__ENV_LINES__" in prompt:
        if not env_lines:
            sys.exit("prompt has __ENV_LINES__ but no --env was given")
        prompt = prompt.replace("   __ENV_LINES__", "\n".join("   " + l for l in env_lines))
    if a.prompt and "__PROMPT__" not in page:
        print("note: template has no __PROMPT__ placeholder; --prompt unused")

    bundle_href, bundle_size = "#", ""
    if a.bundle_dir:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = os.path.join(tmp, "bundle.zip")
            subprocess.run(["zip", "-rqX", zip_path, ".", "-x", ".DS_Store"], cwd=a.bundle_dir, check=True)
            data = open(zip_path, "rb").read()
        bundle_href = "data:application/zip;base64," + base64.b64encode(data).decode()
        bundle_size = f"{round(len(data) / 1024)} KB"
        if len(data) > 400_000:
            print(f"warning: bundle is {bundle_size}; pages over ~500 KB get slow to open")

    # A transparent pixel, so a guide without --favicon-domain shows no broken image.
    favicon = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    if a.favicon_domain:
        url = f"https://www.google.com/s2/favicons?domain={a.favicon_domain}&sz=128"
        try:
            favicon = base64.b64encode(urllib.request.urlopen(url, timeout=20).read()).decode()
        except Exception as e:  # noqa: BLE001
            print(f"warning: favicon fetch failed ({e}); the guide shows no icon")

    page_md = open(a.page_md, encoding="utf-8").read() if a.page_md else ""

    out = (page.replace("__BUNDLE_HREF__", bundle_href)
           .replace("__BUNDLE_SIZE__", bundle_size)
           .replace("__FAVICON_B64__", favicon)
           .replace("__PROMPT__", html.escape(prompt, quote=False))
           .replace("__PAGE_MD__", html.escape(page_md, quote=False).replace("</script", "<\\/script")))

    left = re.findall(r"__[A-Z_]+__", re.sub(r"base64,[A-Za-z0-9+/=]+", "", out))
    open(a.out, "w", encoding="utf-8").write(out)
    os.chmod(a.out, 0o600 if secrets else 0o644)

    redacted = re.sub(r"data:application/zip;base64,[A-Za-z0-9+/=]+", "#redacted-bundle", out)
    for value in secrets:
        if len(value) > 20:
            redacted = redacted.replace(value, "<redacted>")
    red_path = re.sub(r"\.html?$", "", a.out) + ".redacted.html"
    open(red_path, "w", encoding="utf-8").write(redacted)

    present = [v for v in secrets if len(v) > 20 and v in out]
    leaked = [v for v in secrets if len(v) > 20 and v in redacted]
    print(f"page: {a.out} ({round(len(out.encode()) / 1024)} KB)")
    print(f"placeholders left: {left or 'none'}")
    print(f"secrets in page: {len(present)} of {len([v for v in secrets if len(v) > 20])} | in redacted copy: {len(leaked)}")
    print(f"redacted copy: {red_path}")
    if left or leaked:
        sys.exit(1)


if __name__ == "__main__":
    main()
