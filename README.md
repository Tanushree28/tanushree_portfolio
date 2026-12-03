# tanushree_portfolio

Source for Tanushree Nepal's academic site, served by GitHub Pages at
www.tanushree.com.np. It is plain HTML, CSS and JavaScript with no build step:
every page opens straight from disk or from any static file server.

## Pages

| Page | What it holds |
| --- | --- |
| `index.html` | Introduction cards (hello, photo slideshow, About Me), the numbers strip, live site traffic, research rows, the RAG "flip" demo, recent news, teaching |
| `research.html` | All research, grouped by direction, plus other projects |
| `research/*.html` | One page per project: the question, how, findings, a demo, limits, papers and code |
| `demos.html` | Every demo in one list |
| `publications.html` | Papers, talks and theses |
| `teaching.html` | Courses and talks, with places for slides |
| `about.html` | Bio, CV downloads, experience, education, skills, awards |
| `photography.html` | Photo gallery with a full-size viewer |
| `blog.html`, `posts/*.html` | The blog: nine tutorials and project write-ups first published on Data Insight (2021–2022), one page each |
| `projects/` | Earlier case studies |

## Shared header, footer and head

The menu, footer and `<head>` links live once, in `partials/`. After editing
any of them, stamp them onto every page:

```sh
python3 scripts/sync_layout.py
```

Each page marks where the shared parts go (`<!-- site:header -->` …
`<!-- /site:header -->` and the same for `head` and `footer`) and says where it
sits and which menu item is current on `<body>`:

```html
<body id="top" data-root="../" data-nav="research">
```

`data-root` is the path back to the site root (`""` for top-level pages, `"../"`
one folder down). To add a page, copy an existing one from the same folder and
change its content; leave the markers in place.

`sync_layout.py` also adds `?v=N` to every local stylesheet and script. Raise
`VERSION` in the script when you change CSS or JS, then run it, so returning
visitors get the new files instead of cached ones.

## Demos

Every demo replays real saved outputs from the project, so it runs anywhere
without a server or a model. Each one is three files:

```
assets/data/<name>-data.js   the saved outputs (window.<NAME>_DATA = {...})
js/demos/common.js           shared helpers: controls, tooltips, "Show the numbers" tables
js/demos/<name>.js           draws the demo into [data-<name>-demo] on the page
```

| Demo | Data comes from |
| --- | --- |
| `rag` | `~/Desktop/rag_stress_test` (`data/experiments.db`, `result_paper/`) |
| `fairml` | the FairML sweep results (`sweep_results.csv`, `model_comparison.csv`) |
| `cardiac` | four MIT-BIH recordings run through the SmartHealthcare-Agentic pipeline |
| `adrec` | KuaiRec profiles rebuilt with the AdRec-GenAI code |
| `codebert` | typed in by hand from the IEEE EIT 2026 paper's tables (no code or model outputs were available); see the comments at the top of `assets/data/codebert-data.js` |

To rebuild the data files:

```sh
python3 scripts/build_demo_data.py --captured <folder with cardiac_raw.json, adrec_raw.json, adrec_tok.json>
```

The cardiac and AdRec inputs are captured once with the scripts in
`scripts/capture/`, which import each project's own code. The value-discovery
demo is a copy of the AngelicAI project's demo in `research/angelic-ai-demo/`
and is embedded on its project page.

Small thumbnails on the research and demo rows are drawn by `js/thumbs.js` from
a few numbers kept inside that file.

## Home page photos and numbers

The photo card on the home page cross-fades through the list in its
`data-photos` attribute in `index.html` every five seconds (`js/slideshow.js`;
it starts paused for visitors who ask for reduced motion). To change the photos,
put the originals in `assets/images/`, run

```sh
./scripts/optimize-headshots.sh
```

which writes web-sized copies to `assets/images/web/`, and edit the
`data-photos` list. The numbers strip under the introduction is plain HTML in
`index.html` (`<section class="stats">`); update it when a paper is accepted.

## Look

The purple glass look comes from the first version of the site: purple glows
drifting over a faint grid, see-through cards with a glowing purple edge, pill
buttons, and page titles shaded from ink to purple. Every color is a variable at
the top of `css/site.css`, once for light and once for dark. Purple (`--accent`)
also marks evidence that holds in the demos, crimson marks where a model breaks,
and teal is a second series; that trio was checked for color-blind readers.

## Ask AI

The "Ask AI" button on every page opens an assistant that answers questions
about Tanushree from the site's own text (`js/assistant.js`). It is a search, not
a chatbot model: it ranks passages from the pages with BM25, shows the best one
with a link to where it came from, and says so when the site does not cover a
question. Nothing a visitor types leaves the browser. After changing page text,
rebuild its index:

```sh
python3 scripts/build_assistant_index.py
```

That writes `assets/data/assistant-index.js`, including overviews of all papers,
projects, experience, education, teaching, blog posts and contact details, built
from the same pages. Blog text is ranked below the pages about Tanushree, so a
question about her is answered from her own pages and a tutorial only answers
when nothing else does.

## Live site traffic

The home page has a "Live site traffic" card with real visitor counts from
[GoatCounter](https://www.goatcounter.com), which is free and uses no cookies.
The site is connected to the GoatCounter account `tnepal`
(`<meta name="goatcounter" content="tnepal" />` in `partials/head.html`; change
it there and run `python3 scripts/sync_layout.py`). For the card to show, the
setting "Allow adding visitor counts on your website" must be on in
GoatCounter's settings.

Every page of the live site counts visits; previews on your own computer are not
counted. The card shows the site total and the most read research pages, and
stays hidden while nothing has been counted or the counter is off, so it never
shows a zero or a made-up number. Counts can lag by a few hours.

## Blog

`blog.html` lists the posts by year; each post is a page in `posts/` with its
pictures in `assets/blog/<post>/` (`cover.webp`, `cover-thumb.webp` for the list,
`fig-01.webp` onward). The nine posts were copied from Tanushree's posts on
[Data Insight](https://www.datainsightonline.com/blog); every page links back to
its original and says when it was first published there. While copying, the
formatting was tidied (bold lines that acted as headings became headings, code
pasted as text became code, hard line-wraps were joined) and three links were
fixed (the GitHub links now point at the renamed `Data-Scientist-Program`
repository). The words are the originals.

To add a post:

1. Copy a post page in `posts/` and rename it (the name becomes the address).
2. Replace the title, summary, facts, buttons and the text inside
   `<article class="post-body prose">`. Headings with an `id` and an "On this page"
   list are optional; for a short post drop the `<nav class="toc">` and add
   `no-toc` to `<div class="project post">`.
3. Put its pictures in `assets/blog/<post>/`, ideally WebP no wider than 1400px.
4. Add a row for it at the top of `blog.html`, and fix the "Older post" /
   "Newer post" links of its neighbours.
5. Run `python3 scripts/sync_layout.py` and `python3 scripts/build_assistant_index.py`.

## Logo

The TN mark is `assets/logo-tn.svg` (header and footer) and
`assets/favicon.svg` (browser tab). They are the same drawing.

## Adding teaching slides

On `teaching.html` each course and talk has a dashed placeholder:

```html
<div class="slot">…Slides coming soon…</div>
```

Put the PDF in `assets/teaching/` and replace that `div` with a link, or with an
embed:

```html
<a class="btn" href="assets/teaching/c-programming-week1.pdf">Lecture slides (PDF)</a>
<iframe class="embed" src="assets/teaching/c-programming-week1.pdf" title="C programming, week 1 slides"></iframe>
```

## CVs

The CV links point at the three PDFs in `assets/resume/`. Replace a file with a
new version of the same name and every link picks it up.

## Photography

Drop originals (HEIC, JPG or PNG) into `assets/photography/` and run:

```sh
./scripts/build-photography-manifest.sh
```

It writes web-sized copies and thumbnails to `assets/photography/web/` and
rebuilds `manifest.json`, which the gallery reads. Originals are ignored by git;
only the web copies are committed.

## Previewing locally

```sh
python3 -m http.server 8080
```

then open http://localhost:8080. (If another app already holds port 8000 on
127.0.0.1, http://localhost:8000 shows that app instead of the site.) Light and dark colors follow the system
setting; the sun and moon button overrides it and remembers the choice.
