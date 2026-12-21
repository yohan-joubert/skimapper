# SkiMapper

Citymapper for ski resorts. Pick a start and a destination by slope or lift name, or your GPS position
("My location", the default start), and your level (green,
blue, red, black). SkiMapper suggests up to three routes (Fastest, Easiest, Fewest lifts) made of lifts
and slopes, and never sends you down a slope harder than your level. Times use each run's gradient
(heights from OpenSkiData), flat stretches of 100 m or more are flagged, and a snowboard setting avoids
flats where another route exists.

- Web app: https://skimapper.vercel.app (installable PWA, works offline once a resort is downloaded)
- Android: the same build wrapped with Capacitor (`android/` must be regenerated, see below)
- Full specification to rebuild the project: [SPEC.md](SPEC.md)

## Run it

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # vitest: core, ski data, lift feeds, one file per verified resort
npm run build        # tsc -b && vite build → dist/
```

Node 24 or later.

## Where the data comes from

Slopes and lifts come from **OpenSkiData** (https://openskidata.org), the dataset behind OpenSkiMap.org,
built daily from OpenStreetMap. SkiMapper hosts its own extract:

```sh
DIR=$(tools/download_openskidata.sh)            # at most once a day (OpenSkiData's terms)
python3 -I tools/build_openskidata.py "$DIR"     # → public/skiareas/ and public/resorts/<id>/skidata.json
```

- `public/skiareas/index.json` lists every operating downhill ski area (about 4,100); the resort search at the top of the picker suggests them as you type, locally.
  `public/skiareas/<id>.json` holds each area's runs and lifts (about 25 MB in all).
- Never use `tiles.openskimap.org`: OpenSkiMap forbids other apps from using its tiles.
- Credit: OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL).

## Verified resorts

For these, the official 2026-27 piste map wins over the data for names, colours, direction and how runs
connect. Corrections live in `src/resorts/<id>/overrides.json`; `official.json` is the official list.

| Resort | Official list | Found in the data |
|---|---|---|
| Tignes – Val d'Isère | Lumiplan feed, corrected against the 2026-27 map | 154/161 slopes, 71/72 lifts |
| Les 3 Vallées | les3vallees.com lists, checked against the overview and 5 sector maps | 329/386 slopes, 146/158 lifts |
| Paradiski | Lumiplay data, checked against the Paradiski and La Plagne maps | 240/254 slopes, 126/129 lifts |
| Chamonix Mont-Blanc | Lumiplan bulletin, checked against the five Compagnie du Mont-Blanc maps | 105/124 slopes, 58/59 lifts |
| Serre Chevalier | Digisnow map widget, colours from the 2026-27 map image | 80/80 slopes, 51/51 lifts |
| La Clusaz – Manigod | Lumiplay data, checked against the 2026-27 map | 72/89 slopes, 46/49 lifts |
| Whitefish Mountain Resort | Snow report run list, checked against the three 2026-27 maps | 106/115 slopes, 16/16 lifts |
| Jackson Hole | Resort trail feed, checked against the 2026-27 map | 132/136 slopes, 13/13 lifts |
| Banff Sunshine Village | Lifts & trails report, checked against the four current maps | 127/129 slopes, 12/12 lifts |
| Lake Louise | Status feed, checked against the 2025-26 maps (no 2026-27 map yet) | 155/169 slopes, 13/13 lifts |
| Whistler Blackcomb | The 2026-27 map (main map and three insets), spellings from the terrain status page | 215/221 slopes, 36/36 lifts |
| Mammoth Mountain | The 2026-27 map; its "Difficult" rating (blue square in a black diamond) counts as black | 139/163 slopes, 25/25 lifts |

The North American resorts use their own scale: green circle, blue square, black diamond and double
black diamond (no red); the level picker shows it there. Double blacks come from each resort's run list.

No colour differences remain. Chamonix is four areas not linked by ski (Brévent-Flégère, Grands
Montets, Balme, Les Houches): routes stay inside one. What each audit fixed, and what is still missing, is in SPEC.md §10 and
§15. To add or audit a resort, follow `.claude/skills/add-resort/SKILL.md`; the audit tool is
`AUDIT_RESORT=<id> AUDIT_OUT=<dir> npx vitest run test/mapAudit.test.ts`.

Official map PDFs go in `maps/<id>/` (git-ignored, never shipped: the artwork belongs to the resorts).

## Live lift status (web only)

`/api/lift-status?resort=<id>` (a Vercel function) relays Tignes' Lumiplan widget, Chamonix's Lumiplan
bulletin and the Lumiplay maps of Paradiski and La Clusaz. Serre Chevalier has none. The four North
American resorts' own pages and feeds are relayed too: Whitefish's snow report, Jackson Hole's website
backend, Banff Sunshine's lifts & trails report, Lake Louise's status app and Whistler Blackcomb's terrain
& lift status page. Mammoth has none: its only feed needs a token from the website's code, which isn't used. Closed lifts are left out of routes unless "Include closed lifts" is on. These feeds are
undocumented: ask the resorts for permission before relying on them. The Android app doesn't call them.

## Tools

| Tool | Does |
|---|---|
| `tools/download_openskidata.sh`, `tools/build_openskidata.py` | Fetch and extract the ski data |
| `tools/fetch_piste_map.py find\|get\|tiles\|zoom` | Find and download an official piste map (PDF or image) into `maps/<id>/`, render it as tiles, zoom on a region |
| `tools/find_ski_area.py "<name or village>"` | Search the ski area index, with bounds |
| `tools/lumiplan_official.py`, `tools/lumiplan_bulletin_official.py`, `tools/lumiplay_official.py`, `tools/digisnow_official.py`, `tools/scrape_3vallees.py` | Build official lists |
| `tools/compare_official.py` | Official list vs ski data, after overrides |
| `tools/record_requests.mjs "<url>"` | List a page's requests (to find a lift feed) |
| `tools/smoke_test.mjs "<tile name>" [--lift-status]` | Open the live site in headless Chrome and screenshot it |

Run Python tools that read downloaded files with `python3 -I`.

## Deploy

```sh
npm test && npm run build
npx vercel deploy --prod --yes
node tools/smoke_test.mjs "Tignes" --lift-status
```

## Android

The `android/` project and its signing key are not in this folder. Regenerate the project with
`npx cap add android` (appId `com.skimapper`). Updating the existing Play listing needs the original
upload key, or a Google Play upload-key reset. For "My location", add the `ACCESS_COARSE_LOCATION` and
`ACCESS_FINE_LOCATION` permissions to `android/app/src/main/AndroidManifest.xml`. `npm run android` builds, removes `dist/skiareas` (the app
fetches other ski areas from the website) and syncs. Raise `versionCode` before each upload.
