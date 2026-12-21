#!/bin/sh
# Downloads today's OpenSkiData files into a new folder (default: a temporary one) and prints its path.
# OpenSkiData's terms: automated downloads at most once a day; never use tiles.openskimap.org directly.
set -e
DIR="${1:-$(mktemp -d)}"
mkdir -p "$DIR"
UA='SkiMapper/0.2 (+https://skimapper.vercel.app)'
for f in ski_areas lifts runs; do
  curl -sf --compressed -A "$UA" -o "$DIR/$f.geojson" "https://tiles.openskimap.org/geojson/$f.geojson"
done
curl -sf -A "$UA" -o "$DIR/metadata.json" https://tiles.openskimap.org/metadata.json
echo "$DIR"
