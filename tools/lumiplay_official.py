#!/usr/bin/env python3
"""Builds official.json from a Lumiplay interactive map (Paradiski: 49e0e3f9-d0a6-40c1-858e-6afeca4e7b75).

    python3 -I tools/lumiplay_official.py <map id> <resort id> [--static <saved staticPoiData.json>]
        [--source "<text>"] [--geo <out.geojson>]

Without --static it downloads
https://public.lumiplay.link/interactive-map/v1/map/<map id>/staticPoiData?lang=fr (lang is required) and saves
it as maps/<resort id>/lumiplay/staticPoiData-<date>.json (git-ignored). Downloaded data is untrusted: run
this script with `python3 -I`.

Slopes: items with data.type TRAIL, trailType DOWNHILL_SKIING and trailLevel GREEN/BLUE/RED/BLACK. Lifts:
data.type LIFT with their liftType. Sectors come from resorts[].sectors[].itemIds (strings, while item ids
are numbers). The feed tells same-name items apart with trailing dots ("ARPETTE.", "MONTALBERT.."): they are
dropped. When the ski data (public/resorts/<resort id>/skidata.json) has the same name (by key, also with
"St" read as "Saint", or of the name without a trailing number), its spelling is used without a lift-type
prefix (and without an article the feed doesn't have), otherwise the name is title-cased.

--geo writes every slope and lift path projected to longitude/latitude through the map's own
triangulation (image x/y -> lng/lat), with the image points, for checking the ski data against the map's
drawing. Insets (Champagny on the Paradiski map) are outside the triangulation: their projection is wrong.

Check the result against the official piste map: the map wins.
"""
import argparse
import datetime
import json
import pathlib
import re
import sys
import urllib.request
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from names import key, osm_spellings, title_case  # noqa: E402

UA = "SkiMapper/0.2 (+https://skimapper.vercel.app)"
LEVELS = {"GREEN", "BLUE", "RED", "BLACK"}
LIFT_TYPES = {
    "DETACHABLE_CHAIRLIFT": "CHAIR_LIFT", "DETACHABLE_BUBBLE_CHAIRLIFT": "CHAIR_LIFT", "CHAIRLIFT": "CHAIR_LIFT",
    "GONDOLA": "GONDOLA", "CABRIOLET_GONDOLA": "GONDOLA", "FUNITEL": "GONDOLA", "TRAM": "CABLE_CAR",
    "FUNICULAR": "FUNICULAR", "SURFACE_LIFT": "DRAG_LIFT", "ROPE_TOW": "DRAG_LIFT", "MAGIC_CARPET": "MAGIC_CARPET",
}
# Sectors that only group links or activities: an item also listed in a real sector takes that one.
SECONDARY = re.compile(r"LIAISONS|ESPACES LUDIQUES|SCENARII|ITINERAIRES|JARDINS|FOND ET PIETONS|RETOUR SKI|TEST")


def download(map_id: str, resort: str) -> pathlib.Path:
    url = f"https://public.lumiplay.link/interactive-map/v1/map/{map_id}/staticPoiData?lang=fr"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    out = ROOT / "maps" / resort / "lumiplay" / f"staticPoiData-{datetime.date.today()}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(req, timeout=60) as r:
        out.write_bytes(r.read())
    print(f"saved {out}")
    return out


def clean(name: str) -> str:
    return re.sub(r"\s+", " ", name).strip().rstrip(". ").strip()


TYPE_PREFIX = re.compile(r"^(?:TSD|TSF|TKE|TKD|TK|TS|TCD|TC|TPH)\d*\s*-?\s+", re.I)
ROMAN = re.compile(r"\b(ii|iii|iv|vi)\b", re.I)


def official_name(name: str, spellings: dict) -> str:
    """The ski data's spelling of [name] when it has the same key (also with "St" = "Saint"), without a
    lift-type prefix ("TKE - Gentil"); else the name title-cased."""
    def spelled(k, feed):
        s = TYPE_PREFIX.sub("", spellings[k])
        article = re.match(r"(?:les|la|le)\s+|l'\s*", s, re.I)
        if article and not re.match(r"(?:les|la|le)\s|l'", feed, re.I):  # the feed has no article: "TOME", not "La Tome"
            s = s[article.end():]
            s = s[:1].upper() + s[1:]
        return s

    for k in (key(name), key(re.sub(r"\bST\b", "SAINT", name, flags=re.I))):
        if k in spellings:
            return spelled(k, name)
    numbered = re.fullmatch(r"(.+?) (\d+)", name)
    if numbered and key(numbered.group(1)) in spellings:  # "BELVEDERE 3" -> "Belvédère 3"
        return f"{spelled(key(numbered.group(1)), name)} {numbered.group(2)}"
    out = ROMAN.sub(lambda m: m.group(1).upper(), title_case(name))
    return re.sub(r"(?<=\S) À ", " à ", out)


def sectors(data: dict) -> dict:
    out = {}
    for resort in data.get("resorts", []):
        for s in resort["sectors"]:
            for i in s["itemIds"]:
                cur = out.get(int(i))
                if cur is None or (SECONDARY.search(cur) and not SECONDARY.search(s["name"])):
                    out[int(i)] = s["name"]
    return {i: title_case(n.rstrip(". ")) for i, n in out.items()}


class Projection:
    """Image x/y -> (lng, lat) through the map's triangulation (barycentric, nearest triangle outside)."""

    def __init__(self, tri: dict):
        self.p = tri["points"]
        self.t = tri["triangles"]

    def __call__(self, x: float, y: float):
        best = None
        for a, b, c in self.t:
            pa, pb, pc = self.p[a], self.p[b], self.p[c]
            d = (pb["y"] - pc["y"]) * (pa["x"] - pc["x"]) + (pc["x"] - pb["x"]) * (pa["y"] - pc["y"])
            if abs(d) < 1e-15:
                continue
            l1 = ((pb["y"] - pc["y"]) * (x - pc["x"]) + (pc["x"] - pb["x"]) * (y - pc["y"])) / d
            l2 = ((pc["y"] - pa["y"]) * (x - pc["x"]) + (pa["x"] - pc["x"]) * (y - pc["y"])) / d
            l3 = 1 - l1 - l2
            outside = -min(l1, l2, l3, 0)
            if best is None or outside < best[0]:
                best = (outside, l1, l2, l3, pa, pb, pc)
                if outside == 0:
                    break
        _, l1, l2, l3, pa, pb, pc = best
        return (round(l1 * pa["lng"] + l2 * pb["lng"] + l3 * pc["lng"], 6),
                round(l1 * pa["lat"] + l2 * pb["lat"] + l3 * pc["lat"], 6))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("map_id")
    p.add_argument("resort")
    p.add_argument("--static", help="a saved staticPoiData.json (else downloaded)")
    p.add_argument("--source", help="source text for official.json")
    p.add_argument("--geo", help="write the projected slope and lift paths as GeoJSON")
    a = p.parse_args()

    path = pathlib.Path(a.static) if a.static else download(a.map_id, a.resort)
    data = json.loads(path.read_text())
    spell = osm_spellings(json.loads((ROOT / "public" / "resorts" / a.resort / "skidata.json").read_text()))
    sector_of = sectors(data)
    slopes, lifts, features = [], [], []
    proj = Projection(data["triangulation"]) if a.geo and data.get("triangulation") else None
    for item in data["items"]:
        d = item["data"]
        name = clean(d.get("name") or "")
        if not name:
            continue
        kind = None
        if d["type"] == "TRAIL" and d.get("trailType") == "DOWNHILL_SKIING" and d.get("trailLevel") in LEVELS:
            kind = "SLOPE"
            entry = {"name": official_name(name, spell["SLOPE"]), "colour": d["trailLevel"]}
        elif d["type"] == "LIFT":
            kind = "LIFT"
            entry = {"name": official_name(name, spell["LIFT"]), "type": LIFT_TYPES.get(d.get("liftType"), d.get("liftType"))}
        else:
            continue
        entry["sector"] = sector_of.get(d["id"], "")
        (slopes if kind == "SLOPE" else lifts).append(entry)
        if proj:
            for path_ in d.get("paths", []):
                coords = [proj(pt["x"], pt["y"]) for pt in path_["points"]]
                image = [[pt["x"], pt["y"]] for pt in path_["points"]]
                features.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": coords},
                                 "properties": {"id": d["id"], "kind": kind, **entry, "image": image}})
    count = Counter(s["colour"] for s in slopes)
    out = {
        "source": a.source or f"Lumiplay interactive map {a.map_id} (staticPoiData, {path.stem.split('-', 1)[-1]})",
        "officialCounts": {"green": count["GREEN"], "blue": count["BLUE"], "red": count["RED"], "black": count["BLACK"], "lifts": len(lifts)},
        "slopes": slopes,
        "lifts": lifts,
    }
    out_path = ROOT / "src" / "resorts" / a.resort / "official.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(f"{out_path}: {len(slopes)} slopes {dict(count)}, {len(lifts)} lifts")
    if a.geo:
        pathlib.Path(a.geo).write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False))
        print(f"{a.geo}: {len(features)} paths")


if __name__ == "__main__":
    main()
