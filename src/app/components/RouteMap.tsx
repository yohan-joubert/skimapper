import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import type { GpsFix } from '../../core/graph/places'
import type { ResortGraph } from '../../core/model/model'
import type { Step } from '../../core/routing/summarizer'
import { stepColour } from '../format'

/**
 * OpenStreetMap with the OpenSnowMap piste overlay, and the route drawn in slope colours. A GPS start or
 * destination ([from], [to]) is a blue dot with its accuracy circle, joined to the route by a dotted line.
 */
export function RouteMap({ graph, steps, from, to }: { graph: ResortGraph; steps: Step[]; from?: GpsFix; to?: GpsFix }) {
  const element = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!element.current) return
    const map = L.map(element.current, { zoomControl: true, attributionControl: true })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap contributors',
    }).addTo(map)
    L.tileLayer('https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: 'Pistes © OpenSnowMap · Routes from OpenSkiData / OpenSkiMap.org',
    }).addTo(map)

    const all: L.LatLngExpression[] = []
    for (const step of steps) {
      const points: [number, number][] = []
      for (const ei of step.edges) {
        const e = graph.edges[ei]
        const way = e.way >= 0 ? graph.ways[e.way] : null
        // A lift edge stands for the whole cable: draw its full line.
        let nodes = [e.from, e.to]
        if (way?.kind === 'LIFT') {
          const a = way.nodes.indexOf(e.from)
          const b = way.nodes.indexOf(e.to)
          nodes = a <= b ? way.nodes.slice(a, b + 1) : way.nodes.slice(b, a + 1).reverse()
        }
        for (const n of nodes) {
          const p: [number, number] = [graph.nodes[n].lat, graph.nodes[n].lon]
          const last = points[points.length - 1]
          if (!last || last[0] !== p[0] || last[1] !== p[1]) points.push(p)
        }
      }
      all.push(...points)
      L.polyline(points, {
        color: stepColour(step.kind, step.difficulty),
        weight: step.kind === 'CONNECTOR' ? 4 : 6,
        opacity: 0.9,
        dashArray: step.kind === 'LIFT' ? '10 8' : step.kind === 'CONNECTOR' ? '2 8' : undefined,
        lineCap: 'round',
      }).addTo(map)
    }
    if (all.length > 0) {
      const marker = (p: L.LatLngExpression, colour: string) =>
        L.circleMarker(p, { radius: 8, color: '#fff', weight: 3, fillColor: colour, fillOpacity: 1 }).addTo(map)
      marker(all[0], '#2e9d4a')
      marker(all[all.length - 1], '#d32f2f')
      for (const [fix, end] of [[from, all[0]], [to, all[all.length - 1]]] as const) {
        if (!fix) continue
        const here: L.LatLngExpression = [fix.lat, fix.lon]
        L.polyline([here, end], { color: '#1a73e8', weight: 3, dashArray: '2 6', opacity: 0.9 }).addTo(map)
        L.circle(here, { radius: fix.accuracyM, color: '#1a73e8', weight: 1, fillOpacity: 0.12 }).addTo(map)
        L.circleMarker(here, { radius: 7, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(map)
        all.push(here)
      }
      map.fitBounds(L.latLngBounds(all), { padding: [24, 24] })
    } else map.setView([(graph.bounds.south + graph.bounds.north) / 2, (graph.bounds.west + graph.bounds.east) / 2], 13)
    return () => {
      map.remove()
    }
  }, [graph, steps, from, to])

  return <div ref={element} className="route-map" />
}
