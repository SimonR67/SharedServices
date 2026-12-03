#!/usr/bin/env python3
"""Sync shared partials into every page. No dependencies.

Usage:  python3 tools/build.py

Pages are complete, hand-editable HTML files. Shared blocks live in /partials and are copied
between marker comments in each page:

    <!-- HEADER:START --> ... <!-- HEADER:END -->
    <!-- CTA:START -->    ... <!-- CTA:END -->
    <!-- FOOTER:START --> ... <!-- FOOTER:END -->

Edit partials/header.html (nav, mockup ribbon), partials/cta.html or partials/footer.html once,
run this script, commit. It also marks the current page in the nav and regenerates sitemap.xml.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://www.papaya-services.com"
GROUPS = {
    "services": {"services.html", "bookkeeping.html", "accounting-reporting.html", "admin-support.html", "business-support.html",
                 "for-accountancy-practices.html", "for-businesses.html"},
    "why": {"why-papaya.html", "how-it-works.html", "engagement-models.html", "locations.html", "security.html"},
}
NO_INDEX = {"404.html"}


def partial(name):
    return (ROOT / "partials" / f"{name}.html").read_text(encoding="utf-8").strip("\n")


def mark_current(header, page):
    header = header.replace(f'href="{page}"', f'href="{page}" aria-current="page"')
    for group, files in GROUPS.items():
        if page in files:
            header = header.replace(f'data-group="{group}"', f'data-group="{group}" data-current="true"')
    return header


def sync(path):
    html = path.read_text(encoding="utf-8")
    for key in ("HEADER", "CTA", "FOOTER"):
        pattern = re.compile(rf"(<!-- {key}:START -->).*?(<!-- {key}:END -->)", re.S)
        if not pattern.search(html):
            continue
        block = partial(key.lower())
        if key == "HEADER":
            block = mark_current(block, path.name)
        html = pattern.sub(lambda m: f"{m.group(1)}\n{block}\n{m.group(2)}", html)
    path.write_text(html, encoding="utf-8")


def sitemap(pages):
    urls = []
    for p in pages:
        if p.name in NO_INDEX:
            continue
        loc = f"{SITE}/" if p.name == "index.html" else f"{SITE}/{p.name}"
        urls.append(f"  <url><loc>{loc}</loc></url>")
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(urls) + "\n</urlset>\n"
    (ROOT / "sitemap.xml").write_text(xml, encoding="utf-8")


if __name__ == "__main__":
    pages = sorted(ROOT.glob("*.html"))
    for p in pages:
        sync(p)
    sitemap(pages)
    print(f"Synced {len(pages)} pages and rewrote sitemap.xml")
