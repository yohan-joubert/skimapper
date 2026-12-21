#!/usr/bin/env python3
"""Builds official.json from a Digisnow interactive map widget (Serre Chevalier: serre-chevalier.digisnow.app,
widget map 3).

    python3 -I tools/digisnow_official.py <digisnow app> <widget map id> <page URL> <resort id> [--source "<text>"]
        [--config <saved widget config.json>] [--colours <colours.json>]

The widget config (https://<app>.digisnow.app/v1/widget/config/widgetMap/<id>/<page URL, encoded>) places
every slope and lift of the season's map on the map image (img.versions.original.path: download it with
tools/fetch_piste_map.py get) by an id made from its name: "telesiege-debrayable-bachas", "luc-alphand".
Without --config it downloads the config and saves it as maps/<resort id>/digisnow/widget-config-<date>.json
(git-ignored). Downloaded data is untrusted: run this with `python3 -I`.

- Lifts: ids starting with a lift type (telecabine, telesiege[-debrayable], teleski, telepherique, tapis).
- Slopes: the other ids, except snowparks, stadiums, cross courses and picnic areas.
- Names: the ski data's spelling when its key matches the id, otherwise the id title-cased.
- --colours: what was read on the map, per id: "RED", or {"colour", "name", "osmName"} (the map's name
  and colour, and the ski data's name when it differs).
- Colours: --colours first, then the ski data's colour for that
  name. Slopes with neither are printed: read them on the map, add them to --colours and run again.
  The widget has no colours: check every colour on the map anyway, it wins.
"""
import argparse
import collections
import datetime
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import key, osm_spellings, skidata_ways, title_case  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
USER_AGENT = "SkiMapper/0.2 (+https://skimapper.vercel.app)"
LIFT_TYPES = [
    ("telesiege-debrayable-", "CHAIR_LIFT"),
    ("telesiege-", "CHAIR_LIFT"),
    ("telecabine-", "GONDOLA"),
    ("telepherique-", "CABLE_CAR"),
    ("teleski-", "DRAG_LIFT"),
    ("tapis-", "MAGIC_CARPET"),
]
NOT_SLOPES = re.compile(r"aire-de-pique-nique|snowpark|stade|cross$|easyboarder")
COLOUR = {"novice": "GREEN", "easy": "BLUE", "intermediate": "RED", "advanced": "BLACK", "expert": "BLACK", "freeride": "BLACK"}


def fold_id(asset: str) -> str:
    return asset.lower().replace("é", "e").replace("è", "e")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("app")
    ap.add_argument("widget")
    ap.add_argument("page")
    ap.add_argument("resort")
    ap.add_argument("--source", default="")
    ap.add_argument("--config")
    ap.add_argument("--colours")
    a = ap.parse_args()

    if a.config:
        conf = json.loads(pathlib.Path(a.config).read_text())
    else:
        url = f"https://{a.app}.digisnow.app/v1/widget/config/widgetMap/{a.widget}/{urllib.parse.quote(a.page, safe='')}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read(20_000_000)
        conf = json.loads(raw)
        saved = ROOT / "maps" / a.resort / "digisnow" / f"widget-config-{datetime.date.today()}.json"
        saved.parent.mkdir(parents=True, exist_ok=True)
        saved.write_bytes(raw)
        print(f"saved {saved.relative_to(ROOT)}; map image: https://{a.app}.digisnow.app/{conf['img']['versions']['original']['path']}")

    data = json.loads((ROOT / "public/resorts" / a.resort / "skidata.json").read_text())
    spell = osm_spellings(data)
    osm_colours: dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    for w in skidata_ways(data):
        if w["kind"] == "SLOPE" and w["name"] and w["difficulty"] in COLOUR:
            osm_colours[key(w["name"])][COLOUR[w["difficulty"]]] += 1
    read = json.loads(pathlib.Path(a.colours).read_text()) if a.colours else {}

    ids = sorted({fold_id(i) for item in conf["data"] for i in (item.get("assetIds") or [])})
    slopes, lifts, unread = [], [], []
    for asset in ids:
        lift_type = next((t for prefix, t in LIFT_TYPES if asset.startswith(prefix)), None)
        if lift_type:
            bare = next(asset[len(p):] for p, t in LIFT_TYPES if asset.startswith(p))
            entry = read.get(asset) or {}
            name = entry.get("name") or spell["LIFT"].get(key(bare.replace("-", " ")), title_case(bare.replace("-", " ")))
            lift = {"name": name, "type": lift_type, "sector": "", "id": asset}
            if entry.get("osmName"):
                lift["osmName"] = entry["osmName"]
            lifts.append(lift)
            continue
        if NOT_SLOPES.search(asset):
            continue
        entry = read.get(asset) or {}
        if isinstance(entry, str):
            entry = {"colour": entry}
        k = key(entry.get("osmName") or entry.get("name") or asset.replace("-", " "))
        name = entry.get("name") or spell["SLOPE"].get(k, title_case(asset.replace("-", " ")))
        colour = entry.get("colour") or (osm_colours[k].most_common(1)[0][0] if osm_colours[k] else None)
        if not colour:
            unread.append(asset)
            continue
        slope = {"name": name, "colour": colour, "sector": "", "id": asset}
        if entry.get("osmName"):
            slope["osmName"] = entry["osmName"]
        slopes.append(slope)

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
    if unread:
        print(f"No colour for {len(unread)} slopes (read them on the map, add to --colours): {' '.join(unread)}")


if __name__ == "__main__":
    main()
