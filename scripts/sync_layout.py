#!/usr/bin/env python3
"""Stamp the shared head, header and footer onto every page.

Edit partials/head.html, partials/header.html or partials/footer.html, then run:

    python3 scripts/sync_layout.py

Each page marks where the shared parts go:

    <!-- site:head -->   ... <!-- /site:head -->      inside <head>
    <!-- site:header --> ... <!-- /site:header -->    first thing in <body>
    <!-- site:footer --> ... <!-- /site:footer -->    last thing before the scripts

and says where it sits and which menu item to underline, on <body>:

    <body data-root="../" data-nav="research">

Everything between the markers is replaced; everything else is left alone.
"""
from __future__ import annotations

import datetime as dt
import re
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
PARTS = ("head", "header", "footer")
SKIP_DIRS = {"partials", "node_modules", ".git", "scripts"}
VERSION = "9"  # bump to make browsers fetch fresh css/js


def render(part: str, root: str, nav: str) -> str:
    text = (SITE / "partials" / f"{part}.html").read_text(encoding="utf-8")
    today = dt.date.today()
    text = text.replace("{{root}}", root).replace("{{version}}", VERSION)
    text = text.replace("{{year}}", str(today.year)).replace("{{updated}}", today.strftime("%B %Y"))
    return re.sub(r"\{\{current:(\w+)\}\}",
                  lambda m: ' aria-current="page"' if m.group(1) == nav else "", text)


def pages():
    for path in sorted(SITE.rglob("*.html")):
        rel = path.relative_to(SITE)
        if rel.parts[0] in SKIP_DIRS or "demo" in rel.parts[:-1]:
            continue
        yield path


def main() -> None:
    changed = 0
    for path in pages():
        html = path.read_text(encoding="utf-8")
        body = re.search(r"<body([^>]*)>", html)
        if not body or "<!-- site:header -->" not in html:
            continue
        attrs = body.group(1)
        root = (re.search(r'data-root="([^"]*)"', attrs) or [None, ""])[1]
        nav = (re.search(r'data-nav="([^"]*)"', attrs) or [None, ""])[1]
        new = html
        for part in PARTS:
            pattern = re.compile(rf"(<!-- site:{part} -->)(.*?)(<!-- /site:{part} -->)", re.S)
            new = pattern.sub(lambda m: f"{m.group(1)}\n{render(part, root, nav)}  {m.group(3)}", new)
        # Version the page's own scripts too (demos, data, thumbnails), so a new
        # release never pairs fresh CSS with a cached old script.
        new = re.sub(r'<script src="(?!https?:)([^"?]+\.js)(?:\?v=[^"]*)?"',
                     lambda m: f'<script src="{m.group(1)}?v={VERSION}"', new)
        if new != html:
            path.write_text(new, encoding="utf-8")
            changed += 1
            print("updated", path.relative_to(SITE))
    print(f"{changed} page(s) updated")


if __name__ == "__main__":
    main()
