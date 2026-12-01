import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import type { Marker } from '../api/types'
import { STATUS_STYLE, toneColor, fmtDate } from '../lib/status'
import { iconSvg, esc } from '../lib/icons'

export const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
export const DEFAULT_CENTER: [number, number] = [22.55, 88.35]   // Kolkata / Howrah pilot area

export const markerKey = (m: Marker) => `${m.kind}-${m.id}`

function markerIcon(m: Marker, selected: boolean) {
  const s = STATUS_STYLE[m.status] || { tone: 'muted', glyph: '•' }
  const color = toneColor[s.tone]
  // Shape (round = issue, square dashed = facility request) + glyph + colour: status never relies on colour alone.
  return L.divIcon({
    className: '', iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -18],
    html: `<div class="cf-marker ${m.kind} ${selected ? 'sel' : ''}" style="color:${color}">${iconSvg(m.category.icon)}<span class="g" aria-hidden="true">${esc(s.glyph)}</span></div>`,
  })
}

function popupHtml(m: Marker) {
  const img = m.imageIds[0] ? `<img src="/api/attachments/${m.imageIds[0]}" alt="Photo submitted with this report" style="width:100%;max-height:120px;object-fit:cover;border-radius:6px;margin:6px 0">` : ''
  return `<div class="popup"><h3>${esc(m.title)}</h3>
    <div class="small"><strong>${esc(m.reference)}</strong> · ${m.kind === 'issue' ? 'Issue report' : 'Facility request'}${m.isDemo ? ' · <em>Sample data</em>' : ''}</div>
    <div>${esc(m.category.parentName ? m.category.parentName + ': ' : '')}${esc(m.category.name)}</div>
    <div>Status: <strong>${esc(m.statusLabel)}</strong></div>
    <div>Near: ${esc(m.place || 'n/a')}</div><div>Submitted: ${esc(fmtDate(m.createdAt))}</div>${img}
    <p style="margin:6px 0">${esc(m.description)}</p>
    ${m.latestUpdate ? `<div><strong>Latest update:</strong> ${esc(m.latestUpdate.body)}</div>` : ''}
    ${m.canOpen ? `<p style="margin-top:8px"><a href="#" data-open="${esc(markerKey(m))}">Open full record →</a></p>` : '<p class="small" style="margin-top:8px">Sign in as the reporter or municipal staff to open the full record.</p>'}</div>`
}

interface Props {
  markers: Marker[]; selectedKey: string | null
  onSelect: (m: Marker | null) => void; onOpen: (m: Marker) => void
}

export default function MapView({ markers, selectedKey, onSelect, onOpen }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null)
  const layers = useRef(new Map<string, L.Marker>())
  const fitted = useRef(false)
  const cb = useRef({ onSelect, onOpen, markers }); cb.current = { onSelect, onOpen, markers }
  const [tileProblem, setTileProblem] = useState(false)

  useEffect(() => {
    if (!el.current || mapRef.current) return
    const map = L.map(el.current, { center: DEFAULT_CENTER, zoom: 11, zoomControl: true })
    const tiles = L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map)
    let errors = 0; let loaded = 0
    tiles.on('tileload', () => { loaded += 1 })
    tiles.on('tileerror', () => { errors += 1; if (errors > 5 && loaded === 0) setTileProblem(true) })
    const cluster = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50 })
    map.addLayer(cluster)
    map.on('popupopen', (e) => {
      const link = (e.popup.getElement()?.querySelector('[data-open]') as HTMLElement | null)
      link?.addEventListener('click', (ev) => {
        ev.preventDefault()
        const k = link.getAttribute('data-open'); const m = cb.current.markers.find((x) => markerKey(x) === k)
        if (m) cb.current.onOpen(m)
      })
    })
    map.on('popupclose', () => cb.current.onSelect(null))
    mapRef.current = map; clusterRef.current = cluster
    setTimeout(() => map.invalidateSize(), 0)
    return () => { map.remove(); mapRef.current = null; clusterRef.current = null; layers.current.clear() }
  }, [])

  useEffect(() => {
    const cluster = clusterRef.current; const map = mapRef.current
    if (!cluster || !map) return
    cluster.clearLayers(); layers.current.clear()
    const added: L.Marker[] = []
    markers.forEach((m) => {
      const lm = L.marker([m.latitude, m.longitude], { icon: markerIcon(m, false), title: `${m.reference}: ${m.title} (${m.statusLabel})`, alt: `${m.title}, ${m.statusLabel}`, keyboard: true })
      lm.bindPopup(popupHtml(m), { maxWidth: 280 })
      lm.on('click', () => cb.current.onSelect(m))
      layers.current.set(markerKey(m), lm); added.push(lm)
    })
    cluster.addLayers(added)
    if (added.length && !fitted.current) { map.fitBounds(L.featureGroup(added).getBounds().pad(0.15), { maxZoom: 15 }); fitted.current = true }
  }, [markers])

  useEffect(() => {
    layers.current.forEach((lm, key) => {
      const m = markers.find((x) => markerKey(x) === key); if (m) lm.setIcon(markerIcon(m, key === selectedKey))
    })
    if (selectedKey && layers.current.has(selectedKey) && clusterRef.current) {
      const lm = layers.current.get(selectedKey)!
      clusterRef.current.zoomToShowLayer(lm, () => lm.openPopup())
    }
  }, [selectedKey, markers])

  return (
    <>
      <div ref={el} className="map-canvas" role="application" aria-label="Interactive map of reports and requests. A list view with the same records is available beside the map." />
      {tileProblem && <div className="map-fallback" role="alert"><div><strong>The map background could not be loaded.</strong><p className="muted">Check your connection. The list of records still works.</p></div></div>}
    </>
  )
}
