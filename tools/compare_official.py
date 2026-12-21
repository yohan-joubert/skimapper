#!/usr/bin/env python3
"""Compares a resort's official list with its ski data (OpenSkiData), after the overrides.

    python3 -I tools/compare_official.py src/resorts/<id>/official.json public/resorts/<id>/skidata.json \\
        [--overrides src/resorts/<id>/overrides.json] [--verbose]

Reports official slopes and lifts missing from the ski data, colour differences, and OSM names that are not on
the official list. Names are compared with key() (tools/names.py, same rules as the app). Overrides are
applied like the builder: ways (exclude, name, difficulty), unnamed, namesByColour, renames, difficultyByName,
addedSlopes.
"""
import argparse
import json
import pathlib
import sys
from collections import defaultdict

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import key, skidata_ways  # noqa: E402

LEVEL = {"novice": "GREEN", "easy": "BLUE", "intermediate": "RED", "advanced": "BLACK", "expert": "BLACK", "freeride": "BLACK", "extreme": "BLACK"}
# North American scale (green circle, blue square, black diamond, double black): "difficultyConvention":
# "north_america" in the overrides, or bounds centred in North America (scaleAt in model.ts).
LEVEL_NORTH_AMERICA = {"novice": "GREEN", "easy": "GREEN", "intermediate": "BLUE", "advanced": "BLACK", "expert": "DOUBLE_BLACK", "freeride": "DOUBLE_BLACK", "extreme": "DOUBLE_BLACK"}
COLOUR_WORD = {"GREEN": "green", "BLUE": "blue", "RED": "red", "BLACK": "black", "DOUBLE_BLACK": "double black"}


def scale_of_data(data):
    """The scale scaleAt() gives from the data's extent (first point of every way)."""
    pts = [(f["c"][0] / 1e6, f["c"][1] / 1e6) for f in data.get("runs", []) + data.get("lifts", []) if f.get("c")]
    if not pts:
        return "europe"
    lat = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2
    lon = (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
    return "north_america" if -170 < lon < -50 and 14 < lat < 75 else "europe"


def osm_ways(data, ov):
    fixes = {w["osmId"]: w for w in ov.get("ways", [])}
    levels = LEVEL_NORTH_AMERICA if ov.get("difficultyConvention", scale_of_data(data)) == "north_america" else LEVEL
    renames = {key(k): v for k, v in ov.get("renames", {}).items()}
    by_colour = {key(k): v for k, v in ov.get("namesByColour", {}).items()}
    colour_of = {key(k): v for k, v in ov.get("difficultyByName", {}).items()}
    unnamed = {key(n) for n in ov.get("unnamed", [])}
    for w in skidata_ways(data):
        fix = fixes.get(w["id"], {})
        if fix.get("exclude"):
            continue
        is_slope = w["kind"] == "SLOPE"
        name = w["name"]
        diff = levels.get(w["difficulty"]) if is_slope and w["difficulty"] else None
        if name and key(name) in unnamed:
            name = None
        if name:
            k = key(name)
            if k in by_colour and diff and diff in by_colour[k]:
                name = by_colour[k][diff]
            elif k in renames:
                name = renames[k]
        if "name" in fix:
            name = fix["name"] or None
        if is_slope and name and key(name) in colour_of:
            diff = colour_of[key(name)]
        if is_slope and fix.get("difficulty"):
            diff = fix["difficulty"]
        yield {"id": w["id"], "kind": w["kind"], "name": name, "difficulty": diff}
    for i, a in enumerate(ov.get("addedSlopes", [])):
        yield {"id": -(i + 1), "kind": "SLOPE", "name": a["name"], "difficulty": a["difficulty"]}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("official")
    p.add_argument("skidata")
    p.add_argument("--overrides")
    p.add_argument("--verbose", action="store_true")
    a = p.parse_args()
    official = json.loads(pathlib.Path(a.official).read_text())
    osm = json.loads(pathlib.Path(a.skidata).read_text())
    ov = json.loads(pathlib.Path(a.overrides).read_text()) if a.overrides else {}

    found = {"SLOPE": defaultdict(list), "LIFT": defaultdict(list)}
    for w in osm_ways(osm, ov):
        if w["name"]:
            found[w["kind"]][key(w["name"])].append(w)

    def lookup(kind, entry):
        return found[kind].get(key(entry.get("osmName") or entry["name"]), [])

    missing_slopes, colour_diffs, missing_lifts = [], [], []
    for s in official["slopes"]:
        ws = lookup("SLOPE", s)
        if not ws:
            missing_slopes.append(s)
            continue
        colours = {w["difficulty"] for w in ws}
        if s["colour"] not in colours:
            colour_diffs.append((s, sorted(c or "none" for c in colours)))
    for lift in official["lifts"]:
        if not lookup("LIFT", lift):
            missing_lifts.append(lift)
    known = {kind: {key(x.get("osmName") or x["name"]) for x in official[group]} for kind, group in (("SLOPE", "slopes"), ("LIFT", "lifts"))}
    extra = {kind: sorted(n for n in found[kind] if n not in known[kind]) for kind in found}

    ns, nl = len(official["slopes"]), len(official["lifts"])
    print(f"Slopes found: {ns - len(missing_slopes)}/{ns} ({(ns - len(missing_slopes)) / max(ns, 1):.0%})")
    print(f"Lifts found:  {nl - len(missing_lifts)}/{nl}")
    print(f"\nMissing slopes ({len(missing_slopes)}):")
    for s in missing_slopes:
        print(f"  {s['name']} ({COLOUR_WORD[s['colour']]}, {s.get('sector', '')})")
    print(f"\nColour differences ({len(colour_diffs)}):")
    for s, cs in colour_diffs:
        print(f"  {s['name']}: map {COLOUR_WORD[s['colour']]}, OSM {', '.join(COLOUR_WORD.get(c, c) for c in cs)}")
    print(f"\nMissing lifts ({len(missing_lifts)}):")
    for lift in missing_lifts:
        print(f"  {lift['name']} ({lift['type']}, {lift.get('sector', '')})")
    for kind in ("SLOPE", "LIFT"):
        print(f"\nOSM {kind.lower()} names not on the official list ({len(extra[kind])}):")
        for k in extra[kind]:
            ws = found[kind][k]
            print(f"  {ws[0]['name']}" + (f"  [ways {', '.join(str(w['id']) for w in ws[:6])}]" if a.verbose else ""))


if __name__ == "__main__":
    main()
