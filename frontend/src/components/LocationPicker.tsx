import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { get, qs } from '../api/client'
import { Field } from './ui'
import { DEFAULT_CENTER, TILE_ATTRIBUTION, TILE_URL } from './MapView'
import type { Meta } from '../api/types'

export interface LocationValue {
  localityId: string; locationText: string; landmark: string
  latitude: number | null; longitude: number | null; locationSource: 'gps' | 'map' | 'geocode' | 'manual'
}

// Manual entry (locality + address text) always works. GPS, address search and the map pin are
// optional helpers: if any external service fails the form is still fully usable.
export default function LocationPicker({ value, onChange, errors, meta }: {
  value: LocationValue; onChange: (v: Partial<LocationValue>) => void; errors: Record<string, string>; meta: Meta
}) {
  const [query, setQuery] = useState(''); const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<{ label: string; latitude: number; longitude: number }[]>([])
  const [note, setNote] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [showMap, setShowMap] = useState(false)
  const mapEl = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const pin = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange

  const setPoint = (lat: number, lng: number, source: LocationValue['locationSource']) => onChange({ latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6, locationSource: source })

  useEffect(() => {
    if (!showMap || !mapEl.current || map.current) return
    const loc = meta.localities.find((l) => String(l.id) === value.localityId)
    const center: [number, number] = value.latitude != null && value.longitude != null ? [value.latitude, value.longitude] : loc?.latitude ? [loc.latitude, loc.longitude!] : DEFAULT_CENTER
    const m = L.map(mapEl.current, { center, zoom: 15 })
    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(m)
    m.on('click', (e: L.LeafletMouseEvent) => onChangeRef.current({ latitude: Math.round(e.latlng.lat * 1e6) / 1e6, longitude: Math.round(e.latlng.lng * 1e6) / 1e6, locationSource: 'map' }))
    map.current = m; setTimeout(() => m.invalidateSize(), 0)
    return () => { m.remove(); map.current = null; pin.current = null }
  }, [showMap]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current; if (!m) return
    if (value.latitude == null || value.longitude == null) { pin.current?.remove(); pin.current = null; return }
    const ll: [number, number] = [value.latitude, value.longitude]
    if (!pin.current) pin.current = L.marker(ll).addTo(m); else pin.current.setLatLng(ll)
    m.panTo(ll)
  }, [value.latitude, value.longitude, showMap])

  const useMyLocation = () => {
    setNote(null)
    if (!navigator.geolocation) { setNote({ kind: 'error', text: 'Your browser does not support location. Please search, pick on the map, or type the location.' }); return }
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setPoint(p.coords.latitude, p.coords.longitude, 'gps'); setBusy(false); setNote({ kind: 'info', text: 'Location captured. Please also describe the place below.' }) },
      () => { setBusy(false); setNote({ kind: 'error', text: 'We could not get your location (permission denied or unavailable). You can search, pick on the map, or just type it.' }) },
      { enableHighAccuracy: true, timeout: 10000 })
  }
  const search = async () => {
    setNote(null); setResults([])
    if (query.trim().length < 3) { setNote({ kind: 'error', text: 'Type at least 3 characters to search.' }); return }
    setBusy(true)
    try {
      const r = await get(`/geo/search${qs({ q: query })}`)
      setResults(r.results); if (!r.results.length) setNote({ kind: 'info', text: 'No matches. Try a nearby landmark, or pick on the map.' })
    } catch (e: any) { setNote({ kind: 'error', text: e.message }) } finally { setBusy(false) }
  }

  const hasPoint = value.latitude != null && value.longitude != null
  return (
    <fieldset className="loc-picker" style={{ border: '1px solid var(--border)' }}>
      <legend className="label">Where is it?</legend>
      <div className="grid cols-2">
        <Field label="Locality *" htmlFor="localityId" error={errors.localityId}>
          <select id="localityId" value={value.localityId} onChange={(e) => onChange({ localityId: e.target.value })} aria-invalid={!!errors.localityId} required>
            <option value="">Select locality…</option>
            {meta.localities.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.city})</option>)}
          </select>
        </Field>
        <Field label="Nearby landmark" htmlFor="landmark" error={errors.landmark} hint="Helps crews find it. Shown publicly as the approximate place.">
          <input id="landmark" value={value.landmark} maxLength={120} onChange={(e) => onChange({ landmark: e.target.value })} />
        </Field>
      </div>
      <Field label="Location details *" htmlFor="locationText" error={errors.locationText} hint="Street / junction of the PROBLEM. Do not enter your home address unless the problem is there. This text stays private.">
        <input id="locationText" value={value.locationText} maxLength={200} onChange={(e) => onChange({ locationText: e.target.value })} aria-invalid={!!errors.locationText} required />
      </Field>
      <div className="row" style={{ marginBottom: 8 }}>
        <button type="button" className="btn small" onClick={useMyLocation} disabled={busy}>📍 Use my current location</button>
        <button type="button" className="btn small" onClick={() => setShowMap(!showMap)} aria-expanded={showMap}>{showMap ? 'Hide map' : '🗺️ Pick on map'}</button>
        {hasPoint && <button type="button" className="btn small" onClick={() => onChange({ latitude: null, longitude: null, locationSource: 'manual' })}>Clear pin</button>}
      </div>
      <p className="hint">Your device location is only used to mark where the problem is. Once a report is verified, an approximate map point (not your contact details) can appear on the public map.</p>
      <div className="row" style={{ alignItems: 'end' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor="geo-q" className="label">Search an address or place (optional)</label>
          <input id="geo-q" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } }} placeholder="e.g. Behala Chowrasta, Kolkata" />
        </div>
        <button type="button" className="btn" onClick={search} disabled={busy}>Search</button>
      </div>
      {note && <div className={`alert ${note.kind === 'error' ? 'error' : 'info'}`} role="status" style={{ marginTop: 10 }}>{note.text}</div>}
      {results.length > 0 && (
        <ul className="suggest" aria-label="Search results">
          {results.map((r, i) => <li key={i}><button type="button" onClick={() => { setPoint(r.latitude, r.longitude, 'geocode'); setResults([]); if (!value.locationText) onChange({ locationText: r.label.split(',').slice(0, 3).join(',') }) }}>{r.label}</button></li>)}
        </ul>
      )}
      {showMap && <div className="mini-map"><div ref={mapEl} className="map-canvas" aria-label="Click the map to place a pin" /></div>}
      <p className="small muted" style={{ marginTop: 8 }} aria-live="polite">{hasPoint ? `Pin set (${value.locationSource}): ${value.latitude}, ${value.longitude}` : 'No map pin set. That is fine: the text location is enough.'}</p>
      {errors.latitude && <div className="error-text">{errors.latitude}</div>}
    </fieldset>
  )
}
