import { describe, expect, test } from 'vitest'
import { parseSkiAreaIndex, parseSkiData, searchSkiAreas } from '../src/core/skidata/skidata'

/** Delta-encodes [lat, lon] points into integer micro-degrees, as tools/build_openskidata.py does. */
function encode(pts: [number, number][]): number[] {
  const out: number[] = []
  let plat = 0
  let plon = 0
  for (const [lat, lon] of pts) {
    const a = Math.round(lat * 1e6)
    const b = Math.round(lon * 1e6)
    out.push(a - plat, b - plon)
    plat = a
    plon = b
  }
  return out
}

describe('ski data files', () => {
  const file = JSON.stringify({
    v: 1,
    source: 'OpenSkiData',
    osmTimestamp: '2026-12-19T01:00:00.000Z',
    name: 'Test',
    runs: [
      { o: 11, n: 'Rouge', d: 'intermediate', c: encode([[45.01, 6.0], [45.005, 6.002], [45.0, 6.004]]) },
      { o: null, n: 'Bretelle', d: null, c: encode([[45.005, 6.002], [45.004, 6.0]]) },
    ],
    lifts: [{ o: 22, n: 'Gondole', t: 'gondola', s: 390, x: true, c: encode([[45.0, 6.004], [45.01, 6.0]]) }],
  })

  test('decodes runs and lifts into OSM-style ways', () => {
    const data = parseSkiData(file)
    expect(data.ways.map((w) => [w.id > 0 ? w.id : 'none', w.tags])).toEqual([
      [11, { 'piste:type': 'downhill', name: 'Rouge', 'piste:difficulty': 'intermediate' }],
      ['none', { 'piste:type': 'downhill', name: 'Bretelle' }],
      [22, { aerialway: 'gondola', name: 'Gondole', 'aerialway:duration': '6:30', 'aerialway:detachable': 'yes' }],
    ])
    expect(data.timestampMs).toBe(Date.parse('2026-12-19T01:00:00.000Z'))
    expect(data.nodes.get(data.ways[0].nodes[0])).toMatchObject({ lat: 45.01, lon: 6.0 })
  })

  test('identical points become one node, so junctions survive', () => {
    const data = parseSkiData(file)
    const [rouge, bretelle, lift] = data.ways
    expect(bretelle.nodes[0]).toBe(rouge.nodes[1])
    expect(lift.nodes[0]).toBe(rouge.nodes[2])
    expect(lift.nodes[1]).toBe(rouge.nodes[0])
    expect(data.nodes.size).toBe(4)
  })

  test('rejects unknown versions', () => {
    expect(() => parseSkiData('{"v":2}')).toThrow()
  })
})

describe('ski area index', () => {
  const index = parseSkiAreaIndex(
    JSON.stringify({
      v: 1,
      osmTimestamp: '2026-12-19T01:00:00.000Z',
      areas: [
        { id: 'osm-way-1', name: 'Grand Massif', places: ['Flaine', 'Haute-Savoie'], country: 'France', bounds: [46, 6.6, 46.1, 6.8], runs: 300, lifts: 60 },
        { id: 'osm-way-2', name: 'Flaine Petit', places: ['Haute-Savoie'], country: 'France', bounds: [46, 6.6, 46.1, 6.7], runs: 5, lifts: 2 },
        { id: 'skimap-3', name: 'Chamonix', places: ['Chamonix-Mont-Blanc'], country: 'France', bounds: [45.9, 6.8, 46, 6.9], runs: 80, lifts: 30 },
      ],
    }),
  )

  test('bounds become an object', () => {
    expect(index[0].bounds).toEqual({ south: 46, west: 6.6, north: 46.1, east: 6.8 })
  })

  test('names before places, then the biggest areas; accents and case ignored', () => {
    expect(searchSkiAreas(index, 'flaine').map((a) => a.id)).toEqual(['osm-way-2', 'osm-way-1'])
    expect(searchSkiAreas(index, 'CHAMONIX mont').map((a) => a.id)).toEqual(['skimap-3'])
    expect(searchSkiAreas(index, 'savoie').map((a) => a.id)).toEqual(['osm-way-1', 'osm-way-2'])
    expect(searchSkiAreas(index, '  ')).toEqual([])
  })
})
