#!/usr/bin/env python3
"""Builds official.json from a Lumiplan openings widget (Tignes – Val d'Isère).

    python3 -I tools/lumiplan_official.py <saved widget HTML> <skidata.json> <out official.json> "<source>"

Slopes: alpine runs ("Ski Alpin") and fun trails ("Zone ludique") with their colour; lifts with their
type. Feeds write names in capitals without accents: when the ski data has the same name (by key), its spelling
is used, otherwise the name is title-cased. Check the result against the official piste map.
"""
import json
import pathlib
import re
import sys
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import key, osm_spellings, title_case  # noqa: E402

COLOURS = {"vert": "GREEN", "bleu": "BLUE", "rouge": "RED", "noir": "BLACK"}
LIFT_TYPES = {
    "telesiege": "CHAIR_LIFT", "teleski": "DRAG_LIFT", "telecorde": "DRAG_LIFT", "telecabine": "GONDOLA",
    "telepherique": "CABLE_CAR", "funiculaire": "FUNICULAR", "tapis-roulant": "MAGIC_CARPET",
}
SLOPE_TYPES = {"Ski Alpin", "Zone ludique"}


def text(s):
    s = re.sub(r"<[^>]+>", "", s).replace("&#039;", "'").replace("&amp;", "&")
    return re.sub(r"\s+", " ", s).strip()


def main():
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    html, osm_path, out_path, source = sys.argv[1:]
    html = re.sub(r"\s+", " ", pathlib.Path(html).read_text())
    spell = osm_spellings(json.loads(pathlib.Path(osm_path).read_text()))
    slopes, lifts = [], []
    for part in html.split("<h3>")[1:]:
        sector = title_case(text(part[: part.index("</h3>")]))
        for entry in part.split('class="datas__detail"')[1:]:
            icon = re.search(r'<i class="icon-([^"]+)"', entry).group(1)
            raw = re.search(r'class="datas__detail-name">(.*?)</span>\s*(?:<span|<div)', entry)
            if not raw:
                continue
            full = text(raw.group(1))
            name, _, typ = full.rpartition(" - ")
            colour = re.search(r"color-point p(\w+)", entry)
            lift_type = next((v for k, v in LIFT_TYPES.items() if icon.startswith(k)), None)
            if lift_type:
                bare = re.sub(r"^(TSD|TSF|TS|TC|TCD|TK|TPH|FUNI|TAPIS)\d*\s+(DES |DU |DE LA |DE L'|DE |D')?", "", name)
                lifts.append({"name": spell["LIFT"].get(key(name)) or spell["LIFT"].get(key(bare)) or title_case(bare), "type": lift_type, "sector": sector})
            elif typ in SLOPE_TYPES and colour and colour.group(1) in COLOURS:
                clean = re.sub(r"^(SUR LA TRACE DU |PISTE )", "", name).rstrip(".")
                slopes.append({"name": spell["SLOPE"].get(key(clean)) or title_case(clean), "colour": COLOURS[colour.group(1)], "sector": sector})
    count = Counter(s["colour"] for s in slopes)
    data = {
        "source": source,
        "officialCounts": {"green": count["GREEN"], "blue": count["BLUE"], "red": count["RED"], "black": count["BLACK"], "lifts": len(lifts)},
        "slopes": slopes,
        "lifts": lifts,
    }
    pathlib.Path(out_path).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    print(f"{out_path}: {len(slopes)} slopes {dict(count)}, {len(lifts)} lifts")


if __name__ == "__main__":
    main()
