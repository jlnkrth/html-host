#!/usr/bin/env python3
"""Publish a page on an HTML Host server. Standard library only.

The one publishing seam for every skill that ships HTML to the host. It hides auth,
owner-key resolution, upload/replace/password/delete, and the error policy.

  publish.py publish  --slug S --file index.html [--kind report|guide] [--password P] [--header show|hide] [DETAILS]
                      upload; on 409 SLUG_EXISTS replace at the same slug (never -v2)
  publish.py upload   --slug S --file index.html [--password P] [--kind report|guide] [DETAILS]   new slug only
  publish.py replace  --slug S --file index.html [--owner-key K] [--kind report|guide] [DETAILS]  new version, same URL
  publish.py password --slug S --password P|'' [--owner-key K]       set or clear the viewer password
  publish.py delete   --slug S [--owner-key K]
  publish.py verify   --slug S [--password P] [--expect TEXT]        200, gate state, optional content check

  DETAILS, for client reports: --client SLUG --title T --date YYYY-MM-DD --type TYPE [--audience internal|external]

Where things come from (environment first, then ~/.config/html-host/config.json):
  HTML_HOST_ORIGIN            "origin"           the host, e.g. https://reports.example.com
  HTML_HOST_UPLOAD_PASSWORD   "uploadPassword"   the shared upload password
  HTML_HOST_OWNER_KEY         "ownerKey"         optional; otherwise a random key is made once and
                                                 kept in ~/.config/html-host/owner-key (mode 600)
The owner key can also come from --owner-key or upload-receipt.json in the current directory.
Kind defaults to report (hosted at /reports/<slug>/); guides live at /guides/<slug>/.
--header hide publishes a report without the host's logo and top bar (and their Copy link
button); --header show brings them back. The choice is saved in the receipt and reused on
the next publish of that slug from the same folder. Guides never carry the header.
--admin replaces, re-passwords or deletes a page someone else published. It sends the
admin password from the HTML_HOST_ADMIN_PASSWORD environment variable; it is never stored.
--team replaces the files of a page a teammate published, with no admin password. The page
stays theirs, and its viewer password, kind and details cannot be changed this way.
DETAILS file a report under a client (docs/client-report-contract.md). They are sent as the
fields clientSlug, title, reportDate, reportType and audience on upload and on every replace,
and only when given: a replace without them keeps the report's current details. --client and
--type together list the report in the client's archive, which shows its --title and --date.
`verify` reads the base from the receipt's url, or from --base.
Writes upload-receipt.json (mode 600) into the current directory on publish/upload.
"""
import argparse
import datetime
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request
import uuid

RECEIPT = "upload-receipt.json"
CONFIG_DIR = os.path.expanduser(os.environ.get("HTML_HOST_CONFIG_DIR") or "~/.config/html-host")


def config():
    """~/.config/html-host/config.json, or nothing when it is missing."""
    path = os.path.join(CONFIG_DIR, "config.json")
    if not os.path.exists(path):
        return {}
    try:
        data = json.load(open(path))
    except (OSError, json.JSONDecodeError) as e:
        sys.exit(f"cannot read {path}: {e}")
    return data if isinstance(data, dict) else {}


def setting(env, key):
    return (os.environ.get(env) or str(config().get(key) or "")).strip()


def host():
    origin = setting("HTML_HOST_ORIGIN", "origin").rstrip("/")
    if not re.match(r"^https?://[^/\s]+$", origin):
        sys.exit("set HTML_HOST_ORIGIN to the host's origin, e.g. https://reports.example.com "
                 f"(or \"origin\" in {CONFIG_DIR}/config.json)")
    return origin


def uploader_password():
    pw = setting("HTML_HOST_UPLOAD_PASSWORD", "uploadPassword")
    if not pw:
        sys.exit("set HTML_HOST_UPLOAD_PASSWORD to the host's upload password "
                 f"(or \"uploadPassword\" in {CONFIG_DIR}/config.json)")
    return pw


def receipt():
    return json.load(open(RECEIPT)) if os.path.exists(RECEIPT) else {}


def save_receipt(data):
    json.dump(data, open(RECEIPT, "w"), indent=1)
    os.chmod(RECEIPT, 0o600)


def plugin_owner_key():
    """This machine's owner key: configured, or a random one made once and kept in the config folder."""
    key = setting("HTML_HOST_OWNER_KEY", "ownerKey")
    if key:
        return key if 16 <= len(key) <= 200 else None
    path = os.path.join(CONFIG_DIR, "owner-key")
    try:
        if os.path.exists(path):
            key = open(path).read().strip()
            return key if 16 <= len(key) <= 200 else None
        os.makedirs(CONFIG_DIR, mode=0o700, exist_ok=True)
        key = secrets.token_urlsafe(32)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(key + "\n")
        return key
    except OSError:
        return None


def admin_headers():
    """Auth for a page this teammate does not own. The admin password only ever comes from the environment."""
    pw = os.environ.get("HTML_HOST_ADMIN_PASSWORD", "").strip()
    if not pw:
        sys.exit("--admin needs HTML_HOST_ADMIN_PASSWORD in the environment; it is not set")
    return {"X-Admin-Password": pw}


def owner_key(args):
    # Same order as publish. The derived key matters for --team: a teammate replacing a page
    # they did not publish has no receipt for it, and a team replace never saves one.
    key = args.owner_key or receipt().get("ownerKey") or plugin_owner_key()
    if not key:
        sys.exit("no owner key: pass --owner-key, run from the folder that holds upload-receipt.json, "
                 "or set HTML_HOST_OWNER_KEY")
    return key


def call(method, path, headers=None, data=None, jar=None):
    req = urllib.request.Request(host() + path, method=method, data=data, headers=headers or {})
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)) if jar else urllib.request.build_opener()
    try:
        with opener.open(req, timeout=60) as res:
            body = res.read()
            return res.status, body
    except urllib.error.HTTPError as e:
        return e.code, e.read()


# The host paints its logo and top bar onto every report page, and
# skips that when the page already carries the header's marker attribute. This
# tag carries the marker, so a page published with it is served bare.
HEADER_OFF_TAG = b'<meta name="host-header" content="hide" data-host-header>'
HEADER_OFF_RE = re.compile(rb'<meta\s+name="host-header"[^>]*>\s*', re.I)
# What the host adds to a served page; dropped so a page saved from its hosted
# URL can be published again without a stale header baked in.
SERVED_HEADER_RE = re.compile(
    rb'<style\b[^>]*\bdata-host-header-style\b[^>]*>.*?</style>\s*'
    rb'|<header\b[^>]*\bdata-host-header\b[^>]*>.*?</header>\s*', re.I | re.S)


def with_header(content, header):
    """Return the page bytes with the host header shown or hidden; None leaves them alone."""
    if header is None:
        return content
    content = HEADER_OFF_RE.sub(b"", SERVED_HEADER_RE.sub(b"", content))
    if header == "show":
        return content
    for tag in (rb"<head\b[^>]*>", rb"<html\b[^>]*>"):
        m = re.search(tag, content, re.I)
        if m:
            return content[:m.end()] + HEADER_OFF_TAG + content[m.end():]
    return HEADER_OFF_TAG + content


def multipart(fields, file_path, header=None):
    boundary = "----htmlhost" + uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    content = with_header(open(file_path, "rb").read(), header)
    parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"index.html\"\r\nContent-Type: text/html\r\n\r\n".encode() + content + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


# Client report details, checked here with the host's own rules so a typo fails before the upload.
# An empty value is refused rather than sent: the host reads an empty field as "clear it", and an
# unset shell variable must not take a report out of its client (and from behind the client password).
REPORT_TYPE_RE = re.compile(r"^[a-z][a-z0-9-]{1,31}$")                   # the host's type rule
CLIENT_SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])$")   # the host's client slug rule
MAX_TITLE = 160                                                          # the host's title limit
DETAILS = (("--client", "clientSlug"), ("--title", "title"), ("--date", "reportDate"), ("--type", "reportType"),
           ("--audience", "audience"))


def client_slug(value):
    slug = value.strip().lower()
    if not CLIENT_SLUG_RE.match(slug):
        raise argparse.ArgumentTypeError(f"{value!r} is not a client slug: 2-80 lowercase letters, "
                                         "digits and hyphens, as in the host's client list (e.g. acme)")
    return slug


def report_title(value):
    title = " ".join(value.split())
    if not 0 < len(title) <= MAX_TITLE:
        raise argparse.ArgumentTypeError(f"a title is 1-{MAX_TITLE} characters; this one has {len(title)}")
    return title


def report_type(value):
    kind = value.strip().lower()
    if not REPORT_TYPE_RE.match(kind):
        raise argparse.ArgumentTypeError(f"{value!r} is not a report type: one short lowercase word, "
                                         "such as weekly, monthly, plan or update")
    return kind


def report_date(value):
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
            return datetime.date.fromisoformat(value.strip()).isoformat()
    except ValueError:
        pass
    raise argparse.ArgumentTypeError(f"{value!r} is not a date in YYYY-MM-DD form")


def report_details(a):
    """The details given on the command line, keyed by the host's field names. Empty when none were given."""
    given = {"--client": a.client, "--title": a.title, "--date": a.date, "--type": a.type, "--audience": a.audience}
    return {field: given[flag] for flag, field in DETAILS if given[flag] is not None}


def details_refused(body):
    """Exit with a plain explanation when the host turned the details down because it predates them."""
    if b"UNEXPECTED_FIELD" in body:
        sys.exit("400 UNEXPECTED_FIELD: this host does not take --client, --title, --date, --type or --audience. "
                 "Publish without them, or update the host.")


def team_refused(body):
    """Exit with a plain explanation when the host refused a --team replace that changes more than the files."""
    if b"TEAM_REPLACE_FILES_ONLY" in body:
        sys.exit("403 TEAM_REPLACE_FILES_ONLY: --team replaces files only. Drop --password, --client, --title, --date, "
                 "--type and --audience, and keep the page's current --kind; the owner or an admin changes those.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["publish", "upload", "replace", "password", "delete", "verify"])
    ap.add_argument("--slug", required=True)
    ap.add_argument("--file")
    ap.add_argument("--password")
    ap.add_argument("--owner-key")
    ap.add_argument("--expect", help="verify: text that must appear in the served page")
    ap.add_argument("--kind", choices=["guide", "report"], help="publish/upload/replace: where the page is published (default report)")
    ap.add_argument("--base", choices=["guides", "reports"], help="verify: path base when there is no receipt")
    ap.add_argument("--header", choices=["show", "hide"],
                    help="publish/upload/replace: show or hide the host's logo and top bar on a report "
                         "(default: the receipt's last choice for this slug, else show)")
    ap.add_argument("--admin", action="store_true",
                    help="publish/replace/password/delete: act as admin on a page someone else published "
                         "(reads HTML_HOST_ADMIN_PASSWORD from the environment)")
    ap.add_argument("--team", action="store_true",
                    help="publish/replace: overwrite the files of a page a teammate published, on purpose "
                         "(sends X-Team-Replace; the old version is not kept)")
    det = ap.add_argument_group("client report details (publish, upload, replace)",
                                "Sent only when given; a replace without them keeps the current values.")
    det.add_argument("--client", type=client_slug, metavar="SLUG",
                     help="a slug from the host's client list (e.g. acme); files the report under that client")
    det.add_argument("--title", type=report_title, metavar="TITLE",
                     help=f"the report's name in the client's archive, at most {MAX_TITLE} characters")
    det.add_argument("--date", type=report_date, metavar="YYYY-MM-DD",
                     help="the report's date; the archive and its previous/next buttons go by it")
    det.add_argument("--type", type=report_type, metavar="TYPE",
                     help="the kind of report, one short word (weekly, monthly, plan, update); "
                          "with --client it lists the report in the client's archive")
    det.add_argument("--audience", choices=["internal", "external"],
                     help="who the report is for; the uploader filters by it")
    a = ap.parse_args()
    details = report_details(a)
    if details and a.action not in ("publish", "upload", "replace"):
        ap.error("--client, --title, --date, --type and --audience go with publish, upload or replace")
    team = {"X-Team-Replace": "1"} if a.team else {}
    # The choice lives in the uploaded HTML, so reuse the last one for this slug
    # or a later publish without the flag would silently bring the header back.
    prior = receipt()
    header = a.header or (prior.get("header") if prior.get("slug") == a.slug else None)
    today = datetime.date.today().isoformat()

    if a.action == "verify":
        base = a.base or ("guides" if "/guides/" in receipt().get("url", "") else "reports")
        status, body = call("GET", f"/{base}/{a.slug}/")
        title = re.search(r"<title>(.*?)</title>", body.decode("utf-8", "ignore"), re.S)
        protected = bool(title and title.group(1).startswith("Protected"))
        print(f"GET /{base}/{a.slug}/ -> {status}; anonymous view: {'gate' if protected else 'open'}")
        if status in (301, 302, 307, 308):
            print("redirected: the package lives under the other base; pass --base or fix the receipt")
        page = body
        if protected and a.password:
            # The unlock cookie is scoped to /reports/<slug>/ and Python's cookie jar drops it, so carry it by hand.
            req = urllib.request.Request(host() + f"/{base}/{a.slug}/unlock", method="POST",
                                         data=json.dumps({"password": a.password}).encode(),
                                         headers={"Content-Type": "application/json", "Origin": host()})
            try:
                with urllib.request.urlopen(req, timeout=60) as res:
                    st, cookies = res.status, res.headers.get_all("Set-Cookie") or []
            except urllib.error.HTTPError as e:
                st, cookies = e.code, []
            print(f"unlock -> {st}")
            cookie = "; ".join(c.split(";", 1)[0] for c in cookies)
            _, page = call("GET", f"/{base}/{a.slug}/", {"Cookie": cookie} if cookie else None)
        if a.expect:
            ok = a.expect.encode() in page
            print(f"expected text {'found' if ok else 'MISSING'}: {a.expect!r}")
            sys.exit(0 if ok else 1)
        return

    auth = {"Authorization": "Bearer " + uploader_password()}
    if details:
        print("details:", ", ".join(f"{k}={v!r}" for k, v in details.items()))

    if a.action in ("publish", "upload"):
        if not a.file:
            sys.exit("--file is required")
        kind = a.kind or "report"
        fields = {"slug": a.slug, "kind": kind, **details}
        if a.password:
            fields["password"] = a.password
        data, ctype = multipart(fields, a.file, header)
        headers = {**auth, "Content-Type": ctype}
        plugin_key = a.owner_key or plugin_owner_key()
        if plugin_key:
            headers["X-Owner-Key"] = plugin_key
        status, body = call("POST", "/upload/api", headers, data)
        print(status, body.decode()[:300])
        if status in (200, 201):
            r = json.loads(body)
            save_receipt({"slug": r["slug"], "kind": r.get("kind", kind), "url": r["url"], "protected": r.get("protected", False),
                          "viewerPassword": a.password or "", "ownerKey": r.get("ownerKey") or plugin_key, "updated": today, "note": "",
                          **({"header": header} if header else {})})
            print(f"receipt saved: {RECEIPT}")
            if not plugin_key and r.get("ownerKey"):
                print("warning: no owner key could be resolved on this machine; the host minted one (in the receipt). "
                      "Save it as HTML_HOST_OWNER_KEY or this page cannot be replaced or deleted later.")
            missing = [flag for flag, field in DETAILS if field not in details and flag != "--audience"]
            if details and missing:
                print(f"note: this new report has no {', '.join(missing)}. A client's archive lists reports that have "
                      "--client and --type, and shows their --title and --date: send all four.")
            sys.exit(0)
        if details:
            details_refused(body)
        if b"SLUG_EXISTS" not in body:
            sys.exit(1)
        if a.action == "upload":
            print("slug exists: use `publish` (auto-replaces) or `replace`")
            sys.exit(1)
        # publish: the slug is taken — replace at the same URL, never mint a -v2 slug.
        key = plugin_key or receipt().get("ownerKey")
        if not key and not a.admin:
            sys.exit("slug exists and no owner key could be resolved; run from the folder holding upload-receipt.json or pass --owner-key")
        rep_fields = {"kind": kind, **details, **({"password": a.password} if a.password else {})}
        data, ctype = multipart(rep_fields, a.file, header)
        rep_headers = {**(admin_headers() if a.admin else {**auth, "X-Owner-Key": key, **team}), "Content-Type": ctype}
        status, body = call("POST", f"/upload/api/reports/{a.slug}/replace", rep_headers, data)
        print("replace:", status, body.decode()[:300])
        if status == 200:
            res = json.loads(body); r = receipt()
            r.update({"slug": a.slug, "versionId": res.get("versionId", ""), "updated": today})
            if not (a.admin or res.get("teamReplace")): r["ownerKey"] = key  # admin and team replaces leave the page with its publisher
            if header: r["header"] = header
            if res.get("url"): r["url"] = res["url"]
            if res.get("kind"): r["kind"] = res["kind"]
            save_receipt(r)
            sys.exit(0)
        if details:
            details_refused(body)
        team_refused(body)
        if b"NOT_OWNER" in body:
            sys.exit("403 NOT_OWNER: someone else published this slug. If you mean to overwrite their page, confirm "
                     "with the user and rerun with --team (files only; the old version is not kept). An admin can "
                     "also use --admin with HTML_HOST_ADMIN_PASSWORD. Otherwise publish under a suffixed slug and say so.")
        sys.exit(1)

    headers = admin_headers() if a.admin else {**auth, "X-Owner-Key": owner_key(a)}
    if a.action == "replace":
        if not a.file:
            sys.exit("--file is required")
        data, ctype = multipart({**({"kind": a.kind} if a.kind else {}), **details}, a.file, header)
        status, body = call("POST", f"/upload/api/reports/{a.slug}/replace", {**headers, **team, "Content-Type": ctype}, data)
        print(status, body.decode()[:300])
        if status == 200:
            res = json.loads(body); r = receipt()
            r.update({"versionId": res.get("versionId", ""), "updated": today})
            if header: r["header"] = header
            if res.get("url"): r["url"] = res["url"]
            if res.get("kind"): r["kind"] = res["kind"]
            save_receipt(r)
        else:
            if details:
                details_refused(body)
            team_refused(body)
        sys.exit(0 if status == 200 else 1)
    if a.action == "password":
        status, body = call("POST", f"/upload/api/reports/{a.slug}/password", {**headers, "Content-Type": "application/json"},
                            json.dumps({"password": a.password or ""}).encode())
        print(status, body.decode()[:300])
        if status == 200:
            r = receipt(); r.update({"viewerPassword": a.password or "", "protected": bool(a.password)}); save_receipt(r)
        sys.exit(0 if status == 200 else 1)
    if a.action == "delete":
        status, body = call("DELETE", f"/upload/api/reports/{a.slug}", headers)
        print(status, body.decode()[:300])
        sys.exit(0 if status == 200 else 1)


if __name__ == "__main__":
    main()
