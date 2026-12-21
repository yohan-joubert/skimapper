---
name: add-resort
description: Add a new verified ski resort to SkiMapper end to end. Download the resort's official piste map and use it to define the ski area (its villages, sectors and bounds), its official slope and lift list, and the corrections that make the OpenSkiData (OpenStreetMap) route graph follow the map (names, colours, directions, junctions). Then wire up its live lift status (always part of adding a resort, including the parser for a new feed format), add its tile and tests, and deploy. Use when the user asks to add, verify, audit or correct a resort (e.g. "add Les Arcs", "add Serre Chevalier", "check the routes against the map").
---

# Add a verified resort

Goal: the resort appears as a tile in the resort picker, its routes follow the official piste map,
it shows live lift openings from the day it goes live, and it is live on https://skimapper.vercel.app.
Live lift status is part of the job, not a follow-up: a resort is not finished while it publishes lift
openings that the app doesn't read.

## The rule: the official piste map is the source of truth

The ski data (OpenSkiData, built from OpenStreetMap: "OSM" below) only supplies geometry: where slopes and
lifts are, and their lengths. **Whenever OSM and the current season's official piste map disagree, the map
wins.** That covers which slopes exist, their names, colours and direction, and above all how they connect:
which slope runs into which, and which lift a slope reaches. Never defend a route because OSM supports it.
Check the map and make the graph follow it.

Order of authority:
1. The official piste map of the current season.
2. The resort's own data (lift-status feed, Lumiplay map, website lists). These may list small lifts the
   map is too small-scale to draw (carpets, kids' drag lifts): keep those.
3. OSM, for anything neither of the above contradicts.

Examples to copy from:
- **Tignes – Val d'Isère:** list from a Lumiplan feed, corrected on the PDF map; `cutLinks`.
- **Les 3 Vallées:** several valleys, several sector maps, lists scraped from the website.
- **Paradiski:** Lumiplay map; `liftStops` (mid-stations) and `twoWayLifts`.

Read SPEC.md §5a ("The ski data"), §10 ("Verified resorts") and the README first.

Work from the repository root. Keep personal details (the user's name, email) out of every request to
outside services; tools use the generic User-Agent `SkiMapper/0.2 (+https://skimapper.vercel.app)`. Run
any Python that reads downloaded files with `python3 -I`. Write scratch scripts and renders in the
session's scratchpad, not in the repository.

## 0. Agree on the scope with the user

Ask only what the request leaves open:
- **Which area.** Connected areas become one resort, so routes can cross them (Les 3 Vallées = Val
  Thorens + Les Menuires + Méribel + Courchevel + Orelle). For example, does "Les Arcs" mean Les Arcs
  alone, or all of Paradiski? The map settles what is connected (step 2).
- **The map,** if the user already has one (a PDF, or a link). Otherwise find it (step 1).

Pick the resort id: lowercase ASCII words joined by hyphens, e.g. `les-arcs`. It names every file below.

## 1. Download the official piste map

Find the current season's (2026-27) map on the resort's site or the tourist office's: look for "plan des
pistes", "piste map", "trail map", "plan du domaine". Big areas often publish an overview plus one map
per sector or valley: get them all. The overview shows the links between sectors; the sector maps show
the names and the junctions.

```sh
python3 -I tools/fetch_piste_map.py find "<resort page that links to the map>"      # lists PDF links
python3 -I tools/fetch_piste_map.py get <id> "<PDF or image URL>" [--area <sector>] [--grid 4x3]   # images: add --dpi 72
```

`get` saves `maps/<id>/piste-map-2026-27[-<sector>].pdf` and renders it as overlapping tiles at 200 dpi.
It prints each tile's path and the page region it covers, as fractions of the page. `maps/` is
git-ignored and excluded from deploys: the artwork belongs to the resort. Never commit, ship or publish
the PDF or its renders.

If the map isn't a direct PDF:
- **Viewer** (Calameo, Issuu): look on the same page for a "download" link, or on another site of the
  resort.
- **Image only:** save it in `maps/<id>/` and read it with the Read tool.
- **Lumiplay interactive map** ("plan interactif", `public.lumiplay.link`): see step 3. It gives names
  and colours, but still get a PDF for the junctions.

If there is no official map at all, stop and tell the user: the resort can't be verified. It is already
usable from the plain OpenSkiData data through the picker's search.

## 2. Read the map and consolidate the ski area

Read every tile with the Read tool, starting with the legend and the overview. Zoom wherever labels or
lines are small, because a wrong reading becomes a wrong route:

```sh
python3 -I tools/fetch_piste_map.py zoom maps/<id>/<file>.pdf <page> <x0> <y0> <x1> <y1>   # 600 dpi
python3 -I tools/fetch_piste_map.py tiles maps/<id>/<file>.pdf --grid 6x4                  # finer grid
```

**Reading the map:**
- **Legend first.** On French maps:
  - blue and red lines are blue and red slopes;
  - a **solid black line with a lowercase label** is a black slope;
  - a **dotted black line** is a naturide (patrolled, ungroomed black);
  - **dashed lines** are itineraries or off-piste: leave them out;
  - a black line with a **CAPITAL label and a chair icon** is a lift, with the icon at its bottom;
  - dotted red outlines are race stadiums;
  - coloured outlines are zones ("Ski tranquille", beginner areas).
- **Arrows** on a slope show its direction.
- When you summarise, write colours in full: "B" could mean blue or black.

**From the map, write down in the scratchpad (`<scratchpad>/<id>/domain.md`):**
- **The ski area:**
  - every sector and village the map shows as connected by lifts and slopes;
  - the links between sectors: which lift or slope, and at which colour a skier can cross;
  - anything shown but not connected (a separate beginner area, a valley shuttle).

  This defines the resort: one verified resort per connected area. A separate area on the same map is
  either left out or becomes its own resort; ask the user.
- **Main villages and lift bases** (2–4 for the tile), plus every name people search for (aliases).
- **The official counts per colour and of lifts,** if the map prints them (usually in a corner).

Then find the area's bounds:

```sh
python3 -I tools/find_ski_area.py "<a village of the resort>"
```

It searches the OpenSkiData index (`public/skiareas/index.json`) and lists ski areas with their bounds
and run and lift counts. OpenSkiData may split the area in several polygons, or merge it with a
neighbour. Take the **union of the polygons covering every connected sector the map shows** and nothing
else. Pad it by about 0.005–0.01° so valley lifts and villages fall inside. A neighbour's slopes inside
the box are excluded in step 5 (like Tignes' pieces inside Paradiski's box).

## 3. Build the official list (`src/resorts/<id>/official.json`)

The map is the reference. A text source saves typing and gives exact spellings, but always check it
against the map: feeds and website lists miss slopes (Tignes' blue "Col" was missing), keep closed or
renamed ones, and add stadiums and zones. Sources, best first:

1. **Lumiplay interactive map:** `python3 -I tools/lumiplay_official.py <map id> <id>`.
2. **Lumiplan bulletin** (`bulletinv3.lumiplan.pro/bulletin.php?station=<station>`, Chamonix):
   save the page, then `python3 -I tools/lumiplan_bulletin_official.py <page.html> <id>
   [--skip-sectors "<sector>,…"]`.
3. **Digisnow map widget** (`<resort>.digisnow.app`, Serre Chevalier): save the widget's config with
   `tools/record_requests.mjs`, then `python3 -I tools/digisnow_official.py … --config <config.json>
   --colours <map-colours.json>`. The widget has no colours for some runs: read them on the map and put
   them in `src/resorts/<id>/map-colours.json`.
4. **The resort's lift-status feed or website lists:** see `tools/lumiplan_official.py` and
   `tools/scrape_3vallees.py`, and write a scraper like them if needed.
5. **The map alone,** read sector by sector.

Make sure every slope and lift drawn on the map is in the list, with the map's colour and its sector.
Note what the source lists but the map doesn't draw: drop slopes the map doesn't have, and keep small
lifts the map is too small-scale to show.

Format:

```json
{
  "source": "Where the list comes from (URL, PDF and season)",
  "officialCounts": { "green": 0, "blue": 0, "red": 0, "black": 0, "lifts": 0 },
  "slopes": [{ "name": "Official name", "colour": "GREEN|BLUE|RED|BLACK", "sector": "Area", "osmName": "only if OSM differs" }],
  "lifts": [{ "name": "Official name", "type": "CHAIR_LIFT|GONDOLA|CABLE_CAR|DRAG_LIFT|MAGIC_CARPET|FUNICULAR", "sector": "Area" }]
}
```

For several valleys, give each entry its valley as `sector`. Use `osmName` where a list splits a run that
the map names once.

## 4. Extract the ski data

Add the resort to `src/core/graph/knownResorts.ts` with its `id`, `name` and `bounds` (step 8 completes
the entry): the extractor reads the bounds from there. Then:

```sh
DIR=$(tools/download_openskidata.sh)          # at most once a day (OpenSkiData's terms)
python3 -I tools/build_openskidata.py "$DIR"
```

If the box catches a neighbour's pieces (Chamonix's box reaches Flaine and Plaine Joux), add
`skiAreas: ['osm-way-…', …]` to the entry, with the stable ids `find_ski_area.py` prints for the resort's
own areas: the extractor then keeps only their features and those of no area. A neighbour that isn't its
own ski area (La Giettaz next to La Clusaz) is excluded by way in step 5.

This writes `public/resorts/<id>/skidata.json`, which the app ships and the tests read, and refreshes the
other areas in `public/skiareas/`. Never use `tiles.openskimap.org`: OpenSkiMap forbids other apps from
using its tiles.

## 5. Make the data follow the map (`src/resorts/<id>/overrides.json`)

Start with `{}`, then compare and fix in a loop until the report is clean:

```sh
python3 -I tools/compare_official.py src/resorts/<id>/official.json public/resorts/<id>/skidata.json \
  --overrides src/resorts/<id>/overrides.json --verbose
```

The overrides (full reference in SPEC.md §5):

| Key | Use for |
|---|---|
| `difficultyConvention` | `"north_america"` (green circle, blue square, black diamond, double black; OSM easy → green, intermediate → blue, advanced → black, expert → double black) or `"europe"`. Defaults from the bounds; set it for clarity in North America. Use `DOUBLE_BLACK` in `official.json` for double black diamonds |
| `renames` | OSM name → the map's name (slopes **and** lifts: rename by way when they share one) |
| `unnamed` | OSM names the map doesn't use ("Cabane, Lac"): those ways stay unnamed links |
| `difficultyByName` | the map's colour, for every piece with that name |
| `namesByColour` | one OSM name used by two runs of different colours |
| `ways` | per OSM way: `name` (`""` removes it), `difficulty`, `reverse`, `exclude` |
| `addedSlopes` | a slope or link the data lacks (`toEnd: "nearest"` joins the middle of a run) |
| `extraLinks` | a connection between two named places that snapping misses |
| `cutLinks` | a junction the data makes and the map doesn't have |
| `liftStops` | a lift's mid-station: `{lift, near: [lat, lon]}` |
| `twoWayLifts` | lifts that also carry skiers down |

**Consolidate:**
- **Remove what the map doesn't show** (`ways` with `exclude`):
  - off-piste itineraries (OSM freeride);
  - race stadiums;
  - summer-ski runs and lifts;
  - unmarked variants;
  - private ski-school lifts;
  - the neighbouring resort's pieces inside the box.

  Exception: small lifts listed in the resort's own feed.
- **Names:** every slope and lift carries the map's name, so searches match the signs. Name zones after
  the map ("Ski tranquille Mont Blanc", not "La Verte").
- **Colours:** no piece of an official slope may be easier than the map's colour (a red piece of the black
  Crocus let red skiers onto it). Beware: name-wide fixes (`difficultyByName`, `renames`) hit every piece
  with that name. In Tignes, an off-piste glacier crossing called "Pays Désert" turned blue. Exclude such
  pieces by way id first.
- **Same name, different slopes** (Coqs at Arc 1800 and at Aime 2000): use `namesByColour` or `ways`.
  Names are compared without accents or articles ("Le Dahu" = "Dahu"), so give two such runs distinct
  names in `official.json` ("Dahu (Manigod)").
- **Zoom before changing a colour** (`fetch_piste_map.py zoom`): on small crops blue looks black and red
  looks orange. Twice a colour read on a small crop was wrong and the data was right.
- **Directions:** follow the map's arrows (`ways` with `reverse`).
- **Connections:**
  - A slope that stops short of the one it runs into gets an `addedSlopes` piece. For example, OSM's
    Creux stopped 150 m short of Diebold, so routes detoured over Edelweiss.
  - A junction the map doesn't have gets a `cutLinks` entry.
  - A mid-station gets a `liftStops` entry.

Prefer name-based fixes to way ids, because OSM splits ways over time. Main slopes and all main lifts
must be found. Snowparks, stadiums, children's areas and carpets missing from OSM are acceptable.

## 6. Audit every route against the map

Coverage numbers are not enough: check what the routes actually do.

```sh
AUDIT_RESORT=<id> AUDIT_OUT=<scratchpad>/audit npx vitest run test/mapAudit.test.ts
```

It routes between every pair of lifts at blue and black and writes `<id>-audit.txt` with:
- colour differences and missing names against `official.json`;
- names in the data that aren't on the official list. For each one, rename it, keep it, or exclude it;
- every junction "A → B" the routes use, busiest first, with its position, and walks of 60 m or more
  flagged `[WALK]`.

Check **every** junction on the map, sector by sector: zoom on its position (compare it with the map's
landmarks: lift bottoms, villages, summits).
- Does B really start where A ends: slope into slope, slope to a lift's bottom, lift top to a slope?
- Is each walk real, between the stations of one base area?
- Can a skier cross between sectors at the colour the map says, and no lower? Plan a few routes at green
  and blue to check.

Fix what's wrong (step 5), rerun, and repeat until every junction matches the map. When the user reports
a wrong route, start from the map, then audit the whole sector around it.

## 7. Live lift openings (always: find the feed and wire it up)

Every resort gets live lift status in the same change that adds it. Do this step fully even when
another agent or step covers the map work; don't leave a feed "saved for later".

**Find the feed.** Start from the resort's lift/trail status page ("lift status", "lifts & trails",
"snow report", "ouvertures temps réel", "remontées ouvertes") and record what it loads:

```sh
node tools/record_requests.mjs "<openings page URL>"
```

Prefer, in order: a JSON or XML feed the page calls; data embedded in the page (JSON-LD, a JSON script);
the server-rendered HTML itself. Pick a plain GET when one exists.

**Connect it** in `api/lift-status.ts` (`SOURCES`), reusing a parser when the provider is known:

| Provider | Example | Source |
|---|---|---|
| Lumiplan widget on WordPress (POST `admin-ajax.php`, `action=get_lumiplan_data_pistes`) | Tignes | `lumiplanWordpress('<site>/wp-admin/admin-ajax.php')` |
| Lumiplan bulletin (`bulletinv3.lumiplan.pro/bulletin.php?station=…`) | Chamonix | `lumiplanBulletin('<station>')` |
| Lumiplay map (`public.lumiplay.link/interactive-map/v1/map/<map id>/…`; `?lang=fr` required) | Paradiski, La Clusaz | `lumiplay('<map id>')` |
| Zaneray website backend (`<resort>-prod.zaneray.com/api/all.json`) | Jackson Hole | `page(url, (t) => parseZaneray(JSON.parse(t)))` |
| JSON-LD ItemList `#lifts` in a page | Whitefish | `page(url, parseSkiWhitefishHtml)` |
| Drupal `node--type-lift` blocks in a page | Banff Sunshine | `page(url, parseSkiBanffHtml)` |
| XML `<lift name status>` | Lake Louise | `page(url, parseSkiLouiseXml)` |

**A new format: write the parser.** Add a function to `src/core/status/` (one file per provider family,
like `northAmerica.ts`) that returns `{ updatedAt, lifts: LiftStatusEntry[] }`:
- no runtime imports (only `import type … from './lumiplan.js'`): the Vercel function runs the file as
  plain ESM, and imports it with a `.js` extension;
- states: running → `OPEN`; scheduled later today, standby, "forecast" → `EXPECTED`; anything else →
  `CLOSED`. Use the day's opening, not a "running right now" flag that reads closed out of hours;
- `type`: a word `feedLiftType()` reads (Télésiège, Télécabine, Téléphérique, Téléski, Tapis,
  Funiculaire), from the feed's type or the lift's name; skip entries that aren't lifts (terrain parks);
- `hours` and `sector` when the feed has them; HTML entities decoded, whitespace collapsed.
If the feed needs something the relay can't do (a login, a websocket, MQTT), stop there and tell the
user; that is the only case where the resort ships without live status.

**Then, for every feed:**
- save one answer as `test/fixtures/<provider>-<id>-<date>.<ext>`;
- write `src/resorts/<id>/lift-status.json`: `source` (URL, method, format, states), `aliases` (feed
  name → app lift keys, where `key()` alone doesn't match: looked up folded in full, then as a key),
  `notInApp` (feed lifts the app doesn't have), `notInFeed` (app lifts the feed doesn't list);
- set `liftStatus` on the resort's `KnownResort` (step 8);
- add the resort to a lift-status test (like `test/liftStatusNorthAmerica.test.ts`): the parser reads
  the fixture (lift count, one lift's state and hours), every feed lift is matched except `notInApp`,
  and every app lift has a status except `notInFeed`;
- call the relay against the real feed once, e.g. a throwaway vitest file that imports `GET` from
  `api/lift-status.ts` and requests `?resort=<id>`: it must answer 200 with every lift.

These feeds are not public APIs: tell the user to ask the resort for permission before relying on one.
Lift status stays web-only (`LIFT_STATUS_ENABLED`).

## 8. Register the resort and its tile

In `src/core/graph/knownResorts.ts`, import `src/resorts/<id>/overrides.json` and `lift-status.json`, and
complete the `KnownResort`:
- `overrides` (cast `as unknown as ResortOverrides`);
- `aliases`;
- `villages` (2–4, from step 2);
- official counts (from `official.json`);
- `tileSky` (a gradient unlike the other tiles);
- `liftStatus` (step 7).

Add it to `KNOWN_RESORTS`. The picker tile is built from this entry.

## 9. Tests

Write `test/resort-<id>.test.ts` like `test/resort-paradiski.test.ts`, with the helpers in
`test/verified.ts`:
- `checkCoverage`, with thresholds just under what the resort reaches now and no colour differences;
- `checkReachable` from a main lift in each village;
- the sector links from step 2, as sample routes;
- at least one route that must fail at green, if the map has no green way across;
- every fix from steps 5–6: the corrected routes' steps, and removed names staying absent.

```sh
npx tsc -b && npm test && npm run build
```

Everything must pass. Phones rebuild saved verified resorts when their overrides change. If you change how
the builder works, raise `BUILDER_REVISION` in `knownResorts.ts`.

## 10. Report, then deploy when the user agrees

Report to the user:
- the map(s) used (URLs and season);
- the sectors the resort covers and how they connect;
- coverage (slopes and lifts found against the official list);
- what the audit changed (removed, renamed, recoloured, connected);
- what is missing and why;
- anything uncertain on the map;
- live lift status: the source, how many lifts it reports open right now, `notInApp` / `notInFeed`,
  and that it needs the resort's permission.

Update the README and SPEC.md §10 (resort table and fixes) and §15 (what's missing). **Ask before
deploying to production.** Then:

Pushing to `main` on GitHub deploys to production (the repository is connected to Vercel), so commit
and push only once the user agrees:

```sh
git push origin main          # deploys; or: npx vercel deploy --prod --yes --archive=tgz
curl -s "https://skimapper.vercel.app/resorts/<id>/skidata.json" -o /dev/null -w "%{http_code}\n"   # 200
curl -s "https://skimapper.vercel.app/api/lift-status?resort=<id>" | head -c 300                     # lifts
node tools/smoke_test.mjs "<name on the tile>" --lift-status
```

Show the user the smoke test's screenshot. Android: the `android/` project must be regenerated
(`npx cap add android`) before a Play build. Don't upload to Play yourself; remind the user to raise
`versionCode`.
