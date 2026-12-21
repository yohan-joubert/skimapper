#!/usr/bin/env python3
"""Downloads a resort's official piste map and renders it as readable tiles.

    # 1. A resort page: list the PDF links on it that look like piste maps
    python3 -I tools/fetch_piste_map.py find "<resort page URL>"

    # 2. Download the map (PDF, or an image turned into a PDF with macOS `sips`) into maps/<id>/
    #    (git-ignored, never shipped) and cut it into tiles
    python3 -I tools/fetch_piste_map.py get <id> "<PDF URL>" [--area <name>] [--season 2026-27]
        [--dpi 200] [--grid 4x3] [--out <tiles dir>]

    # 3. Render maps already downloaded (no network), e.g. after the scratchpad was cleared
    python3 -I tools/fetch_piste_map.py tiles maps/<id>/<file>.pdf [--dpi 200] [--grid 4x3] [--out <dir>]

    # 4. Zoom on a region where labels are small: page, then the region as fractions of the page
    python3 -I tools/fetch_piste_map.py zoom maps/<id>/<file>.pdf <page> <x0> <y0> <x1> <y1> [--dpi 600] [--out <dir>]

Tiles overlap by 10% so no label is cut in two. Each tile name says its page, row and column
(p1-r2c3.png) and the region it covers as page fractions, to zoom on it with `zoom`. Read them with the
Read tool. Needs poppler (`brew install poppler`).

The map artwork belongs to the resort: maps/ is git-ignored and excluded from deploys. Never commit or
ship the PDF or its tiles. Downloads are untrusted: this script only checks and renders them (with
poppler), and must be run with `python3 -I`.
"""
import argparse
import html
import pathlib
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
USER_AGENT = "SkiMapper/0.2 (+https://skimapper.vercel.app)"
IMAGES = [(b"\xff\xd8\xff", ".jpg"), (b"\x89PNG", ".png"), (b"RIFF", ".webp")]
MAX_BYTES = 150 * 1024 * 1024
MAP_WORDS = re.compile(r"plan|piste|trail|map|carte|domaine|ski", re.I)
MAP_PAGE = re.compile(r"plan[-_ ]?(des[-_ ]?)?pistes|piste[-_ ]?map|trail[-_ ]?map|plan[-_ ]?du[-_ ]?domaine|plan[-_ ]?interactif|interactive[-_ ]?map|ski[-_ ]?map", re.I)


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as e:
        sys.exit(f"{url}: HTTP {e.code} {e.reason}")
    except urllib.error.URLError as e:
        sys.exit(f"{url}: {e.reason}")
    if len(data) > MAX_BYTES:
        sys.exit(f"{url}: larger than {MAX_BYTES // 1024 // 1024} MB, refused")
    return data


def find(url: str) -> None:
    page = fetch(url).decode("utf-8", "replace")
    links = sorted({urllib.parse.urljoin(url, html.unescape(h)) for h in re.findall(r"""href=["']([^"']+\.pdf[^"']*)["']""", page, re.I)})
    likely = [l for l in links if MAP_WORDS.search(urllib.parse.unquote(l))]
    print(f"{len(links)} PDF links on the page, {len(likely)} look like maps:")
    for l in likely or links:
        print(f"  {l}")
    hrefs = {urllib.parse.urljoin(url, html.unescape(h)) for h in re.findall(r"""href=["']([^"'#]+)["']""", page, re.I)}
    pages = sorted(h for h in hrefs if MAP_PAGE.search(urllib.parse.unquote(h)) and not h.lower().split("?")[0].endswith(".pdf"))
    if pages:
        print(f"{len(pages)} pages that look like map pages (run find on them):")
        for h in pages[:30]:
            print(f"  {h}")
    if not links and not pages:
        print("No PDF link: the map may be behind a viewer (Calameo, Issuu) or a 'download' page; look for"
              " 'plan des pistes', 'piste map', 'trail map' on the resort's and the tourist office's sites.")


def pdf_pages(pdf: pathlib.Path) -> list[tuple[float, float]]:
    info = subprocess.run(["pdfinfo", "-l", "999", str(pdf)], capture_output=True, text=True, check=True).stdout
    sizes = [(float(w), float(h)) for w, h in re.findall(r"Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)", info)]
    if not sizes:
        w, h = re.search(r"Page size:\s+([\d.]+) x ([\d.]+)", info).groups()
        sizes = [(float(w), float(h))] * int(re.search(r"Pages:\s+(\d+)", info).group(1))
    return sizes


def render(pdf: pathlib.Path, page: int, dpi: int, box: tuple[float, float, float, float], out: pathlib.Path, size: tuple[float, float]) -> None:
    """Renders the region `box` (page fractions x0, y0, x1, y1) of `page` at `dpi` into `out` (PNG)."""
    w_px, h_px = size[0] / 72 * dpi, size[1] / 72 * dpi
    x0, y0, x1, y1 = box
    args = ["pdftoppm", "-png", "-singlefile", "-r", str(dpi), "-f", str(page), "-l", str(page),
            "-x", str(int(x0 * w_px)), "-y", str(int(y0 * h_px)), "-W", str(int((x1 - x0) * w_px)), "-H", str(int((y1 - y0) * h_px)),
            str(pdf), str(out.with_suffix(""))]
    # poppler warns about fonts on most piste maps: show its messages only when rendering fails.
    r = subprocess.run(args, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"pdftoppm failed on {pdf} page {page}:\n{r.stderr}")


def tiles(pdf: pathlib.Path, dpi: int, grid: str, out: pathlib.Path) -> None:
    cols, rows = (int(x) for x in grid.lower().split("x"))
    out.mkdir(parents=True, exist_ok=True)
    overlap = 0.1
    for p, size in enumerate(pdf_pages(pdf), start=1):
        print(f"Page {p}: {size[0]:.0f} x {size[1]:.0f} pt, {cols}x{rows} tiles at {dpi} dpi")
        for r in range(rows):
            for c in range(cols):
                x0 = max(0.0, c / cols - overlap / cols)
                x1 = min(1.0, (c + 1) / cols + overlap / cols)
                y0 = max(0.0, r / rows - overlap / rows)
                y1 = min(1.0, (r + 1) / rows + overlap / rows)
                name = out / f"p{p}-r{r + 1}c{c + 1}.png"
                render(pdf, p, dpi, (x0, y0, x1, y1), name, size)
                print(f"  {name}  region {x0:.2f} {y0:.2f} {x1:.2f} {y1:.2f}")


def default_out(pdf: pathlib.Path) -> pathlib.Path:
    return pathlib.Path(tempfile.gettempdir()) / "skimapper-maps" / pdf.parent.name / pdf.stem


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("find")
    f.add_argument("url")
    g = sub.add_parser("get")
    g.add_argument("id")
    g.add_argument("url")
    g.add_argument("--area")
    g.add_argument("--season", default="2026-27")
    for p in (g, sub.add_parser("tiles"), sub.add_parser("zoom")):
        p.add_argument("--dpi", type=int, default=None)
        p.add_argument("--out")
        if p.prog.endswith("zoom"):
            p.add_argument("pdf")
            p.add_argument("page", type=int)
            p.add_argument("box", type=float, nargs=4)
        else:
            p.add_argument("--grid", default="4x3")
            if p.prog.endswith("tiles"):
                p.add_argument("pdf")
    a = ap.parse_args()

    if a.cmd == "find":
        find(a.url)
        return
    if a.cmd == "get":
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", a.id):
            sys.exit("The resort id is lowercase ASCII words with hyphens, e.g. les-arcs")
        data = fetch(a.url)
        image = next((ext for magic, ext in IMAGES if data.startswith(magic)), None)
        if not data.startswith(b"%PDF") and not image:
            sys.exit(f"{a.url} is neither a PDF nor an image ({data[:60]!r}…): it may be a viewer page; use `find` on it")
        area = f"-{re.sub(r'[^a-z0-9]+', '-', a.area.lower()).strip('-')}" if a.area else ""
        pdf = ROOT / "maps" / a.id / f"piste-map-{a.season}{area}.pdf"
        pdf.parent.mkdir(parents=True, exist_ok=True)
        if image:
            # Some resorts only publish an image: keep it, and make a PDF of it so tiles and zoom work alike.
            original = pdf.with_suffix(image)
            original.write_bytes(data)
            subprocess.run(["sips", "-s", "format", "pdf", str(original), "--out", str(pdf)], capture_output=True, check=True)
        else:
            pdf.write_bytes(data)
        print(f"Saved {pdf.relative_to(ROOT)} ({len(data) / 1e6:.1f} MB) from {a.url}")
        tiles(pdf, a.dpi or 200, a.grid, pathlib.Path(a.out) if a.out else default_out(pdf))
    elif a.cmd == "tiles":
        pdf = pathlib.Path(a.pdf)
        tiles(pdf, a.dpi or 200, a.grid, pathlib.Path(a.out) if a.out else default_out(pdf))
    else:
        pdf = pathlib.Path(a.pdf)
        sizes = pdf_pages(pdf)
        x0, y0, x1, y1 = a.box
        if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1) or not 1 <= a.page <= len(sizes):
            sys.exit("zoom: page must exist and the region must be fractions 0 ≤ x0 < x1 ≤ 1, 0 ≤ y0 < y1 ≤ 1")
        out = pathlib.Path(a.out) if a.out else default_out(pdf)
        out.mkdir(parents=True, exist_ok=True)
        name = out / f"p{a.page}-zoom-{x0:.2f}-{y0:.2f}-{x1:.2f}-{y1:.2f}.png"
        render(pdf, a.page, a.dpi or 600, (x0, y0, x1, y1), name, sizes[a.page - 1])
        print(name)


if __name__ == "__main__":
    main()
