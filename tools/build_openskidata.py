#!/usr/bin/env python3
"""Builds SkiMapper's ski-area files from an OpenSkiData download (https://openskidata.org).

    python3 -I tools/build_openskidata.py <download dir>

The download dir holds ski_areas.geojson, runs.geojson, lifts.geojson and metadata.json, fetched with
tools/download_openskidata.sh (at most once a day: OpenSkiData's terms). Writes:

- public/skiareas/index.json: every operating downhill ski area (id, name, places, bounds, counts),
  searched by the app;
- public/skiareas/<id>.json: its downhill runs and lifts;
- public/resorts/<id>/skidata.json: the same for each verified resort, cut by its bounds
  (src/core/graph/knownResorts.ts), which the overrides and tests are checked against.

File format (version 2): {"v", "source", "osmTimestamp", "name", "runs": [...], "lifts": [...]}.
A run is {"o": OSM way id or null, "n": name, "d": difficulty, "c": coords}; a lift adds "t" (type),
"s" (duration in seconds) and "x" (detachable) instead of "d". Coords are delta-encoded integer
micro-degrees: [lat0, lon0, dlat1, dlon1, ...]. Identical points share a node in the graph.
"h" (new in version 2; only when every point has one): the heights OpenSkiData adds from a terrain
model, as delta-encoded integer decimetres, one per point: [h0, dh1, ...].
Data: OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL).
"""
import json
import pathlib
import re
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIFT_TYPES = {"cable_car", "gondola", "mixed_lift", "chair_lift", "drag_lift", "t-bar", "j-bar", "platter", "rope_tow", "magic_carpet", "funicular"}


def features(path):
    """One feature per line in OpenSkiData's GeoJSON: stream them instead of loading ~1 GB."""
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip().rstrip(",")
            if line.startswith("{") and '"properties"' in line:
                yield json.loads(line)


def stable_id(props):
    """OpenSkiData ids are content hashes that change daily: use the upstream source id."""
    for s in props.get("sources") or []:
        if s["type"] == "openstreetmap":
            return "osm-" + s["id"].replace("/", "-")
    for s in props.get("sources") or []:
        if s["type"] == "skimap.org":
            return f"skimap-{s['id']}"
    return "osd-" + props["id"]


def osm_way(props):
    for s in props.get("sources") or []:
        if s["type"] == "openstreetmap" and s["id"].startswith("way/"):
            return int(s["id"][4:])
    return None


def encode(coords):
    out, plat, plon = [], 0, 0
    for c in coords:
        lat, lon = round(c[1] * 1e6), round(c[0] * 1e6)
        out += [lat - plat, lon - plon]
        plat, plon = lat, lon
    return out


def encode_heights(coords):
    """Heights in decimetres, delta-encoded, or None when a point has none."""
    if not all(len(c) > 2 and c[2] is not None for c in coords):
        return None
    out, prev = [], 0
    for c in coords:
        h = round(c[2] * 10)
        out.append(h - prev)
        prev = h
    return out


def with_heights(entry, coords):
    h = encode_heights(coords)
    if h is not None:
        entry["h"] = h
    return entry


def known_resorts():
    """id -> (bounds, ski area ids or None), from knownResorts.ts."""
    text = (ROOT / "src/core/graph/knownResorts.ts").read_text()
    pattern = r"id: '([a-z0-9-]+)',\s*name: [^\n]+\n\s*bounds: \{ south: (-?[\d.]+), west: (-?[\d.]+), north: (-?[\d.]+), east: (-?[\d.]+) \}"
    out = {}
    for m in re.finditer(pattern, text):
        block = text[m.end(): text.find("export const", m.end()) % (len(text) + 1)]
        areas = re.search(r"skiAreas: \[([^\]]*)\]", block)
        out[m[1]] = (tuple(float(x) for x in m.groups()[1:]), set(re.findall(r"'([^']+)'", areas[1])) if areas else None)
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = pathlib.Path(sys.argv[1])
    meta = json.loads((src / "metadata.json").read_text())
    stamp = meta["source"]["openStreetMap"]["dataTimestamp"]

    areas = {}
    for f in features(src / "ski_areas.geojson"):
        p = f["properties"]
        if p.get("status") == "operating" and "downhill" in (p.get("activities") or []) and p.get("name"):
            places = []
            for pl in p.get("places") or []:
                en = pl["localized"]["en"]
                places += [x for x in (en.get("locality"), en.get("region")) if x and x not in places]
            country = next((pl["localized"]["en"]["country"] for pl in p.get("places") or []), None)
            areas[p["id"]] = {"id": stable_id(p), "name": p["name"], "places": places[:8], "country": country}

    per_area = defaultdict(lambda: {"runs": [], "lifts": []})
    verified = known_resorts()
    per_resort = {rid: {"runs": [], "lifts": []} for rid in verified}
    bounds = defaultdict(lambda: [90.0, 180.0, -90.0, -180.0])

    def place(feature, kind, item):
        coords = feature["geometry"]["coordinates"]
        for sa in feature["properties"].get("skiAreas") or []:
            aid = sa["properties"]["id"]
            if aid in areas:
                per_area[aid][kind].append(item)
                b = bounds[aid]
                for lon, lat, *_ in coords:
                    b[0], b[1], b[2], b[3] = min(b[0], lat), min(b[1], lon), max(b[2], lat), max(b[3], lon)
        own = {areas[sa["properties"]["id"]]["id"] for sa in feature["properties"].get("skiAreas") or [] if sa["properties"]["id"] in areas}
        for rid, ((s, w, n, e), keep) in verified.items():
            # A resort with skiAreas keeps only what belongs to them (or to no ski area): neighbours inside the box go.
            if keep is not None and own and not own & keep:
                continue
            if any(s <= c[1] <= n and w <= c[0] <= e for c in coords):
                per_resort[rid][kind].append(item)

    for f in features(src / "runs.geojson"):
        p = f["properties"]
        if f["geometry"]["type"] != "LineString" or "downhill" not in (p.get("uses") or []) or p.get("status") not in (None, "operating"):
            continue
        coords = f["geometry"]["coordinates"]
        place(f, "runs", with_heights({"o": osm_way(p), "n": p.get("name"), "d": p.get("difficulty"), "c": encode(coords)}, coords))
    for f in features(src / "lifts.geojson"):
        p = f["properties"]
        if f["geometry"]["type"] != "LineString" or p.get("liftType") not in LIFT_TYPES or p.get("status") not in (None, "operating"):
            continue
        coords = f["geometry"]["coordinates"]
        place(f, "lifts", with_heights({"o": osm_way(p), "n": p.get("name") or p.get("ref"), "t": p["liftType"], "s": p.get("duration"), "x": p.get("detachable"), "c": encode(coords)}, coords))

    def write(path, name, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        body = {"v": 2, "source": "OpenSkiData", "osmTimestamp": stamp, "name": name, **data}
        path.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")))

    out = ROOT / "public/skiareas"
    for old in out.glob("*.json"):
        old.unlink()
    index, total = [], 0
    for aid, data in per_area.items():
        a = areas[aid]
        if not data["runs"]:
            continue
        write(out / f"{a['id']}.json", a["name"], data)
        total += (out / f"{a['id']}.json").stat().st_size
        b = bounds[aid]
        index.append({**a, "bounds": [round(x, 4) for x in b], "runs": len(data["runs"]), "lifts": len(data["lifts"])})
    index.sort(key=lambda a: -a["runs"])
    (out / "index.json").write_text(json.dumps({"v": 1, "osmTimestamp": stamp, "areas": index}, ensure_ascii=False, separators=(",", ":")))
    for rid, data in per_resort.items():
        write(ROOT / "public/resorts" / rid / "skidata.json", rid, data)
        print(f"public/resorts/{rid}/skidata.json: {len(data['runs'])} runs, {len(data['lifts'])} lifts")
    print(f"public/skiareas: {len(index)} ski areas, {total / 1e6:.1f} MB, index {(out / 'index.json').stat().st_size / 1e6:.2f} MB (OSM data of {stamp})")


if __name__ == "__main__":
    main()
