#!/usr/bin/env python3
"""Finds ski areas in the OpenSkiData index by name or village, biggest first, with their bounds.

    python3 -I tools/find_ski_area.py "<name or village>"

Reads public/skiareas/index.json (written by tools/build_openskidata.py); no network.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from names import fold  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    q = fold(sys.argv[1])
    words = q.split()
    index = json.loads((ROOT / "public/skiareas/index.json").read_text())
    hits = [a for a in index["areas"] if all(w in fold(a["name"]) for w in words) or any(all(w in fold(p) for w in words) for p in a["places"])]
    for a in hits[:15]:
        s, w, n, e = a["bounds"]
        print(f"{a['name']} [{a['id']}] — {a['runs']} runs, {a['lifts']} lifts — {', '.join(a['places'][:4])}")
        print(f"    bounds (S, W, N, E): {s}, {w}, {n}, {e}")
    if not hits:
        print("No ski area found.")


if __name__ == "__main__":
    main()
