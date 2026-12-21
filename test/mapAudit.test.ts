// The map audit tool (skipped unless AUDIT_RESORT is set):
//   AUDIT_RESORT=<id> AUDIT_OUT=<dir> npx vitest run test/mapAudit.test.ts
// Writes <dir>/<id>-audit.txt: colour differences and missing names against official.json, names in the
// data that aren't on the official list, then every junction the fastest lift-to-lift routes use (at
// blue and black), busiest first, with walks of 60 m or more flagged. Check each one on the map.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { isConnector, type SkiLevel } from '../src/core/model/model'
import { key } from '../src/core/model/names'
import { loadResort } from './helpers'
import { coverage, loadOfficial } from './verified'

const id = process.env.AUDIT_RESORT
const out = process.env.AUDIT_OUT ?? '.'

test.skipIf(!id)('map audit', () => {
  const r = loadResort(id!)
  const official = loadOfficial(id!)
  const g = r.graph
  const c = coverage(r, official)
  const officialKeys = new Set([...official.slopes, ...official.lifts].map((e) => key(e.osmName ?? e.name)))
  const extra = [...new Set(g.ways.filter((w) => w.name && !officialKeys.has(key(w.name))).map((w) => `${w.kind === 'LIFT' ? 'lift' : 'slope'} ${w.name}`))].sort()

  const label = (way: number) => (way < 0 ? 'walk' : `${g.ways[way].name ?? `unnamed ${g.ways[way].kind.toLowerCase()} osm ${g.ways[way].osmId}`}`)
  const junctions = new Map<string, { count: number; at: string; walkM: number }>()
  const lifts = r.places.places.filter((p) => p.kind === 'LIFT')
  for (const level of ['BLUE', 'BLACK'] as SkiLevel[])
    for (const a of lifts)
      for (const b of lifts) {
        if (a === b) continue
        const path = r.router.shortestPath(a.starts, new Set(b.starts), level, 'FASTEST')
        if (!path) continue
        for (let i = 0; i + 1 < path.length; i++) {
          const e = g.edges[path[i]]
          const next = g.edges[path[i + 1]]
          if (e.way === next.way && !isConnector(e)) continue
          // A junction: from one way to another, possibly through a walk.
          let j = i + 1
          let walk = 0
          while (j < path.length && isConnector(g.edges[path[j]])) walk += g.edges[path[j++]].lengthM
          if (j >= path.length || isConnector(e)) continue
          const k = `${label(e.way)} → ${label(g.edges[path[j]].way)}`
          const p = g.nodes[e.to]
          const prev = junctions.get(k)
          junctions.set(k, { count: (prev?.count ?? 0) + 1, at: `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`, walkM: Math.max(prev?.walkM ?? 0, Math.round(walk)) })
        }
      }

  const lines = [
    `Map audit of ${id} — ${new Date().toISOString()}`,
    `Slopes found ${(c.slopeShare * 100).toFixed(1)}%; lifts missing ${c.missingLifts.length}`,
    '',
    `Colour differences (${c.colourGaps.length}):`, ...c.colourGaps.map((n) => `  ${n}`),
    `Missing slopes (${c.missingSlopes.length}):`, ...c.missingSlopes.map((n) => `  ${n}`),
    `Missing lifts (${c.missingLifts.length}):`, ...c.missingLifts.map((n) => `  ${n}`),
    `Names not on the official list (${extra.length}):`, ...extra.map((n) => `  ${n}`),
    '',
    `Junctions used by lift-to-lift routes (${junctions.size}), busiest first; [WALK] = walk of 60 m or more:`,
    ...[...junctions.entries()].sort((a, b) => b[1].count - a[1].count).map(([k, v]) => `  ${v.walkM >= 60 ? '[WALK ' + v.walkM + ' m] ' : ''}${k}  ×${v.count}  at ${v.at}`),
  ]
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${id}-audit.txt`), lines.join('\n') + '\n')
})
