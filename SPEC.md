# SkiMapper: specification to rebuild it

The state of the project on 20 December 2026. Follow this to rebuild SkiMapper from an empty folder. The
README covers day-to-day use, and `.claude/skills/add-resort/SKILL.md` covers adding a resort.

## 1. Product

SkiMapper is Citymapper for ski resorts. You pick a **start** and a **destination** by slope or lift name,
or **My location** (GPS, the default start), and a **ski level** (green, blue, red, black). It suggests up to three routes made of lifts and slopes,
and never uses a slope harder than your level.

- **Screens:**
  - **Resort picker:** a search box at the top with suggestions as you type (verified resorts, then every
    OpenSkiData ski area), a grid of tiles for the verified ski areas, the resorts on this device.
  - **Plan:** the From and To fields, the level picker, live lift openings, the route options.
  - **Route detail:** a map with the route drawn in slope colours, and the steps one by one.
- **Route options:** Fastest, Easiest and Fewest lifts. When two modes give the same route, they share
  one card ("Fastest · Fewest lifts").
- **No route at your level:** the app says so, offers the easiest level that works, and, when live
  lift status is on, offers "Show the route with closed lifts".
- **Offline:** a downloaded resort is stored on the device and routes with no network.
- **Platforms:**
  - A web app (PWA) at https://skimapper.vercel.app.
  - An Android app, the same build wrapped with Capacitor, uploaded to Google Play by hand.
- **Verified resorts:** Tignes – Val d'Isère, Les 3 Vallées and Paradiski. Their data was checked against
  the official piste map. Any other ski area (about 4,100 with downhill runs) can be downloaded without
  that check.
- **Data source: OpenSkiData** (https://openskidata.org), the dataset behind OpenSkiMap.org, built daily
  from OpenStreetMap. SkiMapper hosts its own extract (§5a). It never calls Overpass or Nominatim, and
  never uses `tiles.openskimap.org`: OpenSkiMap forbids other apps from using its tiles. Credit:
  "OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL)".

**The rule above all others:** the resort's official piste map wins over the ski data (OpenSkiData,
which comes from OpenStreetMap, "OSM" below) for which slopes exist, their names, colours and direction,
and how they connect. The ski data only supplies geometry. The
resort's own lift list comes second: it keeps small lifts the map leaves out.

## 2. Stack

| Part | Choice |
|---|---|
| Language | TypeScript ~5.9, ES modules |
| UI | React 19, **HeroUI v3** (`@heroui/react`, `@heroui/styles` 3.2.9), Tailwind CSS 4 (`@tailwindcss/vite`), React Aria (a HeroUI peer) |
| Build | Vite 8, `@vitejs/plugin-react`, `vite-plugin-pwa` (service worker, manifest) |
| Map | Leaflet 1.9: OSM tiles plus the OpenSnowMap piste overlay (`tiles.opensnowmap.org/pistes`) |
| Storage | IndexedDB through `idb-keyval` (resort graphs, settings) |
| Android | Capacitor 9 (`@capacitor/core`, `/android`, `/app`), appId `com.skimapper`, minSdk 26, targetSdk 37 |
| Tests | vitest 4. `puppeteer-core` with the system Chrome for browser smoke tests |
| Hosting | Vercel: a static Vite build plus one Node function, `api/lift-status.ts` |
| Data | OpenSkiData daily GeoJSON, extracted by `tools/build_openskidata.py` into files hosted with the app |
| Tools | Python 3 scripts in `tools/` (ski data extract, official lists, comparisons), poppler `pdftoppm` for map PDFs |
| Runtime | Node 24+. JDK 21 for the Android Gradle build |

## 3. Repository layout

```
index.html                  Sets HeroUI dark mode from prefers-color-scheme before the first paint
vite.config.ts              react(), tailwindcss(), VitePWA (registered by hand, web only); base './'
capacitor.config.ts         appId com.skimapper, webDir dist
vercel.json, .vercelignore  Cache headers; an allowlist upload (never the keystore, maps or android/)
api/lift-status.ts          Vercel function: relays live lift openings (imports need .js extensions)
src/core/                   Framework-free logic, unit-tested
  model/model.ts            Levels, lift types, graph types, OSM tag mapping
  model/names.ts            fold() and key(): name normalisation (matches tools/compare_official.py)
  model/geo.ts              Distances, polyline lengths
  skidata/skidata.ts        Ski area files → nodes and tagged ways; the ski area index and its search
  graph/builder.ts          Builds the routable graph, applies overrides
  graph/overrides.ts        The overrides format
  graph/places.ts           PlaceIndex: named, pickable places and search
  graph/knownResorts.ts     The verified resorts, their tiles, resortDataVersion()
  routing/router.ts         Dijkstra, the three modes, plan()
  routing/travelTimes.ts    Ski, lift and walk times
  routing/summarizer.ts     Edges → readable steps
  status/                   Lift-status parsers (Lumiplan, Lumiplay) and matching
src/app/                    React app
  main.tsx, App.tsx         Entry point, theme sync, service worker, screen switch, toasts
  router.ts                 Hash routes #/, #/resorts, #/route/<n>; Android back button
  store.ts                  App state (useSyncExternalStore) and actions
  data/repository.ts        IndexedDB cache of resorts and settings
  data/download.worker.ts   Downloads and builds a graph off the main thread
  data/liftStatus.ts        Calls /api/lift-status, refreshes every 5 minutes; web only
  screens/                  ResortPickerScreen, PlanScreen, RouteDetailScreen
  components/               PlaceField (HeroUI ComboBox), LiftStatusTag (HeroUI Chip)
  styles.css                Tailwind + HeroUI imports, theme accent, ski-specific CSS
src/resorts/<id>/           official.json, overrides.json, lift-status.json (if there is a feed)
public/resorts/<id>/skidata.json  Each verified resort's ski data, cut by its bounds (overrides are checked against it)
public/skiareas/            index.json and <id>.json: every downhill ski area (OpenSkiData extract, ~25 MB)
maps/                       Official piste map PDFs (git-ignored, never shipped: the resort's copyright)
tools/                      Scripts (§9)
test/                       vitest tests (§10)
.claude/skills/add-resort/  The skill for adding, deploying or auditing a resort
android/                    The Capacitor Android project (signing key in git-ignored keystore.properties)
```

## 4. Data model (`src/core/model/model.ts`)

- **Levels:** `GREEN < BLUE < RED < BLACK < DOUBLE_BLACK`. A skier may use any slope at or below their level.
- **Scales** (`DifficultyScale`): each resort uses one, as its trail map does (`SCALE_LEVELS`):
  - `europe`: green, blue, red, black;
  - `north_america`: green circle, blue square, black diamond, double black diamond (no red).

  A graph's `scale` comes from the resort's `difficultyConvention` override, else from its bounds
  (`scaleAt`: centred in the United States, Canada or Mexico → North American; elsewhere European).
  Graphs saved before scales existed get one when loaded (`migrateScale`: a North American area saved
  unverified had its slopes read the European way, so blue → green and red → blue; its double blacks
  show as black until it is updated).
- **OSM `piste:difficulty` → colour:**

  | OSM | Europe | North America |
  |---|---|---|
  | novice | green | green |
  | easy | blue | green |
  | intermediate | red | blue |
  | advanced | black | black |
  | expert, freeride, extreme | black | double black |
  | no tag (`unknownLevel`) | red | black |

  No tag reads as one below the top, so beginners avoid it.
- **The level is read on the resort's scale** (`levelOn`): the saved level stays as the skier chose it,
  and a resort without that level uses the hardest of its own below it. A red skier is blue in North
  America; a double-black skier is black in Europe. Margins (the ×0.75 / ×0.9 speeds, the Easiest costs)
  count steps on the scale (`rankOn`), so black is one step above blue in North America.
- **Lift types and default speeds** (m/s):

  | Lift type | OSM value | Speed (m/s) |
  |---|---|---|
  | Cable car | `cable_car` | 10 |
  | Gondola | `gondola`, `mixed_lift` | 5 |
  | Chairlift | `chair_lift` | 2.5 (detachable 5, fixed 2.3) |
  | Drag lift | `drag_lift`, `t-bar`, `j-bar`, `platter`, `rope_tow` | 3 |
  | Magic carpet | `magic_carpet` | 0.8 |
  | Funicular | `railway=funicular` | 8 |

  Zip lines, goods lifts and other types aren't routable.
- **Graph:**
  - `nodes` (lat, lon);
  - `ways` (kind SLOPE or LIFT, name, difficulty, liftType, `durationS` from `aerialway:duration`,
    `detachable`, node list);
  - `edges` (from, to, way, lengthM). `way = -1` is a connector (a short walk or traverse);
  - `dataVersion`.

## 5. Building the graph (`src/core/graph/builder.ts`)

**Input:** the runs and lifts of a ski data file (§5a), as OSM-style ways: `piste:type=downhill` (but
not `area=yes`), `aerialway=*` and `railway=funicular`.

**Slopes and lifts:**
1. **Slopes:** one edge per pair of consecutive nodes, in drawing order (OSM draws pistes downhill).
2. **Lifts:** one edge from the bottom (first node) to the top (last node). A lift split into several
   OSM ways (tunnels, mid-stations) is chained into one ride.

**Connectors.** OSM slopes and lifts rarely share nodes, so the builder adds connectors. Defaults:
`snapRadiusM 40`, `stationRadiusM 350`, `stationSlackM 60`, `stationEndpointRadiusM 200`.
- Any node within 40 m of another way's node is linked to it, found through a spatial grid. A connector
  must leave an exit (a slope end or a lift top).
- Lift stations are linked to slope nodes up to 350 m away, because OSM often puts stations 100–300 m
  from the pistes. Only the closest slope nodes are kept: within 60 m of the nearest one.

**Overrides.** Corrections from `src/resorts/<id>/overrides.json` (format in `overrides.ts`) apply after
OSM is read:
- `difficultyConvention`: the resort's scale, `"europe"` or `"north_america"` (§4). Default: from the
  bounds. `tools/compare_official.py` reads it too (default from the data's extent). Official lists use
  `DOUBLE_BLACK` for double black diamonds and count them in `officialCounts.doubleBlack`.
- `renames`: OSM name → official name (slopes and lifts alike: where a slope and a lift share a name,
  rename by way id in `ways`).
- `unnamed`: OSM names the map doesn't use (pieces named after two runs, "Cabane, Lac"): their ways stay
  as unnamed links.
- `difficultyByName`: official name → official colour.
- `namesByColour`: one OSM name used for runs of different colours → the official name for each colour.
  This keeps working when OSM splits ways.
- `ways`: fixes by OSM way id: `name` (`""` removes it), `difficulty`, `reverse` (drawn uphill), `exclude`.
- `cutLinks`: junctions the data has and the map doesn't: `{a, b, near: [lat, lon], radiusM?}` (radius
  150 m by default). Where `a` and `b` share a node there, `b` gets its own copy, and connectors between
  them near that point are dropped, in both directions.
- `liftStops`: mid-stations, `{lift, near: [lat, lon]}`: riders board and leave the lift at its point
  closest to `near` (within 400 m). The lift gets one edge between every pair of stops; a leg takes its
  share of the tagged ride time by length. (Olympe 2 at Le Raffort, the Les Arcs funicular at Les Granges.)
- `twoWayLifts`: lift names also ridden downhill, between any two stops (Glaciers 1 at Paradiski, the
  Transval at La Clusaz, the Brévent–Flégère cable car).
- `extraLinks`: extra connections between the ends of two named places. They count as walks, which
  carry a time cost.
- `addedSlopes`: slopes the map has and OSM lacks. Each is drawn from an end of place `from` to an end
  of place `to` (`start` = slope top or lift bottom, `end` = slope bottom or lift top), through
  optional `via` points `[lat, lon]`. When a name covers several ways, it joins the closest pair of
  ends, or the ends closest to the `via` points.
  `toEnd: "nearest"` joins the closest point anywhere along `to`, for a slope that runs into the middle
  of another (Tignes: Creux → Diebold, 147 m short in the data).

**Data version.**
- `resortDataVersion(known)` hashes `[BUILDER_REVISION, bounds, overrides]`; `BUILDER_REVISION` is
  currently 5 (4: heights; 5: double blacks).
- A saved graph whose `dataVersion` differs is rebuilt when the resort is opened. If the rebuild fails,
  the old copy is kept.
- Raise `BUILDER_REVISION` whenever the way the builder applies overrides changes.

## 5a. The ski data (OpenSkiData)

- **Download:** `tools/download_openskidata.sh [dir]` fetches `ski_areas`, `runs` and `lifts` GeoJSON
  plus `metadata.json` from `tiles.openskimap.org/geojson/` (the files linked from openskidata.org;
  about 1 GB uncompressed). Terms: automated downloads at most **once a day**; the vector tiles must
  not be used. Keep downloads in their own folder and run Python on them with `-I`.
- **Extract:** `python3 -I tools/build_openskidata.py <dir>` (a few seconds, streams one feature per line):
  - keeps operating ski areas with downhill activity and a name; runs that are LineStrings, use
    `downhill` and are operating; operating lifts of a routable `liftType`;
  - groups features by the ski areas they belong to. Ski area ids are made stable from the upstream
    source (`osm-way-123`, `osm-relation-123`, `skimap-790`): OpenSkiData's own ids are content hashes
    that change daily;
  - cuts each verified resort by its bounds (read from `knownResorts.ts`) into
    `public/resorts/<id>/skidata.json`. A resort with `skiAreas` (stable ski area ids) keeps only the
    features of those areas plus those of no area, so neighbours inside the box are left out (Chamonix:
    Flaine, Plaine Joux and Megève pieces);
  - writes `public/skiareas/index.json` (id, name, places, country, bounds, run and lift counts,
    biggest first) and `public/skiareas/<id>.json`.
- **File format v2:** `{"v":2,"source","osmTimestamp","name","runs":[{o,n,d,c,h}],"lifts":[{o,n,t,s,x,c,h}]}`:
  `o` OSM way id (from `sources`, for overrides) or null, `n` name, `d` OSM difficulty, `t` lift type
  (OSM aerialway value or `funicular`), `s` duration in seconds, `x` detachable, `c` coordinates as
  delta-encoded integer micro-degrees `[lat0, lon0, dlat1, dlon1, …]`, `h` heights as delta-encoded
  integer decimetres, one per point (OpenSkiData's third coordinate, from a terrain model), left out
  when a point has none. Version 1 (no `h`) still loads, without heights. Heights make the files about
  35% larger (Tignes: 117 kB, 45 kB compressed); every run and lift of the six verified resorts has them.
- **Decoding** (`parseSkiData`): identical points become one node (junctions survive) and keep their
  height (`ele`, metres; the builder copies it to graph nodes, and gives `addedSlopes` via points
  heights interpolated between their ends), and features get
  OSM-style tags (`piste:type`, `piste:difficulty`, `aerialway`, `railway=funicular`,
  `aerialway:duration`, `aerialway:detachable`), so the builder is unchanged.
- **Refresh:** rerun both tools, run the tests (coverage thresholds catch regressions), redeploy.

## 6. Places and search (`src/core/graph/places.ts`, `model/names.ts`)

- **`fold(s)`:** lowercase, accents removed, œ→oe, æ→ae, punctuation becomes spaces.
- **`key(s)`:** `fold()` without lift-type prefixes (piste, télésiège, télécabine, téléski,
  téléphérique, funiculaire, tapis, funitel, TSD, TSF, TS, TCD, TC, TK, TPH… with an optional seat
  count) and without French articles (de, des, du, la, le, les, l, d). So "TSD6 Aiguille Rouge" → "aiguille
  rouge", and "Boulevard des Échauds" and "Bd Échauds" share a key.
- **A place** is the set of ways sharing a kind and a key. Ways of the same name more than 1.5 km apart
  become separate places, told apart by the nearest lift ("Mélèzes near Tetras").
- **Where a route starts and ends:**
  - Picking a lift starts or ends at its bottom station.
  - Picking a slope starts at its top. As a destination, the route ends where the slope starts.
- **`search(query, 30)`:** every word must appear in the folded name. Names that start with the query
  come first, then shorter names. An empty query lists places alphabetically.

**My location** (`src/core/graph/location.ts`):
- `locationPlace(graph, fix)` turns a GPS fix into a place with id `gps`, named "My location", whose
  `starts` are the routable nodes (used by an edge) nearest to it: the nearest one and any within 30 m
  more. A route from it starts at one of them; a route to it ends there.
- More than 500 m (plus the fix's accuracy) from every routable node: `tooFar`, with the distance, and the
  field says "You are 161 km from the slopes of …".
- `position` keeps the fix, its accuracy, the distance to the nearest node and a landmark there (a lift
  first, else a slope) for "At Anémone · GPS ±10 m".

## 7. Routing (`src/core/routing/`)

**Algorithm:** Dijkstra with a binary heap. A route may start from any start node of the From place and
end at any start node of the To place. Slopes above the skier's level are never used, and lifts in
`closed` (not running) are skipped.

**Gradients** (`gradient.ts`): `edgeGradients(graph)` gives every slope edge its drop per horizontal
metre, measured over the edge plus 40 m on each side along its run (one segment is too short for the
terrain model's error of a few metres). NaN for lifts, connectors, slopes without heights, and runs that
climb more than 10 m from top to bottom (suspect heights; their direction comes from the map audits).
The router computes them once per resort. A **flat** edge has a gradient under 3%; flat stretches of
100 m or more (`flatStretches`) are reported, shorter ones are crossed on momentum.

**Times** (`travelTimes.ts`; rough, tuned for sensible minutes):

| Step | Time |
|---|---|
| Skiing | horizontal length ÷ speed. Base speed by skier level: green 4, blue 6, red 7.5, black 9, double black 9.5 m/s. ×0.75 on a slope at your level, ×0.9 on one level below. With a known gradient, the speed is the lower of that (×`steepFactor`: slower from 15% for green, 25% blue, 35% red, 50% black, 70% double black, down to ×0.6) and what the gradient lets you glide (`glideCapMs`) |
| Lift | OSM `aerialway:duration` if tagged, else length ÷ lift speed. Plus a wait: 30 s magic carpet, 120 s drag lift, 180 s otherwise |
| Connector | 20 s + length ÷ 1.2 m/s |

Glide limits (m/s; interpolated; above 10% the level limits instead):

| Gradient | −5% | 0 | 2% | 4% | 6% | 8% | 10% |
|---|---|---|---|---|---|---|---|
| Skis | 1.2 | 2.2 | 3 | 4.2 | 6 | 8.5 | 12 |
| Snowboard | 0.9 | 1.1 | 1.5 | 2.8 | 4.8 | 7.5 | 12 |

Measured on 1,160 sample trips (Tignes, 3 Vallées, Paradiski, Serre Chevalier, red level), the average
fastest route got 3–5% longer than without heights.

**Snowboard** (`Rider`, `SNOWBOARD`): slower glide on flats (table above), and in every mode the time on
flat slope edges costs ×2.5, so routes avoid flats where another way exists. On those sample trips the
flat distance per route fell from 127 m to 10 m (3 Vallées) and 140 m to 2 m (Paradiski), for 2–3
more minutes.

**Costs by mode:**
- **Fastest:** time.
- **Easiest** (not at green level): a slope at your level costs time ×3, one level below ×1.3.
- **Fewest lifts:** each lift adds 900 s.

**`plan()`:**
- Runs the three modes.
- Merges identical routes, compared by their sequence of step kinds and names.
- Returns one of:
  - `found` with the options (time, lift count, hardest colour on the raw edges, flat stretches: `flatM`
    in all, `longestFlatM`);
  - `noRoute` with `levelThatWorks` and, if closed lifts block the route, `withClosedLifts`;
  - `alreadyThere`.

**Steps** (`summarizer.ts`):
- Consecutive edges on the same way merge into one step: "Take X", "Ski Y", "Short traverse".
- Short pieces fold into the step next to them: slopes under 200 m, unnamed slopes under 600 m,
  connectors under 60 m.
- Slope steps carry their flat stretches (`flatM`, `longestFlatM`), computed on the final steps.

## 8. App (`src/app/`)

**State.** `store.ts` holds one immutable `UiState`, read with `useSyncExternalStore`:
- level, resort, places, from, to, plan, `snowboard` (saved with the settings);
- loading and downloading flags, a message;
- `location`: which field is waiting for a GPS fix, and the last error and its field;
- cached resorts, lift status, include-closed-lifts.

Actions call the router synchronously.

**Downloading a resort** (`download.worker.ts`, a Web Worker):
- **Verified resorts** load `resorts/<id>/skidata.json`, bundled with the app. Other ski areas load
  `skiareas/<id>.json`. On the web both come from the app's own origin; the Android app doesn't bundle
  `skiareas/` (`npm run android` deletes it from `dist/`) and fetches it from https://skimapper.vercel.app.
- **Search** is local and suggests as you type (`suggestResorts` in `core/graph/resortSearch.ts`):
  - `skiareas/index.json` (~0.7 MB) is fetched once, when the search box first gets focus. Until it
    arrives, or if it can't be loaded, only verified resorts are suggested.
  - Verified resorts come first, matched by name, alias or village. An area inside a verified resort's
    bounds suggests that resort instead, if every query word starts a word of the area's name.
  - Then OpenSkiData areas (`searchSkiAreas`), up to 12 suggestions: name starting with the query, every
    word starting a word of the name, of a place, then words inside the name, inside a place ("les ar"
    → Les Arcs before Villars); biggest areas first in each group.
  - Picking a verified resort opens it (downloading it first if needed); picking another area downloads
    and opens it. Enter with no suggestion highlighted picks the first.
- **User-Agent:** every outside request uses `SkiMapper/0.2 (+https://skimapper.vercel.app)`, never
  personal details.

**Routing between screens.** Hash routes (`#/` plan, `#/resorts` picker, `#/route/<n>` detail) put
screens in the browser history. On Android, `@capacitor/app` maps the hardware back button to that history.

**Interface (HeroUI v3).**

Setup:
- `styles.css` starts with `@import "tailwindcss"; @import "@heroui/styles";` in that order.
- The accent is SkiMapper blue: `--accent: oklch(0.5 0.16 255)` in light mode, `oklch(0.72 0.13 250)` in
  dark mode.
- App CSS goes in `@layer components`. Unlayered rules such as a global `button {}` reset would override
  HeroUI.
- **Dark mode** follows the phone: a script in `index.html` adds `.dark` to `<html>` before the first
  paint, and `main.tsx` keeps `.dark` and `data-theme` in step with `prefers-color-scheme`.

Components by screen:
- **Resort picker:**
  - At the top, a `ComboBox` (`ResortSearch`) with `menuTrigger="input"` and `defaultFilter={() => true}`:
    each suggestion shows a ✓ (verified) or ⛷ (OpenSkiData), the name, and villages, country and counts.
  - An `Alert` with a `Spinner` while a resort downloads.
  - Tiles are `Card`s inside a `<button>`. Each has an SVG mountain on the resort's `tileSky` gradient,
    a status badge (Download, On device, Open) and a "✓ Checked against the official map" `Chip`.
  - "On this device" rows are `Card`s with icon `Button`s to update or delete.
- **Plan:**
  - The resort name is a ghost `Button` that opens the picker.
  - From and To are `PlaceField`s in a `Card`, with an icon `Button` to swap them.
  - The level is a single-selection `ToggleButtonGroup` showing the resort's scale (Green, Blue, Red,
    Black in Europe; Green, Blue, Black, "⚫⚫ Double" in North America), with the saved level read on it
    (`levelShown` in the store). Under it, a `ToggleButton` "🏂 Snowboard"
    ("· avoiding flats" when on).
  - A route card with flat stretches shows a "Flat 160 m" `Chip` (warning colour on a snowboard); a
    step in the route detail says "↔ Flat for 160 m: keep your speed" (or "you may have to push").
  - Lift status is a `Card` with a `Switch` for "Include closed lifts in routes". `Switch.Control` goes
    inside `Switch.Content` (the `<label>`), as in HeroUI's example: outside it, tapping the switch did nothing.
  - Each route option is a `Card` inside a `<button>`: modes, time, a strip of the steps in slope
    colours, a closed-lifts `Chip`, then lift count, hardest colour and step names.
  - "No route" is an `Alert` with action `Button`s.
- **Route detail:** a back `Button`, the Leaflet map (route in slope colours, lifts dashed, walks dotted,
  start and end markers), and the steps in a `Card` with a coloured bar per step.
- **Everywhere:**
  - Messages are `toast()` with a `Toast.Provider`.
  - Loading shows a `Spinner`.
  - Lift states are `Chip`s: Open (success), Opening (warning), Closed (danger).

**My location in the app** (`store.ts`, `data/geolocation.ts`):
- `useMyLocation(slot)` asks `navigator.geolocation` (high accuracy, 20 s timeout, fixes up to 30 s
  old), then sets From or To. Errors (not allowed, timeout, too far) show under that field.
- **Default start:** opening a resort with no start asks for a fix (quietly). A place picked meanwhile
  wins: a late fix never overwrites it. A saved "My location" start is not reused: a fresh fix is asked
  for; a saved "My location" destination asks for one too.
- The fix is updated when the app comes back to the foreground, if it is over a minute old, and by
  "Update" under the field.
- On the route map, the position is a blue dot with its accuracy circle, joined to the route by a dotted
  line.
- Android: when `android/` is regenerated, add `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION` to
  `AndroidManifest.xml`; Capacitor's WebView then asks for the permission.

The From/To field (`PlaceField`):
- A HeroUI `ComboBox` with controlled `items` from `places.search()` and `defaultFilter={() => true}`.
- `selectedKey` is the chosen place's id.
- **Pitfall:** don't pass `inputValue`. Only listen with `onInputChange`. A controlled input value makes
  the list reopen after a choice (the text changes from "claret" to "Claret").
- When the field shows the chosen place, the list offers every place, and the chosen one is added if
  missing. The place's icon and status chip sit over the input, positioned absolutely like the
  ComboBox's arrow.
- "📍 My location" is the first item while the field is empty or shows its choice, or when the text
  starts "my location", "location", "position", "gps" or "here". Choosing it calls `onLocate`.
- Erasing the text doesn't clear the place (React Aria sends a null selection): clearing it there
  remounted the field and dropped the focus, so typing a new name did nothing. The field is cleared on
  blur if left empty.
- Arrow keys, Enter and Escape come from React Aria (Escape restores the chosen place's name).

**Service worker.** It is registered on the web only (`registerSW({ immediate: true })`). The native app
unregisters any it finds. Vercel serves `index.html`, `sw.js` and the manifest with `max-age=0`, and
`/assets/*` as immutable.

## 9. Live lift openings (web only)

**The relay.** `GET /api/lift-status?resort=<id>` is a Vercel function. Resort feeds have no CORS and
some return HTML, so the function relays them as JSON. Responses are cached with
`public, max-age=60, s-maxage=300, stale-while-revalidate=600`. The app refreshes every 5 minutes.
`LIFT_STATUS_ENABLED` is false in the native app.

**Sources:**
- **Tignes:** the Lumiplan widget on tignes.net. It is a POST to `wp-admin/admin-ajax.php` with
  `action=get_lumiplan_data_pistes`, `station=all`, `type=details`, `saison=hiver`, `lang=fr_FR`.
  It returns HTML, parsed by `parseLumiplanLifts`.
- **Paradiski** and **La Clusaz:** the Lumiplay maps `49e0e3f9-d0a6-40c1-858e-6afeca4e7b75` and
  `e6173163-ed58-4409-98e8-c88d34e48599`, from
  `public.lumiplay.link/interactive-map/v1/map/<id>/staticPoiData` and `dynamicPoiData`. States:
  OPEN → Open, FORECAST → Opening, anything else → Closed.
- **Chamonix:** the Lumiplan bulletin `bulletinv3.lumiplan.pro/bulletin.php?station=chamonix` (HTML),
  parsed by `parseLumiplanBulletin`. States: opened → Open, delayed/scheduled → Opening, closed → Closed.
  The Aiguille du Midi, Mer de Glace and the Brévent 2000 funicular are in the feed, not in the app.
- **Serre Chevalier:** none. Its Digisnow widget pushes openings over MQTT on a websocket, which the
  relay doesn't speak.
- **The four North American resorts** (parsers in `src/core/status/northAmerica.ts`, plain GETs; lift
  types are read from the names: Tram, Gondola, Chair/Quad/Express, T-Bar, Carpet/Conveyor):
  - **Whitefish:** the snow report page `skiwhitefish.com/snowreport/`, its JSON-LD ItemList `#lifts`
    (Status Open / Closed, Operating Hours); "Terrain Parks" is skipped. Chair 10, the Heritage T-Bar
    and the Home Access Lift aren't listed.
  - **Jackson Hole:** the website's backend `jacksonhole-prod.zaneray.com/api/all.json`, `lifts`:
    OPEN → Open, FORECAST (before opening time) → Opening, anything else → Closed.
  - **Banff Sunshine:** the Lifts & Trails Report page (HTML), `node--type-lift` blocks: Open → Open,
    Standby → Opening, Closed → Closed.
  - **Lake Louise:** the resort's status app `ski-louise-status-page.vercel.app/api/ski-data` (XML),
    `<lift status="Open|Closed">` per `<area>`. Its `realtime` attribute reads Closed out of hours and
    isn't used.
- **Whistler Blackcomb** (`src/core/status/whistlerBlackcomb.ts`, `parseVailTerrainStatusHtml`): the
  terrain & lift status page `whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx`
  (Vail Resorts), which embeds `FR.TerrainStatusFeed`: Open → Open, OnHold and Scheduled → Opening,
  Closed → Closed.
- **Mammoth:** none. Its Mountain Report uses Alterra's MtnFeed widget, which reads `mtnpowder.com` with a
  bearer token from the site's configuration; credentials found in a website aren't used.
- **Never log in:** a feed that needs a login, token or key (even one embedded in the resort's website)
  is not used without the resort's agreement (Serre Chevalier's Digisnow MQTT, Mammoth's MtnFeed).

**Matching feed lifts to app lifts.** By `key()` and the feed's lift type. Exceptions go in
`src/resorts/<id>/lift-status.json`:
- `aliases`: feed name → app lift keys;
- `notInApp`: feed lifts the app doesn't have;
- `notInFeed`: app lifts the feed doesn't list.

**Permission.** These feeds are undocumented. Ask the resorts before relying on them.

## 10. Verified resorts

| Resort | Bounds (S, W, N, E) | Official list from | Coverage (data vs official list) |
|---|---|---|---|
| Tignes – Val d'Isère | 45.4, 6.855, 45.515, 7.08 | Lumiplan feed list (`tools/lumiplan_official.py`), corrected against the 2026-27 map (public.tignes.net PLAN_DES_PISTES.pdf) | 154/161 slopes, 71/72 lifts, no colour differences |
| Les 3 Vallées | 45.2, 6.48, 45.456, 6.68 | les3vallees.com lists (`tools/scrape_3vallees.py`), checked against the 2026-27 overview and 5 sector maps | 329/386 slopes, 146/158 lifts, no colour differences |
| Paradiski | 45.446, 6.621, 45.624, 6.892 | Lumiplay data (`tools/lumiplay_official.py`), checked against the 2026-27 Paradiski and La Plagne maps | 240/254 slopes, 126/129 lifts, no colour differences |
| Chamonix Mont-Blanc | 45.866, 6.722, 46.05, 6.978, plus `skiAreas` | Lumiplan bulletin (`tools/lumiplan_bulletin_official.py`), checked against the Compagnie du Mont-Blanc 2026-27 maps (valley, Brévent-Flégère, Grands Montets, Balme, Les Houches) | 105/124 slopes, 58/59 lifts, no colour differences |
| Serre Chevalier | 44.883, 6.481, 44.979, 6.638 | Digisnow map widget (`tools/digisnow_official.py`), colours read on the 2026-27 map image (`plan27.jpg`) | 80/80 slopes, 51/51 lifts, no colour differences |
| La Clusaz – Manigod | 45.85, 6.393, 45.918, 6.509 | Lumiplay data, checked against the 2026-27 map (`PLAN-Laclusaz-2027.jpg`) | 72/89 slopes, 46/49 lifts, no colour differences |

The official lists, overrides and audits were redone on 2026-12-20 against OpenSkiData, by one agent per
resort, each auditing the junctions of every lift-to-lift route (blue and black) against the maps.

Each resort is a `KnownResort` in `knownResorts.ts`: id, name, bounds, overrides, aliases (villages and
other names), 2–4 villages for its tile, official counts, `tileSky` gradient, optional `liftStatus`.

`official.json` format:
- `source` and `officialCounts`;
- `slopes`: name, colour, sector, optional `osmName`;
- `lifts`: name, type, sector;

**Fixes from the map audits** (2026-12-20; details in the README):
- **Tignes:**
  - Creux runs straight into Diebold (`addedSlopes` with `toEnd: "nearest"`); without it routes detour
    through Edelweiss. Edelweiss doesn't branch off the top of Creux (`cutLinks`, decided by the user on
    2026-12-20): no Val Claret → Les Gamelles option uses Edelweiss.
  - The 2026-27 map has **Joubarbe** (blue link Combe → Almes) and **La Verte** (green from the top of
    Bellevarde; OSM's "Mont Blanc" way 330486962), so both are kept, unlike the previous version. OSM's
    "Verte" on the turquoise band and "Verte, Mont Blanc" are "Ski tranquille Mont Blanc"; OSM's Joubarbe
    near Val Claret is the end of Isolée.
  - Gypaète (green) is drawn beside La Verte through 5 points read from the map.
  - Colours from the map: Crocus, Combe Folle, Face de Bellevarde, Marmottons, Tunnel black; Rabotch,
    Mélèzes, Mangard, Cugnaï red; Diebold, Traversée du Rogoney blue; Myrtilles, Pitots green.
  - Removed: freeride and off-piste ways (couloirs, Pays Désert glacier crossings, Vallée Perdue, Sache…),
    summer skiing (Termignon), race stadiums (Saxifrage is the Palafour stadium), private carpets.
  - Génépy starts at the Grande Motte cable car bottom; Œillet starts at the top of Palafour.
  - About 60 renames to the map's names (Coupe du Monde → OK, Trolles → Johan Clarey…).
- **Les 3 Vallées:**
  - Removed: 12 off-piste itineraries and couloirs, 6 reserved race stadiums, the Roc'n'Bob sledge run,
    the Jockeys in-run, the Courchevel ski-jump funicular and 3 pedestrian funiculars.
  - 40 renames ("Boulevard x" → "Bd x", Fred Covili, Niverolle…), 7 colours, `osmName` where the website
    splits a run the map names once (Fond, Cumin, Mauduit 1–3…).
  - The ridge from the Saulire and Pas du Lac tops to the col is blue (blue Courchevel → Méribel works);
    Sapins drawn from the map; Olympe 2 stops at Le Raffort (`liftStops`).
  - Every cross-valley link routes as on the maps; no green route crosses valleys.
- **Paradiski:**
  - Removed (117 ways): Tignes and La Rosière pieces, 32 private lifts, lift fragments, race stadiums,
    fun tracks, residence returns.
  - 78 renames and 228 colours by name to the map run each piece lies on (Champagny, Les Coches…).
  - Aiguille Rouge is black from the summit, red (Villaroger) lower down; Villaroger → Les Lys is skied.
  - Retour Lac Noir drawn (blue); Vallandry reachable in blue; the Vanoise Express works both ways.
  - The funicular stops at Les Granges (`liftStops`); Glaciers 1 is ridden both ways (`twoWayLifts`).
- **Chamonix** (added 2026-12-20): one resort with **four areas not linked by ski**: Brévent-Flégère
  (joined by the two-way Liaison cable car), Grands Montets, Balme (Le Tour and Vallorcine), Les Houches.
  Routes stay inside one area; the valley bus is not modelled.
  - Left out: the Aiguille du Midi, Montenvers – Mer de Glace, the Vallée Blanche and every freeride or
    off-piste itinerary, ski-touring pieces, the Point de Vue, Flaine and Plaine Joux pieces (`skiAreas`).
  - Map names: "TK"/"TSD" prefixes dropped, Les Chosalets split by way into Grand and Petit Chosalet,
    Grand Bois and the Col de Voza rope tow by way, La Poya's rope tows; colours from the map (Alpages
    red, Béchat blue, Friaz red, Stade at Balme red…).
  - The Floria drag lift was in the data twice, once drawn top to bottom: that copy is removed.
  - The runs from Planpraz and Flégère down to Chamonix and Les Praz are black, so Brévent ↔ Flégère
    through the valley needs black; between the mountain lifts blue is enough.
- **Serre Chevalier** (added 2026-12-20): Briançon to Le Monêtier, one area.
  - Left out: beginner areas, sledge runs, the Bois freeride, village carpets and kids' lifts.
  - Cibouït is two runs (`namesByColour`: Cibouït rouge, Cibouït noire); Route Aravet named by way, so the
    Aravet gondola keeps its name; eight OSM names covering two runs are `unnamed`.
  - École is assumed to be the drag lift OSM calls Chanteloube 1 (the widget has no position for it).
  - Briançon → Le Monêtier works at blue; the way back down into Briançon (Vauban, Luc Alphand) is red.
- **La Clusaz – Manigod** (added 2026-12-20): La Clusaz's five massifs and Manigod, one area.
  - Left out: La Giettaz beyond the Col des Aravis (inside the box but not on the map), Baby Chou, the
    Club des Oursons, the boardercross.
  - The Transval crosses the village both ways (`twoWayLifts`).
  - Two pairs of runs share a name with different colours (Gentianes, Éphémère) and two Dahu runs exist
    (La Clusaz and Manigod): the official list names them apart.
  - Colours follow Lumiplay where the map is hard to read (L'Envers blue, Eterlou black); Manigod's
    junctions were checked on the map by eye.

## 11. Adding or auditing a resort

Follow `.claude/skills/add-resort/SKILL.md`. In short:
1. Download the official piste map(s): `tools/fetch_piste_map.py find <page>` lists a page's PDF links,
   `get <id> <url>` (a PDF, or a JPG/PNG/WebP image, converted to PDF; render those at `--dpi 72`) saves it in `maps/<id>/` (git-ignored) and renders overlapping tiles, `zoom` renders
   a region at 600 dpi.
2. Read the map to consolidate the ski area: connected sectors and villages, links between sectors and
   their colour, official counts. `tools/find_ski_area.py` gives OpenSkiData's polygons: take the union
   covering the map's sectors, padded by 0.005–0.01°.
3. Add the `KnownResort` (bounds), then `tools/download_openskidata.sh` and `tools/build_openskidata.py`
   write `public/resorts/<id>/skidata.json` (and refresh every ski area).
4. Build the official list from the map, using Lumiplay data (`lumiplay_official.py`), a Lumiplan feed or
   bulletin (`lumiplan_official.py`, `lumiplan_bulletin_official.py`), a Digisnow widget
   (`digisnow_official.py`) or the website's lists for spellings, always checked against the map.
5. Run `tools/compare_official.py`, then write overrides until coverage is high and every colour matches.
6. **Audit the routes against the map:**
   `AUDIT_RESORT=<id> AUDIT_OUT=<dir> npx vitest run test/mapAudit.test.ts` writes `<id>-audit.txt`. It lists colour
   mismatches, OSM names not on the official list, and every junction routes use, by sector. Check each
   one on the map, fix, and run it again.
7. Live status if the resort has a feed (`tools/record_requests.mjs` finds it), then register the
   `KnownResort`, write `test/resort-<id>.test.ts`, report, and deploy once the user agrees.

Pitfalls the audits found:
- Name-wide fixes (`renames`, `difficultyByName`) also hit off-piste pieces that share the name:
  exclude those by way id first.
- One name can belong to two slopes: use `namesByColour` or `ways`.
- OSM may stop a slope short of the slope it runs into: add an `addedSlopes` piece.
- Write colours in full in summaries ("B" is both blue and black).
- Renames hit lifts too: a slope named after a lift (Aravet, Grand Bois) is renamed by way id.
- `key()` drops articles and accents: "Le Dahu" and "Dahu" are one name, so two runs that differ
  only by an article must be named apart in `official.json`.
- A box drawn around one resort often catches pieces of its neighbours: use `skiAreas`, or exclude by
  way when the neighbour isn't its own ski area (La Giettaz).
- Zoom on the map before overriding a colour: small crops mislead.

## 12. Tests (`npm test`)

| File | What it checks |
|---|---|
| `test/core.test.ts` | Names, difficulty and lift mapping, graph building and snapping, level filter, closed lifts, modes, step merging, place search |
| `test/skidata.test.ts` | Ski data decoding, shared junction nodes, the ski area index and its search |
| `test/location.test.ts` | My location on Tignes: nearest routable points and landmark, routes from and to it, too far, accuracy |
| `test/liftStatusNorthAmerica.test.ts` | The four North American parsers on saved answers, and for each resort: every feed lift matched, every lift with a status except `notInFeed` |
| `test/scale.test.ts` | Scale from location, OSM difficulties on each scale, saved level read on the scale, old saved North American areas migrated; Jackson Hole: Corbet's Couloir is double black and never used at black level; Tignes: double black reads as black |
| `test/gradient.test.ts` | Heights in files v2 (v1 still loads), smoothed gradients, glide and steep limits, skis over a short flat vs a snowboard on a longer way; on Tignes: heights present, known flats found, a snowboard never makes a route impossible |
| `test/resortSearch.test.ts` | Resort search suggestions on the real index: verified resorts first, areas inside them, word-start ranking, offline |
| `test/liftStatus.test.ts` | The Lumiplan and Lumiplay parsers on saved fixtures |
| `test/resort-<id>.test.ts` | One per verified resort, using `test/verified.ts` (`checkCoverage`, `checkReachable`): coverage thresholds and no colour differences against `official.json`, reachability from each village's main lifts, sample routes from the map (some must fail at a level), removed names, the resort's specific fixes, and lift-status matching (`notInApp`, `notInFeed`) |
| `test/mapAudit.test.ts` | The audit tool: skipped unless `AUDIT_RESORT` is set |

Helpers: `test/helpers.ts` (`loadResort` builds a verified resort from its `skidata.json`, `place`).
Current result: 136 passed, 1 skipped.

**Browser smoke test.** Run `node tools/smoke_test.mjs "<tile name>" [--url URL] [--lift-status]`.
It opens the site in headless Chrome like a first-time visitor, taps the tile, waits for the plan
screen, counts suggestions in the From ComboBox, optionally waits for lift status, and saves a
screenshot.

## 13. Build, deploy, release

```sh
npm install
npm test && npm run build                 # tsc -b && vite build → dist/
npx vercel deploy --prod --yes            # web: https://skimapper.vercel.app
JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm run android:bundle
                                          # build, cap sync android, gradlew bundleRelease → signed .aab
node tools/smoke_test.mjs "Tignes" --lift-status
```

- **Vercel:** functions need `.js` extensions in their imports. `.vercelignore` is an allowlist.
- **Android:**
  - Raise `versionCode` in `android/app/build.gradle` before each Play upload (currently 2), and upload
    the `.aab` by hand.
  - The signing password lives only in the git-ignored `android/keystore.properties`.

## 14. Constraints

- Never send personal details (name, email) to outside services; use the generic User-Agent.
- Never print or commit the keystore password.
- Official map PDFs stay out of the repository and the app, because the artwork belongs to the resorts.
- Lift-status feeds are undocumented: get the resorts' permission before relying on them.

## 15. Known issues

- On a return visit opened directly on `#/resorts`, tapping a resort within about a second, while the
  last resort is still reopening on its own, can leave the app on the loading spinner. A normal return
  visit is fine. The bug predates HeroUI.
- HeroUI ships styles for all its components: the CSS is about 52 kB compressed.
- Junction audits checked every walk of 60 m or more and every junction between named runs; the
  junctions where unnamed OSM pieces meet at shared nodes (about 450 in Tignes, 700 in Les 3 Vallées)
  were not checked one by one. To look at: Collet's direction (Tignes, the map's arrow may disagree), a
  short Fontaine Froide link from mid-Collet, and 7 walks of 120–267 m between Paradiski lift stations.
  Paradiski's Champagny inset was checked by eye only.
- One OSM way can't be split into two official slopes, so "Bas" pieces drawn together with the upper
  run are missing (Levasset, Mira, Edmond Blanchoz, Montalbert, Fornelet Bas at Paradiski; Stade
  Olympique inside Face de Bellevarde at Tignes).
- Still missing from the data: Tignes: Dépôt, Les Chartreux, Alpha Park Junior, Balmes carpets, fun
  zones. Les 3 Vallées: beginner and fun zones, snowparks, stadiums, names no map draws, St Martin blue
  and green, 12 magic carpets. Paradiski: beginner areas, Jarsey, Bijolin, Dos Rond, Bosse de la Flamme,
  Roc; lifts Glaciers 1 - Retour Roche de Mio, Indiens, Azure.
  Chamonix: the village beginner areas (La Vormaine, Les Planards…), short runs the data doesn't name;
  the Brévent 2000 funicular. La Clusaz: beginner runs at Beauregard and Manigod, Candide Thovex,
  Bergerie; lifts Mélèzes, Flocons, Cabeau.
- Chamonix: Piste à Léon and the Grand Bois stadium (Les Houches) can't be reached: the data's Bellevue
  drag lifts stop short of them. Serre Chevalier has no live lift status (Digisnow MQTT).
- The three resorts added on 2026-12-20 were audited by one pass over the walks of 60 m or more; the
  remaining walks (most under 200 m, at lift stations) were not each checked on the map.
