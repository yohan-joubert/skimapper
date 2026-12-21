#!/usr/bin/env python3
"""Builds Les 3 Vallées' official.json from the resort's own opening pages (les3vallees.com).

    python3 -I tools/scrape_3vallees.py <download dir> public/resorts/les-3-vallees/skidata.json \\
        src/resorts/les-3-vallees/official.json

Each valley has a page "ouverture des pistes et remontées" (Skiplan data rendered as HTML). Its
"Remontées" list gives the lifts and its "Pistes ski alpins" list gives the alpine slopes, each with a
coloured dot. Pages already in <download dir> are reused (delete them to fetch again); fetched pages are
only parsed, never run. Orelle shares Val Thorens' list, Saint-Martin-de-Belleville Les Menuires' and
Brides-les-Bains Méribel's, so four pages cover the whole area.

Names: the feed tells same-name items apart with trailing dots ("Boismint." the lift) and adds messages
in their own span ("Réservé bons skieurs"); both are dropped. When the ski data has the same name (by
key), its spelling is used, otherwise the name is title-cased (Les Menuires writes lifts in capitals).
Lift types come from the ski data when the name matches, else from the feed's icon. Check the result
against the official piste maps: they win.
"""
import hashlib
import html
import json
import pathlib
import re
import sys
import urllib.request
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import key, osm_spellings, skidata_ways, title_case  # noqa: E402

BASE = "https://www.les3vallees.com/fr/live/ouverture-des-pistes-et-remontees/"
USER_AGENT = "SkiMapper/0.2 (+https://skimapper.vercel.app)"
PAGES = [
    ("val-thorens", "Val Thorens / Orelle"),
    ("les-menuires", "Les Menuires / Saint-Martin"),
    ("meribel", "Méribel"),
    ("courchevel", "Courchevel / La Tania"),
]
COLOURS = {"32A071": "GREEN", "00A0FF": "BLUE", "D71B0D": "RED", "000": "BLACK", "000000": "BLACK"}
OSM_LIFT_TYPES = {
    "chair_lift": "CHAIR_LIFT", "gondola": "GONDOLA", "mixed_lift": "GONDOLA", "cable_car": "CABLE_CAR",
    "funicular": "FUNICULAR", "magic_carpet": "MAGIC_CARPET", "platter": "DRAG_LIFT", "drag_lift": "DRAG_LIFT",
    "t-bar": "DRAG_LIFT", "j-bar": "DRAG_LIFT", "rope_tow": "DRAG_LIFT",
}
# md5 (first 6 hex digits) of each lift icon on the pages (December 2026) → lift type. Only used when the
# ski data doesn't have the lift; unknown icons count as chairlifts.
ICON_TYPES = {
    "cb70cb": "CHAIR_LIFT", "fad989": "GONDOLA", "85d948": "CHAIR_LIFT", "c4776b": "CHAIR_LIFT",
    "556ae1": "GONDOLA", "726156": "GONDOLA", "f3ca6f": "CABLE_CAR", "b91a53": "DRAG_LIFT", "854ebb": "DRAG_LIFT",
    "f468ea": "MAGIC_CARPET",
}


# Checked against the 2026-27 piste maps (maps/les-3-vallees/). The map wins over the website list.
# Website name -> the name the map (and the ski data, after overrides) gives that run: the website splits
# some runs into "Haut"/"Bas" or numbered parts that the map draws and names as one.
OSM_NAMES = {
    "Arolle": "Arolles", "Fond Bas": "Fond", "Fond Haut": "Fond", "Cumin Haut": "Cumin", "Cumin Bas": "Cumin",
    "Marielle Goitschel": "Goitschel",
    "Alpage Bas": "Alpage", "Alpage Haut": "Alpage", "Bettex Bas": "Bettex", "Bettex Haut": "Bettex",
    "Gros Tougne Bas": "Gros Tougne", "Gros Tougne Haut": "Gros Tougne", "Léo Lacroix Bas": "Léo Lacroix",
    "Léo Lacroix Haut": "Léo Lacroix", "Paturages Bas": "Paturages", "Paturages Haut": "Paturages",
    "Violette Bas": "Violette", "Violette Haut": "Violette", "Preyerand Bas": "Preyerand", "Preyerand Haut": "Preyerand",
    "Liberty Ride Masse": "Liberty Ride",
    "Mauduit - 1": "Mauduit", "Mauduit - 2": "Mauduit", "Mauduit - 3": "Mauduit",
    "Chamois - 1": "Chamois", "Chamois - 2": "Chamois",
    "Bumpy Run - Bump'N'Jump": "Bumpy Run", "Speedy Run - Bump'N'Jump": "Speedy Run",
    "Snowpark - Boardercross": "Boardercross", "Couloir Tournier Vertical Xperience": "Couloir Tournier",
    "Petite Bosse": "Petites Bosses",
}
# Lifts the website lists once but the map draws in sections with a mid-station (kept apart in the graph).
LIFT_OSM_NAMES = {"Rhodos": "Rhodos 1"}
# Green entries that the map draws as beginner areas, not runs, next to a run of the same name and another
# colour ("Bruyères" is a blue run and the "Les Bruyères" beginner area).
BEGINNER_AREAS = {("Bruyères", "GREEN"), ("Plans", "GREEN"), ("Preyerand", "GREEN")}


def fetch(slug: str, folder: pathlib.Path) -> str:
    path = folder / f"{slug}.html"
    if not path.exists():
        req = urllib.request.Request(BASE + slug, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as r:
            path.write_bytes(r.read())
    return re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))


def text(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def icon_type(label: str) -> str:
    svg = re.search(r"<svg.*?</svg>", label)
    return ICON_TYPES.get(hashlib.md5(svg.group(0).encode()).hexdigest()[:6], "CHAIR_LIFT") if svg else "CHAIR_LIFT"


def items(page: str):
    """(section, name, colour hex or None, label HTML) for every entry of every list on a page."""
    for acc in page.split('class="prl__accordion"')[1:]:
        sec = re.search(r'prl__state-table-action-name">(.*?)</span>', acc)
        if not sec:
            continue
        section = text(sec.group(1))
        for it in acc.split('class="prl__state-track-item"')[1:]:
            label = re.search(r'prl__state-track-label">(.*?)</p>', it)
            name = re.search(r'label-container"> ?<span>(.*?)</span>', it)
            if not label or not name:
                continue
            dot = re.search(r'<circle[^>]*fill="#(\w+)"', label.group(1))
            yield section, text(name.group(1)).rstrip(". "), dot.group(1).upper() if dot else None, label.group(1)


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    folder, osm_path, out_path = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    folder.mkdir(parents=True, exist_ok=True)
    data = json.loads(osm_path.read_text())
    spell = osm_spellings(data)
    osm_type = {}
    for w in skidata_ways(data):
        if w["kind"] == "LIFT" and w["name"]:
            osm_type.setdefault(key(w["name"]), OSM_LIFT_TYPES.get(w["liftType"], "CHAIR_LIFT"))

    slopes, lifts = [], []
    for slug, sector in PAGES:
        for section, name, colour, label in items(fetch(slug, folder)):
            if section == "Remontées":
                k = key(name)
                entry = {"name": spell["LIFT"].get(k) or title_case(name), "sector": sector}
                if name in LIFT_OSM_NAMES:
                    entry["osmName"] = LIFT_OSM_NAMES[name]
                entry["type"] = osm_type.get(key(entry.get("osmName", name))) or icon_type(label)
                lifts.append(entry)
            elif section == "Pistes ski alpins" and colour in COLOURS:
                name = re.sub(r"^BD ", "Bd ", name)
                name = name[0].upper() + name[1:]
                entry = {"name": spell["SLOPE"].get(key(name)) or name, "colour": COLOURS[colour], "sector": sector}
                if (key(name), entry["colour"]) in {(key(n), c) for n, c in BEGINNER_AREAS}:
                    entry["name"] += " (beginner area)"
                if name in OSM_NAMES:
                    entry["osmName"] = OSM_NAMES[name]
                slopes.append(entry)

    count = Counter(s["colour"] for s in slopes)
    out = {
        "source": "les3vallees.com opening pages (" + ", ".join(BASE + s for s, _ in PAGES)
                  + "), December 2026, checked against the 2026-27 piste maps",
        "officialCounts": {"green": count["GREEN"], "blue": count["BLUE"], "red": count["RED"],
                           "black": count["BLACK"], "lifts": len(lifts)},
        "slopes": slopes,
        "lifts": lifts,
    }
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(f"{out_path}: {len(slopes)} slopes {dict(count)}, {len(lifts)} lifts")


if __name__ == "__main__":
    main()
