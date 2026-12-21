#!/usr/bin/env python3
"""Builds official.json from a Lumiplan bulletin (v3) page, like Chamonix's
https://bulletinv3.lumiplan.pro/bulletin.php?station=chamonix (linked from montblancnaturalresort.com/fr/info-live).

    python3 -I tools/lumiplan_bulletin_official.py <station> <resort id> [--html <saved page>] [--source "<text>"]
        [--skip-sectors "AIGUILLE DU MIDI,SITE DU MONTENVERS"]

Without --html it downloads the page and saves it as maps/<resort id>/lumiplan/bulletin-<date>.html
(git-ignored). Downloaded data is untrusted: run this with `python3 -I`.

Each sector is an <h2 class="bloc_title_text">; each entry a <div class="POI_info"> with a type picture
(image/type/<TYPE>.svg), a name (<span class="nom">) and a state picture (image/etats/lp_runway_trail_<state>.svg).
Slopes: DOWNHILL_SKIING_GREEN|BLUE|RED|BLACK. Lifts: GONDOLA, TRAM, CHAIRLIFT, DETACHABLE_CHAIRLIFT,
SURFACE_LIFT, ROPE_TOW, MAGIC_CARPET, FUNICULAR. Everything else (snowparks, fun zones, snowshoe trails,
restaurants, ticket offices) is left out. Names lose the feed's lift prefix (TC, TSD, TK…) and are spelled
like the ski data when its key matches, otherwise title-cased. Check the result against the official map:
the map wins.
"""
import argparse
import collections
import datetime
import html
import json
import pathlib
import re
import sys
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import key, osm_spellings, title_case  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
USER_AGENT = "SkiMapper/0.2 (+https://skimapper.vercel.app)"
LIFTS = {
    "GONDOLA": "GONDOLA",
    "TRAM": "CABLE_CAR",
    "CHAIRLIFT": "CHAIR_LIFT",
    "DETACHABLE_CHAIRLIFT": "CHAIR_LIFT",
    "SURFACE_LIFT": "DRAG_LIFT",
    "ROPE_TOW": "DRAG_LIFT",
    "MAGIC_CARPET": "MAGIC_CARPET",
    "FUNICULAR": "FUNICULAR",
}
PREFIX = re.compile(r"^(TC|TSD|TS|TK|TPH|TCD|TSF|FIL NEIGE|TAPIS|FUNI|FUNICULAIRE|T[ée]l[ée]cabine( de)?|T[ée]l[ée]si[eè]ge( de)?|T[ée]l[ée]ski( de)?)\s+", re.I)

POI = re.compile(
    r'<div class="POI_info">.*?src="image/type/([A-Z_]+)\.svg".*?<span class="nom">([^<]*)</span>'
    r'.*?src="image/etats/lp_runway_trail_([a-z_]+)\.svg"',
    re.S,
)


def entries(page: str):
    """(sector, type, name, state) for every entry of the bulletin."""
    for part in re.split(r'<h2 class="bloc_title_text">', page)[1:]:
        sector = html.unescape(part[: part.index("<")]).strip()
        for t, name, state in POI.findall(part):
            yield sector, t, html.unescape(name).strip(), state


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("station")
    ap.add_argument("resort")
    ap.add_argument("--html")
    ap.add_argument("--source", default="")
    ap.add_argument("--skip-sectors", default="")
    a = ap.parse_args()

    if a.html:
        page = pathlib.Path(a.html).read_text(encoding="utf-8", errors="replace")
    else:
        url = f"https://bulletinv3.lumiplan.pro/bulletin.php?station={a.station}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read(20_000_000)
        page = raw.decode("utf-8", "replace")
        saved = ROOT / "maps" / a.resort / "lumiplan" / f"bulletin-{datetime.date.today()}.html"
        saved.parent.mkdir(parents=True, exist_ok=True)
        saved.write_bytes(raw)
        print(f"saved {saved.relative_to(ROOT)}")

    skip = {s.strip().upper() for s in a.skip_sectors.split(",") if s.strip()}
    data = json.loads((ROOT / "public/resorts" / a.resort / "skidata.json").read_text())
    spell = osm_spellings(data)
    slopes, lifts, seen = [], [], set()
    for sector, t, raw_name, _ in entries(page):
        if sector.upper() in skip:
            continue
        sector_name = title_case(sector)
        if t.startswith("DOWNHILL_SKIING_"):
            colour = t.removeprefix("DOWNHILL_SKIING_")
            name = spell["SLOPE"].get(key(raw_name), title_case(raw_name))
            if ("S", key(name), colour, sector) in seen:
                continue
            seen.add(("S", key(name), colour, sector))
            slopes.append({"name": name, "colour": colour, "sector": sector_name})
        elif t in LIFTS:
            bare = PREFIX.sub("", raw_name)
            name = spell["LIFT"].get(key(bare), title_case(bare))
            # The data's spelling may carry a type prefix ("TSD Tête de Balme"): the list keeps the plain name,
            # and the overrides rename the data.
            name = PREFIX.sub("", name)
            if ("L", key(name), sector) in seen:
                continue
            seen.add(("L", key(name), sector))
            lifts.append({"name": name, "type": LIFTS[t], "sector": sector_name})

    counts = collections.Counter(s["colour"] for s in slopes)
    out = {
        "source": a.source,
        "officialCounts": {"green": counts["GREEN"], "blue": counts["BLUE"], "red": counts["RED"], "black": counts["BLACK"], "lifts": len(lifts)},
        "slopes": slopes,
        "lifts": lifts,
    }
    path = ROOT / "src/resorts" / a.resort / "official.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(f"{path.relative_to(ROOT)}: {len(slopes)} slopes {dict(counts)}, {len(lifts)} lifts")


if __name__ == "__main__":
    main()
