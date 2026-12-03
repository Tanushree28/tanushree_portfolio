#!/usr/bin/env python3
"""Build the "Ask AI" assistant's index from the site's own pages.

The assistant answers only from what the site says. This script reads every page,
splits the main content into short passages (a paragraph, a list item, a CV entry, a
paper), remembers which page and section each came from, and adds a few overview
passages (all papers, all projects, experience, education, teaching, contact) built
from the same pages. Run it after changing page text:

    python3 scripts/build_assistant_index.py

It writes assets/data/assistant-index.js, which js/assistant.js loads the first time
someone opens the assistant.
"""
from __future__ import annotations

import datetime as dt
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
OUT = SITE / "assets" / "data" / "assistant-index.js"

# Pages in order of preference: when two pages say the same thing, the first one wins.
PAGES = (
    sorted(p for p in (SITE / "research").glob("*.html"))
    + [SITE / n for n in ("research.html", "publications.html", "teaching.html", "about.html",
                          "demos.html", "index.html", "photography.html", "blog.html")]
    + sorted((SITE / "projects").glob("*.html"))
    + sorted((SITE / "posts").glob("*.html"))
)

SKIP_TAGS = {"script", "style", "svg", "button", "nav", "select", "noscript", "template", "iframe", "form", "pre"}
SKIP_CLASSES = {"site-header", "site-footer", "toc", "crumbs", "pager", "skip", "demo", "legend",
                "visually-hidden", "slideshow-toggle", "flip", "traffic"}
CONTAINERS = {"entry", "pub", "row", "course"}
FIELDS = {"status", "where", "entry-when", "course-meta", "pub-side", "venue", "authors", "row-meta", "row-date"}
UNITS = {"p", "li", "dd", "dt", "figcaption", "blockquote", "tr"}
BLOCKS = UNITS | {"div", "h1", "h2", "h3", "h4", "section", "ul", "ol", "td", "th", "span"}
VOID = {"br", "img", "hr", "input", "meta", "link", "source", "wbr", "col", "area", "base", "embed", "param", "track"}


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


class PageParser(HTMLParser):
    def __init__(self, rel: str):
        super().__init__(convert_charrefs=True)
        self.rel = rel
        self.title = ""
        self.in_title = False
        self.in_main = 0
        self.stack: list[tuple[str, set, str | None, bool]] = []  # tag, classes, id, skipping
        self.skip = 0
        self.h2 = ""
        self.h2_id = ""
        self.h3 = ""
        self.heading_buf: list[str] | None = None
        self.heading_tag = ""
        self.unit: dict | None = None  # the passage being collected
        self.unit_depth = 0
        self.last_dt = ""
        self.passages: list[dict] = []

    # where a link to this passage should point
    def anchor(self) -> str:
        for tag, classes, ident, _ in reversed(self.stack):
            if ident and tag not in ("main", "body", "html") and ident not in ("main", "top"):
                return ident
        return self.h2_id

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = set((a.get("class") or "").split())
        ident = a.get("id")
        if tag == "title":
            self.in_title = True
        if tag == "main":
            self.in_main += 1
        skipping = tag in SKIP_TAGS or bool(classes & SKIP_CLASSES)
        if tag not in VOID:
            self.stack.append((tag, classes, ident, skipping))
        if skipping and tag not in VOID:
            self.skip += 1
        if not self.in_main or self.skip:
            return
        if tag in BLOCKS and self.unit is not None:
            self.unit["buf"].append(" ")
        if tag == "br" and self.unit is not None:
            self.unit["buf"].append(" ")
        if tag in ("h1", "h2", "h3") and (self.unit is None or tag != "h3"):
            self.heading_buf, self.heading_tag = [], tag
            if tag == "h2":
                self.h2_id = ident or self.anchor()
            return
        if tag == "h3" and self.unit is not None and self.unit.get("container"):
            self.unit["head_buf"] = []
        if tag in ("li", "div") and classes & CONTAINERS and self.unit is None:
            self.unit = {"buf": [], "container": (classes & CONTAINERS).pop(), "fields": {}, "anchor": ident or self.anchor(),
                         "link": None}
            self.unit_depth = len(self.stack)
            return
        if self.unit is not None and self.unit.get("container"):
            for name in classes & FIELDS:
                self.unit.setdefault("open", []).append((name, len(self.stack)))
                self.unit["fields"].setdefault(name, [])
        if tag == "a" and self.unit is not None and not self.unit.get("link"):
            href = a.get("href") or ""
            if href.endswith(".html") or ".html#" in href:
                self.unit["link"] = href
        if tag in UNITS and self.unit is None:
            # a lead paragraph: a project's summary, a page's lede, the home About Me text
            lead = bool(classes & {"hook", "intro-text"}) or any("intro-about" in c for _, c, _, _ in self.stack) \
                or (self.rel == "about.html" and "lede" in classes)
            self.unit = {"buf": [], "container": None, "anchor": self.anchor(), "link": None, "tag": tag, "lead": lead}
            self.unit_depth = len(self.stack)

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag in VOID:
            return
        # pop to the matching tag (tolerates sloppy nesting)
        while self.stack:
            t, classes, ident, skipping = self.stack.pop()
            depth_after = len(self.stack)
            if skipping:
                self.skip -= 1
            if self.unit is not None and self.unit.get("open"):
                self.unit["open"] = [f for f in self.unit["open"] if f[1] <= depth_after]
            if self.unit is not None and "head_buf" in self.unit and t == "h3":
                self.unit["head"] = clean("".join(self.unit.pop("head_buf")))
            if self.heading_buf is not None and t == self.heading_tag:
                text = clean("".join(self.heading_buf))
                if t == "h1":
                    pass
                elif t == "h2":
                    self.h2, self.h3 = text, ""
                elif t == "h3":
                    self.h3 = text
                self.heading_buf = None
            if self.unit is not None and depth_after < self.unit_depth:
                self.finish_unit()
            if t == "main":
                self.in_main -= 1
            if t == tag:
                break

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        if not self.in_main or self.skip:
            return
        if self.heading_buf is not None:
            self.heading_buf.append(data)
            return
        if self.unit is not None:
            self.unit["buf"].append(data)
            if "head_buf" in self.unit:
                self.unit["head_buf"].append(data)
            for name, _ in self.unit.get("open") or ():
                self.unit["fields"][name].append(data)

    def finish_unit(self):
        u, self.unit = self.unit, None
        text = clean("".join(u["buf"]))
        if u.get("tag") == "dt":          # a term is kept as the label of the next definition
            self.last_dt = text
            return
        if u.get("tag") == "dd" and self.last_dt:
            text = f"{self.last_dt}: {text}"
            self.last_dt = ""
        if len(text) < 25:
            return
        section = self.h2
        if self.h3 and not u["container"]:
            section = f"{section} › {self.h3}" if section else self.h3
        self.passages.append({
            "kind": u["container"] or "text",
            "head": u.get("head", ""),
            "fields": {k: clean(" ".join(v)) for k, v in (u.get("fields") or {}).items()},
            "text": text,
            "section": section,
            "anchor": u["anchor"] or "",
            "link": u["link"],
            "lead": u.get("lead", False),
        })


def resolve(page_rel: str, href: str | None) -> str | None:
    if not href or href.startswith(("http:", "https:", "mailto:", "#")):
        return None
    base = Path(page_rel).parent
    parts = []
    for part in (base / href).as_posix().split("/"):
        if part == "..":
            if parts:
                parts.pop()
        elif part and part != ".":
            parts.append(part)
    return "/".join(parts)


def page_title(raw: str) -> str:
    t = re.split(r"\s+[·•|]\s+|\s+—\s+Tanushree", clean(raw))[0]
    return "Home" if t == "Tanushree Nepal" else t


def main() -> None:
    passages: list[dict] = []
    seen: set[str] = set()
    parsed: dict[str, list[dict]] = {}
    titles: dict[str, str] = {}
    for path in PAGES:
        if not path.exists():
            continue
        rel = path.relative_to(SITE).as_posix()
        p = PageParser(rel)
        p.feed(path.read_text(encoding="utf-8"))
        titles[rel] = page_title(p.title)
        parsed[rel] = p.passages
        for item in p.passages:
            key = re.sub(r"\W+", " ", item["text"].lower())
            if key in seen:
                continue
            seen.add(key)
            url = rel + (f"#{item['anchor']}" if item["anchor"] else "")
            passages.append({
                "u": url,
                "t": titles[rel],
                "s": item["section"] or item["head"],
                "h": item["head"],
                "x": item["text"],
                "l": resolve(rel, item["link"]),
            })
            if item.get("lead"):
                passages[-1]["m"] = 1
            if rel.startswith("posts/") or rel == "blog.html":
                passages[-1]["b"] = 1      # blog text: ranked below pages about Tanushree herself

    def overview(url, title, section, text, keywords):
        passages.insert(0, {"u": url, "t": title, "s": section, "h": section, "x": text, "l": None, "k": keywords})

    # overviews built from the same pages, so they never drift from them
    pubs = [x for x in parsed.get("publications.html", []) if x["kind"] == "pub"]
    if pubs:
        lines = []
        for x in pubs:
            status = x["fields"].get("status", "")
            venue = x["fields"].get("pub-side", "").replace(status, "", 1).strip()
            side = ", ".join(v for v in (status, venue) if v)
            lines.append(f"{x['head']} ({side})" if side else x["head"])
        overview("publications.html", titles["publications.html"], "All papers and talks",
                 "Papers and talks: " + "; ".join(lines) + ".",
                 "papers publications published accepted review list all talks posters theses")
    rows = [x for x in parsed.get("research.html", []) if x["kind"] == "row"]
    if rows:
        lines = [f"{x['head']} ({x['fields'].get('status', '')})".replace(" ()", "") for x in rows]
        overview("research.html", titles["research.html"], "All research projects",
                 "Research projects: " + "; ".join(lines) + ".",
                 "research projects working on work topics areas interests all list current")
    posts = [x for x in parsed.get("blog.html", []) if x["kind"] == "row"]
    if posts:
        lines = [f"{x['head']} ({x['fields'].get('row-date', '')})".replace(" ()", "") for x in posts]
        overview("blog.html", titles["blog.html"], "All blog posts",
                 "Blog posts, first published on Data Insight: " + "; ".join(lines) + ".",
                 "blog posts articles wrote written writing tutorials write-ups data insight")
    about = parsed.get("about.html", [])
    exp = [x for x in about if x["kind"] == "entry" and x["section"] == "Experience"]
    edu = [x for x in about if x["kind"] == "entry" and x["section"] == "Education"]
    if exp:
        overview("about.html#exp-title", titles["about.html"], "Experience, all roles",
                 "Experience: " + "; ".join(f"{x['head']}, {x['fields'].get('where', '')} ({x['fields'].get('entry-when', '')})" for x in exp) + ".",
                 "experience jobs roles work worked career positions employment history")
    if edu:
        overview("about.html#edu-title", titles["about.html"], "Education, all degrees",
                 "Education: " + "; ".join(f"{x['head']}, {x['fields'].get('where', '')} ({x['fields'].get('entry-when', '')})" for x in edu) + ".",
                 "education degrees degree school university college studied masters bachelors gpa")
    courses = [x for x in parsed.get("teaching.html", []) if x["kind"] == "course"]
    if courses:
        overview("teaching.html", titles["teaching.html"], "All courses and talks",
                 "Teaching and talks: " + "; ".join(f"{x['head']} ({x['fields'].get('course-meta', '')})" for x in courses) + ".",
                 "teaching taught teach courses classes students talks lectures slides")

    footer = (SITE / "partials" / "footer.html").read_text(encoding="utf-8")
    email = re.search(r"mailto:([^\"]+)", footer)
    address = re.search(r"<address>(.*?)</address>", footer, re.S)
    if email:
        addr = clean(re.sub(r"<[^>]+>", ", ", address.group(1))).replace(" ,", ",").strip(", ") if address else ""
        addr = re.sub(r"(,\s*)+", ", ", addr)
        overview("about.html", "Contact", "Contact",
                 f"Email Tanushree at {email.group(1)}. {addr}. She is also on Google Scholar, GitHub and LinkedIn, "
                 "linked at the bottom of every page, and her CVs are on the About page.",
                 "contact email reach hire message get in touch address linkedin github scholar connect talk")

    data = {"built": dt.date.today().isoformat(), "passages": passages}
    OUT.write_text(
        "// Built by scripts/build_assistant_index.py from the site's own pages. Do not edit by hand.\n"
        "window.ASSISTANT_INDEX = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8")
    print(f"{len(passages)} passages from {len(parsed)} pages -> {OUT.relative_to(SITE)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
