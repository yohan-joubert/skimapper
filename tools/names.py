"""Name normalisation shared by the tools. Keep in sync with src/core/model/names.ts."""
import re
import unicodedata

TYPE_PREFIX = re.compile(
    r"^(?:piste|telesiege debrayable|telesiege|telecabine|teleski|telepherique|funiculaire|tapis|funitel"
    r"|tsd|tsf|tse|ts|tcd|tc|tkd|tke|tk|tph|tpf|funi)\d*\s+"
)
ARTICLE = re.compile(r"\b(?:de|des|du|la|le|les|l|d)\b")


def fold(s: str) -> str:
    s = s.replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae").replace("Æ", "Ae")
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def key(s: str) -> str:
    f = fold(s)
    k = re.sub(r"\s+", " ", ARTICLE.sub(" ", TYPE_PREFIX.sub("", f))).strip()
    return k or f


SMALL = {"de", "des", "du", "la", "le", "les", "l", "d", "et", "a", "au", "aux", "en"}


def title_case(s: str) -> str:
    """'COMBE DU GEANT' -> 'Combe du Geant' (feeds write names in capitals without accents)."""
    words = re.split(r"(\s+|-|')", s.strip().lower())
    out = []
    for i, w in enumerate(words):
        if not w or w.isspace() or w in "-'":
            out.append(w)
        elif i > 0 and w in SMALL:
            out.append(w)
        else:
            out.append(w[0].upper() + w[1:])
    return "".join(out).replace(" .", ".").strip(". ")


def skidata_ways(data: dict):
    """The runs and lifts of a skidata.json file (tools/build_openskidata.py) as
    {"id": OSM way id or None, "kind": "SLOPE"|"LIFT", "name", "difficulty" (OSM value), "liftType"}."""
    for r in data["runs"]:
        yield {"id": r["o"], "kind": "SLOPE", "name": r["n"], "difficulty": r["d"], "liftType": None}
    for lift in data["lifts"]:
        yield {"id": lift["o"], "kind": "LIFT", "name": lift["n"], "difficulty": None, "liftType": lift["t"]}


def osm_spellings(data: dict) -> dict:
    """key -> the most common spelling in the ski data (accents kept), per kind ('SLOPE' / 'LIFT')."""
    from collections import Counter

    counts = {"SLOPE": Counter(), "LIFT": Counter()}
    for w in skidata_ways(data):
        if w["name"]:
            counts[w["kind"]][w["name"]] += 1
    out = {"SLOPE": {}, "LIFT": {}}
    for kind, c in counts.items():
        for name, _ in c.most_common():
            out[kind].setdefault(key(name), name)
    return out
